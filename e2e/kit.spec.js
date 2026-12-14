// @ts-check
/**
 * Copy for agent (the kit), end to end: the kit window against a local shop page served by this
 * test, the zip unpacked and checked, the clipboard index, the bar's Cancel, the basic kit and an
 * old link. Screenshots of the kit page states go to design/screens/b5/ when THIMBLE_KIT_SHOTS=1.
 *
 * The test copy comes from e2e/build-extension.mjs with its kit options: `debugger` granted (the
 * full kit), host access standing in for the popup click's activeTab grant, and the kit hook that
 * records the debugger's onDetach listeners so the test can play Chrome's "Cancel" on the bar.
 */

import { test as base, expect } from '@playwright/test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildExtension, REPO_ROOT } from './build-extension.mjs';
import { findServiceWorker, launchExtensionContext } from './fixtures.js';
import { pollUntil } from './util.js';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */
/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJraXQtdGVzdC11c2VyIn0.a2l0LXRlc3Qtc2lnbmF0dXJlLXZhbHVl';
const SECRETS = [
  'AUTH-SECRET-abcdefghijklmnop', JWT, 'SESSION-SECRET-777', 'CSRF-SECRET-123', 'META-CSRF-456',
  'hunter2-PASSWORD', 'LOCAL-SECRET-VALUE', 'COOKIE-SECRET-VALUE',
];
const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

/**
 * @param {{ full: boolean }} opts
 * @returns {Promise<string>} the build folder (debugger granted when full; the kit hook always)
 */
async function buildKitExtension({ full }) {
  const outDir = await mkdtemp(path.join(os.tmpdir(), 'thimble-e2e-kit-'));
  await rm(outDir, { recursive: true, force: true });
  return buildExtension({ outDir, debugger: full, kitHook: true });
}

/** @param {number} port */
function shopPage(port) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Fernway Test Shop</title>
<meta name="csrf-token" content="META-CSRF-456">
<style>:root { --accent: #b5462f; } body { font-family: sans-serif; } .hero { background-image: url(/img/hero.png); height: 40px; }</style>
</head><body>
<header><a href="/" class="logo">Fernway Coffee</a><nav aria-label="Main"><a href="/coffee">Coffee</a></nav></header>
<main>
  <h1>Ethiopia Guji Hambela Natural</h1>
  <div class="hero"></div>
  <img src="/img/bag.png" alt="Bag of coffee, front" width="200" height="200">
  <p>Bright, jammy and floral. Price <s>$26.00</s> $22.00.</p>
  <form action="/cart?api_key=FORMKEY">
    <input type="hidden" name="csrf" value="CSRF-SECRET-123">
    <label>Password <input type="password" name="pw" value="hunter2-PASSWORD"></label>
    <label>Grind <select name="grind"><option>Whole bean</option><option>Espresso</option></select></label>
    <button type="submit">Add to cart</button>
  </form>
  <table><caption>Specs</caption><tr><th>Origin</th><td>Guji</td></tr><tr><th>Process</th><td>Natural</td></tr></table>
  <a href="/files/brew-guide.pdf">Brew guide</a>
  <iframe src="http://localhost:${port}/frame" title="Store chat" width="300" height="80"></iframe>
</main>
<script>
  // Secrets come from the server, so the page source itself holds none of them.
  fetch('/api/session').then((r) => r.json()).then((s) => {
    localStorage.setItem('cart-token', s.cart_token);
    return fetch('/api/product.json?access_token=' + s.access_token, { headers: { Authorization: 'Bearer ' + s.access_token } });
  }).then((r) => r.json()).then((d) => { window.__product = d; });
  fetch('/api/missing').catch(() => {});
  console.error('boom from page');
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
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'set-cookie': 'sid=COOKIE-SECRET-VALUE; Path=/' });
      res.end(shopPage(port));
    } else if (url.pathname === '/frame') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<!doctype html><title>Chat</title><body><button>Open chat</button><h2>Help</h2></body>');
    } else if (url.pathname === '/api/session') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ access_token: 'AUTH-SECRET-abcdefghijklmnop', cart_token: 'LOCAL-SECRET-VALUE' }));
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
 * Reads every entry of a zip (central directory), inflating with zlib and checking each CRC.
 * @param {Buffer} buf
 * @returns {{ name: string, data: Buffer, method: number }[]}
 */
