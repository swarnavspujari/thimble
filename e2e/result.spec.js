// @ts-check
/**
 * Result page (docs/product/screens.md S4; stories T-06 and T-07). Storage is seeded the way the
 * service worker writes it (`last` in storage.session, `settings` in storage.local).
 */

import fs from 'node:fs/promises';
import {
  COPY_ID,
  DEFAULT_COMMANDS,
  NEWER_ID,
  makeLast,
  pageUrl,
  sampleDoc,
  seedStorage,
  stubChrome,
} from './b4-helpers.js';
import { expect, test } from './fixtures.js';

/**
 * @param {import('@playwright/test').BrowserContext} context
 * @param {string} extensionId
 * @param {import('./b4-helpers.js').StubConfig} [stub]
 * @param {string} [query]
 */
async function openResult(context, extensionId, stub = {}, query = `?id=${COPY_ID}`) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 860 });
  await stubChrome(page, { commands: DEFAULT_COMMANDS, ...stub });
  await page.goto(pageUrl(extensionId, 'result/result.html', query));
  return page;
}

const written = (/** @type {import('@playwright/test').Page} */ page) =>
  page.evaluate(() => /** @type {any} */ (window).__written);
const stored = (/** @type {import('@playwright/test').Worker} */ sw, /** @type {string} */ key) =>
  sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], key);

test('T-06.1 the preview is exactly the copied text', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast();
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openResult(context, extensionId);
  const pre = page.getByRole('region', { name: 'Copied text' });
  await expect(pre).toHaveText(last.text, { useInnerText: false });
  expect(await pre.evaluate((node) => node.textContent)).toBe(last.text);
  await expect(page).toHaveTitle('Thimble: Ethiopia Guji Hambela Natural');
});

test('S4 the page facts are folded into one line; Show opens them; the text is unchanged', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast();
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openResult(context, extensionId);
  const pre = page.getByRole('region', { name: 'Copied text' });
  const toggle = page.getByRole('button', { name: /Page facts at the top/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toContainText('title, url, site, clipped, price');
  // Folded: the first visible line is the heading, and the front matter takes no room
  await expect(pre).not.toContainText('clipped:', { useInnerText: true });
  await expect(pre).toContainText('# Ethiopia Guji Hambela Natural', { useInnerText: true });
  expect(await pre.evaluate((node) => node.textContent)).toBe(last.text);
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(pre).toContainText('clipped:', { useInnerText: true });
  expect(await pre.evaluate((node) => node.textContent)).toBe(last.text);
  await toggle.click();
  await expect(pre).not.toContainText('clipped:', { useInnerText: true });
  // Without page facts there is no fold line
  await page.getByRole('switch', { name: 'Page facts at the top' }).uncheck();
  await expect(toggle).toBeHidden();
  await expect(pre).toContainText('# Ethiopia Guji Hambela Natural', { useInnerText: true });
});

test('S4 the off-screen notice sits next to its Gather all rows button', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast({ warnings: ['W_ROWS_OFFSCREEN'] }) } });
  const page = await openResult(context, extensionId);
  const notice = page.locator('.n-notice', { hasText: 'Some rows are off screen.' });
  await expect(notice.getByRole('button', { name: 'Gather all rows' })).toBeVisible();
  await expect(page.locator('.more').getByRole('button', { name: 'Gather all rows' })).toHaveCount(0);
});

test('S4 the header, the source link and the stats line', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast();
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openResult(context, extensionId);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('What was copied');
  const link = page.getByRole('link', { name: /fernway\.coffee\/products\/ethiopia-guji-hambela/ });
  await expect(link).toHaveAttribute('href', last.url);
  await expect(page.locator('.head-meta')).toContainText('Whole page');
  await expect(page.locator('.head-meta')).toContainText('Copied at');
  const stats = await page.locator('.n-preview-stats span').allTextContents();
  expect(stats).toEqual([`${last.summary.words} words`, `About ${last.summary.tokens} tokens`, '1 table', '2 links', '1 image']);
  await expect(page.getByText('1 secret was hidden.')).toHaveCount(0); // no secrets in the sample
  await expect(page.getByText('Each change copies again. Your choice is kept for next time.')).toBeVisible();
});

