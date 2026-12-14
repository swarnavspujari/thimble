// @ts-check
/**
 * Pages Thimble may not read (story T-01 errors, T-02.4): the right message, the badge on the
 * command path, the error in the reply on the popup path, and no change to the clipboard.
 * Commands are pressed through the hook of the test build (e2e/build-extension.mjs).
 */

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ERROR_TEXT } from '../src/shared/errors.js';
import { LIMITS } from '../src/shared/constants.js';
import {
  INLINE_ARTICLE, allowClipboard, lastCopy, pressCommandOnTab, readClipboard, startPageServer,
  tabIdOf, toastCount, writeClipboard,
} from './copy-support.js';
import { openExtensionPage } from './driver.js';
import { expect, test } from './fixtures.js';
import { pollUntil } from './util.js';

/** @typedef {import('@playwright/test').Worker} Worker */

/**
 * @param {Worker} sw
 * @param {number} tabId
 * @returns {Promise<{ text: string, title: string }>}
 */
function badgeOf(sw, tabId) {
  return sw.evaluate(async (id) => ({
    text: await chrome.action.getBadgeText({ tabId: id }),
    title: await chrome.action.getTitle({ tabId: id }),
  }), tabId);
}

/**
 * Presses copy-page in a tab and checks the badge, then that it goes away after badgeMs.
 * @param {Worker} sw
 * @param {number} tabId
 * @param {string} message
 */
async function expectBadgeError(sw, tabId, message) {
  const normal = (await badgeOf(sw, tabId)).title;
  await pressCommandOnTab(sw, tabId, 'copy-page');
  expect(await badgeOf(sw, tabId)).toEqual({ text: '!', title: message });
  const color = await sw.evaluate((id) => chrome.action.getBadgeBackgroundColor({ tabId: id }), tabId);
  expect(color).toEqual([179, 38, 30, 255]); // #B3261E
  // It stays for about 4 s, then both return to normal.
  await pollUntil(async () => (await badgeOf(sw, tabId)).text === '', {
    message: 'the badge went away', timeoutMs: LIMITS.badgeMs + 3000,
  });
  expect((await badgeOf(sw, tabId)).title).toBe(normal);
}

test.describe('with a readable page next to it', () => {
  /** @type {Awaited<ReturnType<typeof startPageServer>>} */
  let server;
  test.beforeAll(async () => {
    server = await startPageServer({
      '/a.html': INLINE_ARTICLE,
      '/empty.html': '<!doctype html><title>Nothing</title><body></body>',
    });
  });
  test.afterAll(async () => { await server.close(); });

  test('T-02.4 chrome:// pages get the "!" badge with the error text, and the clipboard stays', async ({ context, page, serviceWorker }) => {
    await allowClipboard(context, server.origin);
    await page.goto(server.url('/a.html'));
    await writeClipboard(page, 'SENTINEL');
    const restricted = await context.newPage();
    await restricted.goto('chrome://version/');
    const tabId = await tabIdOf(serviceWorker, 'chrome://version/');
    await expectBadgeError(serviceWorker, tabId, ERROR_TEXT.E_RESTRICTED_PAGE);
    expect(await readClipboard(page)).toBe('SENTINEL');
    expect(await lastCopy(serviceWorker)).toBeUndefined();
  });

  test('the Chrome Web Store gets its own message', async ({ page, serviceWorker }) => {
    // The headless browser quits when it opens the Web Store, so the worker is told that this tab
    // shows the store (the hook of the test build). The URL rules themselves are in urls.test.js.
    await page.goto(server.url('/a.html'));
    const tabId = await tabIdOf(serviceWorker, page.url());
    await serviceWorker.evaluate(
      ({ id, url }) => /** @type {any} */ (globalThis).__thimbleTest.spoofUrl(id, url),
      { id: tabId, url: 'https://chromewebstore.google.com/detail/thimble/abcdefghijklmnopabcdefghijklmnop' },
    );
    await expectBadgeError(serviceWorker, tabId, ERROR_TEXT.E_WEB_STORE);
    expect(await toastCount(page)).toBe(0);
  });

  test('a new tab and about:blank say "Open a web page"', async ({ serviceWorker }) => {
    const tabId = await serviceWorker.evaluate(async () => (await chrome.tabs.query({ url: 'about:blank' })).at(0)?.id ?? -1);
    expect(tabId).toBeGreaterThanOrEqual(0);
    await expectBadgeError(serviceWorker, tabId, ERROR_TEXT.E_NO_PAGE);
  });

  test('a file:// page without file access says how to turn it on', async ({ context, serviceWorker }) => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'thimble-file-'));
    try {
      const file = path.join(dir, 'a.html');
      await writeFile(file, INLINE_ARTICLE);
      const url = pathToFileURL(file).href;
      // A real install starts without access to file URLs; the test browser allows them, so say no.
      await serviceWorker.evaluate(() => /** @type {any} */ (globalThis).__thimbleTest.setFileAccess(false));
      const filePage = await context.newPage();
      await filePage.goto(url);
      const tabId = await tabIdOf(serviceWorker, url);
      await expectBadgeError(serviceWorker, tabId, ERROR_TEXT.E_FILE_ACCESS);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test('a readable page with no text gets an error toast, not the badge', async ({ context, page, serviceWorker }) => {
    await allowClipboard(context, server.origin);
    await page.goto(server.url('/empty.html'));
    await writeClipboard(page, 'SENTINEL');
    const tabId = await tabIdOf(serviceWorker, server.url('/empty.html'));
    await pressCommandOnTab(serviceWorker, tabId, 'copy-page');
    await pollUntil(async () => (await toastCount(page)) === 1, { message: 'the error toast is in the page' });
    expect(await badgeOf(serviceWorker, tabId)).toMatchObject({ text: '' });
    expect(await readClipboard(page)).toBe('SENTINEL');
    expect(await lastCopy(serviceWorker)).toBeUndefined();
  });

  test('the popup path answers the error in the reply and changes nothing', async ({ context, page, serviceWorker, extensionId }) => {
    await allowClipboard(context, server.origin);
    await page.goto(server.url('/a.html'));
    await writeClipboard(page, 'SENTINEL');
    const restricted = await context.newPage();
    await restricted.goto('chrome://version/');
    const tabId = await tabIdOf(serviceWorker, 'chrome://version/');
    const popup = await openExtensionPage(context, extensionId, 'src/popup/popup.html');
    const reply = await popup.evaluate((id) => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: id }), tabId);
    expect(reply).toEqual({ ok: false, error: { code: 'E_RESTRICTED_PAGE', message: ERROR_TEXT.E_RESTRICTED_PAGE } });
    const gone = await popup.evaluate(() => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: 987654 }));
    expect(gone.error.code).toBe('E_TAB_CLOSED');
    expect(await readClipboard(page)).toBe('SENTINEL');
    expect((await badgeOf(serviceWorker, tabId)).text).toBe('');
  });
});
