// @ts-check
/**
 * Debug helper, not part of CI: takes the real page trees (every frame) of live URLs and writes
 * them to <outDir>/<name>.json, for e2e/manual or Node runs of the text engine.
 *
 *   node e2e/manual/capture-url.mjs <outDir> <name>=<url> ...
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildExtension } from '../build-extension.mjs';
import { findServiceWorker, launchExtensionContext } from '../fixtures.js';

const [outDir, ...pairs] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const dir = await buildExtension();
const { context, profileDir } = await launchExtensionContext({ extensionDir: dir });
try {
  const sw = await findServiceWorker(context);
  for (const pair of pairs) {
    const [name, url] = [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)];
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForTimeout(3000);
    const frames = await sw.evaluate(async (u) => {
      const tab = (await chrome.tabs.query({})).find((t) => t.url === u);
      if (!tab?.id) return null;
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['src/page/core.js', 'src/page/styles.js', 'src/page/snapshot.js'] }).catch(() => undefined);
      const res = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: () => JSON.stringify(/** @type {any} */ (globalThis).__thimble?.snapshot?.take({ mode: 'page' }) ?? null),
      });
      return res.sort((a, b) => a.frameId - b.frameId).map((r) => ({ ...JSON.parse(String(r.result)), key: String(r.frameId) })).filter((f) => f.root);
    }, page.url());
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(frames));
    console.log(`${name}: ${frames?.length ?? 0} frame(s)`);
    await page.close();
  }
} finally {
  await context.close();
  fs.rmSync(profileDir, { recursive: true, force: true });
}