function unzip(buf) {
  const end = buf.length - 22;
  expect(buf.readUInt32LE(end)).toBe(0x06054b50);
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    const dataAt = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(dataAt, dataAt + csize);
    const data = method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw);
    expect(zlib.crc32(data), `CRC of ${name}`).toBe(crc);
    out.push({ name, data, method });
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
const test = /** @type {KitTest} */ (/** @type {unknown} */ (base.extend(/** @type {any} */ ({
  full: [true, { option: true }],
  /** @type {any} */
  // eslint-disable-next-line no-empty-pattern
  server: async (/** @type {any} */ {}, /** @type {any} */ use) => {
    const s = await startServer();
    await use(s);
    // The browser may still hold a connection open (a reload the test cancelled): close every
    // connection, or close() waits for it until the test times out.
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
 * Opens the shop page, stores a kit session for its tab and opens the kit window the way the
 * worker does (contracts 2.4).
 * @param {BrowserContext} context
 * @param {number} port
 * @param {{ choices?: Record<string, boolean>, nonce?: string }} [opts]
 * @returns {Promise<{ kit: Page, shop: Page, sw: Worker, tabId: number }>}
 */
async function openKit(context, port, opts = {}) {
  const sw = await findServiceWorker(context);
  // The welcome tab opens on install; wait for it so it cannot take the front after the shop.
  await pollUntil(() => sw.evaluate(async () => (await chrome.tabs.query({})).some((t) => (t.url ?? '').includes('/src/welcome/welcome.html'))), { message: 'the welcome tab did not open' });
  const shop = await context.newPage();
  await shop.goto(`http://127.0.0.1:${port}/shop`);
  await shop.waitForFunction(() => Boolean(/** @type {any} */ (window).__product));
  await shop.bringToFront();
  const url = shop.url();
  const pagePromise = context.waitForEvent('page', { predicate: (p) => p.url().includes('/src/kit/kit.html') });
  const tabId = await sw.evaluate(async ({ url: pageUrl, choices, nonce: forced }) => {
    const tabs = await chrome.tabs.query({});
    const tab = tabs.find((t) => t.url === pageUrl);
    if (!tab || tab.id === undefined) throw new Error('shop tab not found');
    const nonce = crypto.randomUUID();
    await chrome.storage.session.set({
      kitSession: { nonce, tabId: tab.id, windowId: tab.windowId, url: pageUrl, title: tab.title ?? '', at: Date.now(), attached: false },
    });
    if (choices) await chrome.storage.local.set({ kitChoices: { v: 1, ...choices } });
    await chrome.windows.create({ url: `${chrome.runtime.getURL('src/kit/kit.html')}#${forced ?? nonce}`, type: 'popup', width: 440, height: 680, focused: true });
    return tab.id;
  }, { url, choices: opts.choices, nonce: opts.nonce });
  const kit = await pagePromise;
  await kit.waitForLoadState('domcontentloaded');
  return { kit, shop, sw, tabId };
}

/** @param {Worker} sw @returns {Promise<any[]>} */
const downloads = (sw) => sw.evaluate(() => chrome.downloads.search({}));

/**
 * Playwright's own connection marks every tab as attached in getTargets(), so the test asks
 * Chrome to run a command for the tab from the kit window: it fails when Thimble is detached.
 * @param {Page} kit
 * @param {number} tabId
 */
const isDetached = (kit, tabId) => kit.evaluate((id) => chrome.debugger.sendCommand({ tabId: id }, 'Page.getFrameTree')
  .then(() => false, (e) => /not attached/i.test(String(e?.message ?? e))), tabId);
/** @param {Page} page @param {string} name */
async function shoot(page, name) {
  if (process.env['THIMBLE_KIT_SHOTS'] !== '1') return;
  // The kit window is 440 × 680 (contracts 2.4); headless ignores the window size.
  await page.setViewportSize({ width: 440, height: 680 });
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.waitForFunction((s) => matchMedia(`(prefers-color-scheme: ${s})`).matches, scheme);
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: path.join(REPO_ROOT, 'design/screens/b5', `${name}-${scheme}.png`) });
  }
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'no-preference' });
}

/** @param {Page} kit */
async function waitForCounts(kit) {
  await expect(kit.locator('.n-kit-size .n-skeleton-line')).toHaveCount(0, { timeout: 20_000 });
}

test.describe('full kit (page access granted)', () => {
  test('T-09.2 T-09.4 T-09.6 T-10.4 records after Reload, hides secrets, zips every file and copies the index', async ({ kitContext, server }) => {
    test.setTimeout(90_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const { kit, sw, tabId } = await openKit(context, server.port, { choices: { reload: true } });
    await expect(kit.getByRole('heading', { name: 'Copy for agent' })).toBeVisible();
    await expect(kit.getByText('Fernway Test Shop')).toBeVisible();
    await waitForCounts(kit);
    await expect(kit.locator('#k-row-text')).toBeFocused();
    await expect(kit.getByRole('switch', { name: 'Reload the page and record from the start' })).toBeChecked();
    await expect(kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' })).toBeChecked();
    await shoot(kit, 'kit-checklist');

    await kit.getByRole('button', { name: 'Make kit' }).click();
    await expect(kit.getByRole('heading', { name: 'Making your kit' })).toBeVisible();
    await expect(kit.getByText('Reloading and recording')).toBeVisible();
    await shoot(kit, 'kit-working');

    await expect(kit.getByRole('heading', { name: 'Your kit is ready.' })).toBeVisible({ timeout: 60_000 });
    await shoot(kit, 'kit-done');

    // The debugger is detached when Done shows (T-09.4).
    expect(await isDetached(kit, tabId)).toBe(true);
    // Every command sent is in CDP_METHODS (T-09.6).
    const sent = /** @type {string[]} */ (await kit.evaluate(() => /** @type {any} */ (globalThis).__thimbleTest.sent));
    const { CDP_METHODS } = await import('../src/shared/constants.js');
    for (const m of sent) expect(CDP_METHODS).toContain(m);
    expect(sent).toContain('Page.reload');

    const [item] = await pollUntil(async () => {
      const list = await downloads(sw);
      return list.length > 0 && list[0].state === 'complete' ? list : null;
    }, { message: 'the kit download did not complete', timeoutMs: 20_000 });
    // Playwright saves downloads under its own GUID names, so the name Thimble asked Chrome for is
    // read from the test hook.
    const asked = /** @type {{ filename: string, url: string, saveAs: boolean, conflictAction: string }[]} */ (
      await kit.evaluate(() => /** @type {any} */ (globalThis).__thimbleTest.downloads));
    expect(asked).toHaveLength(1);
    expect(asked[0]?.filename).toMatch(/^thimble\/thimble-kit-127\.0\.0\.1-\d{8}-\d{4}\.zip$/);
    expect(asked[0]?.url).toMatch(/^blob:chrome-extension:/);
    expect(asked[0]?.saveAs).toBe(false);
    expect(asked[0]?.conflictAction).toBe('uniquify');
    const zip = await readFile(item.filename);
    const files = unzip(zip);
    const names = files.map((f) => f.name);
    expect(names).toEqual(['INDEX.md', 'page-outline.yaml', 'page.html', 'loaded.har.json', 'page-errors.jsonl', 'media.json', 'storage-keys.json', 'styles.json', 'screenshot.png']);
    expect(files.find((f) => f.name === 'screenshot.png')?.method).toBe(0);

    /** @type {Record<string, string>} */
    const text = Object.fromEntries(files.filter((f) => f.name !== 'screenshot.png').map((f) => [f.name, f.data.toString('utf8')]));
    for (const [name, body] of Object.entries(text)) {
      for (const secret of SECRETS) expect(body, `${name} must not contain ${secret}`).not.toContain(secret);
    }

    // Requests recorded after Reload, with the API body and hidden headers (T-09.2).
    const har = JSON.parse(text['loaded.har.json'] ?? '{}');
    expect(har.log.version).toBe('1.2');
    const api = har.log.entries.find((/** @type {any} */ e) => e.request.url.includes('/api/product.json') && e._thimble.source === 'network');
    expect(api, 'the API call is recorded').toBeTruthy();
    expect(api._thimble.body).toBe('included');
    expect(api.request.url).toContain('access_token=[hidden]');
    expect(api.request.headers.find((/** @type {any} */ h) => h.name.toLowerCase() === 'authorization')?.value).toBe('[hidden]');
    const body = JSON.parse(api.response.content.text);
    expect(body.session_id).toBe('[hidden]');
    expect(body.note).toBe('signed [hidden jwt]');
    expect(body.price).toBe(2200);

    expect(text['page-errors.jsonl']).toContain('boom from page');
    expect(text['page-errors.jsonl']).toContain('/api/missing → 404');
    const storage = JSON.parse(text['storage-keys.json'] ?? '{}');
    expect(storage.localStorage.map((/** @type {any} */ s) => s.key)).toContain('cart-token');
    expect(storage.cookies.map((/** @type {any} */ c) => c.name)).toContain('sid');
    expect(text['page.html']).toContain('value="[hidden]"');
    expect(text['page.html']).toContain('Ethiopia Guji Hambela Natural');
    expect(text['page-outline.yaml']).toContain('heading "Ethiopia Guji Hambela Natural" [level=1] [ref=e');
    expect(text['page-outline.yaml']).toContain('iframe "Store chat" [cross-origin, from localhost');
    const media = JSON.parse(text['media.json'] ?? '{}');
    expect(media.items.some((/** @type {any} */ m) => m.url.endsWith('/img/bag.png') && m.alt === 'Bag of coffee, front')).toBe(true);
    expect(media.items.some((/** @type {any} */ m) => m.kind === 'download' && m.url.endsWith('brew-guide.pdf'))).toBe(true);
    expect(text['INDEX.md']).toContain('# Thimble kit: Fernway Test Shop');
    expect(text['INDEX.md']).toContain('**Recorded from a fresh load:** yes');
    expect(text['INDEX.md']).toContain('## Hidden for safety');

    // The index on the clipboard names the zip's absolute path (T-09.3).
    const clip = await kit.evaluate(() => navigator.clipboard.readText());
    expect(clip).toContain('# Thimble kit: Fernway Test Shop');
    expect(clip).toContain(`Kit file: ${item.filename}`);
    expect(clip.length).toBeLessThanOrEqual(3000);
    await expect(kit.getByText('The index is on your clipboard. Paste it into your AI agent.')).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Copy the index again' })).toBeFocused();
    if (process.env['THIMBLE_KIT_SAMPLE']) {
      await writeFile(process.env['THIMBLE_KIT_SAMPLE'], zip);
    }
  });

  test('T-09.5 Chrome bar Cancel stops at once: Stopped screen and no download', async ({ kitContext, server }) => {
    test.setTimeout(60_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const { kit, sw, tabId } = await openKit(context, server.port, { choices: { reload: true } });
    await waitForCounts(kit);
    await kit.getByRole('button', { name: 'Make kit' }).click();
    await expect(kit.locator('.k-step[data-state="current"]', { hasText: 'Reloading and recording' })).toBeVisible({ timeout: 20_000 });
    await kit.evaluate((id) => /** @type {any} */ (globalThis).__thimbleTest.cancelBar(id), tabId);
    await expect(kit.getByRole('heading', { name: 'Thimble stopped' })).toBeVisible();
    await expect(kit.getByText('You closed Chrome’s bar, so Thimble stopped. Nothing was saved.')).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Try again' })).toBeFocused();
    await shoot(kit, 'kit-stopped');
    await kit.waitForTimeout(500);
    expect(await downloads(sw)).toHaveLength(0);
    expect(await isDetached(kit, tabId)).toBe(true);
  });

  test('Cancel in the kit window goes back to the checklist and saves nothing', async ({ kitContext, server }) => {
    test.setTimeout(60_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const { kit, sw } = await openKit(context, server.port, { choices: { reload: true } });
    await waitForCounts(kit);
    await kit.getByRole('button', { name: 'Make kit' }).click();
    await expect(kit.locator('.k-step[data-state="current"]', { hasText: 'Reloading and recording' })).toBeVisible({ timeout: 20_000 });
    await kit.keyboard.press('Escape');
    await expect(kit.getByText('Stopped. Nothing was saved.')).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Make kit' })).toBeVisible();
    expect(await downloads(sw)).toHaveLength(0);
  });
});

test.describe('basic kit (no page access)', () => {
  test.use(/** @type {any} */ ({ full: false }));

  test('T-08.1 access screen, then a basic kit with timing-only requests and no errors file', async ({ kitContext, server }) => {
    test.setTimeout(60_000);
    const context = /** @type {BrowserContext} */ (kitContext);
    const { kit, sw } = await openKit(context, server.port);
    await expect(kit.getByRole('button', { name: 'Allow access' })).toBeFocused();
    await expect(kit.getByText('Read and change all your data on all websites', { exact: false })).toBeVisible();
    await shoot(kit, 'kit-access');
    await kit.getByRole('button', { name: 'Make a basic kit' }).click();
    await expect(kit.getByText('Basic kit: Thimble does not have page access.')).toBeVisible();
    await expect(kit.locator('#k-row-errors')).toBeDisabled();
    await expect(kit.getByText('Needs page access')).toBeVisible();
    await expect(kit.getByRole('switch', { name: 'Reload the page and record from the start' })).toHaveCount(0);
    await waitForCounts(kit);
    await shoot(kit, 'kit-checklist-basic');
    await kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' }).click();
    await expect(kit.getByText('The kit will contain your login details. Do not share it.')).toBeVisible();
    await kit.getByRole('switch', { name: 'Hide passwords, keys and cookies' }).click();
    await kit.getByRole('button', { name: 'Make kit' }).click();
    await expect(kit.getByRole('heading', { name: 'Your kit is ready.' })).toBeVisible({ timeout: 40_000 });
    await expect(kit.getByText('Not included in a basic kit')).toBeVisible();
    await shoot(kit, 'kit-done-basic');

    const [item] = await pollUntil(async () => {
      const list = await downloads(sw);
      return list.length > 0 && list[0].state === 'complete' ? list : null;
    }, { message: 'the kit download did not complete', timeoutMs: 20_000 });
    const files = unzip(await readFile(item.filename));
    const names = files.map((f) => f.name);
    expect(names).not.toContain('page-errors.jsonl');
    expect(names).toContain('screenshot.png');
    const har = JSON.parse(files.find((f) => f.name === 'loaded.har.json')?.data.toString('utf8') ?? '{}');
    expect(har.log.entries.length).toBeGreaterThan(0);
    for (const e of har.log.entries) expect(e._thimble.source).toBe('timing');
    const index = files.find((f) => f.name === 'INDEX.md')?.data.toString('utf8') ?? '';
    expect(index).toContain('basic kit: made without page access');
    for (const f of files) {
      if (f.name === 'screenshot.png') continue;
      for (const secret of SECRETS) expect(f.data.toString('utf8'), `${f.name} must not contain ${secret}`).not.toContain(secret);
    }
    const storage = JSON.parse(files.find((f) => f.name === 'storage-keys.json')?.data.toString('utf8') ?? '{}');
    expect('cookies' in storage).toBe(false);
  });

  test('T-08.4 an old or wrong link shows "out of date" and touches no tab', async ({ kitContext, server }) => {
    const context = /** @type {BrowserContext} */ (kitContext);
    const { kit } = await openKit(context, server.port, { nonce: '00000000-0000-0000-0000-000000000000' });
    await expect(kit.getByText('This window is out of date. Click the Thimble button and choose Copy for agent again.')).toBeVisible();
    await expect(kit.getByRole('button', { name: 'Close' })).toBeFocused();
    await shoot(kit, 'kit-error');
  });
});
