// @ts-check
// The copy flows: page, part (picker) and gather (contracts sections 2.1 to 2.3). The worker keeps
// no state in memory: tickets, the busy lock and the last copy all live in storage.session.

import { COMMANDS, LIMITS } from '../shared/constants.js';
import { ERR, ThimbleError, WARN, toErrorInfo } from '../shared/errors.js';
import { ok } from '../shared/protocol.js';
import { renderOptionsFrom } from '../shared/settings.js';
import { classifyUrl } from '../shared/urls.js';
import { showBadgeError } from './badge.js';
import * as busy from './busy.js';
import { writeText } from './clipboard.js';
import { callPage, injectPageScripts, snapshotTab } from './page-access.js';
import { getLast, getSettings, putTicket, takeTicket } from './store.js';

/** @typedef {import('../shared/types.js').CopySummary} CopySummary */
/** @typedef {import('../shared/types.js').ConvertResult} ConvertResult */
/** @typedef {import('../shared/types.js').ConvertOptions} ConvertOptions */
/** @typedef {import('../shared/types.js').FrameSnapshot} FrameSnapshot */
/** @typedef {import('../shared/types.js').PartSnapshot} PartSnapshot */
/** @typedef {import('../shared/types.js').LastCopy} LastCopy */
/** @typedef {import('../shared/types.js').ToastModel} ToastModel */
/** @typedef {import('../shared/settings.js').Settings} Settings */

/**
 * @typedef {Object} CopyDeps
 * @property {(input: any, opts: ConvertOptions) => ConvertResult} convertPage B2's entry point.
 * @property {() => number} [now]
 * @property {() => string} [uuid]
 */

/** Codes where the page cannot show anything, so the toolbar button shows the error instead. */
/** @type {Set<string>} */
const NO_TOAST = new Set([
  ERR.NO_PAGE, ERR.RESTRICTED_PAGE, ERR.WEB_STORE, ERR.FILE_ACCESS, ERR.INJECT_FAILED,
  ERR.TAB_CLOSED,
]);

/** Longest page title kept in a summary. */
const MAX_TITLE_CHARS = 500;

/** @param {unknown} v @returns {v is Record<string, any>} */
function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/**
 * @param {ConvertResult} result
 * @param {unknown} top The top frame snapshot, when there is one.
 * @returns {ThimbleError}
 */
function emptyError(result, top) {
  if (result.warnings.includes(WARN.CANVAS)) return new ThimbleError(ERR.CANVAS_ONLY);
  if (isObj(top) && isObj(top['stats']) && top['stats']['pdf'] === true) {
    return new ThimbleError(ERR.PDF);
  }
  return new ThimbleError(ERR.EMPTY);
}

/** @param {unknown} s @returns {string} */
function titleOf(s) {
  return typeof s === 'string' ? s.slice(0, MAX_TITLE_CHARS) : '';
}

/**
 * Size of the stored copy in bytes (UTF-8 of the JSON).
 * @param {unknown} value
 * @returns {number}
 */
function storedBytes(value) {
  return new Blob([JSON.stringify(value)]).size;
}

/**
 * @param {CopyDeps} deps
 */
