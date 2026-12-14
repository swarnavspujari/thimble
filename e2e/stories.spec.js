// @ts-check
/**
 * Stories end to end with the REAL service worker, text engine and page scripts: the popup, the
 * result page and the welcome page talk to the worker of the test build. Only one thing is
 * stubbed: `chrome.tabs.query` in the popup answers the fixture tab (a test cannot click the
 * toolbar button, and the popup opened as a tab would otherwise see itself as the active tab).
 */

import fs from 'node:fs/promises';
import { allowClipboard, lastCopy, pressCommandOnTab, readClipboard, setSettings, toastCount, waitForClipboard, waitForLast, writeClipboard } from './copy-support.js';
import { blockUnreadableFrames, comparable, expectedText, noHash, serveFixture } from './fixture-pages.js';
import { expect, test } from './fixtures.js';
import { pollUntil } from './util.js';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */
/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

/**
 * Opens a fixture page in a tab of its own.
 * @param {BrowserContext} context
 * @param {Worker} sw
 * @param {string} name
 * @param {{ html?: string }} [opts]
 * @returns {Promise<{ page: Page, url: string, tab: chrome.tabs.Tab }>}
 */
async function openFixture(context, sw, name, opts = {}) {
  const url = await serveFixture(context, name, opts);
  await blockUnreadableFrames(sw, name);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await allowClipboard(context, new URL(url).origin);
  await page.goto(url, { waitUntil: 'load' });
  if (name === 'huge') await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
  const tab = await pollUntil(
    () => sw.evaluate(async (u) => (await chrome.tabs.query({})).find((t) => (t.url ?? '').split('#')[0] === u) ?? null, noHash(url)),
    { message: `no tab for ${url}` },
  );
  return { page, url, tab };
}

/**
 * Opens the real popup for `tab`. The popup's sendMessage calls are timed in `window.__timing`.
 * @param {BrowserContext} context
 * @param {string} extensionId
 * @param {chrome.tabs.Tab} tab
 * @returns {Promise<Page>}
 */
async function openPopup(context, extensionId, tab) {
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 340, height: 600 });
  await popup.addInitScript((t) => {
    const w = /** @type {any} */ (window);
    w.__timing = [];
    chrome.tabs.query = /** @type {any} */ (async () => [t]);
    const send = chrome.runtime.sendMessage.bind(chrome.runtime);
    chrome.runtime.sendMessage = /** @type {any} */ (async (/** @type {any} */ msg) => {
      const started = performance.now();
      const reply = await send(msg);
      w.__timing.push({ type: msg.type, ms: performance.now() - started });
      return reply;
    });
  }, tab);
  await popup.goto(`chrome-extension://${extensionId}/src/popup/popup.html`);
  return popup;
}

const status = (/** @type {Page} */ popup) => popup.getByRole('status');

/** @param {Page} popup @param {string} type @returns {Promise<number>} */
const timeOf = (popup, type) => pollUntil(
  () => popup.evaluate((t) => /** @type {any} */ (window).__timing.find((/** @type {any} */ x) => x.type === t)?.ms ?? null, type),
  { message: `no ${type} reply` },
);

test('T-01.1 T-01.2 opening the popup on article.html copies expected/article.md and says so', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'article');
  await writeClipboard(page, 'SENTINEL');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  expect(await timeOf(popup, 'ui/copy-page')).toBeLessThan(1000);
  await page.bringToFront();
  const text = await waitForClipboard(page, (t) => t !== 'SENTINEL', 'the copy is on the clipboard');
  expect(comparable(text)).toBe(comparable(expectedText('article')));
  const last = await lastCopy(serviceWorker);
  expect(last.text).toBe(text);
  expect(last.url).toBe(tab.url);
  expect(new Date(last.summary.at).toISOString()).toBe(last.summary.at);
  await expect(status(popup)).toContainText(`Copied ${last.summary.words.toLocaleString('en-US')} words. Paste it into your AI.`);
  await expect(status(popup)).toContainText(/About [\d,]+ tokens/);
});

test('T-01.5 on canvas-only.html the popup says the page is a picture and Copy for agent stays on', async ({ context, serviceWorker, extensionId }) => {
  const { tab } = await openFixture(context, serviceWorker, 'canvas-only');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('This page draws its text as a picture, so there is no text to copy.');
  const agent = popup.getByRole('button', { name: /Copy for agent/ });
  await expect(agent).toBeVisible();
  await expect(agent).not.toHaveAttribute('aria-disabled', 'true');
});

