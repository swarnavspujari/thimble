// @ts-check
/**
 * Popup (docs/product/screens.md S1; stories T-01 and T-14 for the popup). The service worker is
 * stubbed inside the page (see b4-helpers.js): these specs test what the popup sends and shows.
 */

import {
  COPY_ID,
  DEFAULT_COMMANDS,
  makeLast,
  pageUrl,
  seedStorage,
  stubChrome,
} from './b4-helpers.js';
import { expect, test } from './fixtures.js';

const GOOD_TAB = { id: 7, index: 3, url: 'https://fernway.coffee/products/ethiopia-guji-hambela' };

/** @param {Record<string, unknown>} [over] */
function copied(over = {}) {
  const { summary } = makeLast();
  return { ok: true, summary: { ...summary, words: 2140, tokens: 2763, secretsHidden: 0, warnings: [], ...over } };
}

/** @param {string} code */
const failure = (code) => ({ ok: false, error: { code, message: 'ignored' } });

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} extensionId
 * @param {import('./b4-helpers.js').StubConfig} stub
 */
async function openPopup(context, extensionId, stub) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 340, height: 600 });
  await stubChrome(page, { commands: DEFAULT_COMMANDS, tab: GOOD_TAB, ...stub });
  await page.goto(pageUrl(extensionId, 'popup/popup.html'));
  return page;
}

const status = (/** @type {import('@playwright/test').Page} */ page) => page.getByRole('status');
const calls = (/** @type {import('@playwright/test').Page} */ page) =>
  page.evaluate(() => /** @type {any} */ (window).__calls.map((/** @type {any} */ m) => m.type));

test.beforeEach(async ({ serviceWorker }) => {
  await seedStorage(serviceWorker, {});
});

test('T-01.2 the status card says exactly what was copied, with the token line', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, { replies: { 'ui/copy-page': copied() } });
  await expect(status(page)).toContainText('Copied 2,140 words. Paste it into your AI.');
  await expect(status(page)).toContainText('About 2,800 tokens');
  await expect(status(page).getByRole('button', { name: 'See what was copied' })).toBeVisible();
  expect(await calls(page)).toEqual(['ui/copy-page']);
  const sent = await page.evaluate(() => /** @type {any} */ (window).__calls[0]);
  expect(sent).toEqual({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: 7 });
});

test('S1 copying shows its line, then the long-page line after 1.5 s', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, { replies: { 'ui/copy-page': copied() }, delayMs: 2500 });
  await expect(status(page)).toHaveText('Copying this page…');
  await expect(status(page)).toHaveText('Still copying. This page is long.', { timeout: 3000 });
  await expect(status(page)).toContainText('Copied 2,140 words.', { timeout: 4000 });
});

test('S1 at most two warning lines, in table order, with Gather all rows', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, {
    replies: {
      'ui/copy-page': copied({
        warnings: ['W_ROWS_OFFSCREEN', 'W_SECRETS_HIDDEN', 'W_AI_INSTRUCTIONS'],
        secretsHidden: 3,
      }),
    },
  });
  await expect(status(page).locator('.status-warn')).toHaveText([
    '3 secrets were hidden.',
    'Some rows are off screen.',
  ]);
  await page.getByRole('button', { name: 'Gather all rows' }).click();
  await expect.poll(() => calls(page)).toContain('ui/gather');
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__closed)).toBe(true);
});

test('S1 the truncation warning is always one of the two lines', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, {
    replies: {
      'ui/copy-page': copied({
        warnings: ['W_TRUNCATED', 'W_ROWS_OFFSCREEN', 'W_SECRETS_HIDDEN'],
        secretsHidden: 3,
      }),
    },
  });
  await expect(status(page).locator('.status-warn')).toHaveText([
    '3 secrets were hidden.',
    'This page is very long. Thimble copied the first part.',
  ]);
  // The button of the dropped line is still there
  await expect(page.getByRole('button', { name: 'Gather all rows' })).toBeVisible();
});

test('T-01.3 and T-01.4 a page Chrome will not let Thimble read dims all three actions', async ({ context, extensionId }) => {
  for (const [url, text] of /** @type {const} */ ([
    ['chrome://settings', 'Chrome does not let extensions read this page.'],
    ['https://chromewebstore.google.com/detail/x', 'Chrome does not let extensions read the Chrome Web Store.'],
    ['about:blank', 'Open a web page, then click Thimble.'],
  ])) {
    const page = await openPopup(context, extensionId, { tab: { id: 2, index: 1, url } });
    await expect(status(page)).toHaveText(text);
    for (const name of ['Copy page', 'Copy this part', 'Copy for agent']) {
      await expect(page.getByRole('button', { name })).toHaveAttribute('aria-disabled', 'true');
    }
    await page.getByRole('button', { name: 'Copy page' }).click({ force: true });
    expect(await calls(page)).toEqual([]);
    await page.close();
  }
});

