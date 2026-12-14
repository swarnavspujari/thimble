// @ts-check
// The one runtime.onMessage listener: routeCheck first, then the dispatch table of contracts
// section 3. Replies exactly once for every message it accepts.

import { ERR, ThimbleError, toErrorInfo } from '../shared/errors.js';
import { MSG, fail, ok, routeCheck } from '../shared/protocol.js';

/** @typedef {import('../shared/protocol.js').RouteEnv} RouteEnv */

/**
 * A handler gets a message that passed routeCheck and returns reply data. It throws
 * ThimbleError for expected failures.
 * @typedef {(msg: any, sender: chrome.runtime.MessageSender) => Promise<Record<string, unknown>> | Record<string, unknown>} Handler
 */

/**
 * @typedef {Object} HandlerDeps
 * @property {(tabId: number) => Promise<unknown>} copyPage
 * @property {(tabId: number) => Promise<void>} startPicker
 * @property {(tabId: number) => Promise<void>} startGather
 * @property {(msg: any, sender: chrome.runtime.MessageSender) => Promise<Record<string, unknown>>} onPicked
 * @property {(sender: chrome.runtime.MessageSender) => Promise<Record<string, unknown>>} onGatherStart
 * @property {(msg: any, sender: chrome.runtime.MessageSender) => Promise<Record<string, unknown>>} onGathered
 * @property {(msg: any, sender: chrome.runtime.MessageSender) => Promise<Record<string, unknown>>} getLastText
 * @property {(tabId: number) => Promise<void>} openKit
 * @property {(tab: chrome.tabs.Tab | undefined) => Promise<void>} openResult
 * @property {(text: string) => Promise<boolean>} writeText
 */

/**
 * @param {HandlerDeps} d
 * @returns {Readonly<Record<string, Handler>>} Keyed by message type.
 */
export function createHandlers(d) {
  /** @param {chrome.runtime.MessageSender} sender @returns {number} */
  const senderTabId = (sender) => {
    const id = sender.tab?.id;
    if (typeof id !== 'number') throw new ThimbleError(ERR.FORBIDDEN_SENDER);
    return id;
  };
  return Object.freeze({
    [MSG.UI_COPY_PAGE]: async (m) => ok({ summary: await d.copyPage(m.tabId) }),
    [MSG.UI_COPY_PART]: async (m) => {
      await d.startPicker(m.tabId);
      return ok();
    },
    [MSG.UI_GATHER]: async (m) => {
      await d.startGather(m.tabId);
      return ok();
    },
    [MSG.UI_OPEN_KIT]: async (m) => {
      await d.openKit(m.tabId);
      return ok();
    },
    [MSG.UI_WRITE_CLIPBOARD]: async (m) => ok({ copied: await d.writeText(m.text) }),
    [MSG.PAGE_PICKED]: (m, sender) => d.onPicked(m, sender),
    [MSG.PAGE_GATHER_START]: (_m, sender) => d.onGatherStart(sender),
    [MSG.PAGE_GATHERED]: (m, sender) => d.onGathered(m, sender),
    [MSG.PAGE_OPEN_RESULT]: async (_m, sender) => {
      await d.openResult(sender.tab);
      return ok();
    },
    [MSG.PAGE_OPEN_KIT]: async (_m, sender) => {
      await d.openKit(senderTabId(sender));
      return ok();
    },
    [MSG.PAGE_GET_LAST_TEXT]: (m, sender) => d.getLastText(m, sender),
  });
}

/**
 * Wraps sendResponse so that it runs at most once and never throws.
 * @param {(response?: any) => void} sendResponse
 * @returns {(response: unknown) => void}
 */
function once(sendResponse) {
  let sent = false;
  return (response) => {
    if (sent) return;
    sent = true;
    try {
      sendResponse(response);
    } catch {
      // The sender is gone (the popup closed, the tab navigated). Nobody to tell.
    }
  };
}

/**
 * @param {Readonly<Record<string, Handler>>} handlers
 * @param {RouteEnv} env
 * @returns {(msg: unknown, sender: chrome.runtime.MessageSender, sendResponse: (response?: any) => void) => boolean}
 */
export function createRouter(handlers, env) {
  return function onMessage(msg, sender, sendResponse) {
    const checked = routeCheck(msg, sender, env);
    if (checked === null) return false;
    const reply = once(sendResponse);
    if (checked !== 'ok') {
      reply(checked);
      return false;
    }
    const type = /** @type {{ type: string }} */ (msg).type;
    const handler = Object.hasOwn(handlers, type) ? handlers[type] : undefined;
    if (!handler) {
      reply(fail(ERR.BAD_MESSAGE));
      return false;
    }
    new Promise((resolve) => resolve(handler(msg, sender))).then(
      (data) => reply({ ...(data !== null && typeof data === 'object' ? data : {}), ok: true }),
      (e) => {
        const { code, message } = toErrorInfo(e);
        console.warn('[thimble]', code);
        reply(fail(code, message));
      },
    );
    return true;
  };
}
