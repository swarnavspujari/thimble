// @ts-check
// Per-tab lock in storage.session (contracts section 6): one copy at a time for each tab.

import { LIMITS } from '../shared/constants.js';

const KEY = 'busy';

/**
 * Storage reads and writes of one worker are async, so two calls could interleave between the get
 * and the set. This queue only orders the calls of the running worker; the lock itself lives in
 * storage.session, so a restarted worker sees it too.
 * @type {Promise<unknown>}
 */
let queue = Promise.resolve();

/**
 * @template T
 * @param {() => Promise<T>} job
 * @returns {Promise<T>}
 */
function enqueue(job) {
  const run = queue.then(job, job);
  queue = run.catch(() => undefined);
  return run;
}

/** @returns {Promise<Record<string, number>>} */
async function readAll() {
  const stored = (await chrome.storage.session.get(KEY))[KEY];
  /** @type {Record<string, number>} */
  const out = {};
  if (stored !== null && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [k, v] of Object.entries(stored)) {
      if (typeof v === 'number') out[k] = v;
    }
  }
  return out;
}

/**
 * Takes the lock of a tab.
 * @param {number} tabId
 * @param {number} [now] Date.now()
 * @returns {Promise<boolean>} false when another copy holds it (younger than LIMITS.busyTtlMs)
 */
export function acquire(tabId, now = Date.now()) {
  return enqueue(async () => {
    const all = await readAll();
    for (const [k, at] of Object.entries(all)) {
      if (now - at >= LIMITS.busyTtlMs) delete all[k];
    }
    const id = String(tabId);
    if (Object.hasOwn(all, id)) {
      await chrome.storage.session.set({ [KEY]: all });
      return false;
    }
    all[id] = now;
    await chrome.storage.session.set({ [KEY]: all });
    return true;
  });
}

/**
 * Frees the lock of a tab. Never throws.
 * @param {number} tabId
 * @returns {Promise<void>}
 */
export function release(tabId) {
  return enqueue(async () => {
    try {
      const all = await readAll();
      delete all[String(tabId)];
      await chrome.storage.session.set({ [KEY]: all });
    } catch {
      // The entry expires by itself.
    }
  });
}
