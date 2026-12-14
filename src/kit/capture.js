// @ts-check
// The kit capture (contracts 7.2 full kit, 7.3 basic kit): reads the page, records what it loads
// through page access, and returns one KitCapture for src/lib/kit/assemble.js.

import { LIMITS, PATHS } from '../shared/constants.js';
import { ERR, ThimbleError } from '../shared/errors.js';
import { KIT_PORT } from '../shared/protocol.js';
import { hideSecretsInText } from '../shared/secrets.js';
import { classifyUrl } from '../shared/urls.js';
import { bodyCandidates, createBodyBudget } from '../lib/kit/har.js';
import { createRecorder } from '../lib/kit/recorder.js';
import { cookieName } from '../lib/kit/storage-keys.js';
import { convertPage } from '../lib/convert.js';
import { injectPageScripts } from '../sw/page-access.js';
import { createCdpSession } from './cdp.js';

/** The kit port posts this often so the worker is not stopped mid-capture (it idles out at 30 s). */
const HEARTBEAT_MS = 20_000;

/**
 * @typedef {import('../lib/kit/assemble.js').KitCapture} KitCapture
 * @typedef {import('../lib/kit/assemble.js').KitProbe} KitProbe
 * @typedef {import('../shared/settings.js').KitChoices} KitChoices
 * @typedef {'connect'|'read'|'screenshot'|'record'|'collect'|'hide'|'pack'|'save'} StepId
 * @typedef {{ parts: number, htmlBytes: number, requests: number, images: number, videos: number,
 *   audio: number, fonts: number, downloads: number, storageNames: number, words?: number }} KitCounts
 */

/** @param {number} ms @returns {Promise<void>} */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {unknown} e @returns {string} */
const messageOf = (e) => (e instanceof Error ? e.message : String(e ?? ''));

/**
 * Maps an injection error (contracts 9).
 * @param {unknown} e
 * @param {string} url
 * @returns {ThimbleError}
 */
function injectError(e, url) {
  if (e instanceof ThimbleError) return e;
  const m = messageOf(e);
  if (/no tab with/i.test(m)) return new ThimbleError(ERR.TAB_CLOSED);
  if (/frame with id 0 was removed|document.*(changed|removed)/i.test(m)) return new ThimbleError(ERR.PAGE_CHANGED);
  if (/cannot access|chrome-extension:\/\/|extensions gallery/i.test(m)) {
    return new ThimbleError(classifyUrl(url, false) ?? ERR.INJECT_FAILED);
  }
  return new ThimbleError(ERR.INJECT_FAILED);
}

/**
 * @template T
 * @param {Promise<T>} promise
 * @param {number} ms
 * @param {string} code
 * @returns {Promise<T>}
 */
function withTimeout(promise, ms, code) {
  /** @type {ReturnType<typeof setTimeout>|undefined} */
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ThimbleError(code)), ms);
  });
  return /** @type {Promise<T>} */ (Promise.race([promise, timeout]).finally(() => clearTimeout(timer)));
}

/**
 * Injects the page scripts and the kit probe into the top frame (contracts 2.6, 7.1).
 * @param {number} tabId
 * @param {string} url
 */
export async function injectKitProbe(tabId, url) {
  try {
    await injectPageScripts(tabId, { extra: [PATHS.kitProbe] });
  } catch (e) {
    throw injectError(e, url);
  }
}

/**
 * Counts for the checklist; the word count comes from the text engine on a fresh snapshot.
 * @param {number} tabId
 * @param {string} url
 * @returns {Promise<KitCounts>}
 */
