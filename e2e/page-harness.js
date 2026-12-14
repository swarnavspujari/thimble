// @ts-check
/**
 * Harness for the page-script specs (picker, toast, gather, snapshot) that runs before the service
 * worker flow exists, and keeps working after it lands.
 *
 * It builds its own copy of the test build and patches only that copy:
 *  - `host_permissions: ["<all_urls>"]` (from e2e/build-extension.mjs), so the test can inject the
 *    page scripts without a click (the product gets access through activeTab).
 *  - `src/sw/sw.js` is replaced by a stub that records every message and answers with replies the
 *    test sets. The page scripts are driven directly through `chrome.scripting.executeScript`.
 *  - `src/page/core.js` keeps a reference to each closed shadow root it makes (`__tRoots`), and
 *    `src/page/picker.js` exposes its session (`__tPicker`), both in the isolated world only, so
 *    the test can read the in-page UI. The page itself still sees a closed root.
 *  - Optional LIMITS overrides (for example a lower gather cap).
 *
 * Pages are served from https://a.test and https://b.test (a second origin for cross-origin
 * frames) by request routing; nothing goes to the network.
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildExtension } from './build-extension.mjs';
import { findServiceWorker, launchExtensionContext } from './fixtures.js';
import { pollUntil } from './util.js';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */
/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

export const ORIGIN_A = 'https://a.test';
export const ORIGIN_B = 'https://b.test';

const PAGE_SCRIPTS = [
  'src/page/core.js',
  'src/page/styles.js',
  'src/page/snapshot.js',
  'src/page/toast.js',
  'src/page/picker.js',
  'src/page/gather.js',
];
const FRAME_SCRIPTS = ['src/page/core.js', 'src/page/snapshot.js'];

/** The stub service worker of the harness copy. Runs in the extension; plain JavaScript text. */
const SW_STUB = `
globalThis.__msgs = [];
globalThis.__replies = {};
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  globalThis.__msgs.push({ msg, tabId: sender.tab ? sender.tab.id : null, frameId: sender.frameId });
  const type = msg && msg.type;
  let reply = globalThis.__replies[type];
  if (reply === undefined) reply = { ok: true };
  if (reply && reply.summaryFromRows) {
    const max = (n) => Math.max(n.kids ? n.kids.length : 0, ...(n.kids || []).map(max));
    const rows = msg.snapshot && msg.snapshot.root ? max(msg.snapshot.root) : 0;
    reply = { ok: true, summary: { ...reply.summaryFromRows, rows } };
  }
  setTimeout(() => sendResponse(reply), reply && reply.delayMs ? reply.delayMs : 0);
  return true;
});
function pageOp(op, arg) {
  const T = globalThis.__thimble;
  const roots = globalThis.__tRoots || {};
  switch (op) {
    case 'take': return T.snapshot.take(arg);
    case 'pickerStart': T.picker.start(arg); return true;
    case 'pickerActive': return T.picker.active();
    case 'pickerState': {
      const s = globalThis.__tPicker && globalThis.__tPicker();
      if (!s) return null;
      const tag = (e) => (e ? e.localName : '');
      return { current: tag(s.current), currentId: s.current && s.current.id, chosen: s.chosen.map(tag) };
    }
    case 'toastShow': T.toast.show(arg); return true;
    case 'gatherStart': T.gather.start(arg); return true;
    case 'gatherActive': return T.gather.active();
    case 'ui': {
      const r = roots[arg];
      if (!r || !r.host.isConnected) return null;
      const q = (s) => r.querySelector(s);
      const active = r.activeElement;
      const toast = q('.n-toast');
      return {
        text: r.textContent,
        live: q('[aria-live]') ? q('[aria-live]').textContent : '',
        hint: q('.n-pick-hint-text') ? q('.n-pick-hint-text').textContent : '',
        chips: [...r.querySelectorAll('.n-pick-outline:not([hidden]) .n-pick-chip')].map((c) =>
          [...c.querySelectorAll('span')].map((s) => s.textContent).join(' ')),
        chosen: r.querySelectorAll('.n-pick-outline[data-state="chosen"]').length,
        active: active ? { role: active.getAttribute('role'), label: active.getAttribute('aria-label'),
          roledesc: active.getAttribute('aria-roledescription'), text: active.textContent } : null,
        buttons: [...r.querySelectorAll('button')].filter((b) => !b.hidden).map((b) => b.textContent || b.getAttribute('aria-label')),
        toast: toast ? { role: toast.getAttribute('role'), danger: toast.classList.contains('n-toast-danger'),
          lines: [...toast.querySelectorAll('.n-toast-lines > *')].filter((e) => e.localName !== 'button').map((e) => e.textContent).filter(Boolean) } : null,
      };
    }
    case 'buttonRect': {
      const r = roots[arg.ui];
      if (!r) return null;
      const b = [...r.querySelectorAll('button')].find((x) => !x.hidden && (x.textContent === arg.text || x.getAttribute('aria-label') === arg.text));
      if (!b) return null;
      const rect = b.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    case 'boxRect': {
      const r = roots[arg];
      const b = r && r.querySelector('.n-toast');
      if (!b) return null;
      const rect = b.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }
    default: return null;
  }
}
globalThis.callPage = async (tabId, op, arg) => {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func: pageOp, args: [op, arg === undefined ? null : arg] });
  return res ? res.result : undefined;
};
globalThis.injectPage = async (tabId, files, allFrames) => {
  await chrome.scripting.executeScript({ target: { tabId }, files });
  if (allFrames) await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ${JSON.stringify(FRAME_SCRIPTS)} });
};
globalThis.takeAll = async (tabId, opts) => {
  const res = await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: (o) => globalThis.__thimble.snapshot.take(o), args: [opts] });
  return res.map((r) => ({ frameId: r.frameId, result: r.result }));
};
`;