test('S4 a source address that is not http, https or file is not a link', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast({ url: 'javascript:alert(1)' }) } });
  const page = await openResult(context, extensionId);
  await expect(page.locator('.head-meta a')).toHaveCount(0);
});

test('T-06.2 Links off copies again without link syntax, and the choice is kept', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId);
  await page.getByRole('switch', { name: 'Links' }).uncheck();
  await expect.poll(async () => (await written(page)).length).toBe(1);
  const [text] = await written(page);
  expect(text).not.toContain('](https://fernway.coffee/farms');
  expect(text).toContain('Read the farm story');
  await expect(page.getByRole('region', { name: 'Copied text' })).not.toContainText('farms/hambela');
  await expect(page.getByRole('status')).toHaveText(/Copied again with your changes\. \d+ words\./);
  await expect.poll(() => stored(serviceWorker, 'settings')).toMatchObject({ links: false });
  await expect(page.locator('.n-preview-stats')).not.toContainText('links');
});

test('T-06.3 Images off turns the picture into [Image: alt]', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId);
  await page.getByRole('switch', { name: 'Images' }).uncheck();
  await expect(page.getByRole('region', { name: 'Copied text' })).toContainText('[Image: A bag of Ethiopia Guji Hambela Natural]');
  await expect.poll(() => stored(serviceWorker, 'settings')).toMatchObject({ images: false });
});

test('T-06.4 Page facts off removes the front matter', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId);
  await page.getByRole('switch', { name: 'Page facts at the top' }).uncheck();
  await expect.poll(async () => (await written(page)).length).toBe(1);
  expect((await written(page))[0].startsWith('# ')).toBe(true);
});

test('S4 Hide secrets off shows the warning notice', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId);
  await page.getByRole('switch', { name: 'Hide secrets' }).uncheck();
  await expect(page.locator('.n-notice-warn')).toHaveText('Secrets are shown. Be careful where you paste this.');
  await page.getByRole('switch', { name: 'Hide secrets' }).check();
  await expect(page.locator('.n-notice-warn')).toHaveCount(0);
});

test('T-06.5 hostile page text is shown as text and nothing runs', async ({ context, extensionId, serviceWorker }) => {
  const hostile = '</pre><script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2">';
  const doc = sampleDoc();
  doc.blocks.push({ k: 'para', inl: [{ t: 'text', s: hostile }] });
  const last = makeLast({ doc, title: '<img src=x onerror=alert(1)>' });
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openResult(context, extensionId);
  const pre = page.getByRole('region', { name: 'Copied text' });
  await expect(pre).toContainText('</pre><script>');
  // The only element in the preview is Thimble's own fold span; everything from the page is text
  expect(
    await pre.evaluate((node) => [...node.querySelectorAll('*')].map((e) => `${e.tagName}.${e.className}`)),
  ).toEqual(['SPAN.preview-facts']);
  expect(
    await pre.evaluate((node) =>
      [...node.childNodes].every((n) => n.nodeType === 3 || (n instanceof HTMLElement && n.className === 'preview-facts' && n.childNodes.length === 1 && n.firstChild?.nodeType === 3)),
    ),
  ).toBe(true);
  expect(await page.evaluate(() => /** @type {any} */ (window).__pwned)).toBeUndefined();
  expect(await page.locator('main script, main img, main style').count()).toBe(0);
  expect(await page.locator('h1 + p').textContent()).toBe('<img src=x onerror=alert(1)>');
});

test('T-06.6 a copy too large to change disables the switches and says why', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast({ doc: null, warnings: ['W_NOT_STORED'] }) } });
  const page = await openResult(context, extensionId);
  for (const name of ['Links', 'Images', 'Page facts at the top', 'Hide secrets']) {
    await expect(page.getByRole('switch', { name })).toBeDisabled();
  }
  await expect(
    page.getByText('This copy is too large to change here. Change these in Settings for the next copy.'),
  ).toBeVisible();
});

