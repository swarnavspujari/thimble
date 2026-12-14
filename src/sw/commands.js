// @ts-check
// Keyboard shortcuts (contracts section 2.7). The command grants activeTab for the tab it is
// pressed in.

import { COMMANDS } from '../shared/constants.js';

/**
 * @typedef {Object} CommandDeps
 * @property {(tabId: number) => Promise<unknown>} copyPage
 * @property {(tabId: number) => Promise<unknown>} startPicker
 * @property {(tabId: number, e: unknown) => Promise<void>} reportError Toast or badge.
 */

/**
 * @param {CommandDeps} deps
 * @returns {(command: string, tab?: chrome.tabs.Tab) => Promise<void>} The commands.onCommand listener.
 */
export function createOnCommand(deps) {
  return async function onCommand(command, tab) {
    const tabId = tab?.id;
    if (typeof tabId !== 'number') return;
    try {
      if (command === COMMANDS.copyPage) await deps.copyPage(tabId);
      else if (command === COMMANDS.copyPart) await deps.startPicker(tabId);
    } catch (e) {
      await deps.reportError(tabId, e);
    }
  };
}