/**
 * Builds the harness copy of the extension.
 * @param {{ limits?: Record<string, number> }} [options]
 * @returns {Promise<string>} its folder
 */
export async function buildHarnessExtension({ limits = {} } = {}) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), 'thimble-b1-'));
  const dir = await buildExtension({ outDir: path.join(parent, 'ext') });
  await fs.writeFile(path.join(dir, 'src/sw/sw.js'), SW_STUB);

  const corePath = path.join(dir, 'src/page/core.js');
  let core = await fs.readFile(corePath, 'utf8');
  const hook = 'root.adoptedStyleSheets = [T.styles.sheet()];';
  if (!core.includes(hook)) throw new Error('core.js hook point missing');
  core = core.replace(hook, `${hook} (globalThis.__tRoots ??= {})[name] = root;`);
  for (const [key, value] of Object.entries(limits)) {
    const re = new RegExp(`(\\b${key}: )[0-9_]+`);
    if (!re.test(core)) throw new Error(`LIMITS.${key} not found in core.js`);
    core = core.replace(re, `$1${value}`);
  }
  await fs.writeFile(corePath, core);

  const pickerPath = path.join(dir, 'src/page/picker.js');
  let picker = await fs.readFile(pickerPath, 'utf8');
  const pickHook = 'let S = null;';
  if (!picker.includes(pickHook)) throw new Error('picker.js hook point missing');
  picker = picker.replace(pickHook, `${pickHook} globalThis.__tPicker = () => S;`);
  await fs.writeFile(pickerPath, picker);
  return dir;
}

/**
 * @typedef {Object} Harness
 * @property {BrowserContext} context
 * @property {Worker} sw
 * @property {(file: string) => Promise<Page>} open      opens https://a.test/<file>
 * @property {(page: Page) => Promise<number>} tabId
 * @property {(page: Page, opts?: { allFrames?: boolean }) => Promise<void>} inject
 * @property {(page: Page, op: string, arg?: unknown) => Promise<any>} call
 * @property {(replies: Record<string, unknown>) => Promise<void>} setReplies
 * @property {() => Promise<any[]>} messages
 * @property {(page: Page, name: string) => Promise<any>} ui
 * @property {(page: Page, ui: string, text: string) => Promise<void>} clickButton
 * @property {() => Promise<void>} close
 */

/**
 * Starts a browser with the harness copy and serves `pages` (path → HTML) on both origins.
 * @param {string} extensionDir
 * @param {Record<string, string>} pages  keys like '/shop.html'; '/x' on b.test is 'b:/x'
 * @returns {Promise<Harness>}
 */
export async function startHarness(extensionDir, pages) {
  const { context, profileDir } = await launchExtensionContext({ extensionDir });
  const serve = async (/** @type {import('@playwright/test').Route} */ route) => {
    const url = new URL(route.request().url());
    const key = url.origin === ORIGIN_B ? `b:${url.pathname}` : url.pathname;
    const body = pages[key];
    if (body === undefined) return route.fulfill({ status: 404, contentType: 'text/plain', body: 'not found' });
    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  };
  await context.route(`${ORIGIN_A}/**`, serve);
  await context.route(`${ORIGIN_B}/**`, serve);
  const sw = await findServiceWorker(context);
  await pollUntil(() => sw.evaluate(() => typeof (/** @type {any} */ (globalThis).callPage) === 'function'), {
    message: 'the harness worker did not start',
  });

  /** @type {Harness} */
  const h = {
    context,
    sw,
    async open(file) {
      const page = await context.newPage();
      await page.goto(`${ORIGIN_A}/${file}`);
      return page;
    },
    async tabId(page) {
      const url = page.url();
      return pollUntil(
        () =>
          sw.evaluate(async (u) => {
            const tabs = await chrome.tabs.query({});
            return tabs.find((t) => t.url === u)?.id ?? null;
          }, url),
        { message: `no tab for ${url}` },
      );
    },
    async inject(page, opts = {}) {
      const id = await h.tabId(page);
      await sw.evaluate(([t, files, all]) => /** @type {any} */ (globalThis).injectPage(t, files, all), /** @type {const} */ ([id, PAGE_SCRIPTS, !!opts.allFrames]));
    },
    async call(page, op, arg) {
      const id = await h.tabId(page);
      return sw.evaluate(([t, o, a]) => /** @type {any} */ (globalThis).callPage(t, o, a), /** @type {const} */ ([id, op, arg ?? null]));
    },
    async setReplies(replies) {
      await sw.evaluate((r) => {
        /** @type {any} */ (globalThis).__replies = r;
      }, replies);
    },
    async messages() {
      return sw.evaluate(() => /** @type {any} */ (globalThis).__msgs);
    },
    async ui(page, name) {
      return h.call(page, 'ui', name);
    },
    async clickButton(page, ui, text) {
      const pos = await pollUntil(() => h.call(page, 'buttonRect', { ui, text }), { message: `no button "${text}" in ${ui}` });
      await page.mouse.click(pos.x, pos.y);
    },
    async close() {
      await context.close();
      await fs.rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
    },
  };
  return h;
}

/**
 * A CopySummary for tests.
 * @param {Record<string, unknown>} [over]
 */
export function summary(over = {}) {
  return {
    id: '11111111-2222-4333-8444-555555555555',
    kind: 'page',
    parts: 1,
    words: 2140,
    tokens: 2834,
    rows: 0,
    secretsHidden: 0,
    framesUnreadable: 0,
    warnings: [],
    copied: true,
    gatherable: false,
    title: 'A page',
    at: new Date().toISOString(),
    ...over,
  };
}

export const PICK_ID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
export const GATHER_ID = '1a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
