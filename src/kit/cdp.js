// @ts-check
// The one place that talks to Chrome's page access (chrome.debugger): attach, send an allowed
// command, listen to events of one tab, detach (contracts 7.2).

import { CDP_METHODS } from '../shared/constants.js';
import { ERR, ThimbleError } from '../shared/errors.js';

const PROTOCOL_VERSION = '1.3';

/** @param {unknown} e @returns {string} */
const messageOf = (e) => (e instanceof Error ? e.message : String(e ?? ''));

/**
 * Maps an attach error to a Thimble error code (raw Chrome text never reaches the UI).
 * @param {unknown} e
 * @returns {ThimbleError}
 */
export function attachError(e) {
  const m = messageOf(e);
  if (/another debugger/i.test(m)) return new ThimbleError(ERR.DEBUGGER_BUSY);
  if (/no tab with/i.test(m)) return new ThimbleError(ERR.TAB_CLOSED);
  if (/cannot (access|attach)|chrome:\/\/|chrome-extension:/i.test(m)) return new ThimbleError(ERR.RESTRICTED_PAGE);
  return new ThimbleError(ERR.INTERNAL);
}

/**
 * @param {number} tabId
 * @param {{ onEvent: (method: string, params: unknown) => void, onDetach: (reason: string) => void }} handlers
 */
export function createCdpSession(tabId, handlers) {
  /** @type {chrome.debugger.Debuggee} */
  const target = { tabId };
  let attached = false;

  /** @param {chrome.debugger.DebuggerSession} source @param {string} method @param {Object|undefined} params */
  const onEvent = (source, method, params) => {
    if (source.tabId === tabId) handlers.onEvent(method, params);
  };
  /** @param {chrome.debugger.Debuggee} source @param {string} reason */
  const onDetach = (source, reason) => {
    if (source.tabId !== tabId) return;
    attached = false;
    removeListeners();
    handlers.onDetach(String(reason));
  };
  const removeListeners = () => {
    chrome.debugger.onEvent.removeListener(onEvent);
    chrome.debugger.onDetach.removeListener(onDetach);
  };

  return {
    /** @returns {Promise<void>} Rejects with E_DEBUGGER_BUSY, E_TAB_CLOSED, E_RESTRICTED_PAGE or E_INTERNAL. */
    async attach() {
      chrome.debugger.onEvent.addListener(onEvent);
      chrome.debugger.onDetach.addListener(onDetach);
      try {
        await chrome.debugger.attach(target, PROTOCOL_VERSION);
        attached = true;
      } catch (e) {
        removeListeners();
        throw attachError(e);
      }
    },

    /**
     * @param {string} method must be in CDP_METHODS
     * @param {Object} [params]
     * @returns {Promise<any>}
     */
    async send(method, params) {
      if (!/** @type {readonly string[]} */ (CDP_METHODS).includes(method)) throw new ThimbleError(ERR.INTERNAL);
      if (!attached) throw new ThimbleError(ERR.INTERNAL);
      return chrome.debugger.sendCommand(target, method, params);
    },

    /** Detaches; errors are ignored. Safe to call twice. */
    async detach() {
      removeListeners();
      if (!attached) return;
      attached = false;
      try {
        await chrome.debugger.detach(target);
      } catch {
        // already gone
      }
    },

    get attached() { return attached; },
  };
}

/** @typedef {ReturnType<typeof createCdpSession>} CdpSession */
