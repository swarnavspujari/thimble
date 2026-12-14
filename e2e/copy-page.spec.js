// @ts-check
/**
 * Copy page and copy this part through the service worker (contracts sections 2.1 and 2.2;
 * stories T-01, T-02, T-03). Commands are pressed through the test hook of the build.
 */

import {
  INLINE_ARTICLE, allowClipboard, lastCopy, pressCommand, readClipboard, setSettings,
  startPageServer, stopWorker, toastCount, waitForClipboard, waitForLast, writeClipboard,
} from './copy-support.js';
import { expect, test } from './fixtures.js';
import { openExtensionPage } from './driver.js';
import { pollUntil } from './util.js';

/** The first paragraph of the article: what the picker tests click. */
const PART_TEXT = 'Pour-over brewing gives a clean cup';

/**
 * Moves the pointer over the first paragraph and clicks it, like a person choosing a part.
 * @param {import('@playwright/test').Page} page
 */
async function clickPart(page) {
  const box = await page.locator('article p').first().boundingBox();
  if (!box) throw new Error('the paragraph has no box');
  await page.mouse.move(box.x + 20, box.y + box.height / 2);
  await page.mouse.click(box.x + 20, box.y + box.height / 2);
}

/** @type {Awaited<ReturnType<typeof startPageServer>>} */
let server;
test.beforeAll(async () => {
  server = await startPageServer({ '/article.html': INLINE_ARTICLE });
});
test.afterAll(async () => { await server.close(); });

test('T-02.1 the copy-page command puts the page text on the clipboard and shows the toast', async ({ context, page, serviceWorker }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  const heading = (await page.locator('h1').first().innerText()).trim();
  const paragraph = (await page.locator('p').first().innerText()).trim().slice(0, 40);

  await pressCommand(serviceWorker, page, 'copy-page');
  const text = await waitForClipboard(page, (t) => t.includes(heading), 'the heading is on the clipboard');
  expect(text).toContain(paragraph);

  const last = await waitForLast(serviceWorker, undefined);
  expect(last.text).toBe(text);
  expect(last.summary.kind).toBe('page');
  expect(last.summary.copied).toBe(true);
  expect(last.summary.words).toBeGreaterThan(5);
  expect(last.url).toBe(server.url('/article.html'));
  await pollUntil(async () => (await toastCount(page)) === 1, { message: 'the toast is in the page' });
});

test('T-02.2 the toast host keeps its shadow root closed and the page keeps its focus', async ({ context, page, serviceWorker }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await page.evaluate(() => { document.body.insertAdjacentElement('afterbegin', Object.assign(document.createElement('input'), { id: 'mine' })); });
  await page.locator('#mine').focus();
  await pressCommand(serviceWorker, page, 'copy-page');
  await pollUntil(async () => (await toastCount(page)) === 1, { message: 'the toast is in the page' });
  const state = await page.evaluate(() => ({
    shadowRoot: document.querySelector('thimble-ui')?.shadowRoot ?? null,
    focused: document.activeElement?.id,
  }));
  expect(state.shadowRoot).toBeNull();
  expect(state.focused).toBe('mine');
});

test('T-02.5 with the message off a good copy shows no toast; a blocked clipboard still shows one', async ({ context, page, serviceWorker }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await setSettings(serviceWorker, { showToast: false });
  await pressCommand(serviceWorker, page, 'copy-page');
  const first = await waitForLast(serviceWorker, undefined);
  expect(first.summary.copied).toBe(true);
  expect(await toastCount(page)).toBe(0);

  await serviceWorker.evaluate(() => /** @type {any} */ (globalThis).__thimbleTest.failClipboard(true));
  await pressCommand(serviceWorker, page, 'copy-page');
  const second = await waitForLast(serviceWorker, first.id);
  expect(second.summary.copied).toBe(false);
  await pollUntil(async () => (await toastCount(page)) === 1, { message: 'the blocked-copy toast is in the page' });
});

test('T-01.9 the worker clipboard failing leaves the clipboard alone and keeps the text for the Copy button', async ({ context, page, serviceWorker }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await writeClipboard(page, 'SENTINEL');
  await serviceWorker.evaluate(() => /** @type {any} */ (globalThis).__thimbleTest.failClipboard(true));
  await pressCommand(serviceWorker, page, 'copy-page');
  const last = await waitForLast(serviceWorker, undefined);
  expect(last.summary.copied).toBe(false);
  expect(last.text.length).toBeGreaterThan(20);
  expect(await readClipboard(page)).toBe('SENTINEL');
});

