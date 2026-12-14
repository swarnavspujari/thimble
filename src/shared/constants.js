// @ts-check
// Constants shared by every context: paths, commands, limits, debugger commands, kit file names.

export const PATHS = Object.freeze({
  serviceWorker: 'src/sw/sw.js',
  popup: 'src/popup/popup.html',
  result: 'src/result/result.html',
  kit: 'src/kit/kit.html',
  options: 'src/options/options.html',
  welcome: 'src/welcome/welcome.html',
  /** Top frame, in this order. Each file is an IIFE that is safe to inject twice. */
  pageScripts: Object.freeze([
    'src/page/core.js', 'src/page/styles.js', 'src/page/snapshot.js',
    'src/page/toast.js', 'src/page/picker.js', 'src/page/gather.js',
  ]),
  /** Other frames (no UI). */
  frameScripts: Object.freeze(['src/page/core.js', 'src/page/snapshot.js']),
  kitProbe: 'src/page/kit-probe.js',
});

export const COMMANDS = Object.freeze({ copyPage: 'copy-page', copyPart: 'copy-part' });
export const DEFAULT_KEYS = Object.freeze({ 'copy-page': 'Alt+Shift+C', 'copy-part': 'Alt+Shift+X' });

export const LIMITS = Object.freeze({
  // snapshot (page)
  maxNodes: 150_000,
  maxTextChars: 5_000_000,
  maxDepth: 400,
  maxNameChars: 500,
  maxAttrChars: 2_000,
  maxClassChars: 200,
  maxJsonLdChars: 1_000_000,
  maxOptions: 100,
  maxTextareaChars: 5_000,
  snapshotTimeoutMs: 10_000,
  // conversion and output
  maxOutputChars: 2_000_000,
  longTokens: 100_000,
  maxTableRows: 5_000,
  // storage.session (quota 10 MB)
  maxStoredBytes: 8_000_000,
  // picker
  maxParts: 20,
  pickTtlMs: 600_000,
  // gather
  gatherMaxRows: 2_000,
  gatherMaxMs: 60_000,
  gatherStepWaitMs: 400,
  gatherQuietMs: 150,
  gatherNoGrowthSteps: 3,
  gatherTtlMs: 120_000,
  // toast and popup
  toastMs: 8_000,
  recentCopyMs: 120_000,
  busyTtlMs: 30_000,
  badgeMs: 4_000,
  // kit
  kitSessionTtlMs: 600_000,
  kitMaxBodyBytes: 1_000_000,
  kitMaxBodiesBytes: 25_000_000,
  kitMaxEntries: 3_000,
  kitMaxHtmlBytes: 15_000_000,
  kitScreenshotMaxHeight: 16_384,
  kitScreenshotTimeoutMs: 10_000,
  kitMaxErrors: 1_000,
  kitMaxErrorChars: 2_000,
  kitIndexTextChars: 200_000,
  kitIndexOutlineLines: 150,
  kitMaxMedia: 5_000,
  kitMaxCssVars: 300,
  kitMaxZipBytes: 150_000_000,
  kitReloadQuietMs: 1_000,
  kitReloadMaxMs: 20_000,
  kitSettleMs: 1_000,
  kitClipIndexChars: 3_000,
  kitNetworkTotalBuffer: 100_000_000,
  kitNetworkResourceBuffer: 10_000_000,
});

/** The only debugger commands Thimble sends (also enforced by npm run policy). */
export const CDP_METHODS = Object.freeze([
  'Page.enable', 'Page.getFrameTree', 'Page.getLayoutMetrics', 'Page.captureScreenshot', 'Page.reload',
  'Network.enable', 'Network.getResponseBody', 'Network.getCookies',
  'Runtime.enable', 'Log.enable', 'Accessibility.getFullAXTree',
]);

export const KIT_FILES = Object.freeze({
  index: 'INDEX.md', outline: 'page-outline.yaml', html: 'page.html', requests: 'loaded.har.json',
  errors: 'page-errors.jsonl', media: 'media.json', storageKeys: 'storage-keys.json',
  styles: 'styles.json', screenshot: 'screenshot.png',
});

export const DOWNLOAD_FOLDER = 'thimble';