export async function probeCounts(tabId, url) {
  await injectKitProbe(tabId, url);
  try {
    const [res] = await withTimeout(chrome.scripting.executeScript({
      target: { tabId, frameIds: [0] },
      func: async () => {
        const T = /** @type {any} */ (globalThis).__thimble;
        const counts = await T.kitProbe.count();
        let snapshot = null;
        try {
          snapshot = T.snapshot.take({ mode: 'page' });
        } catch {
          snapshot = null;
        }
        return { counts, snapshot };
      },
    }), LIMITS.snapshotTimeoutMs, ERR.PAGE_TIMEOUT);
    if (!res || res.result == null) throw new ThimbleError(ERR.INJECT_FAILED);
    const { counts, snapshot } = /** @type {{ counts: KitCounts, snapshot: any }} */ (res.result);
    const words = snapshot
      ? convertPage([{ ...snapshot, key: '0' }], { mode: 'page', clippedAt: '', render: CLEAN_RENDER(true) }).render.words
      : 0;
    return { ...counts, words };
  } catch (e) {
    throw injectError(e, url);
  }
}

/**
 * @param {number} tabId
 * @param {string} url
 * @param {boolean} redact
 * @returns {Promise<KitProbe>}
 */
async function runProbe(tabId, url, redact) {
  await injectKitProbe(tabId, url);
  try {
    const [res] = await withTimeout(chrome.scripting.executeScript({
      target: { tabId },
      func: (/** @type {{ redact: boolean }} */ cfg) => /** @type {any} */ (globalThis).__thimble.kitProbe.run(cfg),
      args: [{ redact }],
    }), LIMITS.snapshotTimeoutMs * 3, ERR.PAGE_TIMEOUT);
    if (!res || res.result == null) throw new ThimbleError(ERR.INJECT_FAILED);
    return /** @type {KitProbe} */ (res.result);
  } catch (e) {
    throw injectError(e, url);
  }
}

/** @param {boolean} hideSecrets @returns {import('../shared/types.js').RenderOptions} */
const CLEAN_RENDER = (hideSecrets) => ({ links: true, images: true, frontMatter: false, hideSecrets });

/** Front matter keys INDEX.md already shows in its own lines. */
const SHOWN_FACTS = new Set(['title', 'url', 'clipped', 'part', 'warning']);

/**
 * Front matter of the clean text as INDEX.md fact lines (one level of mappings flattened).
 * @param {Record<string, unknown>} meta
 * @returns {[string, string][]}
 */
function factsOf(meta) {
  /** @type {[string, string][]} */
  const out = [];
  for (const [key, value] of Object.entries(meta ?? {})) {
    if (SHOWN_FACTS.has(key)) continue;
    if (typeof value === 'string' && value !== '') out.push([key, value]);
    else if (typeof value === 'number') out.push([key, String(value)]);
    else if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value)) {
        if (typeof v === 'string' && v !== '') out.push([`${key} ${k}`, v]);
        else if (typeof v === 'number') out.push([`${key} ${k}`, String(v)]);
      }
    }
  }
  return out;
}

/**
 * The clean text of the page for INDEX.md: the text engine on the probe's snapshot (no front
 * matter; its facts go to the "Page facts" lines). Without a snapshot the page's visible text
 * stands in.
 * @param {KitProbe} probe
 * @param {boolean} hideSecrets
 * @param {string} [clippedAt]
 * @returns {{ text: string, hidden: number, facts: [string, string][] }}
 */
export function cleanTextOf(probe, hideSecrets, clippedAt = '') {
  const snapshot = /** @type {any} */ (probe).snapshot;
  if (snapshot && typeof snapshot === 'object') {
    const result = convertPage([{ ...snapshot, key: '0' }], {
      mode: 'page',
      clippedAt,
      render: CLEAN_RENDER(hideSecrets),
    });
    if (result.render.words > 0) {
      return {
        text: result.render.text.trim(),
        hidden: result.render.secretsHidden,
        facts: factsOf(/** @type {Record<string, unknown>} */ (result.doc.meta)),
      };
    }
  }
  const raw = typeof probe.text === 'string' ? probe.text : '';
  const text = raw.replace(/\n{3,}/g, '\n\n').trim();
  if (!hideSecrets) return { text, hidden: 0, facts: [] };
  const r = hideSecretsInText(text);
  return { text: r.text, hidden: r.count, facts: [] };
}

/** @param {Uint8Array} png @returns {{ width: number, height: number }} from the IHDR chunk */
export function pngSize(png) {
  if (png.length < 24) return { width: 0, height: 0 };
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  return { width: v.getUint32(16), height: v.getUint32(20) };
}