test('the popup path answers { ok, summary } and writes the clipboard', async ({ context, page, serviceWorker, extensionId }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  const tabId = await serviceWorker.evaluate(async (url) => (await chrome.tabs.query({ url })).at(0)?.id ?? -1, server.url('/article.html'));
  const popup = await openExtensionPage(context, extensionId, 'src/popup/popup.html');
  const reply = await popup.evaluate((id) => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: id }), tabId);
  expect(reply.ok).toBe(true);
  expect(reply.summary.kind).toBe('page');
  expect(reply.summary.words).toBeGreaterThan(5);
  const last = await lastCopy(serviceWorker);
  expect(last.id).toBe(reply.summary.id);
  await page.bringToFront();
  await waitForClipboard(page, (t) => t === last.text, 'the clipboard holds the copy');
});

test('a page cannot ask for the last copy of another tab or send forged messages', async ({ context, page, serviceWorker, extensionId }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await pressCommand(serviceWorker, page, 'copy-page');
  const last = await waitForLast(serviceWorker, undefined);
  // From the tab itself (isolated world of the extension is not reachable from the test, so ask from an extension page that
  // is not a page-kind sender): get-last-text is for page senders only.
  const popup = await openExtensionPage(context, extensionId, 'src/popup/popup.html');
  const reply = await popup.evaluate((copyId) => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'page/get-last-text', copyId }), last.id);
  expect(reply.ok).toBe(false);
  expect(reply.error.code).toBe('E_FORBIDDEN_SENDER');
  const forged = await popup.evaluate(() => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: 1, extra: true }));
  expect(forged.error.code).toBe('E_BAD_MESSAGE');
});

test('T-03 the copy-part command starts the picker, a click copies only that part', async ({ context, page, serviceWorker }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await pressCommand(serviceWorker, page, 'copy-part');
  await clickPart(page);
  const text = await waitForClipboard(page, (t) => t.includes(PART_TEXT), 'the part text is on the clipboard');
  expect(text).not.toContain('Copyright Example Roasters');
  expect(text).not.toContain('Bloom');
  const last = await waitForLast(serviceWorker, undefined);
  expect(last.summary.kind).toBe('part');
  expect(last.text).toBe(text);
  expect(await serviceWorker.evaluate(async () => (await chrome.storage.session.get('pick')).pick)).toBeUndefined();
});

test('page/picked with a stale or foreign id copies nothing', async ({ context, page, serviceWorker, extensionId }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await writeClipboard(page, 'SENTINEL');
  const popup = await openExtensionPage(context, extensionId, 'src/popup/popup.html');
  // A popup is not a page sender, so the worker refuses before it looks at the ticket.
  const reply = await popup.evaluate(() => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'page/picked', pickId: '123e4567-e89b-12d3-a456-426614174000', snapshot: {} }));
  expect(reply.error.code).toBe('E_FORBIDDEN_SENDER');
  expect(await lastCopy(serviceWorker)).toBeUndefined();
  expect(await readClipboard(page)).toBe('SENTINEL');
});

test('a worker restart between ui/copy-part and page/picked still copies', async ({ context, page, serviceWorker, extensionId }) => {
  await allowClipboard(context, server.origin);
  await page.goto(server.url('/article.html'));
  await pressCommand(serviceWorker, page, 'copy-part');
  const pick = /** @type {any} */ (await serviceWorker.evaluate(async () => (await chrome.storage.session.get('pick')).pick));
  expect(pick.pickId).toMatch(/^[0-9a-f-]{36}$/);

  await stopWorker(context, page);

  await clickPart(page); // the page script wakes a new worker with page/picked
  const text = await waitForClipboard(page, (t) => t.includes(PART_TEXT), 'the part was copied after the restart');
  expect(text).not.toContain('Copyright Example Roasters');
  // The old worker object is dead; read the storage from an extension page instead.
  const view = await openExtensionPage(context, extensionId, 'src/options/options.html');
  const last = /** @type {any} */ (await pollUntil(
    () => view.evaluate(async () => (await chrome.storage.session.get('last')).last),
    { message: 'the new worker stored the copy' },
  ));
  expect(last.summary.kind).toBe('part');
  expect(last.text).toBe(text);
});
