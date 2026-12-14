// @ts-check
/**
 * Helpers of the service worker specs (copy-page, commands, restricted): a small page server, the
 * clipboard, and the way to press a command (Chrome gives a test no way to press Alt+Shift+C, so
 * the test build's worker hook calls the command listeners; see e2e/build-extension.mjs).
 */

import http from 'node:http';
import { pollUntil } from './util.js';

/** @typedef {import('@playwright/test').BrowserContext} BrowserContext */
/** @typedef {import('@playwright/test').Page} Page */
/** @typedef {import('@playwright/test').Worker} Worker */

/** A small article whose first paragraph the picker tests click (the fixture pages are in fixture-pages.js). */
export const INLINE_ARTICLE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>How to brew pour-over coffee</title></head><body>
<header><nav><a href="/home">Home</a> <a href="/shop">Shop</a></nav></header>
<main><article>
<h1>How to brew pour-over coffee</h1>
<p>Pour-over brewing gives a clean cup because the paper filter holds back oils and fine grounds.</p>
<h2>What you need</h2>
<ul><li>Twenty grams of coffee</li><li>Three hundred grams of water</li><li>A gooseneck kettle</li></ul>
<table id="spec"><thead><tr><th>Step</th><th>Time</th></tr></thead>
<tbody><tr><td>Bloom</td><td>45 seconds</td></tr><tr><td>Pour</td><td>2 minutes</td></tr></tbody></table>
</article></main>
<footer><p>Copyright Example Roasters</p></footer></body></html>`;

/**
 * Serves pages on 127.0.0.1 (a random port).
 * @param {Record<string, string>} pages URL path -> HTML
 * @returns {Promise<{ origin: string, url: (p: string) => string, close: () => Promise<void> }>}
 */
export async function startPageServer(pages) {
  const server = http.createServer((req, res) => {
    const body = pages[(req.url ?? '/').split('?')[0] ?? '/'];
    if (body === undefined) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' }).end(body);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
  const address = /** @type {import('node:net').AddressInfo} */ (server.address());
  const origin = `http://127.0.0.1:${address.port}`;
  return {
    origin,
    url: (p) => origin + p,
    close: () => new Promise((resolve) => { server.close(() => resolve()); server.closeAllConnections(); }),
  };
}

/**
 * Lets a page read and write the clipboard.
 * @param {BrowserContext} context
 * @param {string} origin
 */
export async function allowClipboard(context, origin) {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
}

/**
 * @param {Page} page A page on a granted origin.
 * @returns {Promise<string>}
 */
export async function readClipboard(page) {
  // Windows turns line breaks into CR LF on the clipboard; compare with LF.
  return (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
}

/**
 * @param {Page} page
 * @param {string} text
 */
export async function writeClipboard(page, text) {
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
}

/**
 * Waits until the clipboard holds text that `accept` likes, and returns it.
 * @param {Page} page
 * @param {(text: string) => boolean} accept
 * @param {string} message
 * @returns {Promise<string>}
 */
export async function waitForClipboard(page, accept, message) {
  let text = '';
  await pollUntil(async () => {
    text = await readClipboard(page);
    return accept(text);
  }, { message, timeoutMs: 10_000 });
  return text;
}

/**
 * The id of the tab that shows `url` exactly. (The first tab of the browser and the welcome tab
 * are open too, and a headless browser has no reliable "active tab", so tests name the tab.)
 * @param {Worker} sw
 * @param {string} url
 * @returns {Promise<number>}
 */
export async function tabIdOf(sw, url) {
  const ids = await sw.evaluate(
    async (u) => (await chrome.tabs.query({})).filter((t) => t.url === u).map((t) => t.id),
    url,
  );
  if (ids.length !== 1 || typeof ids[0] !== 'number') {
    throw new Error(`expected one tab at ${url}, found ${ids.length}`);
  }
  return ids[0];
}

/**
 * Presses a command in the tab that `page` shows, like Chrome does when the shortcut is used.
 * Resolves when the worker has finished the command. The worker answers an error with a toast or
 * the badge, so this never rejects for an error of the command itself.
 * @param {Worker} sw
 * @param {Page} page
 * @param {'copy-page' | 'copy-part'} command
 */
export async function pressCommand(sw, page, command) {
  await pressCommandOnTab(sw, await tabIdOf(sw, page.url()), command);
}

/**
 * Same as pressCommand, for a tab named by its id.
 * @param {Worker} sw
 * @param {number} tabId
 * @param {'copy-page' | 'copy-part'} command
 */
export async function pressCommandOnTab(sw, tabId, command) {
  await sw.evaluate(async ({ name, id }) => {
    const tab = await chrome.tabs.get(id);
    await /** @type {any} */ (globalThis).__thimbleTest.fireCommand(name, tab);
  }, { name: command, id: tabId });
}

/**
 * @param {Worker} sw
 * @returns {Promise<any>} storage.session `last`
 */
export function lastCopy(sw) {
  return sw.evaluate(async () => (await chrome.storage.session.get('last')).last);
}

/**
 * Waits for a new last copy (a different id than `previousId`).
 * @param {Worker} sw
 * @param {string | undefined} [previousId]
 * @returns {Promise<any>}
 */
export function waitForLast(sw, previousId) {
  return pollUntil(async () => {
    const last = await lastCopy(sw);
    return last && last.id !== previousId ? last : null;
  }, { message: 'no new copy was stored', timeoutMs: 10_000 });
}

/**
 * @param {Worker} sw
 * @param {Partial<import('../src/shared/settings.js').Settings>} patch
 */
export async function setSettings(sw, patch) {
  await sw.evaluate(async (p) => {
    const { settings } = /** @type {{ settings?: object }} */ (await chrome.storage.local.get('settings'));
    await chrome.storage.local.set({ settings: { v: 1, ...settings, ...p } });
  }, patch);
}

/**
 * @param {Page} page
 * @returns {Promise<number>} How many Thimble toasts the page has.
 */
export function toastCount(page) {
  return page.evaluate(() => document.querySelectorAll('thimble-ui').length);
}

/**
 * Stops the service worker for real, like Chrome does when it has been idle. Chrome starts it
 * again on the next event (a message, a command). Resolves when the worker has stopped.
 * @param {BrowserContext} context
 * @param {Page} page Any page of the context.
 */
export async function stopWorker(context, page) {
  const cdp = await context.newCDPSession(page);
  /** @type {any} */
  let version;
  cdp.on('ServiceWorker.workerVersionUpdated', (/** @type {any} */ e) => {
    for (const v of e.versions) if (String(v.scriptURL).endsWith('/src/sw/sw.js')) version = v;
  });
  await cdp.send('ServiceWorker.enable');
  await pollUntil(() => version, { message: 'Chrome did not report the worker' });
  await cdp.send('ServiceWorker.stopWorker', { versionId: version.versionId });
  await pollUntil(() => version.runningStatus === 'stopped', { message: 'the worker did not stop' });
  await cdp.detach();
}
