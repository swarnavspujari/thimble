// @ts-check
// Getting into a tab: injecting the page scripts and taking the page tree (contracts section 2.6).
// Also imported by the kit page.

import { LIMITS, PATHS } from '../shared/constants.js';
import { ERR, ThimbleError } from '../shared/errors.js';
import { classifyUrl } from '../shared/urls.js';

/** @typedef {import('../shared/types.js').FrameSnapshot} FrameSnapshot */
/** @typedef {import('../shared/types.js').SnapshotOptions} SnapshotOptions */

/**
 * Turns whatever executeScript or tabs.get threw into a ThimbleError (contracts section 9). The
 * raw Chrome text is never kept.
 * @param {unknown} e
 * @param {string | null} [urlCode] What classifyUrl says about the tab, when known.
 * @returns {ThimbleError}
 */
export function mapChromeError(e, urlCode = null) {
  if (e instanceof ThimbleError) return e;
  const text = e !== null && typeof e === 'object' && 'message' in e ? String(e.message) : '';
  if (text.includes('No tab with id')) return new ThimbleError(ERR.TAB_CLOSED);
  if (/Frame with ID \d+ was removed|frame was removed/i.test(text)) {
    return new ThimbleError(ERR.PAGE_CHANGED);
  }
  if (
    text.includes('Cannot access') ||
    text.includes('chrome-extension://') ||
    text.includes('The extensions gallery')
  ) {
    return new ThimbleError(urlCode ?? ERR.INJECT_FAILED);
  }
  return new ThimbleError(ERR.INJECT_FAILED);
}

/**
 * @param {number} tabId
 * @returns {Promise<string | null>} The classifyUrl code of the tab, null when readable or unknown.
 */
async function urlCodeOf(tabId) {
  try {
    const tab = await chrome.tabs.get(tabId);
    return classifyUrl(tab.url, await chrome.extension.isAllowedFileSchemeAccess());
  } catch {
    return null;
  }
}

/**
 * Runs `job`, mapping any failure to a ThimbleError.
 * @template T
 * @param {number} tabId
 * @param {() => Promise<T>} job
 * @returns {Promise<T>}
 */
async function guarded(tabId, job) {
  try {
    return await job();
  } catch (e) {
    if (e instanceof ThimbleError) throw e;
    throw mapChromeError(e, await urlCodeOf(tabId));
  }
}

/**
 * Rejects with E_PAGE_TIMEOUT when `promise` takes longer than `ms`.
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @returns {Promise<T>}
 */
function withTimeout(promise, ms) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ThimbleError(ERR.PAGE_TIMEOUT)), ms);
  });
  // The loser of the race must not become an unhandled rejection.
  promise.catch(() => undefined);
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Injects into the top frame, then core and snapshot into the other frames when asked. The
 * scripts guard against running twice.
 * @param {number} tabId
 * @param {{ allFrames?: boolean, extra?: string[] }} opts
 * @returns {Promise<string | undefined>} documentId of the top frame, when Chrome tells it
 */
async function injectAll(tabId, opts) {
  const files = [...PATHS.pageScripts, ...(opts.extra ?? [])];
  const top = await chrome.scripting.executeScript({ target: { tabId, frameIds: [0] }, files });
  if (opts.allFrames) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: [...PATHS.frameScripts],
      });
    } catch {
      // A frame Chrome does not let us in is skipped; the top frame is already done.
    }
  }
  return top[0]?.documentId;
}

/**
 * Injects the page scripts into the top frame (and core + snapshot into every frame when
 * allFrames), idempotently.
 * @param {number} tabId
 * @param {{ allFrames?: boolean, extra?: string[] }} [opts] extra: more files for the top frame
 * @returns {Promise<void>} Rejects with ThimbleError(E_INJECT_FAILED | E_PAGE_TIMEOUT | ...)
 */
export async function injectPageScripts(tabId, opts = {}) {
  await withTimeout(
    guarded(tabId, () => injectAll(tabId, opts)),
    LIMITS.snapshotTimeoutMs,
  );
}

/**
 * @param {unknown} raw A frame's answer: the tree as JSON text (or anything else from a frame
 *   that did not run the snapshot).
 * @returns {unknown} The parsed tree, or null.
 */
function parseTree(raw) {
  if (typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Takes the page tree of every frame Chrome lets Thimble read.
 * Frames that reject or return nothing are skipped. No top-frame result → E_INJECT_FAILED.
 * The whole call is bounded by LIMITS.snapshotTimeoutMs → E_PAGE_TIMEOUT.
 * @param {number} tabId
 * @param {SnapshotOptions} opts
 * @returns {Promise<FrameSnapshot[]>} top frame first
 */
export function snapshotTab(tabId, opts) {
  return withTimeout(guarded(tabId, () => takeSnapshots(tabId, opts)), LIMITS.snapshotTimeoutMs);
}

/**
 * @param {number} tabId
 * @param {SnapshotOptions} opts
 * @returns {Promise<FrameSnapshot[]>}
 */
async function takeSnapshots(tabId, opts) {
  const documentId = await injectAll(tabId, { allFrames: true });
  const results = await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    // The tree travels as one JSON string: Chrome copies a string many times faster than a tree
    // of 150,000 objects (1.4 s → 0.1 s on the huge page).
    func: (/** @type {SnapshotOptions} */ o) => {
      const snapshot = /** @type {any} */ (globalThis).__thimble?.snapshot;
      return snapshot ? JSON.stringify(snapshot.take(o)) : null;
    },
    args: [opts],
  });
  /** @type {FrameSnapshot[]} */
  const frames = [];
  let top = false;
  for (const r of [...results].sort((a, b) => a.frameId - b.frameId)) {
    const value = /** @type {unknown} */ (parseTree(r.result));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue;
    const snapshot = /** @type {FrameSnapshot} */ (value);
    if (r.frameId === 0) {
      if (documentId !== undefined && r.documentId !== undefined && r.documentId !== documentId) {
        throw new ThimbleError(ERR.PAGE_CHANGED);
      }
      top = true;
    }
    snapshot.key = String(r.frameId);
    frames.push(snapshot);
  }
  if (!top) throw new ThimbleError(ERR.INJECT_FAILED);
  return frames;
}

/**
 * Runs `func` in the top frame of a tab (isolated world) and returns its result. The function is
 * serialized, so it can use nothing from its surroundings. Failures become ThimbleError.
 * @template {any[]} A
 * @template R
 * @param {number} tabId
 * @param {(...args: A) => R} func
 * @param {A} args
 * @returns {Promise<Awaited<R> | undefined>}
 */
export function callPage(tabId, func, args) {
  return withTimeout(
    guarded(tabId, async () => {
      const [first] = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [0] },
        func,
        args,
      });
      return /** @type {any} */ (first?.result);
    }),
    LIMITS.snapshotTimeoutMs,
  );
}