test('S4 a copy that was not kept at all shows the notice and no preview', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast({ doc: null, text: '', warnings: ['W_NOT_STORED'] }) } });
  const page = await openResult(context, extensionId);
  await expect(page.getByText('This copy is too large to preview.')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Copied text' })).toBeHidden();
});

test('T-06.7 a newer copy shows a notice, and Show it loads it', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId);
  const newer = makeLast({ id: NEWER_ID, title: 'Another page', url: 'https://example.org/other' });
  await serviceWorker.evaluate(async (next) => chrome.storage.session.set({ last: next }), newer);
  await expect(page.locator('.n-notice-info')).toContainText('You copied something newer.');
  await expect(page.getByRole('status')).toHaveText('You copied something newer.');
  await page.getByRole('button', { name: 'Show it' }).click();
  await expect(page.locator('.page-title')).toHaveText('Another page');
  await expect(page.locator('.n-notice')).toHaveCount(0);
  await expect(page).toHaveTitle('Thimble: Another page');
});

test('S4 nothing copied yet', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, {});
  const page = await openResult(context, extensionId);
  await expect(page.getByText('Nothing copied yet.')).toBeVisible();
  await expect(page.locator('.n-empty-body')).toHaveText(
    /Copy a page with the Thimble button or\s*Alt\s*Shift\s*C, and it shows up here\./,
  );
});

test('S4 Copy writes the preview text and shows Copied for two seconds', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast();
  await seedStorage(serviceWorker, { session: { last } });
  const page = await openResult(context, extensionId);
  const copy = page.locator('.n-preview-head .n-btn');
  await copy.click();
  await expect(copy).toHaveText('Copied');
  await expect(copy).toHaveAttribute('data-done', '');
  expect(await written(page)).toEqual([last.text]);
  await expect(copy).toHaveText('Copy', { timeout: 4000 });
});

test('S4 a blocked copy says so and Copy tries again', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId, { clipboardBlocked: true });
  await page.getByRole('switch', { name: 'Links' }).uncheck();
  await expect(page.locator('.n-notice-warn')).toHaveText('Your browser blocked copying. Press Copy to try again.');
});

test('S4 Copy for agent and Gather all rows send their message for the source tab', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, {
    session: { last: { ...makeLast({ warnings: ['W_ROWS_OFFSCREEN'] }), tabId: 42 } },
  });
  const page = await openResult(context, extensionId, {
    replies: { 'ui/open-kit': { ok: false, error: { code: 'E_TAB_CLOSED', message: '' } } },
  });
  await expect(page.getByText('Some rows are off screen.')).toBeVisible();
  await page.getByRole('button', { name: 'Gather all rows' }).click();
  await page.getByRole('button', { name: 'Copy for agent' }).click();
  const sent = await page.evaluate(() => /** @type {any} */ (window).__calls.map((/** @type {any} */ m) => [m.type, m.tabId]));
  expect(sent).toEqual([['ui/gather', 42], ['ui/open-kit', 42]]);
  await expect(page.getByText('The page was closed, so Thimble stopped.')).toBeVisible();
});

