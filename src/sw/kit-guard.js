// @ts-check
// The 'kit' port: when the kit page goes away while the debugger is attached, detach it
// (contracts section 3, threat model TH9). Only this file and src/kit/cdp.js use chrome.debugger.

import { PATHS } from '../shared/constants.js';
import { KIT_PORT } from '../shared/protocol.js';

/**
 * @param {string} key
 * @returns {Promise<Record<string, any> | undefined>}
 */
async function readSession(key) {
  const value = (await chrome.storage.session.get(key))[key];
  return value !== null && typeof value === 'object' ? value : undefined;
}

/**
 * @param {number} tabId
 * @param {boolean} attached
 * @returns {Promise<void>}
 */
async function setAttached(tabId, attached) {
  const session = await readSession('kitSession');
  if (!session || session['tabId'] !== tabId) return;
  await chrome.storage.session.set({ kitSession: { ...session, attached } });
}

/** Storage key: ids of the tabs a kit page reported attached (any kit window). */
const ATTACHED_KEY = 'kitAttached';

/** @returns {Promise<number[]>} */
async function attachedTabs() {
  const list = (await chrome.storage.session.get(ATTACHED_KEY))[ATTACHED_KEY];
  return Array.isArray(list) ? list.filter((n) => Number.isInteger(n)) : [];
}

/**
 * @param {number} tabId
 * @param {boolean} attached
 * @returns {Promise<void>}
 */
async function markTab(tabId, attached) {
  const list = (await attachedTabs()).filter((n) => n !== tabId);
  if (attached) list.push(tabId);
  await chrome.storage.session.set({ [ATTACHED_KEY]: list });
}

/**
 * Detaches the debugger from one tab and forgets it. Never throws.
 * @param {number} tabId
 * @returns {Promise<void>}
 */
async function detachTab(tabId) {
  try {
    await chrome.debugger?.detach({ tabId });
  } catch {
    // Already detached, or the tab is gone.
  }
  try {
    await markTab(tabId, false);
    await setAttached(tabId, false);
  } catch {
    // storage is gone with the browser
  }
}

/**
 * At worker start: a kit port keeps the worker running, so a tab still listed here was left
 * attached by a kit window that is gone. Detach it (security review LOW 2).
 * @returns {Promise<number>} tabs detached
 */
export async function detachLeftovers() {
  try {
    const tabs = await attachedTabs();
    for (const tabId of tabs) await detachTab(tabId);
    return tabs.length;
  } catch {
    return 0;
  }
}

/**
 * The listener of runtime.onConnect. Anything but the kit page is disconnected.
 * @param {chrome.runtime.Port} port
 * @returns {void}
 */
export function onKitConnect(port) {
  const kitUrl = chrome.runtime.getURL(PATHS.kit);
  const sender = port.sender;
  if (port.name !== KIT_PORT || sender?.id !== chrome.runtime.id || !sender.url?.startsWith(kitUrl)) {
    port.disconnect();
    return;
  }
  // The tabs THIS kit window attached to: one kit window closing never depends on what another
  // kit window wrote to kitSession (security review LOW 2).
  /** @type {Set<number>} */
  const mine = new Set();
  port.onMessage.addListener((msg) => {
    if (msg === null || typeof msg !== 'object') return;
    const { type, tabId } = /** @type {Record<string, unknown>} */ (msg);
    if (!Number.isInteger(tabId)) return;
    const id = /** @type {number} */ (tabId);
    if (type === 'kit/attached') {
      mine.add(id);
      void markTab(id, true).then(() => setAttached(id, true));
    } else if (type === 'kit/detached') {
      mine.delete(id);
      void markTab(id, false).then(() => setAttached(id, false));
    }
  });
  port.onDisconnect.addListener(() => {
    void (async () => {
      for (const id of [...mine]) await detachTab(id);
      mine.clear();
    })();
  });
}
