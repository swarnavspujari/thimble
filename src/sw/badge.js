// @ts-check
// The red "!" on the toolbar button for errors that cannot show a toast (contracts section 2.1).

import { LIMITS } from '../shared/constants.js';
import { ERROR_TEXT } from '../shared/errors.js';

export const BADGE_COLOR = '#B3261E';

/**
 * Shows "!" on the button of one tab for LIMITS.badgeMs, with the error text as its tooltip.
 * Never throws (the tab may be gone).
 * @param {number} tabId
 * @param {string} code One of ERR.
 * @returns {Promise<void>}
 */
export async function showBadgeError(tabId, code) {
  /** @type {Readonly<Record<string, string>>} */
  const texts = ERROR_TEXT;
  const message = texts[code] ?? ERROR_TEXT.E_INTERNAL;
  try {
    await chrome.action.setBadgeText({ tabId, text: '!' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLOR });
    await chrome.action.setTitle({ tabId, title: message });
  } catch {
    return;
  }
  setTimeout(() => void clearBadge(tabId, message), LIMITS.badgeMs);
}

/**
 * Puts the button of a tab back to normal, unless a newer error took it over.
 * @param {number} tabId
 * @param {string} message The tooltip this call is responsible for.
 * @returns {Promise<void>}
 */
async function clearBadge(tabId, message) {
  try {
    if ((await chrome.action.getTitle({ tabId })) !== message) return;
    await chrome.action.setBadgeText({ tabId, text: '' });
    const title = chrome.runtime.getManifest().action?.default_title ?? '';
    await chrome.action.setTitle({ tabId, title });
  } catch {
    // The tab was closed.
  }
}
