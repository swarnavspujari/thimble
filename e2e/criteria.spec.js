// @ts-check
/**
 * Acceptance criteria that had no test of their own: T-08.3, T-08.5, T-09.8, T-09.10, T-10.3,
 * T-10.5 and T-14.4 (T-12.2 is in test/unit/criteria.test.js) (docs/product/user-stories.md). The kit helpers are copies of the ones
 * in e2e/kit.spec.js (that file does not export them).
 */

import { test as base, expect } from '@playwright/test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildExtension, REPO_ROOT } from './build-extension.mjs';
import {
  allowClipboard, pressCommandOnTab, startPageServer, tabIdOf, waitForClipboard, writeClipboard,
} from './copy-support.js';
import { blockUnreadableFrames, serveFixture } from './fixture-pages.js';
import { findServiceWorker, launchExtensionContext, test as extTest } from './fixtures.js';
import { pollUntil } from './util.js';
import { ERROR_TEXT } from '../src/shared/errors.js';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */
/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

// ---------------------------------------------------------------------------- kit helpers

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJraXQtdGVzdC11c2VyIn0.a2l0LXRlc3Qtc2lnbmF0dXJlLXZhbHVl';
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
const AUTH_SECRET = 'AUTH-SECRET-abcdefghijklmnop';
const COOKIE_SECRET = 'COOKIE-SECRET-VALUE';
const STORAGE_SECRET = 'LOCAL-STORAGE-ONLY-VALUE';

/**
 * @param {{ full: boolean }} opts
 * @returns {Promise<string>} the build folder (debugger granted when full; the kit hook always)
 */
async function buildKitExtension({ full }) {
  const outDir = await mkdtemp(path.join(os.tmpdir(), 'thimble-e2e-crit-'));
  await rm(outDir, { recursive: true, force: true });
  return buildExtension({ outDir, debugger: full, kitHook: true });
}

/** @param {number} port */
function shopPage(port) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fernway Test Shop</title>
<meta name="csrf-token" content="META-CSRF-456"></head><body>
<header><a href="/" class="logo">Fernway Coffee</a></header>
<main>
  <h1>Ethiopia Guji Hambela Natural</h1>
  <img src="/img/bag.png" alt="Bag of coffee, front" width="200" height="200">
  <p>Bright, jammy and floral. Price $22.00.</p>
  <form action="/cart"><input type="hidden" name="csrf" value="CSRF-SECRET-123">
    <label>Password <input type="password" name="pw" value="hunter2-PASSWORD"></label>
    <button type="submit">Add to cart</button></form>
  <iframe src="http://localhost:${port}/frame" title="Store chat" width="300" height="80"></iframe>
</main>
<script>
  fetch('/api/session').then((r) => r.json()).then((s) => {
    localStorage.setItem('cart-token', 'LOCAL-STORAGE-' + 'ONLY-VALUE');
    return fetch('/api/product.json?access_token=' + s.access_token, { headers: { Authorization: 'Bearer ' + s.access_token } });
  }).then((r) => r.json()).then((d) => { window.__product = d; });