test('T-01.6 huge.html: the copy completes within 5 s, ends with the cut note and warns', async ({ context, serviceWorker, extensionId }) => {
  test.setTimeout(120_000);
  const { page, tab } = await openFixture(context, serviceWorker, 'huge');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.', { timeout: 20_000 });
  const ms = await timeOf(popup, 'ui/copy-page');
  expect(ms).toBeLessThan(5000);
  // The popup shows the first two warning lines in table order (screens.md); W_TRUNCATED is in
  // the summary, and the result page lists every line.
  const last = await lastCopy(serviceWorker);
  expect(last.summary.warnings).toContain('W_TRUNCATED');
  const result = await context.newPage();
  await result.goto(`chrome-extension://${extensionId}/src/result/result.html?id=${last.id}`);
  await expect(result.getByText('This page is very long. Thimble copied the first part.')).toBeVisible();
  await page.bringToFront();
  const text = await readClipboard(page);
  expect(text.trimEnd().endsWith('*Thimble stopped reading here: the page is very large.*')).toBe(true);
});

test('T-01.7 iframes.html: same-origin frame text, the unreadable-frame line and the status note', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'iframes');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  const last = await lastCopy(serviceWorker);
  await page.bringToFront();
  const text = await waitForClipboard(page, (t) => t === last.text, 'the copy is on the clipboard');
  expect(text).toMatch(/\[Embedded part from [a-z.]+: Thimble can't read it\]/);
  const expected = expectedText('iframes');
  for (const line of expected.split('\n').filter((l) => /Thimble can't read it/.test(l))) expect(text).toContain(line);
  await expect(status(popup)).toContainText(/\d+ embedded parts? could not be read\./);
});

test('T-01.8 shadow-components.html: text inside a closed shadow root is copied', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'shadow-components');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  await page.bringToFront();
  const text = await waitForClipboard(page, (t) => t.includes('Desk lamps'), 'the copy is on the clipboard');
  // The lamp cards live in closed shadow roots on the fixture page.
  expect(await page.evaluate(() => document.body.innerText.includes('Pivot Task Light'))).toBe(false);
  expect(text).toContain('Pivot Task Light');
});

test('T-01.10 a second open within 120 s on the same page does not copy again and shows Recent', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'article');
  const first = await openPopup(context, extensionId, tab);
  await expect(status(first)).toContainText('Paste it into your AI.');
  await first.close();
  await page.bringToFront();
  await writeClipboard(page, 'SENTINEL');
  const second = await openPopup(context, extensionId, tab);
  await expect(status(second)).toContainText(/from this page (just now|.* ago)\./);
  await page.bringToFront();
  expect(await readClipboard(page)).toBe('SENTINEL');
});

test('T-01.11 with copyOnOpen off the popup copies nothing until Copy page', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'article');
  await setSettings(serviceWorker, { copyOnOpen: false });
  const popup = await openPopup(context, extensionId, tab);
  await expect(popup.getByRole('button', { name: /Copy page/ })).toBeVisible();
  expect(await lastCopy(serviceWorker)).toBeUndefined();
  await popup.getByRole('button', { name: /Copy page/ }).click();
  const last = await waitForLast(serviceWorker, undefined);
  await page.bringToFront();
  await waitForClipboard(page, (t) => t === last.text, 'Copy page wrote the clipboard');
});

test('T-01.12 the extension pages make no network request', async ({ context, serviceWorker, extensionId }) => {
  /** @type {string[]} */
  const fromExtension = [];
  context.on('request', (r) => {
    let origin = '';
    try {
      origin = r.frame().url();
    } catch {
      origin = '';
    }
    if (origin.startsWith('chrome-extension://') && !r.url().startsWith('chrome-extension://')) fromExtension.push(r.url());
  });
  const { tab } = await openFixture(context, serviceWorker, 'shopify-product');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  const last = await lastCopy(serviceWorker);
  const result = await context.newPage();
  await result.goto(`chrome-extension://${extensionId}/src/result/result.html?id=${last.id}`);
  await expect(result.getByRole('region', { name: 'Copied text' })).toContainText('Ethiopia Guji Hambela Natural');
  expect(fromExtension).toEqual([]);
});