test('S1 a disabled row keeps the card message as its description', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, { tab: { id: 2, index: 1, url: 'chrome://settings' } });
  await expect(page.getByRole('button', { name: 'Copy page' })).toHaveAccessibleDescription(
    /Shortcut Alt Shift C\s+Chrome does not let extensions read this page\./,
  );
});

test('T-01.5 a page drawn as a picture: the text error shows and Copy for agent stays enabled', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, { replies: { 'ui/copy-page': failure('E_CANVAS_ONLY') } });
  await expect(status(page)).toHaveText(
    'This page draws its text as a picture, so there is no text to copy. Copy for agent saves a screenshot instead.',
  );
  await expect(page.getByRole('button', { name: 'Copy for agent' })).not.toHaveAttribute('aria-disabled', 'true');
  await expect(status(page).getByRole('button')).toHaveCount(0);
});

test('S1 errors that can be retried offer Try again, and it copies again', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, { replies: { 'ui/copy-page': failure('E_EMPTY') } });
  await expect(status(page)).toContainText(
    'Thimble found no text on this page. If it is still loading, wait and try again.',
  );
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => calls(page)).toEqual(['ui/copy-page', 'ui/copy-page']);
});

test('S1 a file page without file access offers the details link', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, {
    tab: { id: 2, index: 1, url: 'file:///C:/notes.html' },
    fileAccess: false,
  });
  await expect(status(page)).toContainText(
    'To copy files on your computer, turn on “Allow access to file URLs” for Thimble.',
  );
  await page.getByRole('button', { name: 'Open Thimble’s details in Chrome' }).click();
  const created = await page.evaluate(() => /** @type {any} */ (window).__created[0].url);
  expect(created).toContain('chrome://extensions/?id=');
});

test('T-01.9 a blocked copy shows Copy, and Copy writes the text', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast({ copied: false });
  await seedStorage(serviceWorker, { session: { last: { ...last, tabId: 99 } } });
  const page = await openPopup(context, extensionId, {
    replies: { 'ui/copy-page': { ok: true, summary: { ...last.summary, copied: false } } },
  });
  await expect(status(page)).toContainText('Your browser blocked copying.');
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toContainText('Paste it into your AI.');
  const written = await page.evaluate(() => /** @type {any} */ (window).__written);
  expect(written).toEqual([last.text]);
});

test('S1 blocked twice sends the person to the preview', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast({ copied: false });
  await seedStorage(serviceWorker, { session: { last: { ...last, tabId: 99 } } });
  const page = await openPopup(context, extensionId, {
    replies: { 'ui/copy-page': { ok: true, summary: last.summary } },
    clipboardBlocked: true,
  });
  await page.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(status(page)).toContainText('Your browser still blocked copying. Open the preview to copy it.');
  await expect(status(page).getByRole('button', { name: 'See what was copied' })).toBeVisible();
});

test('T-01.10 a recent copy of this page is shown and nothing is sent', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast({ tabId: GOOD_TAB.id, url: GOOD_TAB.url, at: new Date(Date.now() - 40_000).toISOString() });
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openPopup(context, extensionId, {});
  await expect(status(page)).toContainText(
    `Copied ${last.summary.words} words from this page 40 seconds ago.`,
  );
  await expect(status(page)).toContainText('About');
  expect(await calls(page)).toEqual([]);
  // A copy older than two minutes is not recent: the popup copies again
  await seedStorage(serviceWorker, {
    session: { last: { ...last, summary: { ...last.summary, at: new Date(Date.now() - 130_000).toISOString() } } },
  });
  const again = await openPopup(context, extensionId, { replies: { 'ui/copy-page': copied() } });
  await expect.poll(() => calls(again)).toEqual(['ui/copy-page']);
});

test('S1 Recent of a part copy names the parts', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast({ tabId: GOOD_TAB.id, url: GOOD_TAB.url, kind: 'part', parts: 2, at: new Date().toISOString() });
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openPopup(context, extensionId, {});
  await expect(status(page)).toContainText(`from 2 parts just now.`);
});

test('S1 Recent shows the copy\u2019s warning lines and Gather all rows', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast({
    tabId: GOOD_TAB.id,
    url: GOOD_TAB.url,
    warnings: ['W_ROWS_OFFSCREEN', 'W_TRUNCATED'],
    at: new Date(Date.now() - 20_000).toISOString(),
  });
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openPopup(context, extensionId, {});
  await expect(status(page)).toContainText('from this page 20 seconds ago.');
  await expect(status(page).locator('.status-warn')).toHaveText([
    'Some rows are off screen.',
    'This page is very long. Thimble copied the first part.',
  ]);
  await page.getByRole('button', { name: 'Gather all rows' }).click();
  await expect.poll(() => calls(page)).toEqual(['ui/gather']);
});

test('T-01.11 with Copy the page right away off, the popup sends nothing and shows no card', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { local: { settings: { copyOnOpen: false } } });
  const page = await openPopup(context, extensionId, {});
  await expect(page.getByRole('button', { name: 'Copy page' })).toBeVisible();
  await expect(page.locator('#status')).toBeHidden();
  expect(await calls(page)).toEqual([]);
  await page.getByRole('button', { name: 'Copy page' }).click();
  await expect.poll(() => calls(page)).toEqual(['ui/copy-page']);
});

