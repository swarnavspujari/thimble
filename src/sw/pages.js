// @ts-check
// Opening Thimble's own pages: result, kit window, welcome (contracts sections 2.4, 2.5, 2.7).

import { PATHS } from '../shared/constants.js';
import { ERR, ThimbleError } from '../shared/errors.js';
import { getLast } from './store.js';

/** Width of the kit window and the gap kept between it and the tab's window edge. */
const KIT_WIDTH = 440;
const KIT_HEIGHT = 680;
const KIT_GAP = 20;

/**
 * Opens the welcome page in a new tab. Never throws.
 * @returns {Promise<boolean>}
 */
export async function openWelcome() {
  try {
    await chrome.tabs.create({ url: chrome.runtime.getURL(PATHS.welcome) });
    return true;
  } catch {
    return false;
  }
}

/**
 * The listener of runtime.onInstalled: the welcome page opens on install only, never on an update.
 * @param {{ reason?: string }} details
 * @returns {Promise<boolean>} true when the page opened
 */
export async function onInstalled(details) {
  return details?.reason === 'install' ? openWelcome() : false;
}

/**
 * Opens "See what was copied" next to the tab that asked.
 * @param {{ id?: number, index?: number } | undefined} tab The sender's tab.
 * @returns {Promise<void>}
 */
export async function openResult(tab) {
  const last = await getLast();
  if (!last) throw new ThimbleError(ERR.NOTHING_COPIED);
  /** @type {chrome.tabs.CreateProperties} */
  const props = { url: `${chrome.runtime.getURL(PATHS.result)}?id=${encodeURIComponent(last.id)}` };
  if (typeof tab?.index === 'number') props.index = tab.index + 1;
  if (typeof tab?.id === 'number') props.openerTabId = tab.id;
  await chrome.tabs.create(props);
}

/**
 * Stores the kit session for a tab and opens the kit window. A restricted page still opens it:
 * the kit page shows the error.
 * @param {number} tabId
 * @param {{ now?: () => number, uuid?: () => string }} [env]
 * @returns {Promise<void>}
 */
export async function openKit(tabId, env = {}) {
  const now = env.now ?? Date.now;
  const uuid = env.uuid ?? (() => crypto.randomUUID());
  /** @type {chrome.tabs.Tab} */
  let tab;
  try {
    tab = await chrome.tabs.get(tabId);
  } catch {
    throw new ThimbleError(ERR.TAB_CLOSED);
  }
  const nonce = uuid();
  await chrome.storage.session.set({
    kitSession: {
      nonce,
      tabId,
      windowId: tab.windowId,
      url: tab.url ?? '',
      title: tab.title ?? '',
      at: now(),
      attached: false,
    },
  });
  /** @type {chrome.windows.CreateData} */
  const props = {
    url: `${chrome.runtime.getURL(PATHS.kit)}#${nonce}`,
    type: 'popup',
    width: KIT_WIDTH,
    height: KIT_HEIGHT,
    focused: true,
  };
  try {
    const win = await chrome.windows.get(tab.windowId);
    if (typeof win.left === 'number' && typeof win.width === 'number') {
      props.left = Math.round(win.left + win.width - KIT_WIDTH - KIT_GAP);
    }
    if (typeof win.top === 'number') props.top = Math.round(win.top + 80);
  } catch {
    // Chrome picks the place.
  }
  await chrome.windows.create(props);
}
