// @ts-check
/**
 * Serves the fixture pages of test/fixtures/pages at the URLs of their page trees, through
 * Playwright request routing, so canonical URLs, link resolution and cross-origin frames behave as
 * on the real site. Nothing goes to the network: every other request gets an empty 404.
 * Shared by the golden spec and the story specs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './build-extension.mjs';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */

export const FIXTURES = path.join(REPO_ROOT, 'test', 'fixtures');
export const PAGES_DIR = path.join(FIXTURES, 'pages');

/** Extra documents a page loads: absolute URL → file in test/fixtures/pages. */
export const FRAMES = /** @type {Record<string, Record<string, string>>} */ ({
  iframes: {
    'https://travel.example.com/embed/map-notes': 'frame-map-notes.html',
    'https://widgets.example.org/weather?city=porto': 'frame-weather.html',
    'https://maps.example.net/embed?q=porto': 'frame-blank.html',
    'https://www.youtube.com/embed/abc123XYZ': 'frame-blank.html',
  },
});

export const HUGE_URL = 'https://huge.example.com/';

/**
 * Frames that real use cannot read (activeTab reaches the top origin only; the test copy can read
 * every frame). Their snapshots are dropped through the worker's test hook.
 */
export const UNREADABLE_HOSTS = /** @type {Record<string, string[]>} */ ({
  iframes: ['maps.example.net', 'www.youtube.com'],
});

/**
 * Makes the worker treat the unreadable frames of a fixture as real use would.
 * @param {import('@playwright/test').Worker} sw
 * @param {string} name
 */
export async function blockUnreadableFrames(sw, name) {
  await sw.evaluate((hosts) => /** @type {any} */ (globalThis).__thimbleTest.blockFrameHosts(hosts), UNREADABLE_HOSTS[name] ?? []);
}

/** @param {string} url @returns {string} without the fragment */
export const noHash = (url) => url.split('#')[0];

/**
 * @param {string} name
 * @returns {string} the URL of the page tree
 */
export function fixtureUrl(name) {
  if (name === 'huge') return HUGE_URL;
  const frames = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'trees', `${name}.json`), 'utf8'));
  return frames[0].url;
}

/**
 * Serves the fixture page (and its frames) at their tree URLs; every other request gets a 404.
 * @param {BrowserContext} context
 * @param {string} name
 * @param {{ html?: string }} [opts] html: serve this text instead of the file
 * @returns {Promise<string>} the page URL
 */
export async function serveFixture(context, name, opts = {}) {
  const url = fixtureUrl(name);
  /** @type {Map<string, string>} */
  const files = new Map([[noHash(url), `${name}.html`]]);
  for (const [u, file] of Object.entries(FRAMES[name] ?? {})) files.set(noHash(u), file);
  await context.route((u) => u.protocol === 'http:' || u.protocol === 'https:', async (route) => {
    const reqUrl = noHash(route.request().url());
    const file = files.get(reqUrl);
    if (!file) {
      await route.fulfill({ status: 404, contentType: 'text/plain', body: '' });
      return;
    }
    const body = opts.html !== undefined && reqUrl === noHash(url)
      ? opts.html
      : fs.readFileSync(path.join(PAGES_DIR, file));
    await route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
  });
  return url;
}

/**
 * @param {string} name
 * @returns {string} test/fixtures/expected/<name>.md
 */
export function expectedText(name) {
  return fs.readFileSync(path.join(FIXTURES, 'expected', `${name}.md`), 'utf8');
}

/**
 * The comparable form of a copy: the clip time is replaced (it changes on every run).
 * @param {string} text
 * @returns {string}
 */
export function comparable(text) {
  return text.replace(/^clipped: ".*"$/m, 'clipped: "(time)"');
}