test('S1 Copy this part and Copy for agent send their message and close the popup', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { local: { settings: { copyOnOpen: false } } });
  for (const [name, type] of /** @type {const} */ ([
    ['Copy this part', 'ui/copy-part'],
    ['Copy for agent', 'ui/open-kit'],
  ])) {
    const page = await openPopup(context, extensionId, {});
    await page.getByRole('button', { name }).click();
    await expect.poll(() => calls(page)).toEqual([type]);
    await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__closed)).toBe(true);
    await page.close();
  }
});

test('S1 See what was copied opens the result page beside the tab and closes the popup', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, { replies: { 'ui/copy-page': copied() } });
  await page.getByRole('button', { name: 'See what was copied' }).click();
  const created = await page.evaluate(() => /** @type {any} */ (window).__created[0]);
  expect(created.url).toBe(pageUrl(extensionId, 'result/result.html', `?id=${COPY_ID}`));
  expect(created.index).toBe(GOOD_TAB.index + 1);
  expect(created.openerTabId).toBe(GOOD_TAB.id);
  await expect.poll(() => page.evaluate(() => /** @type {any} */ (window).__closed)).toBe(true);
});

test('S1 layout: 340 px wide, the keys of the commands, the fixed copy', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { local: { settings: { copyOnOpen: false } } });
  const page = await openPopup(context, extensionId, {
    commands: [
      { name: 'copy-page', shortcut: 'Alt+Shift+C' },
      { name: 'copy-part', shortcut: '' },
    ],
  });
  expect(await page.evaluate(() => document.body.getBoundingClientRect().width)).toBe(340);
  await expect(page.locator('#keys-page .n-kbd')).toHaveText(['Alt', 'Shift', 'C']);
  await expect(page.locator('#keys-part .n-kbd')).toHaveCount(0);
  await expect(page.getByText('Everything an AI agent needs, in one zip file')).toBeVisible();
  await expect(page.getByText('Nothing leaves your browser.')).toBeVisible();
  const heights = await page.locator('.actions .n-row').evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
  expect(heights.slice(0, 2)).toEqual([56, 56]);
});

test('S1 focus: the result line after a copy; Tab goes card controls, then the three rows', async ({ context, extensionId }) => {
  const page = await openPopup(context, extensionId, {
    replies: { 'ui/copy-page': copied({ warnings: ['W_ROWS_OFFSCREEN'] }) },
  });
  await expect(status(page)).toContainText('Copied 2,140 words.');
  // Focus is on the result line, with no ring, so nothing reads as "click this next"
  const result = status(page).locator('.status-title');
  await expect(result).toBeFocused();
  expect(await result.evaluate((node) => getComputedStyle(node).outlineStyle)).toBe('none');
  await expect(page.getByRole('button', { name: 'Copy page' })).not.toBeFocused();
  const label = () =>
    page.evaluate(() => {
      const a = /** @type {HTMLElement} */ (document.activeElement);
      return a.getAttribute('aria-label') || (a.textContent ?? '').trim().split('\n')[0]?.trim();
    });
  const before = [];
  await page.keyboard.press('Shift+Tab');
  before.push(await label());
  expect(before).toEqual(['Settings']);
  const forward = [];
  for (let i = 0; i < 5; i += 1) {
    await page.keyboard.press('Tab');
    forward.push(await label());
  }
  expect(forward).toEqual(['See what was copied', 'Gather all rows', 'Copy page', 'Copy this part', 'Copy for agent']);
});

test('S1 focus: Copy page takes the focus on open when there is no card; no row on a restricted page', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { local: { settings: { copyOnOpen: false } } });
  const idle = await openPopup(context, extensionId, {});
  await expect(idle.getByRole('button', { name: 'Copy page' })).toBeFocused();
  const restricted = await openPopup(context, extensionId, { tab: { id: 2, index: 1, url: 'chrome://settings' } });
  await expect(status(restricted)).toHaveText('Chrome does not let extensions read this page.');
  await expect(restricted.locator('.status-title')).toBeFocused();
  expect(await restricted.locator('.actions .n-row:focus').count()).toBe(0);
});

test('S1 the network log of the popup is empty', async ({ context, extensionId }) => {
  /** @type {string[]} */
  const requests = [];
  const page = await context.newPage();
  page.on('request', (request) => {
    if (!request.url().startsWith(`chrome-extension://${extensionId}/`)) requests.push(request.url());
  });
  await stubChrome(page, { commands: DEFAULT_COMMANDS, tab: GOOD_TAB, replies: { 'ui/copy-page': copied() } });
  await page.goto(pageUrl(extensionId, 'popup/popup.html'));
  await expect(status(page)).toContainText('Copied');
  expect(requests).toEqual([]);
});