export function createCopy(deps) {
  const now = deps.now ?? Date.now;
  const uuid = deps.uuid ?? (() => crypto.randomUUID());

  /**
   * Checks that the tab exists and that Thimble may read its URL.
   * @param {number} tabId
   * @returns {Promise<chrome.tabs.Tab>}
   */
  async function checkTab(tabId) {
    /** @type {chrome.tabs.Tab} */
    let tab;
    try {
      tab = await chrome.tabs.get(tabId);
    } catch {
      throw new ThimbleError(ERR.TAB_CLOSED);
    }
    const code = classifyUrl(tab.url, await chrome.extension.isAllowedFileSchemeAccess());
    if (code) throw new ThimbleError(code);
    return tab;
  }

  /** @returns {Promise<{ page: string, part: string }>} The shortcut labels, '' when unset. */
  async function shortcutLabels() {
    const keys = { page: '', part: '' };
    try {
      for (const c of await chrome.commands.getAll()) {
        if (c.name === COMMANDS.copyPage) keys.page = c.shortcut ?? '';
        else if (c.name === COMMANDS.copyPart) keys.part = c.shortcut ?? '';
      }
    } catch {
      // No labels is fine.
    }
    return keys;
  }

  /**
   * Shows the toast in the top frame of a tab.
   * @param {number} tabId
   * @param {Omit<ToastModel, 'keys'>} model
   * @returns {Promise<void>}
   */
  async function showToast(tabId, model) {
    const full = { ...model, keys: await shortcutLabels() };
    await injectPageScripts(tabId);
    await callPage(
      tabId,
      (/** @type {any} */ m) => {
        /** @type {any} */ (globalThis).__thimble.toast.show(m);
      },
      [full],
    );
  }

  /**
   * Writes the clipboard, stores `last` and builds the summary.
   * @param {Object} p
   * @param {'page'|'part'|'gather'} p.kind
   * @param {{ id: number, url: string, title: string }} p.tab
   * @param {ConvertResult} p.result
   * @param {Settings} p.settings
   * @param {number} p.parts
   * @param {number} p.rows
   * @param {boolean} p.gatherable
   * @returns {Promise<CopySummary>}
   */
  async function finish({ kind, tab, result, settings, parts, rows, gatherable }) {
    const text = result.render.text;
    const copied = await writeText(text);
    const warnings = [...new Set(result.warnings)].filter(
      (w) => !(kind === 'gather' && w === WARN.ROWS_OFFSCREEN),
    );
    /** @type {CopySummary} */
    const summary = {
      id: uuid(),
      kind,
      parts,
      words: result.render.words,
      tokens: result.render.tokens,
      rows,
      secretsHidden: result.render.secretsHidden,
      framesUnreadable: result.counts?.framesUnreadable ?? 0,
      warnings,
      copied,
      gatherable,
      title: tab.title,
      at: new Date(now()).toISOString(),
    };
    /** @type {LastCopy} */
    const last = {
      id: summary.id,
      tabId: tab.id,
      url: tab.url,
      title: tab.title,
      summary,
      text,
      doc: result.doc,
      options: renderOptionsFrom(settings),
    };
    await storeLast(last);
    return summary;
  }

  /**
   * Stores `last` (contracts section 6): too large or a write error → keep the summary only, with
   * W_NOT_STORED. When that fails too, the reply carries the warning and the clipboard has the text.
   * @param {LastCopy} last
   * @returns {Promise<void>}
   */
  async function storeLast(last) {
    const tooBig = storedBytes({ doc: last.doc, text: last.text }) > LIMITS.maxStoredBytes;
    if (!tooBig) {
      try {
        await chrome.storage.session.set({ last });
        return;
      } catch {
        // Quota: keep the summary only.
      }
    }
    if (!last.summary.warnings.includes(WARN.NOT_STORED)) last.summary.warnings.push(WARN.NOT_STORED);
    try {
      await chrome.storage.session.set({ last: { ...last, doc: null, text: '' } });
    } catch {
      console.warn('[thimble]', ERR.STORAGE);
    }
  }

  /**
   * Copy page (contracts section 2.1).
   * @param {number} tabId
   * @returns {Promise<CopySummary>}
   */
  async function copyPage(tabId) {
    const tab = await checkTab(tabId);
    if (!(await busy.acquire(tabId, now()))) throw new ThimbleError(ERR.BUSY);
    try {
      const frames = await snapshotTab(tabId, { mode: 'page' });
      const settings = await getSettings();
      const result = deps.convertPage(frames, {
        mode: 'page',
        clippedAt: new Date(now()).toISOString(),
        render: renderOptionsFrom(settings),
      });
      if (result.render.words === 0) throw emptyError(result, frames[0]);
      const summary = await finish({
        kind: 'page',
        tab: {
          id: tabId,
          url: tab.url ?? '',
          title: titleOf(frames[0]?.meta?.title) || titleOf(tab.title),
        },
        result,
        settings,
        parts: 1,
        rows: 0,
        gatherable: result.gather !== null && result.gather !== undefined,
      });
      if (settings.showToast || !summary.copied) {
        try {
          await showToast(tabId, { state: 'copied', summary, sticky: settings.toastStays });
        } catch {
          // The copy already worked.
        }
      }
      return summary;
    } finally {
      await busy.release(tabId);
    }
  }

  /**
   * What a command does with an error: a toast in the page when the page can show one, else the
   * "!" on the button. A second press during a copy (E_BUSY) is ignored.
   * @param {number} tabId
   * @param {unknown} e
   * @returns {Promise<void>}
   */
  async function reportCommandError(tabId, e) {
    const { code } = toErrorInfo(e);
    console.warn('[thimble]', code);
    if (code === ERR.BUSY) return;
    if (!NO_TOAST.has(code)) {
      try {
        const settings = await getSettings();
        await showToast(tabId, { state: 'error', errorCode: code, sticky: settings.toastStays });
        return;
      } catch {
        // Fall through to the badge.
      }
    }
    await showBadgeError(tabId, code);
  }

  /**
   * Starts the picker in the top frame (contracts section 2.2).
   * @param {number} tabId
   * @returns {Promise<void>}
   */
  async function startPicker(tabId) {
    await checkTab(tabId);
    await injectPageScripts(tabId);
    const pickId = uuid();
    await putTicket('pick', 'pickId', tabId, pickId, now());
    const settings = await getSettings();
    const cfg = {
      pickId,
      keys: await shortcutLabels(),
      sticky: settings.toastStays,
      showToast: settings.showToast,
    };
    await callPage(
      tabId,
      (/** @type {any} */ c) => {
        void /** @type {any} */ (globalThis).__thimble.picker.start(c);
      },
      [cfg],
    );
  }

  /**
   * @param {any} msg
   * @param {chrome.runtime.MessageSender} sender
   * @returns {Promise<Record<string, unknown>>} ok + summary: CopySummary
   */
  async function onPicked(msg, sender) {
    const valid = await takeTicket('pick', 'pickId', sender.tab?.id, msg.pickId, now(), LIMITS.pickTtlMs);
    if (!valid) throw new ThimbleError(ERR.FORBIDDEN_SENDER);
    const raw = msg.snapshot;
    const parts = Array.isArray(raw.parts) ? raw.parts.slice(0, LIMITS.maxParts) : [];
    const labels = Array.isArray(raw.labels) ? raw.labels.slice(0, LIMITS.maxParts) : [];
    /** @type {PartSnapshot} */
    const part = {
      meta: raw.meta,
      parts,
      labels,
      stats: raw.stats,
      viewport: raw.viewport,
    };
    const settings = await getSettings();
    const result = deps.convertPage([part], {
      mode: 'part',
      clippedAt: new Date(now()).toISOString(),
      render: renderOptionsFrom(settings),
      partLabels: labels,
    });
    if (result.render.words === 0) throw emptyError(result, undefined);
    const summary = await finish({
      kind: 'part',
      tab: senderTab(sender, raw),
      result,
      settings,
      parts: Math.max(1, parts.length),
      rows: 0,
      gatherable: false,
    });
    return ok({ summary });
  }

  /**
   * @param {chrome.runtime.MessageSender} sender
   * @param {any} raw The snapshot the page sent.
   * @returns {{ id: number, url: string, title: string }}
   */
  function senderTab(sender, raw) {
    return {
      id: sender.tab?.id ?? -1,
      url: sender.tab?.url ?? sender.url ?? '',
      title: titleOf(raw?.meta?.title) || titleOf(sender.tab?.title),
    };
  }

  /**
   * Gather started from an extension page (contracts section 2.3).
   * @param {number} tabId
   * @returns {Promise<void>}
   */
  async function startGather(tabId) {
    await checkTab(tabId);
    await injectPageScripts(tabId);
    const gatherId = uuid();
    await putTicket('gather', 'gatherId', tabId, gatherId, now());
    const settings = await getSettings();
    await callPage(
      tabId,
      (/** @type {any} */ c) => {
        void /** @type {any} */ (globalThis).__thimble.gather.start(c);
      },
      [{ gatherId, sticky: settings.toastStays }],
    );
  }

  /**
   * `page/gather-start`: the toast asks for a gather id.
   * @param {chrome.runtime.MessageSender} sender
   * @returns {Promise<Record<string, unknown>>} ok + gatherId: string
   */
  async function onGatherStart(sender) {
    const tabId = sender.tab?.id;
    if (typeof tabId !== 'number') throw new ThimbleError(ERR.FORBIDDEN_SENDER);
    const gatherId = uuid();
    await putTicket('gather', 'gatherId', tabId, gatherId, now());
    return ok({ gatherId });
  }

  /**
   * @param {any} msg
   * @param {chrome.runtime.MessageSender} sender
   * @returns {Promise<Record<string, unknown>>} ok + summary: CopySummary
   */
  async function onGathered(msg, sender) {
    const valid = await takeTicket(
      'gather', 'gatherId', sender.tab?.id, msg.gatherId, now(), LIMITS.gatherTtlMs,
    );
    if (!valid) throw new ThimbleError(ERR.FORBIDDEN_SENDER);
    /** @type {FrameSnapshot} */
    const snapshot = msg.snapshot;
    snapshot.key = '0';
    const settings = await getSettings();
    const result = deps.convertPage([snapshot], {
      mode: 'page',
      clippedAt: new Date(now()).toISOString(),
      render: renderOptionsFrom(settings),
    });
    if (result.render.words === 0) throw emptyError(result, snapshot);
    const rows = Number.isInteger(snapshot.gather?.rows) ? Number(snapshot.gather?.rows) : 0;
    const summary = await finish({
      kind: 'gather',
      tab: senderTab(sender, snapshot),
      result,
      settings,
      parts: 1,
      rows,
      gatherable: false,
    });
    return ok({ summary });
  }

  /**
   * `page/get-last-text`: only the tab and the copy id of the last copy.
   * @param {any} msg
   * @param {chrome.runtime.MessageSender} sender
   * @returns {Promise<Record<string, unknown>>} ok + text: string
   */
  async function getLastText(msg, sender) {
    const last = await getLast();
    if (!last) throw new ThimbleError(ERR.NOTHING_COPIED);
    if (last.tabId !== sender.tab?.id || last.id !== msg.copyId) {
      throw new ThimbleError(ERR.FORBIDDEN_SENDER);
    }
    if (typeof last.text !== 'string' || last.text === '') throw new ThimbleError(ERR.STORAGE);
    return ok({ text: last.text });
  }

  return {
    copyPage, startPicker, onPicked, startGather, onGatherStart, onGathered, getLastText,
    reportCommandError,
  };
}
