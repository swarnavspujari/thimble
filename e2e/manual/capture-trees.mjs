// @ts-check
/**
 * Debug helper, not part of CI: takes the real page trees (every frame) of fixture pages in
 * Chromium with the test build, and writes them to <out>/<name>.json, so the text engine can be
 * run on them in Node (see e2e/manual/convert-tree.mjs).
 *
 *   node e2e/manual/capture-trees.mjs <outDir> [name ...]
 */

import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, buildExtension } from '../build-extension.mjs';
import { findServiceWorker, launchExtensionContext } from '../fixtures.js';

const FIXTURES = path.join(REPO_ROOT, 'test', 'fixtures');
const FRAMES = /** @type {Record<string, Record<string, string>>} */ ({
  iframes: {
    'https://travel.example.com/embed/map-notes': 'frame-map-notes.html',
    'https://widgets.example.org/weather?city=porto': 'frame-weather.html',
    'https://maps.example.net/embed?q=porto': 'frame-blank.html',
    'https://www.youtube.com/embed/abc123XYZ': 'frame-blank.html',
  },
});

const [outDir, ...names] = process.argv.slice(2);
if (!outDir) throw new Error('usage: capture-trees.mjs <outDir> [name ...]');
const all = fs.readdirSync(path.join(FIXTURES, 'pages'))
  .filter((f) => f.endsWith('.html') && !f.startsWith('frame-') && f !== 'huge.html')
  .map((f) => f.slice(0, -5));
const list = names.length ? names : all;
fs.mkdirSync(outDir, { recursive: true });

const dir = await buildExtension();
const { context, profileDir } = await launchExtensionContext({ extensionDir: dir });
try {
  const sw = await findServiceWorker(context);
  for (const name of list) {
    const url = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'trees', `${name}.json`), 'utf8'))[0].url;
    const files = new Map([[url.split('#')[0], `${name}.html`]]);
    for (const [u, f] of Object.entries(FRAMES[name] ?? {})) files.set(u, f);
    await context.unrouteAll();
    await context.route(() => true, async (route) => {
      const file = files.get(route.request().url().split('#')[0]);
      if (!file) return route.fulfill({ status: 404, body: '' });
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: file === 'frame-blank.html' && process.env.SANDBOX ? { 'content-security-policy': process.env.SANDBOX } : {}, body: fs.readFileSync(path.join(FIXTURES, 'pages', file)) });
    });
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url, { waitUntil: 'load' });
    await page.bringToFront();
    const frames = await sw.evaluate(async (u) => {
      const tab = (await chrome.tabs.query({})).find((t) => (t.url ?? '').split('#')[0] === u.split('#')[0]);
      if (!tab?.id) return null;
      const scripts = ['src/page/core.js', 'src/page/styles.js', 'src/page/snapshot.js'];
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: scripts }).catch(() => undefined);
      const res = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => /** @type {any} */ (globalThis).__thimble?.snapshot?.take({ mode: 'page' }) ?? null,
      });
      return res.sort((a, b) => a.frameId - b.frameId).filter((r) => r.result).map((r) => ({ ...r.result, key: String(r.frameId) }));
    }, url);
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(frames, null, 1));
    console.log(`${name}: ${frames?.length ?? 0} frame(s)`);
    await page.close();
  }
} finally {
  await context.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
}
