// @ts-check
/**
 * Helpers of the popup, result, options and welcome specs (B4).
 *
 * The service worker (B3) is built in parallel, so these specs do not depend on its replies:
 * `seedStorage` writes the state the pages read (`settings`, `last`), and `stubChrome` replaces a
 * few `chrome.*` calls inside the page (the active tab, replies to messages, shortcuts, the debugger
 * permission) with canned answers before the page script runs.
 */

import { renderMarkdown } from '../src/lib/convert.js';

/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

export const COPY_ID = '11111111-2222-4333-8444-555555555555';
export const NEWER_ID = '99999999-2222-4333-8444-555555555555';
export const SOURCE_URL = 'https://fernway.coffee/products/ethiopia-guji-hambela';
export const SOURCE_TITLE = 'Ethiopia Guji Hambela Natural';

/** @type {import('../src/shared/types.js').RenderOptions} */
export const DEFAULT_RENDER = { links: true, images: true, frontMatter: true, hideSecrets: true };

/** @returns {import('../src/shared/types.js').Doc} A product page, with a link, an image and a table. */
export function sampleDoc() {
  /** @type {import('../src/shared/types.js').Doc} */
  const doc = {
    meta: {
      title: SOURCE_TITLE,
      url: SOURCE_URL,
      site: 'Fernway Coffee',
      clipped: '2026-12-13T21:58:00Z',
      price: '$22.00',
    },
    notes: [],
    blocks: [
      { k: 'heading', level: 1, inl: [{ t: 'text', s: SOURCE_TITLE }] },
      {
        k: 'para',
        inl: [
          { t: 'text', s: 'A bright natural from the Guji highlands, roasted in small lots. ' },
          { t: 'link', s: 'Read the farm story', href: 'https://fernway.coffee/farms/hambela' },
          { t: 'text', s: '.' },
        ],
      },
      { k: 'image', alt: 'A bag of Ethiopia Guji Hambela Natural', src: 'https://fernway.coffee/img/guji.jpg' },
      {
        k: 'kv',
        pairs: [
          { key: 'Price', value: [{ t: 'text', s: '$22.00 (was $26.00) · Sale' }] },
          { key: 'Origin', value: [{ t: 'text', s: 'Hambela Wamena, Guji' }] },
          { key: 'Process', value: [{ t: 'text', s: 'Natural' }] },
          { key: 'Roast', value: [{ t: 'text', s: 'Light' }] },
        ],
      },
      { k: 'heading', level: 2, inl: [{ t: 'text', s: 'Brew guide' }] },
      {
        k: 'table',
        head: ['Method', 'Dose', 'Water', 'Time'],
        rows: [
          [[{ t: 'text', s: 'V60' }], [{ t: 'text', s: '15 g' }], [{ t: 'text', s: '250 g' }], [{ t: 'text', s: '2:45' }]],
          [[{ t: 'text', s: 'AeroPress' }], [{ t: 'text', s: '14 g' }], [{ t: 'text', s: '200 g' }], [{ t: 'text', s: '1:30' }]],
        ],
      },
      {
        k: 'list',
        ordered: false,
        start: 1,
        items: [
          { blocks: [{ k: 'para', inl: [{ t: 'text', s: 'Ships in 2 business days' }] }] },
          { blocks: [{ k: 'para', inl: [{ t: 'link', s: 'Free returns', href: 'https://fernway.coffee/returns' }] }] },
        ],
      },
    ],
  };
  return doc;
}

/**
 * @param {{ id?: string, tabId?: number, doc?: import('../src/shared/types.js').Doc | null,
 *   options?: Partial<import('../src/shared/types.js').RenderOptions>, kind?: 'page'|'part'|'gather',
 *   parts?: number, rows?: number, warnings?: string[], at?: string, title?: string, url?: string,
 *   copied?: boolean, text?: string }} [o]
 * @returns {import('../src/shared/types.js').LastCopy}
 */
