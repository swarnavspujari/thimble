// @ts-check
/**
 * Builds the extension copy that the end-to-end tests load.
 *
 * The production files are never changed. This script copies `manifest.json`, `icons/` and `src/`
 * to a temporary folder and patches only the copy:
 *
 *  - The name is "Thimble TEST BUILD - do not install (v<version>-e2e)", and the short name and the
 *    toolbar title say the same, so a wrong click in "Load unpacked" cannot give a person this
 *    build by accident.
 *  - `version_name` is "<version>-e2e-test".
 *  - A marker file, `.thimble-e2e-build`, sits in the root of the copy.
 *  - Icon files that do not exist yet are dropped from the copy's manifest, so the smoke test also
 *    runs before the icons are in the repository. The real manifest is not touched, and
 *    `npm run policy` and `npm run package` still fail when an icon is missing.
 *
 * The folder is below `os.tmpdir()`, in `thimble-e2e/build-<random>`, never in the repository. A
 * build in the default folder is deleted when the process that built it exits. A build in a folder
 * that the caller named (`outDir`) stays, and an existing folder is replaced only when it has the
 * marker file of an earlier test build.
 *
 * Feature specs that need hooks in the service worker add them here, to the copy, never to `src/`
 * (the policy check forbids the names of test hooks in `src/`).
 *
 * Hooks of the copy (B3):
 *  - The manifest of the copy gains `host_permissions: ["<all_urls>"]` and the `tabs` permission.
 *    No test can click the toolbar button, so no test can get `activeTab`; these two give the
 *    worker what `activeTab` gives it in real use (injection, and `tab.url` for every page).
 *  - `src/sw/sw.js` of the copy gets the hook `globalThis.__thimbleTest` (see SW_HOOK): it keeps
 *    the `commands.onCommand` listeners so a test can fire a command (Chrome gives a test no way to
 *    press Alt+Shift+C), can make the worker's clipboard write fail, and can make `tabs.get` and
 *    `isAllowedFileSchemeAccess` answer what a test needs (a headless browser quits when it opens
 *    the Chrome Web Store, and allows file URLs without being asked), and can make the frames of
 *    some hosts unreadable, as cross-origin frames are in real use.
 *
 * Options for the kit specs (`buildExtension({ debugger: true, kitHook: true })`):
 *  - `debugger`: `debugger` moves from optional_permissions to permissions, so the full kit runs
 *    without Chrome's permission prompt (a test cannot click it).
 *  - `kitHook`: a classic script (`src/kit/e2e-hook.js`, see KIT_HOOK) loads before kit.js. It
 *    records the debugger commands sent, the downloads and the onDetach listeners, so a test can
 *    play Chrome's "Cancel" on the debugging bar.
 */

