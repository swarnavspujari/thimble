// @ts-check
// A small in-memory stand-in for the parts of `chrome.*` the service worker uses.

/**
 * @typedef {Object} Fake
 * @property {any} chrome
 * @property {Record<string, any>} session  storage.session contents
 * @property {Record<string, any>} local    storage.local contents
 * @property {any[]} calls                  every call as { api, args }
 * @property {{ sessionSetFails: number, fileAccess: boolean, tabs: Record<number, any>,
 *   windows: Record<number, any>, commands: any[], title: Record<number, string>,
 *   badge: Record<number, string>, executeScript: (inj: any) => any }} state
 */

const ID = 'abcdefghijklmnopabcdefghijklmnop';

/**
 * Installs a fake `chrome` on globalThis and returns it.
 * @returns {Fake}
 */
export function installFakeChrome() {
  /** @type {any[]} */
  const calls = [];
  /** @type {Record<string, any>} */
  const session = {};
  /** @type {Record<string, any>} */
  const local = {};
  const state = {
    sessionSetFails: 0,
    fileAccess: false,
    /** @type {Record<number, any>} */
    tabs: { 1: { id: 1, windowId: 10, index: 2, url: 'https://example.com/a', title: 'Example' } },
    /** @type {Record<number, any>} */
    windows: { 10: { id: 10, left: 100, top: 50, width: 1200, height: 800 } },
    commands: [
      { name: 'copy-page', shortcut: 'Alt+Shift+C' },
      { name: 'copy-part', shortcut: 'Alt+Shift+X' },
    ],
    /** @type {Record<number, string>} */
    title: {},
    /** @type {Record<number, string>} */
    badge: {},
    /** @type {(inj: any) => any} */
    executeScript: () => [],
  };
  /** @param {Record<string, any>} area */
  const storageArea = (area, failing = false) => ({
    /** @param {string | string[]} keys */
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      /** @type {Record<string, any>} */
      const out = {};
      for (const k of list) if (Object.hasOwn(area, k)) out[k] = structuredClone(area[k]);
      return out;
    },
    /** @param {Record<string, any>} items */
    async set(items) {
      if (failing && state.sessionSetFails > 0) {
        state.sessionSetFails -= 1;
        throw new Error('QUOTA_BYTES quota exceeded');
      }
      for (const [k, v] of Object.entries(items)) area[k] = structuredClone(v);
    },
    /** @param {string | string[]} keys */
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) delete area[k];
    },
  });
  const record = (/** @type {string} */ api, /** @type {(...a: any[]) => any} */ impl) =>
    async (/** @type {any[]} */ ...args) => {
      calls.push({ api, args });
      return impl(...args);
    };
  const chrome = {
    runtime: {
      id: ID,
      getURL: (/** @type {string} */ p) => `chrome-extension://${ID}/${p}`,
      getManifest: () => ({ action: { default_title: 'Thimble: copy this page' } }),
    },
    storage: { session: storageArea(session, true), local: storageArea(local) },
    extension: { isAllowedFileSchemeAccess: async () => state.fileAccess },
    tabs: {
      get: record('tabs.get', (/** @type {number} */ id) => {
        if (!state.tabs[id]) throw new Error(`No tab with id: ${id}.`);
        return structuredClone(state.tabs[id]);
      }),
      create: record('tabs.create', (/** @type {any} */ p) => ({ id: 99, ...p })),
    },
    windows: {
      get: record('windows.get', (/** @type {number} */ id) => {
        if (!state.windows[id]) throw new Error('No window');
        return structuredClone(state.windows[id]);
      }),
      create: record('windows.create', (/** @type {any} */ p) => ({ id: 77, ...p })),
    },
    commands: { getAll: async () => structuredClone(state.commands) },
    scripting: {
      executeScript: record('scripting.executeScript', (/** @type {any} */ inj) => state.executeScript(inj)),
    },
    action: {
      setBadgeText: record('action.setBadgeText', (/** @type {any} */ { tabId, text }) => {
        state.badge[tabId] = text;
      }),
      setBadgeBackgroundColor: record('action.setBadgeBackgroundColor', () => undefined),
      setTitle: record('action.setTitle', (/** @type {any} */ { tabId, title }) => {
        state.title[tabId] = title;
      }),
      getTitle: record('action.getTitle', (/** @type {any} */ { tabId }) => state.title[tabId] ?? ''),
    },
    debugger: { detach: record('debugger.detach', () => undefined) },
  };
  Object.assign(globalThis, { chrome });
  return { chrome, session, local, calls, state };
}

/** Runs a function whose `console.warn` output is swallowed. @template T @param {() => Promise<T>} fn */
export async function quiet(fn) {
  const warn = console.warn;
  console.warn = () => undefined;
  try {
    return await fn();
  } finally {
    console.warn = warn;
  }
}

/**
 * A top-frame snapshot good enough for the fake converter.
 * @param {Record<string, any>} [extra]
 * @returns {any}
 */
export function frame(extra = {}) {
  return {
    key: '',
    url: 'https://example.com/a',
    top: true,
    meta: { title: 'Example page', url: 'https://example.com/a', meta: {}, jsonLd: [], microdata: [] },
    root: { tag: 'body', ref: 0, kids: [{ tag: '#text', ref: 1, text: 'hello world' }] },
    stats: { nodes: 2, textChars: 11, hiddenSkipped: 0, shadowRoots: 0, framesUnreadable: 0, canvasArea: 0, viewportArea: 1, pdf: false, truncated: false, ms: 1 },
    gather: null,
    viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0, dpr: 1 },
    ...extra,
  };
}

/**
 * A fake convertPage: the text is the concatenated '#text' of every input root (or part).
 * @param {{ words?: number, warnings?: string[], gather?: any }} [fixed]
 * @returns {(input: any, opts: any) => any}
 */
export function fakeConvert(fixed = {}) {
  /** @param {any} n @returns {string} */
  const textOf = (n) => (n?.text ?? '') + (n?.kids ?? []).map(textOf).join(' ');
  return (input, opts) => {
    const first = input?.[0];
    const text = first?.root ? textOf(first.root).trim() : (first?.parts ?? []).map(textOf).join('\n').trim();
    const words = fixed.words ?? (text === '' ? 0 : text.split(/\s+/).length);
    return {
      doc: { meta: {}, blocks: [], notes: [] },
      render: { text, words, tokens: Math.ceil(text.length / 4), secretsHidden: 0, warnings: [] },
      warnings: fixed.warnings ?? [],
      gather: fixed.gather ?? null,
      counts: { tables: 0, rows: 0, images: 0, links: 0, framesUnreadable: first?.stats?.framesUnreadable ?? 0 },
      opts,
    };
  };
}

export const EXT_ID = ID;
export const EXT_ORIGIN = `chrome-extension://${ID}`;