/** @param {string} b64 @returns {Uint8Array} */
function fromBase64(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** @param {string} dataUrl @returns {Uint8Array} */
function dataUrlBytes(dataUrl) {
  const comma = dataUrl.indexOf(',');
  return fromBase64(comma === -1 ? '' : dataUrl.slice(comma + 1));
}

/** @param {string} url @returns {string} */
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

/** @param {string} a @param {string} b @returns {boolean} */
function sameOrigin(a, b) {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

/**
 * @typedef {Object} CaptureOptions
 * @property {number} tabId
 * @property {number} windowId
 * @property {string} url             the tab URL the kit page checked
 * @property {string} title
 * @property {boolean} full
 * @property {KitChoices} choices
 * @property {boolean} hideSecrets
 * @property {string} version
 * @property {(step: StepId, meta?: { done: number, total: number }) => void} onStep
 * @property {AbortSignal} signal     Cancel in the kit page
 */

/**
 * Runs the capture. Rejects with a ThimbleError: E_BAR_CLOSED when Chrome's bar is cancelled,
 * E_TAB_CLOSED, E_DEBUGGER_BUSY, E_PAGE_CHANGED, E_INJECT_FAILED, E_PAGE_TIMEOUT; an abort of
 * `signal` rejects with an AbortError. Nothing captured outlives a rejection.
 * @param {CaptureOptions} o
 * @returns {Promise<KitCapture>}
 */
export async function runCapture(o) {
  const at = new Date();
  const notes = /** @type {string[]} */ ([]);
  // Only the page's own origin is recorded: a page that navigates the tab elsewhere mid-capture
  // stops the kit (security review MEDIUM).
  const recorder = createRecorder(originOf(o.url));
  /** @type {ThimbleError|null} */
  let stopped = null;
  /** @type {(() => void)[]} */
  const wakers = [];
  const stop = (/** @type {ThimbleError} */ err) => {
    if (!stopped) stopped = err;
    recorder.clear();
    for (const w of wakers.splice(0)) w();
  };
  const abortErr = () => new DOMException('Cancelled', 'AbortError');
  o.signal.addEventListener('abort', () => {
    recorder.clear();
    for (const w of wakers.splice(0)) w();
  }, { once: true });
  const check = () => {
    if (o.signal.aborted) throw abortErr();
    if (stopped) throw stopped;
  };
  /**
   * Waits for a promise, but stops at once on Cancel or when Chrome's bar is closed.
   * @template T
   * @param {Promise<T>} p
   * @returns {Promise<T>}
   */
  const guard = async (p) => {
    check();
    /** @type {() => void} */
    let wake = () => undefined;
    const interrupted = new Promise((_, reject) => {
      wake = () => reject(o.signal.aborted ? abortErr() : stopped);
      wakers.push(wake);
    });
    try {
      return await /** @type {Promise<T>} */ (Promise.race([p, interrupted]));
    } finally {
      const i = wakers.indexOf(wake);
      if (i !== -1) wakers.splice(i, 1);
      interrupted.catch(() => undefined);
    }
  };
  /** @param {number} ms */
  const pause = (ms) => guard(sleep(ms));

  const cdp = o.full
    ? createCdpSession(o.tabId, {
      onEvent: (method, params) => {
        if (stopped || o.signal.aborted) return;
        recorder.onEvent(method, params);
        if (recorder.leftOrigin) stop(new ThimbleError(ERR.PAGE_LEFT));
      },
      onDetach: (reason) => {
        stop(new ThimbleError(reason === 'target_closed' ? ERR.TAB_CLOSED : ERR.BAR_CLOSED));
      },
    })
    : null;
  /** @type {chrome.runtime.Port|null} */
  let port = null;
  /** @type {ReturnType<typeof setInterval>|undefined} */
  let heartbeat;
  /** @param {string} type */
  const post = (type) => {
    try {
      port?.postMessage({ type, tabId: o.tabId });
    } catch {
      // the worker is not listening: kit-guard is not there yet
    }
  };

  try {
    const tab = await guard(chrome.tabs.get(o.tabId)).catch((e) => {
      throw e instanceof ThimbleError || (e instanceof DOMException) ? e : new ThimbleError(ERR.TAB_CLOSED);
    });
    if (tab.url !== o.url) throw new ThimbleError(ERR.PAGE_CHANGED);

    // 1. Connect.
    if (cdp) {
      o.onStep('connect');
      try {
        port = chrome.runtime.connect({ name: KIT_PORT });
        port.onDisconnect.addListener(() => {
          void chrome.runtime.lastError;
          port = null;
          clearInterval(heartbeat);
        });
        heartbeat = setInterval(() => post('kit/ping'), HEARTBEAT_MS);
      } catch {
        port = null;
      }
      await guard(cdp.attach());
      post('kit/attached');
      await guard(cdp.send('Page.enable'));
      try {
        const tree = await guard(cdp.send('Page.getFrameTree'));
        recorder.setTopFrame(String(tree?.frameTree?.frame?.id ?? ''));
      } catch (e) {
        if (stopped || o.signal.aborted) throw e;
      }
      await guard(cdp.send('Runtime.enable'));
      await guard(cdp.send('Log.enable'));
      await guard(cdp.send('Network.enable', {
        maxTotalBufferSize: LIMITS.kitNetworkTotalBuffer,
        maxResourceBufferSize: LIMITS.kitNetworkResourceBuffer,
        maxPostDataSize: LIMITS.kitMaxBodyBytes,
      }));
    }

    // 2. Read the page as the user sees it (before any reload).
    o.onStep('read');
    const probe = await guard(runProbe(o.tabId, o.url, o.hideSecrets));
    const clean = cleanTextOf(probe, o.hideSecrets, at.toISOString());

    // Cross-origin frames: their accessibility tree (full kit).
    /** @type {{ url: string, title: string, nodes: unknown[] }[]} */
    const axFrames = [];
    if (cdp && o.choices.outline && probe.frames.some((f) => f.crossOrigin)) {
      try {
        const tree = await guard(cdp.send('Page.getFrameTree'));
        /** @type {any[]} */
        const queue = [...(tree?.frameTree?.childFrames ?? [])];
        while (queue.length > 0 && axFrames.length < 20) {
          const node = queue.shift();
          const frame = node?.frame;
          if (frame && typeof frame.url === 'string' && !sameOrigin(frame.url, o.url)) {
            try {
              const ax = await guard(cdp.send('Accessibility.getFullAXTree', { frameId: frame.id }));
              const match = probe.frames.find((f) => f.crossOrigin && f.url === frame.url);
              if (Array.isArray(ax?.nodes) && ax.nodes.length > 0) {
                axFrames.push({ url: frame.url, title: match?.title ?? '', nodes: ax.nodes });
              }
            } catch (e) {
              if (stopped || o.signal.aborted) throw e;
              // a frame in another process: listed under "Not included"
            }
          }
          queue.push(...(node?.childFrames ?? []));
        }
      } catch (e) {
        if (stopped || o.signal.aborted) throw e;
      }
    }

    // 3. Screenshot.
    /** @type {KitCapture['screenshot']} */
    let screenshot = null;
    if (o.choices.screenshot) {
      o.onStep('screenshot');
      if (cdp) {
        screenshot = await fullScreenshot(cdp, guard, notes);
      } else {
        const current = await guard(chrome.tabs.get(o.tabId));
        if (current.active) {
          try {
            const dataUrl = await guard(chrome.tabs.captureVisibleTab(o.windowId, { format: 'png' }));
            const bytes = dataUrlBytes(dataUrl);
            screenshot = { bytes, ...pngSize(bytes), whole: false, cut: false };
          } catch (e) {
            if (stopped || o.signal.aborted) throw e;
            notes.push('Screenshot: Chrome did not allow it.');
          }
        } else {
          notes.push('Screenshot: the tab was not on screen.');
        }
      }
    }

    // Cover password and secret-named fields (their boxes come from the probe).
    if (screenshot && o.hideSecrets) {
      try {
        screenshot = await guard(coverFields(screenshot, probe));
      } catch (e) {
        if (stopped || o.signal.aborted) throw e;
        screenshot = null;
        notes.push('Screenshot: left out, because Thimble could not cover the password fields in it.');
      }
    }

    // 4. Record what the page loads.
    const reload = Boolean(cdp && o.choices.reload);
    if (cdp) {
      o.onStep('record');
      if (reload) {
        const before = recorder.loadFired;
        await guard(cdp.send('Page.reload', { ignoreCache: false }));
        const started = Date.now();
        let quietSince = 0;
        while (Date.now() - started < LIMITS.kitReloadMaxMs) {
          await pause(100);
          const loaded = recorder.loadFired > before;
          const idle = recorder.inFlight() === 0 && Date.now() - recorder.lastNetworkAt >= 100;
          if (loaded && idle) {
            if (quietSince === 0) quietSince = Date.now();
            if (Date.now() - quietSince >= LIMITS.kitReloadQuietMs) break;
          } else {
            quietSince = 0;
          }
        }
      } else {
        await pause(LIMITS.kitSettleMs);
      }
    }

    // 5. Bodies, then cookie names.
    /** @type {KitCapture['cookies']} */
    let cookies = null;
    if (cdp) {
      const candidates = o.choices.requests ? bodyCandidates(recorder.requests) : [];
      const budget = createBodyBudget();
      // Request bodies first: they count against the same budget.
      for (const r of recorder.requests) {
        if (r.postData === null) continue;
        const state = o.choices.requests ? budget.takeRequest(r.postData).state : 'cap';
        if (state !== 'included') {
          r.postData = null;
          r.postDataState = state;
        }
      }
      o.onStep('collect', { done: 0, total: candidates.length });
      let done = 0;
      for (const r of candidates) {
        if (budget.full()) {
          r.body = { text: null, state: 'cap' };
        } else {
          try {
            const res = await guard(cdp.send('Network.getResponseBody', { requestId: r.id }));
            r.body = budget.take(String(res?.body ?? ''), res?.base64Encoded === true, r.response?.mimeType ?? '');
          } catch (e) {
            if (stopped || o.signal.aborted) throw e;
            r.body = { text: null, state: 'unavailable' };
          }
        }
        done++;
        if (done % 5 === 0 || done === candidates.length) o.onStep('collect', { done, total: candidates.length });
      }
      if (o.choices.storageKeys) {
        // The top document only: frame addresses are chosen by the page (security review LOW 1).
        const urls = [o.url];
        try {
          const res = await guard(cdp.send('Network.getCookies', { urls }));
          // Values are dropped here, on receipt.
          cookies = /** @type {import('../lib/kit/storage-keys.js').CookieName[]} */ (Array.isArray(res?.cookies) ? res.cookies : []).map(cookieName).filter((/** @type {import('../lib/kit/storage-keys.js').CookieName|null} */ c) => c !== null);
        } catch (e) {
          if (stopped || o.signal.aborted) throw e;
          cookies = [];
        }
      }
    }
    check();
    // The tab must still show the page's origin before anything is put together.
    const after = await guard(chrome.tabs.get(o.tabId)).catch((e) => {
      throw e instanceof ThimbleError || (e instanceof DOMException) ? e : new ThimbleError(ERR.TAB_CLOSED);
    });
    if (originOf(after.url ?? '') !== originOf(o.url)) throw new ThimbleError(ERR.PAGE_LEFT);

    return {
      full: Boolean(cdp),
      choices: o.choices,
      hideSecrets: o.hideSecrets,
      reloaded: reload,
      at,
      version: o.version,
      tab: { url: o.url, title: o.title },
      probe,
      cleanText: clean.text,
      cleanTextHidden: clean.hidden,
      facts: clean.facts,
      requests: [...recorder.requests],
      errors: [...recorder.errors],
      cookies,
      axFrames,
      screenshot,
      notes,
    };
  } catch (e) {
    recorder.clear();
    // A command that failed because Chrome's bar was closed reports the bar, not the command.
    if (!(e instanceof DOMException) && stopped) throw stopped;
    throw e;
  } finally {
    if (cdp) {
      await cdp.detach();
      post('kit/detached');
    }
    clearInterval(heartbeat);
    try {
      port?.disconnect();
    } catch {
      // gone
    }
  }
}

/**
 * Blacks out the boxes of secret fields in a screenshot (security review INFO c). A whole-page
 * picture starts at the top left of the page; a picture of the part on screen at the scroll
 * position.
 * @param {NonNullable<KitCapture['screenshot']>} shot
 * @param {KitProbe} probe
 * @returns {Promise<NonNullable<KitCapture['screenshot']>>}
 */
export async function coverFields(shot, probe) {
  const boxes = Array.isArray(probe.secretBoxes) ? probe.secretBoxes : [];
  if (boxes.length === 0) return shot;
  const vp = probe.env.viewport;
  const bitmap = await createImageBitmap(new Blob([/** @type {BlobPart} */ (shot.bytes)], { type: 'image/png' }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('no canvas');
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  const cssWidth = shot.whole ? (shot.cssWidth ?? vp.width) : vp.width;
  const scale = canvas.width / Math.max(1, cssWidth);
  const offX = shot.whole ? 0 : vp.scrollX;
  const offY = shot.whole ? 0 : vp.scrollY;
  ctx.fillStyle = '#000';
  for (const [x, y, w, h] of boxes) {
    ctx.fillRect(Math.floor((x - offX) * scale), Math.floor((y - offY) * scale), Math.ceil(w * scale), Math.ceil(h * scale));
  }
  const blob = await canvas.convertToBlob({ type: 'image/png' });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return { ...shot, bytes, ...pngSize(bytes) };
}

/**
 * Full-page screenshot through page access; retries the visible part once; skips with a note.
 * @param {import('./cdp.js').CdpSession} cdp
 * @param {<T>(p: Promise<T>) => Promise<T>} guard
 * @param {string[]} notes
 * @returns {Promise<KitCapture['screenshot']>}
 */
async function fullScreenshot(cdp, guard, notes) {
  try {
    const metrics = await guard(cdp.send('Page.getLayoutMetrics'));
    const size = metrics?.cssContentSize ?? metrics?.contentSize ?? { width: 0, height: 0 };
    const width = Math.max(1, Math.ceil(Number(size.width) || 0));
    const fullHeight = Math.max(1, Math.ceil(Number(size.height) || 0));
    const height = Math.min(fullHeight, LIMITS.kitScreenshotMaxHeight);
    const shot = await guard(withTimeout(cdp.send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width, height, scale: 1 },
    }), LIMITS.kitScreenshotTimeoutMs, ERR.PAGE_TIMEOUT));
    const bytes = fromBase64(String(shot?.data ?? ''));
    return { bytes, ...pngSize(bytes), whole: true, cut: fullHeight > height, cssWidth: width };
  } catch (e) {
    if (!(e instanceof ThimbleError) || e.code !== ERR.PAGE_TIMEOUT) {
      if (e instanceof ThimbleError && (e.code === ERR.BAR_CLOSED || e.code === ERR.TAB_CLOSED)) throw e;
      if (e instanceof DOMException) throw e;
    }
  }
  try {
    const shot = await guard(withTimeout(cdp.send('Page.captureScreenshot', { format: 'png' }), LIMITS.kitScreenshotTimeoutMs, ERR.PAGE_TIMEOUT));
    const bytes = fromBase64(String(shot?.data ?? ''));
    notes.push('Screenshot: the whole page took too long, so it shows the part on screen.');
    return { bytes, ...pngSize(bytes), whole: false, cut: false };
  } catch (e) {
    if (e instanceof ThimbleError && (e.code === ERR.BAR_CLOSED || e.code === ERR.TAB_CLOSED)) throw e;
    if (e instanceof DOMException) throw e;
    notes.push('Screenshot: Chrome could not take it in time.');
    return null;
  }
}