import { existsSync, rmSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Repository root. */
export const REPO_ROOT = path.resolve(HERE, '..');
/** Parent of the build folders: below the temporary folder of the OS, outside the repository. */
export const BUILD_PARENT = path.join(os.tmpdir(), 'thimble-e2e');
/** Environment variable that carries the built folder from the global setup to the workers. */
export const EXTENSION_DIR_ENV = 'THIMBLE_E2E_EXTENSION_DIR';
/** The start of the name of every test build. */
export const TEST_BUILD_NAME = 'Thimble TEST BUILD - do not install';
/** A file in the root of a test build. A folder without it is not replaced (see buildExtension). */
export const BUILD_MARKER_FILE = '.thimble-e2e-build';

/**
 * @param {Record<string, any>} manifest
 * @returns {string[]} Icon paths of the manifest (extension-relative).
 */
function iconPaths(manifest) {
  return [manifest.icons, manifest.action?.default_icon]
    .filter((icons) => icons !== null && typeof icons === 'object')
    .flatMap((icons) => Object.values(icons))
    .map(String);
}

/**
 * Drops `icons` and `action.default_icon` entries whose file is missing in the repository.
 * @param {Record<string, any>} manifest Patched in place.
 */
function dropMissingIcons(manifest) {
  /** @param {Record<string, string> | undefined} icons @returns {Record<string, string> | undefined} */
  const present = (icons) => {
    if (icons === undefined) return undefined;
    const kept = Object.entries(icons).filter(([, file]) => existsSync(path.join(REPO_ROOT, file)));
    return kept.length > 0 ? Object.fromEntries(kept) : undefined;
  };
  if (manifest.icons) {
    const kept = present(manifest.icons);
    if (kept) manifest.icons = kept;
    else delete manifest.icons;
  }
  if (manifest.action?.default_icon) {
    const kept = present(manifest.action.default_icon);
    if (kept) manifest.action.default_icon = kept;
    else delete manifest.action.default_icon;
  }
}


/**
 * Hook that runs inside the service worker of the copy, before the listeners are registered
 * (the text replaces the line `const app = createApp();` of src/sw/sw.js).
 */
const SW_HOOK = `
// ---- e2e test hook (added by e2e/build-extension.mjs, never in src/) ----
{
  /** @type {any[]} */
  const commandListeners = [];
  const bus = chrome.commands.onCommand;
  const add = bus.addListener.bind(bus);
  bus.addListener = (fn) => { commandListeners.push(fn); add(fn); };
  /** @type {Record<number, string>} */
  const spoofed = {};
  const realGet = chrome.tabs.get.bind(chrome.tabs);
  chrome.tabs.get = async (id) => {
    const tab = await realGet(id);
    return Object.hasOwn(spoofed, id) ? { ...tab, url: spoofed[id] } : tab;
  };
  // Frames on these hosts answer nothing, as a cross-origin frame does in real use (activeTab
  // reaches the top origin only; the test copy has <all_urls>).
  const blockedHosts = new Set();
  const realExecute = chrome.scripting.executeScript.bind(chrome.scripting);
  chrome.scripting.executeScript = async (injection) => {
    const results = await realExecute(injection);
    if (blockedHosts.size === 0) return results;
    return results.filter((r) => {
      const res = r?.result;
      const url = typeof res === 'string' ? /"url":"([^"]*)"/.exec(res)?.[1] : res?.url;
      try { return !blockedHosts.has(new URL(url).host); } catch { return true; }
    });
  };
  const clipboard = globalThis.navigator?.clipboard;
  const realWrite = clipboard?.writeText?.bind(clipboard);
  globalThis.__thimbleTest = {
    /** Calls the commands.onCommand listeners like Chrome does when a shortcut is pressed. */
    fireCommand: async (command, tab) => { for (const fn of commandListeners) await fn(command, tab); },
    /** Makes the worker's clipboard write fail (true) or work again (false). */
    failClipboard: (on) => {
      if (clipboard && realWrite) clipboard.writeText = on ? () => Promise.reject(new Error('blocked')) : realWrite;
    },
    hasClipboard: () => Boolean(realWrite),
    /** Makes tabs.get report another URL for a tab (the headless browser quits when it opens the Web Store). */
    spoofUrl: (tabId, url) => { spoofed[tabId] = url; },
    /** Makes isAllowedFileSchemeAccess answer true or false (the test browser allows file URLs by itself). */
    setFileAccess: (value) => { chrome.extension.isAllowedFileSchemeAccess = async () => value; },
    /** Makes frames on these hosts unreadable (see blockedHosts). */
    blockFrameHosts: (hosts) => { blockedHosts.clear(); for (const h of hosts) blockedHosts.add(h); },
  };
}
const app = createApp();`;

/**
 * Adds the test hook to the service worker of the copy.
 * @param {string} dir The test copy.
 */
async function addServiceWorkerHook(dir) {
  const file = path.join(dir, 'src/sw/sw.js');
  const source = await readFile(file, 'utf8');
  const marker = 'const app = createApp();';
  if (!source.includes(marker)) throw new Error(`e2e build: ${marker} not found in src/sw/sw.js`);
  await writeFile(file, source.replace(marker, () => SW_HOOK.trimStart()));
}

/**
 * Gives the copy what activeTab gives the real extension (no test can click the toolbar button).
 * @param {Record<string, any>} manifest Patched in place.
 */
function addTestPermissions(manifest) {
  manifest.host_permissions = ['<all_urls>'];
  manifest.permissions = [...new Set([...(manifest.permissions ?? []), 'tabs'])];
}

/** The kit page hook (option kitHook), a classic script loaded before kit.js in the copy only. */
const KIT_HOOK = `// test build only
(() => {
  const listeners = [];
  const add = chrome.debugger && chrome.debugger.onDetach.addListener.bind(chrome.debugger.onDetach);
  if (add) {
    chrome.debugger.onDetach.addListener = (fn) => { listeners.push(fn); add(fn); };
  }
  const sent = [];
  if (chrome.debugger) {
    const send = chrome.debugger.sendCommand.bind(chrome.debugger);
    chrome.debugger.sendCommand = (t, m, p) => { sent.push(m); return send(t, m, p); };
  }
  const downloads = [];
  const download = chrome.downloads.download.bind(chrome.downloads);
  chrome.downloads.download = (o) => { downloads.push({ filename: o.filename, url: o.url, saveAs: o.saveAs, conflictAction: o.conflictAction }); return download(o); };
  globalThis.__thimbleTest = {
    sent,
    downloads,
    async cancelBar(tabId) {
      await chrome.debugger.detach({ tabId }).catch(() => undefined);
      for (const fn of listeners) fn({ tabId }, 'canceled_by_user');
    },
  };
})();
`;

/**
 * Adds KIT_HOOK to the kit page of the copy.
 * @param {string} dir The test copy.
 */
async function addKitHook(dir) {
  await writeFile(path.join(dir, 'src/kit/e2e-hook.js'), KIT_HOOK);
  const htmlPath = path.join(dir, 'src/kit/kit.html');
  const html = await readFile(htmlPath, 'utf8');
  const tag = '<script type="module" src="kit.js"></script>';
  if (!html.includes(tag)) throw new Error('e2e build: the kit.js script tag was not found in src/kit/kit.html');
  await writeFile(htmlPath, html.replace(tag, `<script src="e2e-hook.js"></script>\n  ${tag}`));
}

/**
 * @param {{ outDir?: string, debugger?: boolean, kitHook?: boolean }} [opts] `outDir`: build into
 *   this folder, and keep it. `debugger`, `kitHook`: see the header.
 * @returns {Promise<string>} The folder of the built copy.
 */
export async function buildExtension(opts = {}) {
  const { outDir } = opts;
  const manifest = JSON.parse(await readFile(path.join(REPO_ROOT, 'manifest.json'), 'utf8'));
  const version = String(manifest.version);

  /** @type {string} */
  let dir;
  if (outDir) {
    dir = path.resolve(outDir);
    const exists = await stat(dir).then(() => true, () => false);
    if (exists) {
      const marked = existsSync(path.join(dir, BUILD_MARKER_FILE));
      if (!marked) throw new Error(`${dir} exists and is not a test build; refusing to replace it`);
      await rm(dir, { recursive: true, force: true });
    }
    await mkdir(dir, { recursive: true });
  } else {
    await mkdir(BUILD_PARENT, { recursive: true });
    dir = await mkdtemp(path.join(BUILD_PARENT, 'build-'));
    process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  }

  await cp(path.join(REPO_ROOT, 'src'), path.join(dir, 'src'), { recursive: true });
  if (existsSync(path.join(REPO_ROOT, 'icons'))) {
    await cp(path.join(REPO_ROOT, 'icons'), path.join(dir, 'icons'), { recursive: true });
  }

  await addServiceWorkerHook(dir);
  addTestPermissions(manifest);
  if (opts.debugger) {
    manifest.permissions = [...new Set([...manifest.permissions, 'debugger'])];
    delete manifest.optional_permissions;
  }
  if (opts.kitHook) await addKitHook(dir);

  // Keep the list of icon paths only for the log line below.
  const wantedIcons = iconPaths(manifest);
  dropMissingIcons(manifest);
  const label = `${TEST_BUILD_NAME} (v${version}-e2e)`;
  manifest.name = label;
  manifest.short_name = TEST_BUILD_NAME;
  manifest.version_name = `${version}-e2e-test`;
  if (manifest.action) manifest.action.default_title = label;
  await writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await writeFile(path.join(dir, BUILD_MARKER_FILE), `${new Date().toISOString()}\n`);

  const missing = [...new Set(wantedIcons)].filter((file) => !existsSync(path.join(REPO_ROOT, file)));
  if (missing.length > 0) {
    console.warn(`e2e build: ${missing.length} icon file(s) missing, dropped from the test copy`);
  }
  return dir;
}