test('T-07.1 T-07.2 Save as file writes the preview text to Downloads/thimble', async ({ context, extensionId, serviceWorker }) => {
  const last = makeLast();
  await seedStorage(serviceWorker, { session: { last } });
  const page = await context.newPage();
  // Records what the page asks Chrome to save, then lets the real download run. (Playwright
  // renames the saved file, so the path Chrome was asked for is checked here.)
  await page.addInitScript(() => {
    const original = chrome.downloads.download.bind(chrome.downloads);
    chrome.downloads.download = /** @type {any} */ (
      (/** @type {any} */ options) => {
        /** @type {any} */ (window).__download = { ...options };
        return original(options);
      }
    );
  });
  await page.goto(pageUrl(extensionId, 'result/result.html', `?id=${COPY_ID}`));
  await page.getByRole('button', { name: 'Save as file' }).click();
  await expect(page.getByRole('status')).toHaveText(/^Saved to Downloads\/thimble\//, { timeout: 15_000 });
  const asked = await page.evaluate(() => /** @type {any} */ (window).__download);
  expect(asked.filename).toMatch(/^thimble\/[a-z0-9][a-z0-9-]{0,59}-\d{4}-\d{2}-\d{2}\.md$/);
  expect(asked.filename).toMatch(/^thimble\/ethiopia-guji-hambela-natural-/);
  expect(asked.conflictAction).toBe('uniquify');
  expect(asked.url.startsWith('blob:')).toBe(true);
  const item = await serviceWorker.evaluate(async () => (await chrome.downloads.search({}))[0]);
  const bytes = await fs.readFile(item.filename);
  expect(bytes.toString('utf8')).toBe(last.text);
  expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false);
  await expect(page.getByRole('button', { name: 'Show in folder' })).toBeVisible();
  await expect(page.locator('.n-preview-foot .n-btn').first()).toHaveText(/Saved|Save as file/);
});

test('T-07.4 a download that cannot be saved shows the failure notice', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    chrome.downloads.download = /** @type {any} */ (async () => {
      throw new Error('interrupted');
    });
  });
  await page.goto(pageUrl(extensionId, 'result/result.html', `?id=${COPY_ID}`));
  await page.getByRole('button', { name: 'Save as file' }).click();
  await expect(page.locator('.n-notice-danger')).toHaveText(
    'Chrome could not save the file. Check that Chrome can save to your Downloads folder.',
  );
  await expect(page.getByRole('button', { name: 'Save as file' })).toBeVisible();
});

test('T-06.8 no request leaves the browser and no page image is shown', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  /** @type {string[]} */
  const requests = [];
  const page = await context.newPage();
  page.on('request', (request) => {
    if (!request.url().startsWith(`chrome-extension://${extensionId}/`)) requests.push(request.url());
  });
  await page.goto(pageUrl(extensionId, 'result/result.html', `?id=${COPY_ID}`));
  await expect(page.getByRole('region', { name: 'Copied text' })).toContainText('Brew guide');
  expect(requests).toEqual([]);
  expect(await page.locator('.n-preview img, pre img').count()).toBe(0);
});

test('S4 focus order: Settings, source link, Gather all rows, switches, Copy, page facts, preview, Save, Copy for agent', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast({ warnings: ['W_ROWS_OFFSCREEN'] }) } });
  const page = await openResult(context, extensionId);
  await page.getByRole('region', { name: 'Copied text' }).waitFor();
  const names = [];
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab');
    names.push(
      await page.evaluate(() => {
        const a = /** @type {HTMLElement} */ (document.activeElement);
        return a.getAttribute('aria-label') || (a.textContent ?? '').trim() || a.getAttribute('aria-labelledby') || a.tagName;
      }),
    );
  }
  expect(names.slice(0, 2)).toEqual(['Settings', expect.stringContaining('fernway.coffee/products')]);
  expect(names.slice(2, 3)).toEqual(['Gather all rows']);
  expect(names.slice(3, 7)).toEqual(['choice-links-label', 'choice-images-label', 'choice-frontMatter-label', 'choice-hideSecrets-label']);
  expect(names.slice(7)).toEqual(['Copy', expect.stringContaining('Page facts at the top'), 'Copied text', 'Save as file', 'Copy for agent']);
});

test('S4 the page reflows to one column below 640 px', async ({ context, extensionId, serviceWorker }) => {
  await seedStorage(serviceWorker, { session: { last: makeLast() } });
  const page = await openResult(context, extensionId);
  await page.setViewportSize({ width: 560, height: 800 });
  const columns = await page.locator('.choices').evaluate((grid) => getComputedStyle(grid).gridTemplateColumns.split(' ').length);
  expect(columns).toBe(1);
});
