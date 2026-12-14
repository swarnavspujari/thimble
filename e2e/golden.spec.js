// @ts-check
/**
 * Golden end-to-end test (contracts.md section 12, B2): for every fixture page, run **Copy page**
 * in a real Chromium with the extension and compare what Thimble copied with
 * `test/fixtures/expected/<name>.md`.
 *
 * Each page is served under the URL of its page tree (e2e/fixture-pages.js); nothing goes to the
 * network.
 */

import fs from 'node:fs';
import { allowClipboard, readClipboard } from './copy-support.js';
import { PAGES_DIR, blockUnreadableFrames, comparable, expectedText, noHash, serveFixture } from './fixture-pages.js';
import { expect, test } from './fixtures.js';
import { openExtensionPage } from './driver.js';
import { pollUntil } from './util.js';

/** Pages whose copy is too large to compare byte for byte: checked for the cut note instead. */
const NOT_COMPARED = new Set(['huge']);

/**
 * Pages where Copy page answers an error (user stories T-01.5): the engine output in
 * expected/<name>.md is checked by the unit fixtures test, and the copy itself must fail.
 */
const ERROR_PAGES = /** @type {Record<string, string>} */ ({ 'canvas-only': 'E_CANVAS_ONLY' });

const pages = fs.readdirSync(PAGES_DIR)
  .filter((f) => f.endsWith('.html') && !f.startsWith('frame-'))
  .map((f) => f.slice(0, -5))
  .sort();

for (const name of pages) {
  test(`golden: Copy page on pages/${name}.html equals expected/${name}.md`, async ({
    context, serviceWorker, extensionId,
  }) => {
    test.setTimeout(name === 'huge' ? 120_000 : 60_000);
    const url = await serveFixture(context, name);
    await blockUnreadableFrames(serviceWorker, name);
    await allowClipboard(context, new URL(url).origin);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url, { waitUntil: 'load' });
    if (name === 'huge') await page.waitForSelector('body[data-ready="1"]', { timeout: 60_000 });
    await page.bringToFront();

    const tabId = await pollUntil(
      () => serviceWorker.evaluate(async (u) => {
        const tabs = await chrome.tabs.query({});
        return tabs.find((t) => (t.url ?? '').split('#')[0] === u)?.id ?? null;
      }, noHash(url)),
      { message: `no tab for ${url}` },
    );

    // Ask for a copy the way the popup does (sender kind "popup", contracts.md section 3).
    const popup = await openExtensionPage(context, extensionId, 'src/popup/popup.html');
    const reply = await popup.evaluate(
      (id) => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: id }),
      tabId,
    );
    if (ERROR_PAGES[name]) {
      expect(reply?.ok).toBe(false);
      expect(reply?.error?.code).toBe(ERROR_PAGES[name]);
      return;
    }
    expect(reply?.ok, JSON.stringify(reply?.error ?? null)).toBe(true);

    /** @type {{ tabId?: number, text?: string }|undefined} */
    const last = await serviceWorker.evaluate(async () => /** @type {any} */ ((await chrome.storage.session.get('last')).last));
    expect(last?.tabId).toBe(tabId);
    const text = String(last?.text ?? '');

    if (NOT_COMPARED.has(name)) {
      // Too large to keep for the result page (W_NOT_STORED): the clipboard has the text.
      await page.bringToFront();
      const copied = await readClipboard(page);
      expect(copied).toContain('# A very large page');
      expect(copied.trimEnd().endsWith('*Thimble stopped reading here: the page is very large.*')).toBe(true);
      expect(reply.summary.warnings).toContain('W_TRUNCATED');
      return;
    }
    expect(comparable(text)).toBe(comparable(expectedText(name)));
  });
}
