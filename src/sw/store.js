// @ts-check
// Typed reads and writes of the storage keys of contracts section 6.

import { normalizeSettings } from '../shared/settings.js';

/** @typedef {import('../shared/types.js').LastCopy} LastCopy */
/** @typedef {import('../shared/settings.js').Settings} Settings */

/** @returns {Promise<Settings>} The saved settings, normalized (defaults when none). */
export async function getSettings() {
  return normalizeSettings((await chrome.storage.local.get('settings')).settings);
}

/** @returns {Promise<LastCopy | undefined>} */
export async function getLast() {
  const last = (await chrome.storage.session.get('last')).last;
  return last !== null && typeof last === 'object' ? /** @type {LastCopy} */ (last) : undefined;
}

/**
 * A one-time id with a time limit: `pick` and `gather`.
 * @typedef {{ tabId: number, at: number } & Record<string, unknown>} Ticket
 */

/**
 * @param {'pick' | 'gather'} key
 * @param {string} idField 'pickId' or 'gatherId'
 * @param {number} tabId
 * @param {string} id
 * @param {number} at
 */
export async function putTicket(key, idField, tabId, id, at) {
  await chrome.storage.session.set({ [key]: { tabId, [idField]: id, at } });
}

/**
 * Takes a one-time ticket: valid only for this tab, this id and within `ttlMs`. Removes it on a
 * match (a ticket works once).
 * @param {'pick' | 'gather'} key
 * @param {string} idField
 * @param {number | undefined} tabId
 * @param {unknown} id
 * @param {number} now
 * @param {number} ttlMs
 * @returns {Promise<boolean>}
 */
export async function takeTicket(key, idField, tabId, id, now, ttlMs) {
  const stored = (await chrome.storage.session.get(key))[key];
  if (stored === null || typeof stored !== 'object') return false;
  const t = /** @type {Record<string, unknown>} */ (stored);
  const valid =
    typeof tabId === 'number' &&
    t['tabId'] === tabId &&
    typeof id === 'string' &&
    t[idField] === id &&
    typeof t['at'] === 'number' &&
    now - t['at'] < ttlMs;
  if (valid) await chrome.storage.session.remove(key);
  return valid;
}