test('T-06 the result page shows the real copy and re-renders it with Links off', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'article');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  await popup.getByRole('button', { name: 'See what was copied' }).click();
  const result = await pollUntil(
    () => context.pages().find((p) => p.url().includes('/src/result/result.html')) ?? null,
    { message: 'the result page did not open' },
  );
  const last = await lastCopy(serviceWorker);
  const pre = result.getByRole('region', { name: 'Copied text' });
  await expect(pre).toHaveText(last.text, { useInnerText: false });
  const LINK = /(?<!!)\[[^\]\n]*\]\(https?:/;
  expect(last.text).toMatch(LINK);
  await result.getByRole('switch', { name: 'Links' }).click();
  await expect.poll(() => pre.evaluate((n) => n.textContent ?? '')).not.toMatch(LINK);
  await page.bringToFront();
  const text = await waitForClipboard(page, (t) => !LINK.test(t) && t.includes('#'), 'Links off copied again');
  expect(text).toBe(await pre.evaluate((n) => n.textContent ?? ''));
});

test('T-07.3 a title of ../../etc/passwd gives a file inside Downloads/thimble/', async ({ context, serviceWorker, extensionId }) => {
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>../../etc/passwd</title></head>'
    + '<body><main><h1>../../etc/passwd</h1><p>A page with an unkind title, written to test file names.</p></main></body></html>';
  const { tab } = await openFixture(context, serviceWorker, 'article', { html });
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  const last = await lastCopy(serviceWorker);
  const result = await context.newPage();
  // Records what the page asks Chrome to save (Playwright renames the saved file itself).
  await result.addInitScript(() => {
    const original = chrome.downloads.download.bind(chrome.downloads);
    chrome.downloads.download = /** @type {any} */ ((/** @type {any} */ o) => {
      /** @type {any} */ (window).__download = { ...o };
      return original(o);
    });
  });
  await result.goto(`chrome-extension://${extensionId}/src/result/result.html?id=${last.id}`);
  await result.getByRole('button', { name: 'Save as file' }).click();
  await expect(result.getByRole('status')).toHaveText(/^Saved to Downloads\/thimble\//, { timeout: 15_000 });
  const item = await serviceWorker.evaluate(async () => (await chrome.downloads.search({}))[0]);
  const asked = await result.evaluate(() => /** @type {any} */ (window).__download);
  expect(asked.filename).toMatch(/^thimble\/[a-z0-9][a-z0-9-]{0,59}-\d{4}-\d{2}-\d{2}\.md$/);
  expect(asked.filename).not.toContain('..');
  expect((await fs.readFile(item.filename)).toString('utf8')).toBe(last.text);
});

test('T-10.2 secrets.html: no secret on the clipboard, one marker per secret, and the count', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'secrets');
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Paste it into your AI.');
  const last = await lastCopy(serviceWorker);
  await page.bringToFront();
  const text = await waitForClipboard(page, (t) => t === last.text, 'the copy is on the clipboard');
  expect(comparable(text)).toBe(comparable(expectedText('secrets')));
  const markers = (text.match(/\[hidden[ %]/g) ?? []).length + (text.match(/\(hidden\)/g) ?? []).length;
  expect(last.summary.secretsHidden).toBeGreaterThan(0);
  expect(markers).toBeGreaterThanOrEqual(last.summary.secretsHidden);
  await expect(status(popup)).toContainText(/secrets? (was|were) hidden/);
});

test('T-12.1 installing opens exactly one welcome tab', async ({ context, serviceWorker }) => {
  const welcome = await pollUntil(
    () => serviceWorker.evaluate(async () => {
      const tabs = (await chrome.tabs.query({})).filter((t) => (t.url ?? '').endsWith('/src/welcome/welcome.html'));
      return tabs.length > 0 ? tabs.length : null;
    }),
    { message: 'no welcome tab' },
  );
  expect(welcome).toBe(1);
  expect(context.pages().filter((p) => p.url().endsWith('/src/welcome/welcome.html')).length).toBeLessThanOrEqual(1);
});

test('T-03 Copy this part from the popup starts the picker; a click copies only that part', async ({ context, serviceWorker, extensionId }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'article');
  await setSettings(serviceWorker, { copyOnOpen: false });
  const popup = await openPopup(context, extensionId, tab);
  await popup.getByRole('button', { name: /Copy this part/ }).click();
  await page.bringToFront();
  await pollUntil(() => page.evaluate(() => document.querySelectorAll('thimble-ui').length > 0), { message: 'the picker did not start' });
  const target = page.locator('main p, article p').first();
  const want = (await target.innerText()).trim().slice(0, 30);
  const box = await target.boundingBox();
  if (!box) throw new Error('no paragraph box');
  await page.mouse.move(box.x + 10, box.y + box.height / 2);
  await page.mouse.click(box.x + 10, box.y + box.height / 2);
  const last = await waitForLast(serviceWorker, undefined);
  expect(last.summary.kind).toBe('part');
  expect(last.text).toContain(want);
});