</script>
</body></html>`;
}

/** @returns {Promise<{ server: http.Server, port: number }>} */
async function startServer() {
  /** @type {number} */
  let port = 0;
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname === '/shop') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': `sid=${COOKIE_SECRET}; Path=/` });
      res.end(shopPage(port));
    } else if (url.pathname === '/frame') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Chat</title><body><button>Open chat</button></body>');
    } else if (url.pathname === '/api/session') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: AUTH_SECRET }));
    } else if (url.pathname === '/api/product.json') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ title: 'Ethiopia Guji', price: 2200, session_id: 'SESSION-SECRET-777', note: `signed ${JWT}` }));
    } else if (url.pathname.startsWith('/img/')) {
      res.writeHead(200, { 'content-type': 'image/png' });
      res.end(PNG_1X1);
    } else {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = server.address();
  port = typeof address === 'object' && address ? address.port : 0;
  return { server, port };
}

/**
 * Reads every entry of a zip (central directory).
 * @param {Buffer} buf
 * @returns {{ name: string, data: Buffer }[]}
 */
function unzip(buf) {
  const end = buf.length - 22;
  expect(buf.readUInt32LE(end)).toBe(0x06054b50);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataAt, dataAt + csize);
    out.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw) });
    p += 46 + nlen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return out;
}

/**
 * @typedef {{ full: boolean, server: { server: http.Server, port: number }, kitContext: BrowserContext }} KitFixtures
 * @typedef {import('@playwright/test').TestType<import('@playwright/test').PlaywrightTestArgs &
 *   import('@playwright/test').PlaywrightTestOptions & KitFixtures, import('@playwright/test').PlaywrightWorkerArgs &
 *   import('@playwright/test').PlaywrightWorkerOptions>} KitTest
 */
const kitTest = /** @type {KitTest} */ (/** @type {unknown} */ (base.extend(/** @type {any} */ ({
  full: [true, { option: true }],
  // eslint-disable-next-line no-empty-pattern
  server: async (/** @type {any} */ {}, /** @type {any} */ use) => {
    const s = await startServer();
    await use(s);
    s.server.closeAllConnections();
    await new Promise((resolve) => s.server.close(() => resolve(undefined)));
  },
  kitContext: async (/** @type {{ full: boolean }} */ { full }, /** @type {any} */ use) => {
    const dir = await buildKitExtension({ full });
    const { context, profileDir } = await launchExtensionContext({ extensionDir: dir });
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    try {
      await use(context);
    } finally {
      await context.close();
      await rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  },
}))));

/**
 * Opens a page in a tab, stores a kit session for it and opens the kit window the way the worker
 * does (contracts 2.4).
 * @param {BrowserContext} context
 * @param {string} pageUrl
 * @param {{ choices?: Record<string, boolean>, waitForProduct?: boolean }} [opts]
 * @returns {Promise<{ kit: Page, shop: Page, sw: Worker, tabId: number }>}
 */
async function openKitFor(context, pageUrl, opts = {}) {
  const sw = await findServiceWorker(context);
  // The welcome tab opens on install; wait for it so it cannot take the front after the page.
  await pollUntil(() => sw.evaluate(async () => (await chrome.tabs.query({})).some((t) => (t.url ?? '').includes('/src/welcome/welcome.html'))), { message: 'the welcome tab did not open' });
  const shop = await context.newPage();
  await shop.setViewportSize({ width: 1280, height: 800 });
  await shop.goto(pageUrl, { waitUntil: 'load' });
  if (opts.waitForProduct) await shop.waitForFunction(() => Boolean(/** @type {any} */ (window).__product));
  await shop.bringToFront();
  const url = shop.url();
  const pagePromise = context.waitForEvent('page', { predicate: (p) => p.url().includes('/src/kit/kit.html') });
  const tabId = await sw.evaluate(async ({ url: u, choices }) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url === u);
    if (!tab || tab.id === undefined) throw new Error('page tab not found');
    const nonce = crypto.randomUUID();
    await chrome.storage.session.set({
      kitSession: { nonce, tabId: tab.id, windowId: tab.windowId, url: u, title: tab.title ?? '', at: Date.now(), attached: false },
    });
    if (choices) await chrome.storage.local.set({ kitChoices: { v: 1, ...choices } });
    await chrome.windows.create({ url: `${chrome.runtime.getURL('src/kit/kit.html')}#${nonce}`, type: 'popup', width: 440, height: 680, focused: true });
    return tab.id;
  }, { url, choices: opts.choices });
  const kit = await pagePromise;
  await kit.waitForLoadState('domcontentloaded');
  return { kit, shop, sw, tabId };
}

/** @param {BrowserContext} context @param {number} port @param {Parameters<typeof openKitFor>[2]} [opts] */
const openShopKit = (context, port, opts) => openKitFor(context, `http://127.0.0.1:${port}/shop`, { waitForProduct: true, ...opts });

/** @param {Worker} sw @returns {Promise<any[]>} */
const downloads = (sw) => sw.evaluate(() => chrome.downloads.search({}));

/** @param {Page} kit */
async function waitForCounts(kit) {
  await expect(kit.locator('.n-kit-size .n-skeleton-line')).toHaveCount(0, { timeout: 20_000 });
}

