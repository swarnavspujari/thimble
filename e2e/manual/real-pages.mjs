// @ts-check
/**
 * Manual sanity pass, not part of CI: runs Copy page through the real flow on a few public pages
 * and saves what Thimble copied to design/real-pages/<name>.md, for a person to read.
 *
 *   node e2e/manual/real-pages.mjs [name ...]
 *
 * LOCAL REVIEW ONLY. The outputs are copies of third-party pages. They are written to
 * design/real-pages/, which is git-ignored (see .gitignore): never commit, publish or share them.
 * The URL list below is just a list of public addresses and is fine to keep.
 *
 * Needs the network. The test build of the extension (e2e/build-extension.mjs) is used, so the
 * worker can read the page without a toolbar click.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { REPO_ROOT, buildExtension } from '../build-extension.mjs';
import { findServiceWorker, launchExtensionContext } from '../fixtures.js';

/** name → URL */
const PAGES = {
  'shopify-vanguard': 'https://vanguardcoffee.co.nz/products/pekerau-hills-box-set',
  'wikipedia-tables': 'https://en.wikipedia.org/wiki/List_of_tallest_buildings',
  'mdn-array-map': 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map',
  'hacker-news': 'https://news.ycombinator.com/',
  'github-repo': 'https://github.com/microsoft/playwright',
  // The first article linked from the front page (article URLs change every day).
  'news-bbc': 'https://www.bbc.com/news',
  'google-flights': 'https://www.google.com/travel/flights?q=Flights%20from%20JFK%20to%20LHR%20on%202027-02-10%20one%20way&hl=en&curr=USD',
  'amazon-product': 'https://www.amazon.com/dp/B08N5WRWNW',
  'ikea-product': 'https://www.ikea.com/us/en/p/billy-bookcase-white-00263850/',
};

/** name → selector of the link to follow from the page above */
const FOLLOW = /** @type {Record<string, string>} */ ({ 'news-bbc': 'a[href*="/news/articles/"]' });

const OUT = path.join(REPO_ROOT, 'design', 'real-pages');

const wanted = process.argv.slice(2);
const entries = Object.entries(PAGES).filter(([name]) => wanted.length === 0 || wanted.includes(name));

const dir = await buildExtension();
const { context, profileDir } = await launchExtensionContext({ extensionDir: dir });
try {
  const sw = await findServiceWorker(context);
  const extensionId = new URL(sw.url()).host;
  await fs.mkdir(OUT, { recursive: true });
  for (const [name, url] of entries) {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
      const follow = FOLLOW[name];
      if (follow) {
        const href = await page.locator(follow).first().getAttribute('href');
        await page.goto(new URL(String(href), url).href, { waitUntil: 'load', timeout: 45_000 });
      }
      await page.waitForTimeout(name === 'google-flights' ? 8000 : 3000);
      await page.bringToFront();
      const finalUrl = page.url();
      const tabId = await sw.evaluate(async (u) => {
        const tabs = await chrome.tabs.query({});
        return tabs.find((t) => t.url === u)?.id ?? -1;
      }, finalUrl);
      const popup = await context.newPage();
      await popup.goto(`chrome-extension://${extensionId}/src/popup/popup.html`);
      const started = Date.now();
      const reply = await popup.evaluate(
        (id) => chrome.runtime.sendMessage({ v: 1, target: 'sw', type: 'ui/copy-page', tabId: id }),
        tabId,
      );
      const ms = Date.now() - started;
      await popup.close();
      if (!reply?.ok) {
        console.log(`${name}: ${JSON.stringify(reply?.error)}`);
        continue;
      }
      const last = await sw.evaluate(async () => /** @type {any} */ ((await chrome.storage.session.get('last')).last));
      await fs.writeFile(path.join(OUT, `${name}.md`), String(last?.text ?? ''));
      const s = reply.summary;
      console.log(`${name}: ${s.words} words, ~${s.tokens} tokens, ${ms} ms, warnings ${s.warnings.join(',') || '-'}`);
    } catch (e) {
      console.log(`${name}: failed: ${e instanceof Error ? e.message.split('\n')[0] : e}`);
    } finally {
      await page.close().catch(() => undefined);
    }
  }
} finally {
  await context.close();
  await fs.rm(profileDir, { recursive: true, force: true }).catch(() => undefined);
}