test('T-02.1 Alt+Shift+C on article.html writes expected/article.md and shows the copied toast', async ({ context, serviceWorker }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'article');
  await writeClipboard(page, 'SENTINEL');
  await pressCommandOnTab(serviceWorker, /** @type {number} */ (tab.id), 'copy-page');
  const text = await waitForClipboard(page, (t) => t !== 'SENTINEL', 'the copy is on the clipboard');
  expect(comparable(text)).toBe(comparable(expectedText('article')));
  await pollUntil(async () => (await toastCount(page)) === 1, { message: 'the toast is in the page' });
  const last = await lastCopy(serviceWorker);
  // The toast lives in a closed shadow root; its words come from the same summary.
  expect(last.summary.copied).toBe(true);
  expect(last.text).toBe(text);
});

test('T-03.3 Alt+Shift+X, then a click on the specs block copies the Specs section as one part', async ({ context, serviceWorker }) => {
  const { page, tab } = await openFixture(context, serviceWorker, 'shopify-product');
  await writeClipboard(page, 'SENTINEL');
  await pressCommandOnTab(serviceWorker, /** @type {number} */ (tab.id), 'copy-part');
  // Point at the first spec line (the pointer snaps to the line), widen once with ↑ to the specs
  // block, copy.
  const label = page.locator('.product-specs__label').first();
  await label.scrollIntoViewIfNeeded();
  const box = await label.boundingBox();
  if (!box) throw new Error('no specs label box');
  await page.mouse.move(box.x + 4, box.y + box.height / 2);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  const text = await waitForClipboard(page, (t) => t !== 'SENTINEL', 'the part is on the clipboard');
  const body = text.replace(/^---\n[\s\S]*?\n---\n\n/, '');
  const expected = expectedText('shopify-product');
  const section = /## Specs\n\n([\s\S]*?)\n\n## /.exec(expected)?.[1] ?? '';
  expect(section).not.toBe('');
  expect(body.trim()).toBe(section.trim());
  expect(text).toMatch(/^part: "Section · \d+ words"$/m);
});

/** A list that renders 40 of its 1,240 rows at a time (as B1's gather spec). */
const VIRTUAL_LIST = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Long list</title>
<style>body { margin: 0; font: 14px sans-serif; } .row { height: 30px; display: flex; gap: 8px; align-items: center; }</style>
</head><body><main>
<h1>Results</h1>
<div id="scroller" style="height:600px;overflow:auto;border:1px solid #888">
  <div id="spacer" style="position:relative"><div id="rows" style="position:absolute;left:0;right:0;top:0"></div></div>
</div>
<p style="height:2000px">After the list.</p>
</main>
<script>
  const N = 1240, H = 30, WIN = 40;
  const scroller = document.getElementById('scroller');
  const rows = document.getElementById('rows');
  document.getElementById('spacer').style.height = (N * H) + 'px';
  function render() {
    const start = Math.max(0, Math.floor(scroller.scrollTop / H) - 5);
    rows.style.top = (start * H) + 'px';
    const list = [];
    for (let i = start; i < Math.min(N, start + WIN); i++) {
      const d = document.createElement('div'); d.className = 'row';
      const a = document.createElement('a'); a.href = '/item/' + i; a.textContent = 'Item ' + i;
      const s = document.createElement('span'); s.textContent = 'costs $' + (i * 3) + '.00';
      d.append(a, s); list.push(d);
    }
    rows.replaceChildren(...list);
  }
  scroller.addEventListener('scroll', render);
  render();
</script></body></html>`;

test('T-05.1 Gather all rows from the popup copies all 1,240 rows once, in order', async ({ context, serviceWorker, extensionId }) => {
  test.setTimeout(150_000);
  const { page, tab } = await openFixture(context, serviceWorker, 'article', { html: VIRTUAL_LIST });
  const popup = await openPopup(context, extensionId, tab);
  await expect(status(popup)).toContainText('Some rows are off screen.');
  const first = await lastCopy(serviceWorker);
  await popup.getByRole('button', { name: 'Gather all rows' }).click();
  await page.bringToFront();
  const last = await pollUntil(async () => {
    const l = await lastCopy(serviceWorker);
    return l && l.id !== first.id && l.summary.kind === 'gather' ? l : null;
  }, { message: 'no gathered copy', timeoutMs: 120_000, intervalMs: 500 });
  const items = [...String(last.text).matchAll(/\[Item (\d+)\]/g)].map((m) => Number(m[1]));
  expect(items.length).toBe(1240);
  expect(new Set(items).size).toBe(1240);
  expect(items).toEqual([...items].sort((a, b) => a - b));
  expect(last.summary.rows).toBeGreaterThanOrEqual(1240);
});