/**
 * Presses "Make kit", waits for the done screen and returns the zip entries as text.
 * @param {Page} kit
 * @param {Worker} sw
 * @param {number} [timeout]
 * @returns {Promise<Record<string, string>>}
 */
async function makeKitAndRead(kit, sw, timeout = 60_000) {
  await kit.getByRole('button', { name: 'Make kit' }).click();
  await expect(kit.getByRole('heading', { name: 'Your kit is ready.' })).toBeVisible({ timeout });
  const [item] = await pollUntil(async () => {
    const list = await downloads(sw);
    return list.length > 0 && list[0].state === 'complete' ? list : null;
  }, { message: 'the kit download did not complete', timeoutMs: 20_000 });
  const files = unzip(await readFile(item.filename));
  return Object.fromEntries(files.filter((f) => f.name !== 'screenshot.png').map((f) => [f.name, f.data.toString('utf8')]));
}

// ---------------------------------------------------------------------------- T-08

kitTest.describe('declined access', () => {
  kitTest.use(/** @type {any} */ ({ full: false }));

  kitTest('T-08.3 declining shows state B; "Make a basic kit" leads to the checklist with the basic notice', async ({ kitContext, server }) => {
    kitTest.setTimeout(60_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    // The browser has no way to answer Chrome's prompt, so the kit page's request answers "no".
    await context.addInitScript(() => {
      if (location.protocol === 'chrome-extension:' && globalThis.chrome?.permissions) {
        chrome.permissions.request = () => Promise.resolve(false);
      }
    });
    const { kit } = await openShopKit(context, server.port);
    await expect(kit.getByRole('button', { name: 'Allow access' })).toBeFocused();
    await kit.getByRole('button', { name: 'Allow access' }).click();
    // State B: the declined notice, "Make a basic kit" focused, "Try again" offered.
    await expect(kit.getByText(ERROR_TEXT.E_ACCESS_DECLINED)).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Make a basic kit' })).toBeFocused();
    await expect(kit.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Allow access' })).toHaveCount(0);
    await kit.getByRole('button', { name: 'Make a basic kit' }).click();
    // State C with the basic notice.
    await expect(kit.getByText('Basic kit: Thimble does not have page access.')).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Make kit' })).toBeVisible();
    await expect(kit.getByRole('switch', { name: 'Reload the page and record from the start' })).toHaveCount(0);
  });
});

extTest('T-08.5 the manifest lists debugger only under optional_permissions; the installed extension has no debugger permission', async ({ serviceWorker }) => {
  // The source manifest.
  const source = JSON.parse(await readFile(path.join(REPO_ROOT, 'manifest.json'), 'utf8'));
  expect(source.permissions ?? []).not.toContain('debugger');
  expect(source.optional_permissions ?? []).toContain('debugger');
  expect(source.host_permissions ?? []).not.toContain('debugger');
  // The installed (default test) build: debugger stays optional, and is not granted.
  const installed = await serviceWorker.evaluate(async () => ({
    manifest: chrome.runtime.getManifest(),
    granted: await chrome.permissions.contains({ permissions: ['debugger'] }),
    all: await chrome.permissions.getAll(),
  }));
  expect(installed.manifest.permissions ?? []).not.toContain('debugger');
  expect(installed.manifest.optional_permissions ?? []).toContain('debugger');
  expect(installed.granted).toBe(false);
  expect(installed.all.permissions ?? []).not.toContain('debugger');
});

// ---------------------------------------------------------------------------- T-09, T-10.5

kitTest.describe('kit choices and switch', () => {
  kitTest('T-09.8 the checklist choices, except "Hide passwords, keys and cookies", are the same the next time the kit window opens', async ({ kitContext, server }) => {
    kitTest.setTimeout(120_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const first = await openShopKit(context, server.port);
    await waitForCounts(first.kit);
    const reload = first.kit.getByRole('switch', { name: 'Reload the page and record from the start' });
    await expect(reload).not.toBeChecked();
    await reload.click();
    await first.kit.locator('#k-row-screenshot').uncheck();
    await first.kit.locator('#k-row-styles').uncheck();
    await first.kit.locator('#k-row-html').uncheck();
    const hide = first.kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' });
    await expect(hide).toBeChecked();
    await hide.click();
    await expect(hide).not.toBeChecked();
    await first.kit.getByRole('button', { name: 'Make kit' }).click();
    await expect(first.kit.getByRole('heading', { name: 'Your kit is ready.' })).toBeVisible({ timeout: 60_000 });

    // Next time: a new kit window for another tab.
    const second = await openShopKit(context, server.port);
    await waitForCounts(second.kit);
    await expect(second.kit.getByRole('switch', { name: 'Reload the page and record from the start' })).toBeChecked();
    for (const key of ['screenshot', 'styles', 'html']) await expect(second.kit.locator(`#k-row-${key}`), key).not.toBeChecked();
    for (const key of ['text', 'outline', 'requests', 'errors', 'media', 'storageKeys']) await expect(second.kit.locator(`#k-row-${key}`), key).toBeChecked();
    // The exception: the switch is back on.
    await expect(second.kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' })).toBeChecked();
  });

  kitTest('T-10.5 with the switch off the header values appear in the HAR, cookie and storage values nowhere; the next window has it on', async ({ kitContext, server }) => {
    kitTest.setTimeout(120_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const { kit, sw } = await openShopKit(context, server.port, { choices: { reload: true } });
    await waitForCounts(kit);
    const hide = kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' });
    await expect(hide).toBeChecked();
    await hide.click();
    await expect(hide).not.toBeChecked();
    const text = await makeKitAndRead(kit, sw);
    const har = text['loaded.har.json'] ?? '';
    expect(har, 'the HAR holds the Authorization header value').toContain(AUTH_SECRET);
    const parsed = JSON.parse(har);
    const api = parsed.log.entries.find((/** @type {any} */ e) => e.request.url.includes('/api/product.json') && e._thimble.source === 'network');
    expect(api, 'the API call is recorded').toBeTruthy();
    expect(api.request.headers.find((/** @type {any} */ h) => h.name.toLowerCase() === 'authorization')?.value).toContain(AUTH_SECRET);
    for (const [name, body] of Object.entries(text)) {
      expect(body, `${name} must not contain the cookie value`).not.toContain(COOKIE_SECRET);
      expect(body, `${name} must not contain the storage value`).not.toContain(STORAGE_SECRET);
    }
    // The next kit window opens with the switch on.
    const next = await openShopKit(context, server.port);
    await expect(next.kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' })).toBeChecked();
  });
});

kitTest.describe('kit speed', () => {
  kitTest('T-09.10 the kit run on the Shopify fixture completes within 15 s with Reload off', async ({ kitContext }) => {
    kitTest.setTimeout(90_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const sw = await findServiceWorker(context);
    const url = await serveFixture(context, 'shopify-product');
    await blockUnreadableFrames(sw, 'shopify-product');
    const { kit } = await openKitFor(context, url, { choices: { reload: false } });
    await expect(kit.getByRole('switch', { name: 'Reload the page and record from the start' })).not.toBeChecked();
    await waitForCounts(kit);
    const started = Date.now();
    await kit.getByRole('button', { name: 'Make kit' }).click();
    await expect(kit.getByRole('heading', { name: 'Your kit is ready.' })).toBeVisible({ timeout: 15_000 });
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});

// ---------------------------------------------------------------------------- T-10.3

extTest('T-10.3 the page tree of secrets.html has no password value and no input[type=hidden] node', async ({ context, serviceWorker }) => {
  const PASSWORD = 'correct-horse-battery-staple';
  const HIDDEN = 'HIDDEN-FIELD-TOKEN-4711';
  const fs = await import('node:fs');
  const html = fs.readFileSync(path.join(REPO_ROOT, 'test/fixtures/pages/secrets.html'), 'utf8');
  // The fixture has the password field; a hidden field is added so the second half of the
  // criterion has something to hide.
  expect(html).toContain(PASSWORD);
  const withHidden = html.replace('<button type="submit">Rotate</button', `<input type="hidden" name="csrf" value="${HIDDEN}"><button type="submit">Rotate</button`);
  expect(withHidden).toContain(HIDDEN);
  const url = await serveFixture(context, 'secrets', { html: withHidden });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'load' });
  expect(await page.locator('input[type=hidden]').count()).toBe(1);
  await page.bringToFront();
  const frames = await serviceWorker.evaluate(async (u) => {
    const tab = (await chrome.tabs.query({})).find((t) => (t.url ?? '').split('#')[0] === u.split('#')[0]);
    if (!tab?.id) throw new Error('tab not found');
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['src/page/core.js', 'src/page/styles.js', 'src/page/snapshot.js'] });
    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => /** @type {any} */ (globalThis).__thimble?.snapshot?.take({ mode: 'page' }) ?? null,
    });
    return res.map((r) => r.result).filter(Boolean);
  }, url);
  expect(frames.length).toBeGreaterThan(0);
  const json = JSON.stringify(frames);
  expect(json).toContain('Current password');
  expect(json).not.toContain(PASSWORD);
  expect(json).not.toContain(HIDDEN);
  /** @type {any[]} */
  const inputs = [];
  /** @param {any} n */
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (n.tag === 'input') inputs.push(n);
    for (const k of n.kids ?? []) walk(k);
  };
  for (const f of frames) walk(f.root);
  expect(inputs.length).toBeGreaterThan(0);
  expect(inputs.filter((n) => String(n.attrs?.type ?? '').toLowerCase() === 'hidden')).toHaveLength(0);
  const password = inputs.find((n) => n.attrs?.type === 'password');
  expect(password?.form?.kind).toBe('secret');
  expect(password?.form?.value).toBeUndefined();
});

// ---------------------------------------------------------------------------- T-12.2

// T-12.2 is in test/unit/criteria.test.js: chrome.runtime.reload() closes the headless browser, so an
// update cannot be simulated in Playwright.

// ---------------------------------------------------------------------------- T-14.4

const KEYS_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Keyboard picker page</title>
<style>body{font:16px/1.4 sans-serif;margin:0;padding:16px} table{border-collapse:collapse;margin:12px 0} th,td{border:1px solid #888;padding:6px 12px}</style>
</head><body><main>
<h1>Pour-over steps</h1>
<p>Clean cup from a paper filter, every time.</p>
<table id="spec"><thead><tr><th>Step</th><th>Time</th></tr></thead>
<tbody><tr><td>Bloom</td><td>45 seconds</td></tr><tr><td>Pour</td><td>2 minutes</td></tr><tr><td>Drain</td><td>1 minute</td></tr></tbody></table>
<input id="before" aria-label="Notes before picking">
</main></body></html>`;

/**
 * Reads the picker's closed shadow root through the DevTools protocol (a page cannot, and the test
 * build keeps the root closed).
 * @param {import('@playwright/test').CDPSession} cdp
 * @returns {Promise<{ present: boolean, live: string, hint: string, chosen: number }>}
 */
async function readPicker(cdp) {
  const { root } = /** @type {{ root: any }} */ (await cdp.send('DOM.getDocument', { depth: -1, pierce: true }));
  const out = { present: false, live: '', hint: '', chosen: 0 };
  /** @param {any} n @returns {string} */
  const text = (n) => (n.nodeType === 3 ? String(n.nodeValue) : (n.children ?? []).map(text).join(''));
  /** @param {any} n */
  const walk = (n) => {
    const attrs = /** @type {string[]} */ (n.attributes ?? []);
    const get = (/** @type {string} */ name) => { const i = attrs.indexOf(name); return i >= 0 ? attrs[i + 1] : undefined; };
    if (n.localName === 'thimble-ui' || get('data-thimble') === 'picker') out.present = true;
    if (get('aria-live') !== undefined) out.live = text(n);
    if ((get('class') ?? '').split(' ').includes('n-pick-hint-text')) out.hint = text(n);
    if (get('data-state') === 'chosen') out.chosen++;
    for (const c of n.children ?? []) walk(c);
    for (const s of n.shadowRoots ?? []) walk(s);
    if (n.contentDocument) walk(n.contentDocument);
  };
  walk(root);
  return out;
}

extTest('T-14.4 the picker works with keys only: T-03.4, T-03.8 and T-04.3 without a single pointer event', async ({ context, serviceWorker, page }) => {
  const server = await startPageServer({ '/keys.html': KEYS_PAGE });
  try {
    await context.addInitScript(() => {
      /** @type {any} */ (window).__pointerEvents = 0;
      for (const type of ['pointerdown', 'pointerup', 'pointermove', 'mousedown', 'mouseup', 'mousemove', 'click', 'dblclick', 'contextmenu', 'wheel']) {
        window.addEventListener(type, () => { /** @type {any} */ (window).__pointerEvents++; }, true);
      }
    });
    await allowClipboard(context, server.origin);
    await page.setViewportSize({ width: 1000, height: 700 });
    await page.goto(server.url('/keys.html'), { waitUntil: 'load' });
    await page.bringToFront();
    const tabId = await tabIdOf(serviceWorker, page.url());
    const cdp = await context.newCDPSession(page);
    await cdp.send('DOM.enable');

    const pickerView = () => readPicker(cdp);
    /** Presses a key, then reads what the picker announced for it. @param {string} key */
    const press = async (key) => {
      await page.keyboard.press(key);
      await new Promise((r) => setTimeout(r, 120));
      return (await pickerView()).live;
    };
    const activeId = () => page.evaluate(() => document.activeElement?.id ?? '');
    /** Starts the picker with the real worker's copy-part command and waits for it. */
    const startPicker = async () => {
      await pressCommandOnTab(serviceWorker, tabId, 'copy-part');
      await pollUntil(async () => (await pickerView()).hint === 'Click the part you want.', { message: 'the picker did not start' });
    };

    // Focus starts in the notes field (set by key-less script focus, not a pointer).
    await page.focus('#before');
    await writeClipboard(page, 'SENTINEL');
    await startPicker();

    // T-04.3: Space adds the outlined part, Space again removes it.
    expect(await press('Space')).toBe('Added. 1 part chosen.');
    expect((await pickerView()).chosen).toBe(1);
    expect(await press('Space')).toBe('Removed. 0 parts chosen.');
    expect((await pickerView()).chosen).toBe(0);

    // T-03.4: reach the table with the arrow keys alone.
    let live = await press('ArrowDown'); // main -> its first part
    for (let i = 0; i < 6 && !live.startsWith('Table'); i++) live = await press('ArrowRight');
    expect(live).toMatch(/^Table, 3 rows$/);
    // Down into the table: row group, row, cell.
    await press('ArrowDown');
    await press('ArrowDown');
    live = await press('ArrowDown');
    expect(live).not.toMatch(/^Table/);
    let presses = 0;
    while (!live.startsWith('Table') && presses < 3) {
      live = await press('ArrowUp');
      presses++;
    }
    expect(live).toMatch(/^Table, 3 rows$/);
    expect(presses).toBeLessThanOrEqual(3);
    // Down from the table goes to its first row group; Enter copies it (header row only).
    await press('ArrowDown');
    await page.keyboard.press('Enter');
    const copied = await waitForClipboard(page, (t) => t !== 'SENTINEL', 'the row group is on the clipboard');
    expect(copied).toContain('Step');
    expect(copied).toContain('Time');
    expect(copied).not.toContain('Bloom');

    // T-03.8: after the copy, focus is back in the notes field.
    await pollUntil(async () => !(await pickerView()).present || (await activeId()) === 'before', { message: 'the picker did not finish' });
    await pollUntil(async () => (await activeId()) === 'before', { message: 'focus did not return after the copy' });
    // ... and after Esc.
    await page.evaluate(() => document.querySelector('thimble-ui')?.remove());
    await startPicker();
    await page.keyboard.press('Escape');
    await pollUntil(async () => (await pickerView()).live === 'Stopped. Nothing was copied.', { message: 'no stop announcement' });
    expect(await activeId()).toBe('before');

    // Not one pointer event reached the page.
    expect(await page.evaluate(() => /** @type {any} */ (window).__pointerEvents)).toBe(0);
  } finally {
    await server.close();
  }
});