export function makeLast(o = {}) {
  const options = { ...DEFAULT_RENDER, ...(o.options ?? {}) };
  const doc = o.doc === undefined ? sampleDoc() : o.doc;
  const rendered = renderMarkdown(doc ?? sampleDoc(), options);
  const text = o.text ?? rendered.text;
  const title = o.title ?? SOURCE_TITLE;
  const url = o.url ?? SOURCE_URL;
  const id = o.id ?? COPY_ID;
  const warnings = o.warnings ?? (rendered.secretsHidden > 0 ? ['W_SECRETS_HIDDEN'] : []);
  return {
    id,
    tabId: o.tabId ?? 1,
    url,
    title,
    text,
    doc,
    options,
    summary: {
      id,
      kind: o.kind ?? 'page',
      parts: o.parts ?? 1,
      words: rendered.words,
      tokens: rendered.tokens,
      rows: o.rows ?? 0,
      secretsHidden: rendered.secretsHidden,
      framesUnreadable: 0,
      warnings,
      copied: o.copied ?? true,
      gatherable: warnings.includes('W_ROWS_OFFSCREEN'),
      title,
      at: o.at ?? new Date().toISOString(),
    },
  };
}

/**
 * Writes storage through the service worker.
 * @param {Worker} serviceWorker
 * @param {{ session?: Record<string, unknown>, local?: Record<string, unknown> }} data
 */
export async function seedStorage(serviceWorker, data) {
  await serviceWorker.evaluate(async (d) => {
    await chrome.storage.session.clear();
    await chrome.storage.local.clear();
    if (d.session) await chrome.storage.session.set(d.session);
    if (d.local) await chrome.storage.local.set(d.local);
  }, data);
}

/**
 * @typedef {Object} StubConfig
 * @property {{ id: number, index: number, url: string } | null} [tab]  the active tab (popup)
 * @property {Record<string, unknown>} [replies]  message type -> reply
 * @property {number} [delayMs]                  how long a message takes to answer
 * @property {Array<{ name: string, shortcut: string }>} [commands]
 * @property {boolean} [debuggerAllowed]
 * @property {boolean} [fileAccess]
 * @property {boolean} [clipboardBlocked]   navigator.clipboard.writeText rejects
 */

/**
 * Replaces chrome.* answers inside the page before its script runs. Calls are recorded in
 * `window.__calls` (messages), `window.__created` (tabs.create) and `window.__closed`.
 * @param {Page} page
 * @param {StubConfig} config
 */
export async function stubChrome(page, config) {
  await page.addInitScript((cfg) => {
    const w = /** @type {any} */ (window);
    w.__calls = [];
    w.__created = [];
    w.__closed = false;
    w.__written = [];
    w.close = () => {
      w.__closed = true;
    };
    const c = /** @type {any} */ (chrome);
    if (cfg.tab !== undefined) c.tabs.query = async () => (cfg.tab ? [cfg.tab] : []);
    {
      c.runtime.sendMessage = async (/** @type {any} */ msg) => {
        w.__calls.push(msg);
        if (cfg.delayMs) await new Promise((r) => setTimeout(r, cfg.delayMs));
        const reply = (cfg.replies ?? {})[msg.type];
        return reply === undefined ? { ok: true } : reply;
      };
    }
    c.tabs.create = async (/** @type {any} */ props) => {
      w.__created.push(props);
      return {};
    };
    if (cfg.commands) c.commands.getAll = async () => cfg.commands;
    w.__removed = [];
    if (cfg.debuggerAllowed !== undefined) {
      c.permissions.contains = async () => cfg.debuggerAllowed;
      c.permissions.remove = async (/** @type {any} */ perms) => {
        w.__removed.push(perms);
        cfg.debuggerAllowed = false;
        return true;
      };
    }
    if (cfg.fileAccess !== undefined) c.extension.isAllowedFileSchemeAccess = async () => cfg.fileAccess;
    if (cfg.clipboardBlocked) {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('blocked')) },
      });
    } else {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (/** @type {string} */ text) => {
            w.__written.push(text);
          },
        },
      });
    }
  }, config);
}

export const DEFAULT_COMMANDS = [
  { name: 'copy-page', shortcut: 'Alt+Shift+C' },
  { name: 'copy-part', shortcut: 'Alt+Shift+X' },
  { name: '_execute_action', shortcut: '' },
];

/** @param {string} id @param {string} file @param {string} [query] @returns {string} */
export function pageUrl(id, file, query = '') {
  return `chrome-extension://${id}/src/${file}${query}`;
}
