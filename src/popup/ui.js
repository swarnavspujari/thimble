// @ts-check
// DOM and chrome.* helpers shared by the popup, result, options and welcome pages.
// Page data is only ever put into the page with textContent (never innerHTML).

import { makeMessage } from '../shared/protocol.js';
import { toErrorInfo } from '../shared/errors.js';
import { normalizeSettings } from '../shared/settings.js';
import { splitShortcut, spokenShortcut } from './view.js';

/** @typedef {import('../shared/types.js').LastCopy} LastCopy */
/** @typedef {import('../shared/settings.js').Settings} Settings */
/** @typedef {Node | string | null | undefined | false} Child */

/**
 * @typedef {Object} ElOpts
 * @property {string} [class]
 * @property {string} [text]
 * @property {Record<string, string | boolean | undefined>} [attrs]  true sets an empty attribute
 */

/**
 * Builds an element. Text goes in through textContent, so page data stays text.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {ElOpts} [opts]
 * @param {...Child} kids
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(tag, opts = {}, ...kids) {
  const node = document.createElement(tag);
  if (opts.class) node.className = opts.class;
  if (opts.text !== undefined) node.textContent = opts.text;
  for (const [name, value] of Object.entries(opts.attrs ?? {})) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : value);
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined || kid === false) continue;
    node.append(typeof kid === 'string' ? document.createTextNode(kid) : kid);
  }
  return node;
}

/**
 * @param {string} name file name in icons/ without ".svg"
 * @param {16 | 20 | 24} [size]
 * @returns {HTMLSpanElement}
 */
export function icon(name, size = 20) {
  const sizeClass = size === 16 ? ' n-icon-16' : size === 24 ? ' n-icon-24' : '';
  return el('span', { class: `n-icon n-i-${name}${sizeClass}`, attrs: { 'aria-hidden': 'true' } });
}

/**
 * @param {string[]} keys
 * @returns {HTMLSpanElement} .n-keys with one .n-kbd per key
 */
export function keycaps(keys) {
  const wrap = el('span', { class: 'n-keys' });
  keys.forEach((key, index) => {
    if (index > 0) wrap.append(document.createTextNode(' '));
    wrap.append(el('kbd', { class: 'n-kbd', text: key }));
  });
  return wrap;
}

/** @typedef {{ page: string[], part: string[], open: string[] }} Shortcuts */

/**
 * Current shortcuts from Chrome ([] for a command that has no key).
 * @returns {Promise<Shortcuts>}
 */
export async function loadShortcuts() {
  /** @type {Shortcuts} */
  const out = { page: [], part: [], open: [] };
  try {
    const commands = await chrome.commands.getAll();
    for (const command of commands) {
      const keys = splitShortcut(command.shortcut ?? '');
      if (command.name === 'copy-page') out.page = keys;
      else if (command.name === 'copy-part') out.part = keys;
      else if (command.name === '_execute_action') out.open = keys;
    }
  } catch {
    // Chrome gave no answer: every key shows as not set.
  }
  return out;
}

/**
 * @param {string[]} keys
 * @returns {string} "Shortcut Alt Shift C", or '' when not set
 */
export function shortcutDescription(keys) {
  return keys.length > 0 ? `Shortcut ${spokenShortcut(keys)}` : '';
}

/**
 * Sends a message to the service worker.
 * @param {string} type one of MSG
 * @param {Record<string, unknown>} [fields]
 * @returns {Promise<any>} { ok: true, ...data } or { ok: false, error: { code, message } }
 */
export async function send(type, fields = {}) {
  try {
    const reply = await chrome.runtime.sendMessage(makeMessage(type, fields));
    if (reply && typeof reply === 'object' && typeof reply.ok === 'boolean') return reply;
    return { ok: false, error: toErrorInfo(null) };
  } catch {
    return { ok: false, error: toErrorInfo(null) };
  }
}

/** @returns {Promise<Settings>} */
export async function readSettings() {
  try {
    const stored = await chrome.storage.local.get('settings');
    return normalizeSettings(stored.settings);
  } catch {
    return normalizeSettings(undefined);
  }
}

/**
 * Read, change and write the settings in one go (the freshest copy wins).
 * @param {Partial<Settings>} patch
 * @returns {Promise<Settings>}
 */
export async function patchSettings(patch) {
  const next = normalizeSettings({ ...(await readSettings()), ...patch });
  await chrome.storage.local.set({ settings: next });
  return next;
}

/** @returns {Promise<LastCopy | null>} */
export async function readLast() {
  try {
    const stored = await chrome.storage.session.get('last');
    /** @type {any} */
    const last = stored.last;
    return last && typeof last === 'object' && typeof last.id === 'string' ? last : null;
  } catch {
    return null;
  }
}

/**
 * Opens a page of the extension in a new tab next to the given tab.
 * @param {string} path PATHS.result with a query, for example
 * @param {chrome.tabs.Tab} [next] the tab to open beside
 * @returns {Promise<void>}
 */
export async function openBeside(path, next) {
  /** @type {chrome.tabs.CreateProperties} */
  const props = { url: chrome.runtime.getURL(path) };
  if (next && typeof next.index === 'number') props.index = next.index + 1;
  if (next && typeof next.id === 'number') props.openerTabId = next.id;
  await chrome.tabs.create(props);
}

/**
 * Closes the tab this page is in (the popup closes itself).
 * @returns {Promise<void>}
 */
export async function closeThisTab() {
  try {
    const current = await chrome.tabs.getCurrent();
    if (current && typeof current.id === 'number') {
      await chrome.tabs.remove(current.id);
      return;
    }
  } catch {
    // fall through
  }
  window.close();
}
