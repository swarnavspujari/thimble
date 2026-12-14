// @ts-check
// Message envelope, per-type schema, sender classification and the router's first check.

import { ERR, ERROR_TEXT } from './errors.js';
import { LIMITS } from './constants.js';

export const PROTOCOL_VERSION = 1;
export const TARGET_SW = 'sw';
export const KIT_PORT = 'kit';

export const MSG = Object.freeze({
  UI_COPY_PAGE: 'ui/copy-page',
  UI_COPY_PART: 'ui/copy-part',
  UI_GATHER: 'ui/gather',
  UI_OPEN_KIT: 'ui/open-kit',
  UI_WRITE_CLIPBOARD: 'ui/write-clipboard',
  PAGE_PICKED: 'page/picked',
  PAGE_GATHER_START: 'page/gather-start',
  PAGE_GATHERED: 'page/gathered',
  PAGE_OPEN_RESULT: 'page/open-result',
  PAGE_OPEN_KIT: 'page/open-kit',
  PAGE_GET_LAST_TEXT: 'page/get-last-text',
});

/**
 * @typedef {'popup'|'result'|'kit'|'options'|'welcome'|'page'|'unknown'} SenderKind
 * @typedef {{ extensionId: string, extensionOrigin: string }} RouteEnv
 * @typedef {{ ok: false, error: { code: string, message: string } }} Failure
 */

/** Allowed sender kinds and field validators per type. */
/** @param {unknown} v @returns {boolean} */
const isTabId = (v) => Number.isInteger(v) && /** @type {number} */ (v) >= 0;
/** @param {unknown} v @returns {boolean} */
const isId = (v) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);
/** @param {unknown} v @returns {boolean} */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** @param {unknown} v @returns {boolean} */
const isText = (v) => typeof v === 'string' && v.length <= LIMITS.maxOutputChars;

export const SCHEMA = Object.freeze({
  'ui/copy-page': { from: ['popup'], fields: { tabId: isTabId } },
  'ui/copy-part': { from: ['popup'], fields: { tabId: isTabId } },
  'ui/gather': { from: ['popup', 'result'], fields: { tabId: isTabId } },
  'ui/open-kit': { from: ['popup', 'result'], fields: { tabId: isTabId } },
  'ui/write-clipboard': { from: ['popup', 'result', 'kit'], fields: { text: isText } },
  'page/picked': { from: ['page'], fields: { pickId: isId, snapshot: isObj } },
  'page/gather-start': { from: ['page'], fields: {} },
  'page/gathered': { from: ['page'], fields: { gatherId: isId, snapshot: isObj } },
  'page/open-result': { from: ['page'], fields: {} },
  'page/open-kit': { from: ['page'], fields: {} },
  'page/get-last-text': { from: ['page'], fields: { copyId: isId } },
});

/** @type {Readonly<Record<string, { from: readonly string[], fields: Readonly<Record<string, (v: unknown) => boolean>> }>>} */
const SCHEMA_BY_TYPE = SCHEMA;

/** @param {string} type @param {Record<string, unknown>} [fields] */
export function makeMessage(type, fields = {}) {
  return { v: PROTOCOL_VERSION, target: TARGET_SW, type, ...fields };
}
/** @param {Record<string, unknown>} [data] */
export function ok(data = {}) { return { ok: true, ...data }; }
/** @param {string} code @param {string} [message] @returns {Failure} */
export function fail(code, message) {
  /** @type {Readonly<Record<string, string>>} */
  const text = ERROR_TEXT;
  return { ok: false, error: { code, message: message ?? text[code] ?? ERROR_TEXT.E_INTERNAL } };
}

/** The extension pages that may send messages: folder name under src/. */
const PAGE_KINDS = /** @type {const} */ (['popup', 'result', 'kit', 'options', 'welcome']);

/**
 * @param {any} sender chrome.runtime.MessageSender
 * @param {RouteEnv} env
 * @returns {SenderKind}
 */
export function senderKind(sender, env) {
  if (sender === null || typeof sender !== 'object') return 'unknown';
  if (typeof env.extensionId !== 'string' || env.extensionId === '') return 'unknown';
  if (typeof env.extensionOrigin !== 'string' || env.extensionOrigin === '') return 'unknown';
  if (sender.id !== env.extensionId) return 'unknown';
  const url = typeof sender.url === 'string' ? sender.url : undefined;
  if (url !== undefined) {
    for (const kind of PAGE_KINDS) {
      if (url.startsWith(`${env.extensionOrigin}/src/${kind}/`)) return kind;
    }
    // Any other extension URL (the service worker, a stray file) is not a sender.
    if (url.startsWith(`${env.extensionOrigin}/`) || url.startsWith('chrome-extension:')) {
      return 'unknown';
    }
  }
  if (sender.tab && typeof sender.tab === 'object' && sender.frameId === 0) return 'page';
  return 'unknown';
}

/**
 * @param {unknown} msg
 * @param {any} sender
 * @param {RouteEnv} env
 * @returns {null | 'ok' | Failure}
 *   null: not ours (wrong id, unknown sender) → ignore without reply.
 *   fail(E_BAD_MESSAGE): not an object, v !== 1, target !== 'sw', unknown type, a field missing,
 *   a field failing its validator, or any extra field.
 *   fail(E_FORBIDDEN_SENDER): sender kind not in SCHEMA[type].from.
 *   Order: sender kind, then the envelope (shape, version, target, type), then the sender against
 *   the type, then the fields.
 */
export function routeCheck(msg, sender, env) {
  const kind = senderKind(sender, env);
  if (kind === 'unknown') return null;
  if (msg === null || typeof msg !== 'object' || Array.isArray(msg)) return fail(ERR.BAD_MESSAGE);
  /** @type {Record<string, unknown>} */
  const m = /** @type {any} */ (msg);
  if (m.v !== PROTOCOL_VERSION || m.target !== TARGET_SW) return fail(ERR.BAD_MESSAGE);
  const type = m.type;
  if (typeof type !== 'string' || !Object.hasOwn(SCHEMA_BY_TYPE, type)) return fail(ERR.BAD_MESSAGE);
  const spec = SCHEMA_BY_TYPE[type];
  if (!spec) return fail(ERR.BAD_MESSAGE);
  if (!spec.from.includes(kind)) return fail(ERR.FORBIDDEN_SENDER);
  const names = Object.keys(spec.fields);
  for (const key of Object.keys(m)) {
    if (key === 'v' || key === 'target' || key === 'type') continue;
    if (!names.includes(key)) return fail(ERR.BAD_MESSAGE);
  }
  for (const name of names) {
    const validate = spec.fields[name];
    if (!Object.hasOwn(m, name) || !validate || !validate(m[name])) return fail(ERR.BAD_MESSAGE);
  }
  return 'ok';
}
