# Module contracts

This file is the source of truth for the interfaces between Thimble's modules. Change it only
together with every module it affects. Product behaviour and copy are in
[product/user-stories.md](product/user-stories.md) and [product/screens.md](product/screens.md).
The text the user gets is specified in [product/output-format.md](product/output-format.md).
Security reasoning is in [threat-model.md](threat-model.md).

Words: in code and in this file, the serializable copy of the rendered page is the **page tree**.
A chosen element of the picker is a **part**. The zip of "Copy for agent" is the **kit**. Deep mode
(the `debugger` permission granted) makes a **full kit**; without it the kit page makes a **basic
kit**. None of the words "page tree", "snapshot", "DOM", "debugger", "Markdown", "HAR" or "CDP"
appear in the interface (see the words table in `docs/design-system.md`).

Units: plain names are CSS px. Names ending in `Ms` are milliseconds, in `Bytes` bytes, in `Chars`
UTF-16 code units.

## 1. Contexts and ownership

| Context | Files | Kind | Owns |
|---|---|---|---|
| Service worker | `src/sw/*` | ES module | Entry points (popup messages, commands, page messages), injection, the copy pipeline, the clipboard, the badge, opening pages, debugger clean-up. **No state in memory.** |
| Page scripts | `src/page/*` | classic scripts, isolated world, namespace `globalThis.__thimble` | Page tree snapshot, picker, toast, scroll-and-gather, kit probe. |
| Popup | `src/popup/*` | ES module page | The three actions, status of the last copy. |
| Result page | `src/result/*` | ES module page (tab) | Preview, toggles that re-copy, Save as file. |
| Kit page | `src/kit/*` | ES module page (small window, or a tab after “Open in a tab”) | Access request, checklist, the whole kit capture (debugger session included), zip, download, index copy. |
| Options page | `src/options/*` | ES module page (tab) | Settings form. |
| Welcome page | `src/welcome/*` | ES module page (tab) | First run. |
| Pure libraries | `src/lib/**`, `src/shared/*` | ES modules | No `chrome.*`, no DOM. Unit-tested in Node. |
| Look | `src/ui/*.css`, `icons/*.svg` | CSS, SVG | Written by the design-system work, consumed by every page. |

Only the service worker registers `chrome.runtime.onMessage` and `chrome.runtime.onConnect`. No
other context listens for runtime messages (policy check, section 11). The service worker sends
nothing to pages with `sendMessage`: it calls into page scripts with
`chrome.scripting.executeScript({ func })`, and extension pages learn about new copies through
`chrome.storage.onChanged`.

### Module map

```text
manifest.json                         B3
scripts/permissions-baseline.json     B3
scripts/lib/policy.mjs                B3 (rule changes in section 11)
src/shared/constants.js               B3, phase 0, verbatim from section 4.1
src/shared/errors.js                  B3, phase 0, verbatim from section 4.2
src/shared/protocol.js                B3, phase 0, verbatim from section 4.3
src/shared/types.js                   B3, phase 0, verbatim from section 4.4
src/shared/settings.js                B3, phase 0, verbatim from section 4.5
src/shared/urls.js                    B3, phase 0, verbatim from section 4.6
src/shared/secrets.js                 B3, phase 0, verbatim from section 4.7
src/sw/sw.js                          B3  entry: top-level listeners only
src/sw/router.js                      B3  routeCheck + dispatch table
src/sw/copy.js                        B3  copyPage, startPicker, onPicked, startGather, onGathered
src/sw/page-access.js                 B3  injectPageScripts, snapshotTab (also imported by src/kit)
src/sw/clipboard.js                   B3  writeText
src/sw/commands.js                    B3  onCommand
src/sw/pages.js                       B3  openResult, openKit, openWelcome
src/sw/badge.js                       B3  showBadgeError
src/sw/kit-guard.js                   B3  'kit' port: detach the debugger when the kit page goes away
src/sw/busy.js                        B3  per-tab lock in storage.session
src/page/core.js                      B1  namespace, visibility, shadow roots, walker, URL resolve
src/page/styles.js                    B1  CSS text for the in-page UI (constructable sheets)
src/page/snapshot.js                  B1  __thimble.snapshot.take
src/page/picker.js                    B1  __thimble.picker.start
src/page/toast.js                     B1  __thimble.toast.show
src/page/gather.js                    B1  __thimble.gather.start
src/page/kit-probe.js                 B5  __thimble.kitProbe.run
src/lib/convert.js                    B2  convertPage, renderMarkdown (public entry points)
src/lib/frames.js                     B2  stitchFrames
src/lib/doc.js                        B2  buildDoc (page tree -> Doc)
src/lib/prune.js                      B2  chrome removal, link density
src/lib/tables.js                     B2  real tables, ARIA grids, fake tables, key/value
src/lib/classify.js                   B2  cell classifiers (time, price, duration...)
src/lib/meta.js                       B2  front matter from PageMeta (JSON-LD, OpenGraph, microdata)
src/lib/render.js                     B2  Doc -> text
src/lib/inline.js                     B2  inline joining with layout-aware separators, escaping
src/lib/yaml.js                       B2  YAML scalars for front matter
src/lib/text.js                       B2  whitespace, invisible characters, wordCount, estimateTokens
src/lib/instructions.js               B2  detectAiInstructions
src/lib/names.js                      B2  fileSlug for downloads
src/lib/kit/*.js                      B5  redact, har, outline, media, styles, index-md, clip-index, zip, crc32
src/popup/*                           B4
src/result/*                          B4
src/options/*                         B4
src/welcome/*                         B4
src/kit/*                             B5  kit.html, kit.js, kit.css, access.js, cdp.js, capture.js, build.js, download.js
test/unit/*.test.js                   owner of the module under test
test/unit/kit/*.test.js               B5
test/fixtures/**                      B2
e2e/<name>.spec.js                    see section 12
```

## 2. Flows

### 2.1 Copy page (popup, command)

1. Trigger: the popup sends `ui/copy-page { tabId }` (the popup opened and `settings.copyOnOpen`
   is on, or the user pressed **Copy page**), or command `copy-page` fires
   (`commands.onCommand(command, tab)`). **Recent-copy rule:** when the popup opens and `last` has
   `tabId === tab.id`, `url === tab.url` and is younger than `LIMITS.recentCopyMs`, the popup shows
   that copy (screens.md S1 "Recent") and sends nothing, so opening the popup after a shortcut or
   picker copy never overwrites it.
2. SW `copyPage(tabId, trigger)` in `src/sw/copy.js`:
   1. `tab = await chrome.tabs.get(tabId)`. `classifyUrl(tab.url, fileAccess)` (section 4.6) where
      `fileAccess = await chrome.extension.isAllowedFileSchemeAccess()`. A code → throw
      `ThimbleError(code)`.
   2. `busy.acquire(tabId)` (section 6). Held → `E_BUSY`.
   3. `snapshotTab(tabId, { mode: 'page' })` (section 2.6).
   4. `settings = normalizeSettings((await chrome.storage.local.get('settings')).settings)`.
   5. `result = convertPage(snapshots, { mode: 'page', clippedAt: new Date().toISOString(),
      render: renderOptionsFrom(settings) })`.
   6. `result.render.words === 0` → `E_CANVAS_ONLY` when `result.warnings` has `W_CANVAS`, `E_PDF`
      when the top snapshot has `stats.pdf`, else `E_EMPTY`.
   7. `copied = await writeText(result.render.text)` (section 2.8).
   8. Store `last` (section 6) with `kind: 'page'`.
   9. Every trigger (popup and command; decisions.md: a toast after every copy): when
      `settings.showToast` is on, or `copied` is false, inject the page scripts into the top frame
      and call `__thimble.toast.show(model)` (section 5.4). A failed toast injection is ignored (the
      copy already worked).
   10. `busy.release(tabId)` in `finally`.
   11. Reply `{ summary }` (`CopySummary`).
3. Errors on the command path cannot show a toast when injection is impossible: SW calls
   `showBadgeError(tabId, code)`: badge text `!`, colour `#B3261E`, title = the error message, for
   4 s. Errors on the popup path come back in the reply and the popup shows them.

### 2.2 Copy this part (picker)

1. Trigger: popup **Copy this part** (`ui/copy-part { tabId }`; the popup then calls
   `window.close()` so the page gets focus), or command `copy-part`.
2. SW `startPicker(tabId)`: classify the URL (2.1 step 1), `injectPageScripts(tabId)` (top frame),
   `pickId = crypto.randomUUID()`, store `pick = { tabId, pickId, at }` in storage.session, then
   `executeScript({ func: (cfg) => globalThis.__thimble.picker.start(cfg), args: [PickerConfig] })`.
3. The picker runs in the page (section 5.3). On copy it builds one `PartSnapshot` and sends
   `page/picked { pickId, snapshot }`.
4. SW `onPicked(msg, sender)`: `pick.tabId === sender.tab.id` and `pick.pickId === msg.pickId` and
   `Date.now() - pick.at < LIMITS.pickTtlMs`, else `E_FORBIDDEN_SENDER`. Remove `pick`.
   `convertPage([partSnapshot], { mode: 'part', partLabels: snapshot.labels, ... })` (the one
   `PartSnapshot` as sent, parts and labels capped at `LIMITS.maxParts`), `writeText`, store `last` with
   `kind: 'part'`, reply `{ summary }`. The picker then shows the toast itself with the summary.
5. Esc in the picker: the picker removes itself and sends nothing. `pick` expires by its TTL.

### 2.3 Scroll and gather

1. Trigger: the toast button **Gather all rows** (page) or `ui/gather { tabId }` from the popup or
   the result page.
2. From an extension page: SW injects the page scripts, stores `gather = { tabId, gatherId, at }`,
   and calls `__thimble.gather.start({ gatherId, ... })`. From the toast: the toast calls
   `page/gather-start {}` first; SW stores `gather` for `sender.tab.id` and replies
   `{ gatherId }`; the toast then calls `__thimble.gather.start(...)` in its own world.
3. The page scrolls and merges rows (section 5.5) and sends `page/gathered { gatherId, snapshot }`
   with a full top-frame `FrameSnapshot` whose row container holds the merged rows.
4. SW checks `gather` like `pick`, converts with `mode: 'page'`, writes the clipboard, stores `last`
   with `kind: 'gather'`, replies `{ summary }`. The page updates the toast.

### 2.4 Copy for agent (kit)

1. Trigger: popup **Copy for agent**, toast link, or result page button → `ui/open-kit { tabId }`
   or `page/open-kit {}`.
2. SW `openKit(tabId)`: classify the URL (a restricted page still opens the kit page, which shows
   the error), `nonce = crypto.randomUUID()`, store
   `kitSession = { nonce, tabId, windowId, url, title, at, attached: false }`, then
   `chrome.windows.create({ url: PATHS.kit + '#' + nonce, type: 'popup', width: 440, height: 680,
   left, top, focused: true })`. `left/top`: right edge of the tab's window minus 460, top + 80
   (clamped to the screen by Chrome).
3. The kit page reads `kitSession`, checks the nonce and `Date.now() - at < LIMITS.kitSessionTtlMs`,
   and runs the capture (section 7). It writes the clipboard itself and downloads the zip itself.

### 2.5 Result page

`page/open-result {}` (toast) → SW `openResult(sender.tab)`: `chrome.tabs.create({ url:
PATHS.result + '?id=' + last.id, index: tab.index + 1, openerTabId: tab.id })`. The popup and the
kit page open it the same way with `chrome.tabs.create` themselves. The result page reads `last`
from storage.session and listens to `chrome.storage.onChanged` (area `session`, key `last`).

### 2.6 Snapshot of a tab (`src/sw/page-access.js`, also used by the kit page)

```js
/**
 * Injects the page scripts into the top frame (and core + snapshot into every frame when
 * allFrames), idempotently.
 * @param {number} tabId
 * @param {{ allFrames?: boolean, extra?: string[] }} [opts] extra: more files for the top frame
 * @returns {Promise<void>} Rejects with ThimbleError(E_INJECT_FAILED | E_PAGE_TIMEOUT)
 */
export async function injectPageScripts(tabId, opts) {}

/**
 * Takes the page tree of every frame Chrome lets Thimble read.
 * Top frame: PATHS.pageScripts. Other frames: PATHS.frameScripts. Then
 * executeScript({ target: { tabId, allFrames: true }, func: (o) => JSON.stringify(globalThis.__thimble.snapshot.take(o)), args: [opts] }).
 * The tree travels as JSON text (Chrome copies one string far faster than 150,000 objects) and is
 * parsed in the worker. Frames that reject, return null or return text that does not parse are skipped. No top-frame result → E_INJECT_FAILED.
 * Whole call bounded by LIMITS.snapshotTimeoutMs → E_PAGE_TIMEOUT.
 * @param {number} tabId
 * @param {SnapshotOptions} opts
 * @returns {Promise<FrameSnapshot[]>} top frame first
 */
export async function snapshotTab(tabId, opts) {}
```

Each `FrameSnapshot.key` is set by SW to `String(frameId)` from the injection result; the top
frame is `'0'`. `stitchFrames` (lib) matches child frames to `iframe` nodes (section 4.4).

### 2.7 First run, update, commands

- `runtime.onInstalled({ reason: 'install' })` → `openWelcome()` (`chrome.tabs.create`). Nothing
  on `update`.
- `commands.onCommand('copy-page' | 'copy-part', tab)`: the command grants `activeTab` for `tab`.
  `copy-page` → `copyPage(tab.id, 'command')`; `copy-part` → `startPicker(tab.id)`.
- `_execute_action` opens the popup (no default key; the user can set one).

### 2.8 Clipboard

`src/sw/clipboard.js`:

```js
/**
 * Writes text with the worker's navigator.clipboard (an extension service worker with
 * clipboardWrite needs no focus and no gesture). Feature-detected; never throws.
 * @param {string} text
 * @returns {Promise<boolean>} true when written
 */
export async function writeText(text) {}
```

Fallbacks, in order, when `copied` is false:
- Popup and result page and kit page: their own `navigator.clipboard.writeText(text)` inside the
  click handler of a **Copy** button, no `await` before the call.
- Toast: the **Copy** button calls `navigator.clipboard.write([new ClipboardItem({ 'text/plain':
  promiseOfBlob })])` synchronously in the click, where the promise resolves from
  `page/get-last-text { copyId }`. Refused again → the toast shows "Your browser blocked copying on
  this page. Open the preview to copy it." with **See what was copied**.
- `ui/write-clipboard { text }` lets an extension page ask SW to write (used by the kit page when
  its window lost focus during a long capture).

Thimble never reads the clipboard.

## 3. Messages

Envelope: `{ v: 1, target: 'sw', type, ...fields }`, built with `makeMessage(type, fields)`.
Reply: `{ ok: true, ...data }` or `{ ok: false, error: { code, message } }`.
Senders use `chrome.runtime.sendMessage`. The SW listener calls `routeCheck(msg, sender, env)`
first: `null` → return `false` (ignore); an `ErrorInfo` → reply with it; `'ok'` → dispatch.
Unknown fields, wrong types, wrong sender kind → `E_BAD_MESSAGE` / `E_FORBIDDEN_SENDER`.

| Type | From | Fields | Reply data |
|---|---|---|---|
| `ui/copy-page` | popup | `tabId: number` | `{ summary: CopySummary }` |
| `ui/copy-part` | popup | `tabId: number` | `{}` (picker started) |
| `ui/gather` | popup, result | `tabId: number` | `{}` (gather started; result arrives in `last`) |
| `ui/open-kit` | popup, result | `tabId: number` | `{}` |
| `ui/write-clipboard` | popup, result, kit | `text: string` (≤ `LIMITS.maxOutputChars`) | `{ copied: boolean }` |
| `page/picked` | page, top frame | `pickId: string`, `snapshot: PartSnapshot` | `{ summary: CopySummary }` |
| `page/gather-start` | page, top frame | none | `{ gatherId: string }` |
| `page/gathered` | page, top frame | `gatherId: string`, `snapshot: FrameSnapshot` | `{ summary: CopySummary }` |
| `page/open-result` | page, top frame | none | `{}` |
| `page/open-kit` | page, top frame | none | `{}` |
| `page/get-last-text` | page, top frame | `copyId: string` | `{ text: string }` (only when `last.tabId === sender.tab.id` and `last.id === copyId`) |

Port `kit` (kit page → SW, `chrome.runtime.connect({ name: 'kit' })`): posts
`{ type: 'kit/attached', tabId }` right after `chrome.debugger.attach` resolves,
`{ type: 'kit/ping', tabId }` every 20 s while connected (a port message keeps the worker from being
stopped at its 30 s idle limit mid-capture; the SW ignores it) and `{ type: 'kit/detached', tabId }`
after detach. SW `kit-guard.js` sets
`kitSession.attached`. On `port.onDisconnect` with `attached` still true, SW calls
`chrome.debugger.detach({ tabId })` (errors ignored) and sets it false. Only senders whose
`sender.url` starts with `chrome.runtime.getURL(PATHS.kit)` may connect; others are disconnected.

Sender kinds (`senderKind(sender, env)`):
- `'popup' | 'result' | 'kit' | 'options' | 'welcome'`: `sender.id === env.extensionId` and
  `sender.url` starts with `env.extensionOrigin + '/src/<name>/'`.
- `'page'`: `sender.id === env.extensionId`, `sender.tab` set, `sender.frameId === 0`, `sender.url`
  is not an extension URL.
- anything else `'unknown'` → `null` (ignored without reply).

## 4. Shared files (phase 0, verbatim)

B3 writes these files exactly as specified and they are merged before B1, B2, B4 and B5 start.
Each starts with `// @ts-check` and a one-line file comment.

### 4.1 `src/shared/constants.js`

```js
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
```

### 4.2 `src/shared/errors.js`

```js
export const ERR = Object.freeze({
  NO_PAGE: 'E_NO_PAGE',
  RESTRICTED_PAGE: 'E_RESTRICTED_PAGE',
  WEB_STORE: 'E_WEB_STORE',
  FILE_ACCESS: 'E_FILE_ACCESS',
  PDF: 'E_PDF',
  INJECT_FAILED: 'E_INJECT_FAILED',
  PAGE_TIMEOUT: 'E_PAGE_TIMEOUT',
  PAGE_CHANGED: 'E_PAGE_CHANGED',
  EMPTY: 'E_EMPTY',
  CANVAS_ONLY: 'E_CANVAS_ONLY',
  BUSY: 'E_BUSY',
  CLIPBOARD: 'E_CLIPBOARD',
  NOTHING_COPIED: 'E_NOTHING_COPIED',
  ACCESS_DECLINED: 'E_ACCESS_DECLINED',
  BAR_CLOSED: 'E_BAR_CLOSED',
  DEBUGGER_BUSY: 'E_DEBUGGER_BUSY',
  TAB_CLOSED: 'E_TAB_CLOSED',
  PAGE_LEFT: 'E_PAGE_LEFT',
  KIT_LINK_OLD: 'E_KIT_LINK_OLD',
  DOWNLOAD_FAILED: 'E_DOWNLOAD_FAILED',
  STORAGE: 'E_STORAGE',
  BAD_MESSAGE: 'E_BAD_MESSAGE',
  FORBIDDEN_SENDER: 'E_FORBIDDEN_SENDER',
  INTERNAL: 'E_INTERNAL',
});

/** User-facing text for each code. Plain words, no page data. */
export const ERROR_TEXT = Object.freeze({
  E_NO_PAGE: 'Open a web page, then click Thimble.',
  E_RESTRICTED_PAGE: 'Chrome does not let extensions read this page.',
  E_WEB_STORE: 'Chrome does not let extensions read the Chrome Web Store.',
  E_FILE_ACCESS: 'To copy files on your computer, turn on “Allow access to file URLs” for Thimble.',
  E_PDF: 'This is a PDF file. Thimble copies web pages, not PDF files.',
  E_INJECT_FAILED: 'Thimble could not read this page. Reload the page and try again.',
  E_PAGE_TIMEOUT: 'The page took too long to answer. Try again when it has finished loading.',
  E_PAGE_CHANGED: 'The page changed while Thimble was reading it. Try again.',
  E_EMPTY: 'Thimble found no text on this page. If it is still loading, wait and try again.',
  E_CANVAS_ONLY: 'This page draws its text as a picture, so there is no text to copy. Copy for agent saves a screenshot instead.',
  E_BUSY: 'Thimble is already working on this page.',
  E_CLIPBOARD: 'Your browser blocked copying. Press Copy to try again.',
  E_NOTHING_COPIED: 'Nothing copied yet. Copy a page first.',
  E_ACCESS_DECLINED: 'Thimble did not get access, so it can’t make the full kit.',
  E_BAR_CLOSED: 'You closed Chrome’s bar, so Thimble stopped. Nothing was saved.',
  E_DEBUGGER_BUSY: 'Another tool is already connected to this tab. Close DevTools for this tab, then try again.',
  E_TAB_CLOSED: 'The page was closed, so Thimble stopped.',
  E_PAGE_LEFT: 'The page went to another site while Thimble was recording, so Thimble stopped. Nothing was saved.',
  E_KIT_LINK_OLD: 'This window is out of date. Click the Thimble button and choose Copy for agent again.',
  E_DOWNLOAD_FAILED: 'Chrome could not save the kit. Check that Chrome can save to your Downloads folder.',
  E_STORAGE: 'The text is on your clipboard, but Thimble could not keep it for the preview.',
  E_BAD_MESSAGE: 'Something went wrong inside Thimble. Try again.',
  E_FORBIDDEN_SENDER: 'Something went wrong inside Thimble. Try again.',
  E_INTERNAL: 'Something went wrong inside Thimble. Try again.',
});

export class ThimbleError extends Error {
  /** @param {string} code One of ERR. @param {string} [message] Defaults to ERROR_TEXT[code]. */
  constructor(code, message) {
    super(message ?? ERROR_TEXT[code] ?? ERROR_TEXT.E_INTERNAL);
    this.name = 'ThimbleError';
    this.code = Object.values(ERR).includes(code) ? code : ERR.INTERNAL;
  }
}

/** @param {unknown} e @returns {{ code: string, message: string }} Never leaks a raw message. */
export function toErrorInfo(e) {
  if (e instanceof ThimbleError) return { code: e.code, message: e.message };
  return { code: ERR.INTERNAL, message: ERROR_TEXT.E_INTERNAL };
}
```

Warnings (not errors) are codes in `CopySummary.warnings`:

```js
export const WARN = Object.freeze({
  TRUNCATED: 'W_TRUNCATED',           // output cut at LIMITS.maxOutputChars or snapshot caps hit
  LONG: 'W_LONG',                     // tokens > LIMITS.longTokens
  FRAMES_UNREADABLE: 'W_FRAMES_UNREADABLE',
  CANVAS: 'W_CANVAS',                 // a canvas covers > 50 % of the viewport and has no text
  ROWS_OFFSCREEN: 'W_ROWS_OFFSCREEN', // a gather hint exists
  AI_INSTRUCTIONS: 'W_AI_INSTRUCTIONS',
  SECRETS_HIDDEN: 'W_SECRETS_HIDDEN',
  NOT_STORED: 'W_NOT_STORED',         // last.doc is null (too large for the preview toggles)
});
```

`WARN` lives in `src/shared/errors.js` too.

### 4.3 `src/shared/protocol.js`

```js
import { ERR, ERROR_TEXT } from './errors.js';
import { LIMITS } from './constants.js';

export const PROTOCOL_VERSION = 1;
export const TARGET_SW = 'sw';
export const KIT_PORT = 'kit';

export const MSG = Object.freeze({
  UI_COPY_PAGE: 'ui/copy-page',
  UI_COPY_PART: 'ui/copy-part',
  UI_GATHER: 'ui/gather',
  UI_OPEN_KIT: 'ui/open-kit',
  UI_WRITE_CLIPBOARD: 'ui/write-clipboard',
  PAGE_PICKED: 'page/picked',
  PAGE_GATHER_START: 'page/gather-start',
  PAGE_GATHERED: 'page/gathered',
  PAGE_OPEN_RESULT: 'page/open-result',
  PAGE_OPEN_KIT: 'page/open-kit',
  PAGE_GET_LAST_TEXT: 'page/get-last-text',
});

/** Allowed sender kinds and field validators per type. */
const isTabId = (v) => Number.isInteger(v) && v >= 0;
const isId = (v) => typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const SCHEMA = Object.freeze({
  'ui/copy-page': { from: ['popup'], fields: { tabId: isTabId } },
  'ui/copy-part': { from: ['popup'], fields: { tabId: isTabId } },
  'ui/gather': { from: ['popup', 'result'], fields: { tabId: isTabId } },
  'ui/open-kit': { from: ['popup', 'result'], fields: { tabId: isTabId } },
  'ui/write-clipboard': {
    from: ['popup', 'result', 'kit'],
    fields: { text: (v) => typeof v === 'string' && v.length <= LIMITS.maxOutputChars },
  },
  'page/picked': { from: ['page'], fields: { pickId: isId, snapshot: isObj } },
  'page/gather-start': { from: ['page'], fields: {} },
  'page/gathered': { from: ['page'], fields: { gatherId: isId, snapshot: isObj } },
  'page/open-result': { from: ['page'], fields: {} },
  'page/open-kit': { from: ['page'], fields: {} },
  'page/get-last-text': { from: ['page'], fields: { copyId: isId } },
});

/** @param {string} type @param {Record<string, unknown>} [fields] */
export function makeMessage(type, fields = {}) {
  return { v: PROTOCOL_VERSION, target: TARGET_SW, type, ...fields };
}
/** @param {Record<string, unknown>} [data] */
export function ok(data = {}) { return { ok: true, ...data }; }
/** @param {string} code @param {string} [message] */
export function fail(code, message) {
  return { ok: false, error: { code, message: message ?? ERROR_TEXT[code] ?? ERROR_TEXT.E_INTERNAL } };
}

/**
 * @typedef {{ extensionId: string, extensionOrigin: string }} RouteEnv
 * @param {any} sender chrome.runtime.MessageSender
 * @param {RouteEnv} env
 * @returns {'popup'|'result'|'kit'|'options'|'welcome'|'page'|'unknown'}
 */
export function senderKind(sender, env) { /* section 3 rules */ }

/**
 * @param {unknown} msg
 * @param {any} sender
 * @param {RouteEnv} env
 * @returns {null | 'ok' | { ok: false, error: { code: string, message: string } }}
 *   null: not ours (wrong id, unknown sender) → ignore without reply.
 *   fail(E_BAD_MESSAGE): not an object, v !== 1, target !== 'sw', unknown type, a field missing,
 *   a field failing its validator, or any extra field.
 *   fail(E_FORBIDDEN_SENDER): sender kind not in SCHEMA[type].from.
 */
export function routeCheck(msg, sender, env) {}
```

The body of `senderKind` and `routeCheck` is B3's to write; the behaviour above is the contract.
`test/unit/protocol.test.js` (B3) covers every row of section 3, one extra field, one wrong type,
one wrong sender per type.

### 4.4 `src/shared/types.js` (JSDoc only, no runtime code but `export {}`)

```js
/** @typedef {[number, number, number, number]} Box  x, y, width, height; document coordinates; rounded */

/**
 * @typedef {'block'|'inline'|'inline-block'|'flex'|'grid'|'table'|'row'|'cell'|'list-item'|'contents'|'other'} Display
 */

/**
 * One node of the page tree. Text runs have tag '#text'. Every string is untrusted page data.
 * @typedef {Object} PageNode
 * @property {string} tag            lower-case tag name, or '#text'
 * @property {number} ref            index in snapshot order, unique within one FrameSnapshot
 * @property {string} [text]         '#text' only: text with whitespace collapsed (kept when pre)
 * @property {string} [role]         role attribute if set, else implicit ARIA role, else absent
 * @property {string} [name]         accessible name when it is not just the text content (aria-label,
 *                                   aria-labelledby, alt, title, <label>, <legend>, <caption>, <figcaption>)
 * @property {Record<string, string>} [attrs]  only ATTR_ALLOW keys; URLs resolved to absolute
 * @property {Display} [display]
 * @property {Box} [box]             absent for '#text'
 * @property {{ size: number, weight: number }} [font]  only where it differs from the parent
 * @property {boolean} [struck]      computed text-decoration has line-through, or s/del/strike
 * @property {boolean} [srOnly]      visually hidden but read by screen readers
 * @property {boolean} [pre]         whitespace preserved (pre, code inside pre, textarea)
 * @property {boolean} [fixed]       position fixed or sticky
 * @property {boolean} [shadow]      this element's children came from its shadow root
 * @property {string} [disclosure]  a disclosure panel (accordion, tab panel): its label, '' when the
 *                                  label is already page text (output-format.md §3.7)
 * @property {boolean} [collapsed]   a closed disclosure panel read in place (no boxes inside it)
 * @property {FormState} [form]
 * @property {string} [frame]        iframe/frame: FrameSnapshot.key that fills it, or '' when unreadable
 * @property {PageNode[]} [kids]
 */

/**
 * ATTR_ALLOW = href, src, alt, title, lang, dir, colspan, rowspan, scope, headers, datetime, type,
 * start, reversed, value (li/meter/progress only), min, max, download, itemprop, itemtype, itemscope,
 * content (meta only), class, id, data-testid, data-lang, data-language (code language), aria-level, aria-rowcount, aria-colcount,
 * aria-rowindex, aria-colindex, aria-setsize, aria-posinset, aria-sort, aria-selected, aria-checked,
 * aria-pressed, aria-current, aria-expanded, aria-disabled, disabled, width, height (img/video/canvas),
 * poster, srcset-best (the largest candidate of srcset/sizes, resolved), natural (img: "WxH").
 */

/**
 * @typedef {Object} FormState
 * @property {'text'|'number'|'date'|'checkbox'|'radio'|'select'|'textarea'|'range'|'file'|'color'|'secret'} kind
 * @property {string} [value]        never present when kind is 'secret'
 * @property {boolean} [checked]
 * @property {{ text: string, selected: boolean, disabled: boolean }[]} [options]  ≤ LIMITS.maxOptions
 * @property {string} [placeholder]
 * @property {boolean} [disabled]
 */

/**
 * @typedef {Object} PageMeta
 * @property {string} title
 * @property {string} url             location.href at snapshot time
 * @property {string} [canonical]
 * @property {string} [lang]
 * @property {Record<string, string>} meta   <meta name|property> → content (description, author,
 *                                           og:*, twitter:*, article:*, product:*), ≤ 200 entries
 * @property {unknown[]} jsonLd       JSON.parse of each application/ld+json script (failures skipped),
 *                                    total source ≤ LIMITS.maxJsonLdChars
 * @property {MicroItem[]} microdata  top-level itemscope items, ≤ 50, depth ≤ 4
 */

/** @typedef {{ type: string, props: Record<string, (string|MicroItem)[]> }} MicroItem */

/**
 * @typedef {Object} SnapshotStats
 * @property {number} nodes
 * @property {number} textChars
 * @property {number} hiddenSkipped   elements skipped as invisible
 * @property {number} shadowRoots
 * @property {number} framesUnreadable
 * @property {number} canvasArea      sum of visible canvas area without fallback text, CSS px²
 * @property {number} viewportArea
 * @property {boolean} pdf            the top document is Chrome's PDF viewer or holds a full-page PDF embed
 * @property {boolean} truncated      a LIMITS cap stopped the walk
 * @property {number} ms
 */

/**
 * @typedef {Object} GatherHint
 * @property {number} ref             PageNode.ref of the row container
 * @property {number} rows            rows present now
 * @property {number|null} expected   aria-rowcount / aria-setsize when given
 * @property {'aria-count'|'scroll-container'|'window'} reason
 */

/**
 * @typedef {Object} FrameSnapshot
 * @property {string} key             set by the SW: String(frameId); '0' is the top frame
 * @property {string} url
 * @property {boolean} top
 * @property {PageMeta} meta
 * @property {PageNode} root          the <body> (or the frameset), already pruned of invisible nodes
 * @property {SnapshotStats} stats
 * @property {GatherHint|null} gather
 * @property {{ width: number, height: number, scrollX: number, scrollY: number, dpr: number }} viewport
 */

/**
 * What the picker sends: the chosen parts (page order) of the top frame.
 * @typedef {Object} PartSnapshot
 * @property {PageMeta} meta
 * @property {PageNode[]} parts       subtrees, each rooted at the chosen element
 * @property {string[]} labels        the chip label of each part ("Table · 12 rows")
 * @property {SnapshotStats} stats
 * @property {FrameSnapshot['viewport']} viewport
 */

/**
 * @typedef {Object} SnapshotOptions
 * @property {'page'|'part'|'kit'} mode
 * @property {boolean} [boxes]        default true
 */

/** @typedef {{ links: boolean, images: boolean, frontMatter: boolean, hideSecrets: boolean }} RenderOptions */

/**
 * @typedef {Object} ConvertOptions
 * @property {'page'|'part'} mode     'part' skips chrome pruning (the user chose the part)
 * @property {string} clippedAt       ISO 8601 UTC
 * @property {RenderOptions} render
 * @property {string[]} [partLabels]
 */

/**
 * Format-independent document. Every string is plain text (no markup); render.js escapes.
 * @typedef {{ meta: FrontMatter, blocks: Block[], notes: string[] }} Doc
 * @typedef {Record<string, string | Record<string, string>>} FrontMatter   ordered as output-format.md §2
 * @typedef {{ t: 'text', s: string } | { t: 'link', s: string, href: string } | { t: 'img', alt: string, src: string }
 *   | { t: 'code', s: string } | { t: 'strong', s: string } | { t: 'em', s: string } | { t: 'br' }} Inline
 * @typedef {{ k: 'heading', level: number, inl: Inline[] }
 *   | { k: 'para', inl: Inline[] }
 *   | { k: 'list', ordered: boolean, start: number, reversed?: boolean, items: { task?: boolean, checked?: boolean, blocks: Block[] }[] }
 *   | { k: 'table', head: string[], rows: Inline[][][], caption?: string, note?: string }
 *   | { k: 'kv', title?: string, pairs: { key: string, value: Inline[] }[] }
 *   | { k: 'code', lang: string, text: string }
 *   | { k: 'quote', blocks: Block[] }
 *   | { k: 'image', alt: string, src: string, caption?: string }
 *   | { k: 'media', kind: 'video'|'audio'|'embed', title: string, src: string }
 *   | { k: 'frame', src: string, title: string }
 *   | { k: 'canvas', width: number, height: number }
 *   | { k: 'form', title: string, fields: { label: string, value: string, kind: FormState['kind'], checked?: boolean }[] }
 *   | { k: 'rule' }
 *   | { k: 'warn', blocks: Block[] }
 *   | { k: 'part', label: string, index: number, blocks: Block[] }} Block
 */

/**
 * @typedef {Object} RenderResult
 * @property {string} text
 * @property {number} words           whitespace-separated words of the body (front matter excluded)
 * @property {number} tokens          estimateTokens(text)
 * @property {number} secretsHidden
 * @property {string[]} warnings      WARN codes that rendering adds (TRUNCATED, LONG, SECRETS_HIDDEN)
 */

/**
 * @typedef {Object} ConvertResult
 * @property {Doc} doc
 * @property {RenderResult} render
 * @property {string[]} warnings      all WARN codes, de-duplicated
 * @property {GatherHint|null} gather
 * @property {{ tables: number, rows: number, images: number, links: number, framesUnreadable: number }} counts
 */

/**
 * Sent to the popup and the toast, and kept in LastCopy.
 * @typedef {Object} CopySummary
 * @property {string} id              crypto.randomUUID()
 * @property {'page'|'part'|'gather'} kind
 * @property {number} parts           1 for page and gather
 * @property {number} words
 * @property {number} tokens
 * @property {number} rows            rows in the gathered list (gather only, else 0)
 * @property {number} secretsHidden
 * @property {number} framesUnreadable
 * @property {string[]} warnings
 * @property {boolean} copied         false: the clipboard write failed; show the Copy button
 * @property {boolean} gatherable
 * @property {string} title           page title (untrusted; render with textContent only)
 * @property {string} at              ISO time
 */

/**
 * storage.session 'last'.
 * @typedef {Object} LastCopy
 * @property {string} id
 * @property {number} tabId
 * @property {string} url
 * @property {string} title
 * @property {CopySummary} summary
 * @property {string} text            exactly what was written to the clipboard
 * @property {Doc|null} doc           null when JSON size of doc + text > LIMITS.maxStoredBytes
 * @property {RenderOptions} options  the options `text` was rendered with
 */

/** @typedef {import('./settings.js').Settings} Settings */
/** @typedef {import('./settings.js').KitChoices} KitChoices */

/**
 * In-page toast model (section 5.4).
 * @typedef {Object} ToastModel
 * @property {'copied'|'error'|'gathering'} state
 * @property {CopySummary} [summary]
 * @property {string} [errorCode]
 * @property {boolean} sticky         settings.toastStays
 * @property {{ page: string, part: string }} keys   current shortcut labels, '' when unset
 */

/** @typedef {{ pickId: string, keys: { page: string, part: string }, sticky: boolean, showToast: boolean }} PickerConfig */
/** @typedef {{ gatherId: string, sticky: boolean }} GatherConfig */

export {};
```

`stitchFrames` rule (lib): for every node with `frame !== undefined` in document order, take the
first unused non-top `FrameSnapshot` whose `url` equals the node's resolved `attrs.src` (ignoring the
fragment); else leave `frame: ''` (unreadable). Unmatched snapshots are appended at the end of the
top root as one `part`-less section titled by their `meta.title`.

### 4.5 `src/shared/settings.js`

```js
/**
 * @typedef {Object} Settings
 * @property {1} v
 * @property {boolean} copyOnOpen   clicking the Thimble button copies the page at once
 * @property {boolean} links
 * @property {boolean} images
 * @property {boolean} frontMatter  "Page facts at the top"
 * @property {boolean} hideSecrets
 * @property {boolean} showToast    message in the page after every copy
 * @property {boolean} toastStays   keep the message until it is closed
 */
export const DEFAULT_SETTINGS = Object.freeze({
  v: 1, copyOnOpen: true, links: true, images: true, frontMatter: true,
  hideSecrets: true, showToast: true, toastStays: false,
});

/**
 * Remembered checklist of the kit page. hideSecrets is not here: it starts on every time.
 * @typedef {Object} KitChoices
 * @property {1} v
 * @property {boolean} text @property {boolean} outline @property {boolean} html
 * @property {boolean} requests @property {boolean} errors @property {boolean} media
 * @property {boolean} storageKeys @property {boolean} styles @property {boolean} screenshot
 * @property {boolean} reload
 */
export const DEFAULT_KIT_CHOICES = Object.freeze({
  v: 1, text: true, outline: true, html: true, requests: true, errors: true, media: true,
  storageKeys: true, styles: true, screenshot: true, reload: false,
});

/** Unknown keys dropped, wrong types replaced by the default. Never throws. */
export function normalizeSettings(raw) {}
export function normalizeKitChoices(raw) {}
/** @param {Settings} s @returns {import('./types.js').RenderOptions} */
export function renderOptionsFrom(s) {
  return { links: s.links, images: s.images, frontMatter: s.frontMatter, hideSecrets: s.hideSecrets };
}
```

### 4.6 `src/shared/urls.js`

```js
/**
 * @param {string|undefined} url  tab.url (undefined when Chrome hides it)
 * @param {boolean} fileAccess    chrome.extension.isAllowedFileSchemeAccess()
 * @returns {null | 'E_NO_PAGE' | 'E_RESTRICTED_PAGE' | 'E_WEB_STORE' | 'E_FILE_ACCESS'}
 * Rules, first match wins:
 *  - no url, about:blank, chrome://newtab, chrome-search:, edge://newtab   → E_NO_PAGE
 *  - protocol chrome:, chrome-extension:, chrome-untrusted:, devtools:, edge:, brave:,
 *    view-source:, about:, data:, javascript:, blob: (top level), filesystem:  → E_RESTRICTED_PAGE
 *  - host chromewebstore.google.com, or host chrome.google.com with a path starting /webstore,
 *    or host microsoftedge.microsoft.com with a path starting /addons            → E_WEB_STORE
 *  - protocol file: and !fileAccess                                              → E_FILE_ACCESS
 *  - protocol http: or https: or file:                                           → null
 *  - anything else                                                               → E_RESTRICTED_PAGE
 * Pure. Uses new URL(); an unparsable URL → E_RESTRICTED_PAGE.
 */
export function classifyUrl(url, fileAccess) {}
```

The policy check forbids the text `http://` and `https://` in `src/`: compare `url.protocol` with
`'https:'`, never a scheme string with slashes.

### 4.7 `src/shared/secrets.js`

Used by the text engine (`hideSecrets`) and the kit (`src/lib/kit/redact.js`).

```js
/** Header, query-parameter, cookie, storage and JSON key names whose values are always hidden. */
export const SENSITIVE_NAME =
  /(^|[-_.])(auth|authorization|bearer|cookie|set-cookie|session|sessionid|sid|token|access_token|id_token|refresh_token|csrf|xsrf|secret|client_secret|password|passwd|pwd|api[-_]?key|apikey|key|signature|sig|x-amz-signature|x-amz-credential|x-amz-security-token|x-goog-signature|x-goog-api-key|otp|code_verifier|private[-_]?key)([-_.]|$)/i;

/** Text patterns hidden anywhere (clean text, bodies, console text, HTML attributes). Each has the g flag. */
export const SECRET_PATTERNS = Object.freeze([
  { kind: 'jwt', re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g },
  { kind: 'bearer', re: /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g },
  { kind: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: 'aws-key', re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { kind: 'github-token', re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/g },
  { kind: 'github-pat', re: /\bgithub_pat_[A-Za-z0-9_]{60,}\b/g },
  { kind: 'slack-token', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g },
  { kind: 'stripe-key', re: /\b(sk|rk)_(live|test)_[A-Za-z0-9]{16,}\b/g },
  { kind: 'google-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { kind: 'ai-key', re: /\bsk-(ant-|proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { kind: 'url-credentials', re: /(?<=[a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+(?=@)/gi },
]);

export const HIDDEN = '[hidden]';

/**
 * Replaces every SECRET_PATTERNS match with `[hidden <kind>]`.
 * @param {string} text
 * @returns {{ text: string, count: number, kinds: Record<string, number> }}
 */
export function hideSecretsInText(text) {}

/** @param {string} name @returns {boolean} SENSITIVE_NAME.test(name) (lastIndex-safe). */
export function isSensitiveName(name) {}
```

`url-credentials` matches `user:pass` before `@` in a URL. Its source text contains `://` but not
`http://` or `https://`, so it passes the policy check.

## 5. Page scripts (`src/page`, namespace `globalThis.__thimble`)

Classic scripts, injected with `chrome.scripting.executeScript({ files })` in the isolated world.
Each file is an IIFE: `(() => { const T = globalThis.__thimble ??= {}; if (T.snapshot) return; ... })();`.
No file listens for `runtime.onMessage`. Every listener that reacts to input checks
`event.isTrusted`. Page scripts read only standard DOM APIs on elements; they never read named
properties of `window` or `document` (DOM clobbering) and capture `document`, `Element.prototype`
methods and `chrome.dom.openOrClosedShadowRoot` once at the top of `core.js`.

### 5.1 `core.js` → `__thimble.core` (B1)

```js
core.shadowRootOf(el)          // chrome.dom.openOrClosedShadowRoot(el) ?? null, try/catch
core.childrenFlat(node)        // composed children: shadow root kids with <slot> replaced by
                               // assignedNodes({ flatten: true }); light children when no root
core.isVisible(el, style)      // false: display none, visibility hidden|collapse, opacity 0,
                               // hidden attribute, aria-hidden="true" (except on the root of a pick),
                               // zero box with overflow hidden, font-size < 1, color with alpha 0,
                               // or text color equal (exact rgb) to the nearest opaque ancestor background
core.isSrOnly(el, style, box)  // clip rect(0..)/clip-path inset(50%|100%) with box ≤ 2×2, or
                               // position absolute and box entirely at x < -1000 or y < -1000, or
                               // a short (≤ 300 chars) text-only element with position absolute and
                               // either clip-path circle(0)/inset(50%|100%) at any size, or opacity 0
                               // with an aria-hidden element inside its parent (the
                               // visible copy). isVisible checks this before opacity.
core.resolveUrl(raw)           // new URL(raw, document.baseURI).href; '' for javascript:, vbscript:,
                               // and data: longer than 0 chars (data: images become '')
core.implicitRole(el)          // ARIA implicit role of the tag (table subset: the WAI-ARIA in HTML map)
core.accessibleName(el)        // aria-labelledby → aria-label → <label>/labels → alt → title →
                               // caption/legend/figcaption; trimmed, ≤ LIMITS.maxNameChars
core.selectorFor(el)           // shortest unique selector: #id (when id is not random-looking:
                               // no run of ≥ 6 digits or hex), [data-testid=..], tag:nth-of-type path
                               // from the nearest id; shadow boundaries joined with ' >>> '
core.makeHost(name)            // returns { host, root }: a <thimble-ui> element with a closed shadow
                               // root, appended to document.documentElement, adoptedStyleSheets from
                               // styles.js, host reset via adopted sheet `:host{all:initial}`; layers use
                               // the design tokens --z-page-overlay (outline) and --z-page-controls
                               // (hint bar, toast)
```

### 5.2 `snapshot.js` → `__thimble.snapshot` (B1)

- `take(opts: SnapshotOptions) → FrameSnapshot` (with `key: ''`; the SW sets it). Walks
  `document.body` with `core.childrenFlat`, skips `script, style, noscript, template, head, meta,
  link`, skips invisible elements (`stats.hiddenSkipped++`), descends into same-origin iframe
  documents directly (their nodes are inlined under the `iframe` node; `frame` is not set), and
  marks cross-origin iframes with `frame: ''` plus `attrs.src` and `name`.
- Disclosures (output-format.md §3.7): panels opened by an `aria-expanded` control or a tab
  (`aria-controls`, `role="tabpanel"`), the content of a closed `details`, and accordion panels
  hidden right after their heading or toggle are walked even when hidden, without touching the page.
  A panel gets `disclosure: label` (`''` when the label is page text) and, when hidden,
  `collapsed: true`; inside it only an element's own hiding counts and no boxes are taken. The
  controls whose names became labels are left out. Panels in navigation, header, footer, aside,
  dialogs, popups (menu, listbox, custom select lists) and templates are not disclosures.
- Text: each Text node's `data` (not `innerText`, so CSS `text-transform` does not change it),
  whitespace collapsed unless `pre`. Zero-width characters are kept here; `lib/text.js` strips them.
- Boxes: `getBoundingClientRect()` plus scroll offsets, rounded. Display mapped to `Display`.
- Form state per `FormState`. `input[type=password]`, `autocomplete` containing `cc-number`,
  `cc-csc`, `cc-exp`, `one-time-code`, `current-password`, `new-password`, and any input whose
  `name`/`id` matches `SENSITIVE_NAME` → `kind: 'secret'` with no value. `input[type=hidden]` is
  skipped entirely.
- Canvas: node with `box`; `stats.canvasArea` adds its visible area when its fallback text is empty.
- `meta`: title, url, canonical, lang, `<meta>` map, JSON-LD (parsed with `JSON.parse` only),
  microdata.
- `gather`: the first match of (a) an element with `aria-rowcount`/`aria-setsize` larger than its
  rendered rows, (b) a scroll container (`overflow-y` auto|scroll, `scrollHeight > 1.5 ×
  clientHeight`) whose row container has ≥ 10 children with one shape signature, (c) the document
  scroller with ≥ 10 same-shape children in the main region and `scrollHeight > 3 × innerHeight`.
  (b) and (c) also need the rows to look virtualised: rows placed by `position: absolute` or a
  transform, or a list (or its placed wrapper) much taller than its rows (a spacer). A long static
  list gets no hint.
- Caps: `LIMITS.maxNodes`, `maxTextChars`, `maxDepth` → `stats.truncated = true`, walk stops.
- `takePart(el) → PageNode` (used by the picker): the same walk rooted at `el`, `aria-hidden`
  of the root itself ignored.

### 5.3 `picker.js` → `__thimble.picker` (B1)

- `start(cfg: PickerConfig)`: idempotent (a second start while active refocuses the panel). Builds
  the overlay with `core.makeHost('picker')`. Behaviour, copy and keys: screens.md S2.
- Target under the pointer: `document.elementFromPoint`, then repeatedly
  `core.shadowRootOf(el)?.elementFromPoint(x, y)` and same-origin `iframe.contentDocument`.
- Up/Down/Left/Right move between parent, first meaningful child, previous/next sibling; a
  meaningful element has a box ≥ 16×16 and some text or an image.
- Copy (click, Enter): build `PartSnapshot` with `snapshot.takePart` for each chosen element in
  page order, `sendMessage(makeMessage('page/picked', { pickId, snapshot }))`, then show the toast
  with the reply (`toast.show`). An error reply shows the error toast.
- Esc, a page navigation (`pagehide`) or the tab hidden for > 60 s: remove the overlay, send nothing.

### 5.4 `toast.js` → `__thimble.toast` (B1)

- `show(model: ToastModel)`: one toast per page (a new call replaces it). Copy, layout, timing and
  announcements: screens.md S3. Buttons send `page/open-result`, `page/open-kit`,
  `page/gather-start`, `page/get-last-text` as described in sections 2 and 3.
- `hide()`.

### 5.5 `gather.js` → `__thimble.gather` (B1)

- `start(cfg: GatherConfig)`: takes a fresh `snapshot.take({ mode: 'page' })`, finds the row
  container by `gather.ref`, then repeats: scroll the container (or the window) by `0.8 ×
  clientHeight`; wait 2 animation frames, then until no mutation for `LIMITS.gatherQuietMs` (max
  `gatherStepWaitMs`); snapshot the row container's children; key each row by its normalized text
  plus its first link `href`; insert unseen rows after their nearest already-seen previous sibling.
  Stops at the bottom with no new rows for `gatherNoGrowthSteps` steps, at `gatherMaxRows`, at
  `gatherMaxMs`, on Esc, or on **Stop**. Restores the scroll position. Never clicks anything.
- Sends `page/gathered { gatherId, snapshot }` where the snapshot's row container `kids` are the
  merged rows. Its `gather` is the hint it started from with `rows` set to the number of merged
  rows (the worker's `summary.rows`; a gather's copy drops `W_ROWS_OFFSCREEN`). Progress is shown in the toast (`state: 'gathering'`).

### 5.6 `styles.js` → `__thimble.styles` (B1)

`styles.sheet()` returns one `CSSStyleSheet` built with `replaceSync(CSS_TEXT)`. `CSS_TEXT` is a
verbatim copy of `src/ui/tokens.css` (it already targets `:root, :host`) plus the rules the page UI
uses from `src/ui/base.css` (`.n-btn*`, `.n-kbd`, `.n-keys`, `.n-icon*`, `.n-toast*`,
`.n-progress*`, `.n-notice*`, `.n-vh`) and `src/ui/thimble.css` (`.n-pick-*`). Page scripts cannot
load extension CSS (`web_accessible_resources` is forbidden), so the text is embedded. Icons in the
page are inline `<svg>` built with `createElementNS` from the path data of `icons/*.svg`, copied
into `styles.js` as data. `test/unit/page-styles.test.js` (B1) fails when a copied rule, token or
icon path differs from its source file.
`prefers-reduced-motion: reduce` disables every transition. `forced-colors: active` uses system
colours.

### 5.7 `kit-probe.js` → `__thimble.kitProbe` (B5)

- `count() → KitCounts` (contracts 7.1 step 4), cheap: no serialization.
- `run({ redact: boolean }) → KitProbe`, top frame only, after the page scripts
  (`injectPageScripts(tabId, { extra: [PATHS.kitProbe] })`).

```js
/**
 * @typedef {Object} KitProbe
 * @property {FrameSnapshot} snapshot           snapshot.take({ mode: 'kit' })
 * @property {string} html                      serialized rendered DOM, shadow roots flattened as
 *                                              <template shadowrootmode="open"> blocks; inline <script>
 *                                              text kept; values of input[type=hidden], <meta name*=csrf|token>
 *                                              and secret inputs replaced with "[hidden]"; ≤ LIMITS.kitMaxHtmlBytes
 * @property {{ ref: number, css: string, role: string, box: Box }[]} refs   for every node that gets an outline ref
 * @property {MediaItem[]} media
 * @property {{ local: { key: string, bytes: number }[], session: { key: string, bytes: number }[],
 *              indexedDb: { name: string, version: number }[] }} storage    keys and sizes only
 * @property {StylesSummary} styles
 * @property {{ name: string, type: string, start: number, duration: number, transferSize: number,
 *              encodedBodySize: number, initiatorType: string }[]} timing   performance resource entries
 * @property {{ userAgent: string, viewport: FrameSnapshot['viewport'] }} env
 * @property {string} title                     document.title
 * @property {string} url                       location.href
 * @property {string} lang                      <html lang>
 * @property {string} text                      visible text (innerText); used only when there is no snapshot
 * @property {boolean} htmlCut                  html was cut at LIMITS.kitMaxHtmlBytes
 * @property {number} htmlHidden                values replaced with "[hidden]" in html
 * @property {OutlineNode[]} outline            page-outline.yaml (output-format.md §7.4)
 * @property {number} timeOrigin                performance.timeOrigin, for loaded.har.json times
 * @property {{ url: string, title: string, crossOrigin: boolean }[]} frames   child frames
 * @property {number} parts                     outline nodes (the checklist count)
 */
```

`MediaItem` and `StylesSummary` are defined in output-format.md §7.

## 6. Storage

| Area | Key | Type | Writer | Readers |
|---|---|---|---|---|
| local | `settings` | `Settings` | options page | SW, popup, result, options |
| local | `kitChoices` | `KitChoices` | kit page | kit page |
| session | `last` | `LastCopy` | SW | popup, result, SW (`page/get-last-text`) |
| session | `pick` | `{ tabId, pickId, at }` | SW | SW |
| session | `gather` | `{ tabId, gatherId, at }` | SW | SW |
| session | `busy` | `Record<string, number>` tabId → time | SW | SW |
| session | `kitSession` | `{ nonce, tabId, windowId, url, title, at, attached }` | SW, kit page (`attached`), kit-guard | kit page, SW |

- `chrome.storage.session` keeps its default access level (trusted contexts only); no code calls
  `setAccessLevel`. Page scripts cannot read it.
- `storage.sync` is never used: Chrome sync would send the data to Google.
- `busy`: `acquire(tabId)` fails when an entry exists younger than `LIMITS.busyTtlMs`; `release`
  deletes it. A crashed worker leaves an entry that expires.
- `last` write failure (quota) → store `{ ...last, doc: null, text: '' }`, add `W_NOT_STORED`; when
  that also fails, the reply carries the warning and `E_STORAGE` is shown as a note, not an error
  (the clipboard has the text).

## 7. The kit capture (`src/kit`, B5)

### 7.1 Kit page start

1. Read `location.hash` (nonce) and `kitSession`. Missing, mismatched or older than
   `LIMITS.kitSessionTtlMs` → `E_KIT_LINK_OLD` screen.
2. `tab = chrome.tabs.get(kitSession.tabId)` (gone → `E_TAB_CLOSED`); `tab.url !== kitSession.url`
   → `E_PAGE_CHANGED`. `classifyUrl` → its error.
3. `hasAccess = await chrome.permissions.contains({ permissions: ['debugger'] })`.
   false → **Access** screen; true → **Checklist** screen (screens.md S5).
4. Counts for the checklist (no debugger): `injectPageScripts(tabId, { extra: [PATHS.kitProbe] })`
   then `__thimble.kitProbe.count() → KitCounts` and `convertPage` on a fresh snapshot for the word
   count (`KitCounts.words`). `KitCounts = { parts: number, htmlBytes: number, requests: number, images: number,
   videos: number, audio: number, fonts: number, downloads: number, storageNames: number }`
   (`requests` from resource timing). Rows show a skeleton until the counts arrive; a failure leaves
   the size column empty. The real capture runs again at **Make kit**.
5. **Allow access** click → `chrome.permissions.request({ permissions: ['debugger'] })` in the click
   handler. false → **Access declined** screen with **Make a basic kit**. A **rejected** promise is
   not a "no": the browser could not show the prompt (Brave, from a `type: 'popup'` window), and
   `src/kit/access.js` reports it with the browser's message → **Browser could not ask** screen
   (screens.md B2). In the popup it offers **Open in a tab**: `chrome.tabs.create({ url:
   location.href, active: true, windowId, index: tab.index + 1, openerTabId })` for the tab being
   copied, then `chrome.windows.remove` of the popup. The kit page is the same page with the same
   nonce, so every check above runs again unchanged.
6. Hosting. The kit page works in a popup window or in a normal tab. Nothing depends on the kit
   window: `kitSession.windowId` is the window of the tab being **copied**, never the kit's own.
   `kit-guard.js` checks `sender.id` and `sender.url` only (a tab sender also carries `sender.tab`,
   which is not used). The kit tab's own address is `chrome-extension:`, which `classifyUrl` rejects
   as `E_RESTRICTED_PAGE`, so it can never be the capture target. **Close** closes the popup window,
   or the tab when hosted in a tab. A basic kit's screenshot needs the copied tab to be the active
   tab of its window (7.3), so from a kit tab it is skipped with a note.

### 7.2 Full kit (debugger granted): order of capture

`src/kit/cdp.js` is the only file that calls `chrome.debugger.*`. Its `send(method, params)`
refuses any method not in `CDP_METHODS` (throws `ThimbleError(E_INTERNAL)`).

1. Connect port `kit`. `chrome.debugger.attach({ tabId }, '1.3')`. Chrome shows its bar
   ("“Thimble” started debugging this browser" with **Cancel**). Attach error containing
   "Another debugger" → `E_DEBUGGER_BUSY`; tab gone → `E_TAB_CLOSED`. Post `kit/attached`.
2. Listen to `chrome.debugger.onEvent` and `onDetach` (filtered to `tabId`). Enable, in order:
   `Page.enable`, `Runtime.enable`, `Log.enable`, `Network.enable({ maxTotalBufferSize:
   LIMITS.kitNetworkTotalBuffer, maxResourceBufferSize: LIMITS.kitNetworkResourceBuffer })`.
   From now on record `Network.requestWillBeSent`, `responseReceived`, `loadingFinished`,
   `loadingFailed`, `Runtime.exceptionThrown`, `Runtime.consoleAPICalled` (error, warning, assert),
   `Log.entryAdded` (error, warning).
3. **Read the page as the user sees it** (before any reload, while the `activeTab` grant is valid):
   `injectPageScripts(tabId, { extra: [PATHS.kitProbe] })`, then `kitProbe.run({ redact })`.
   `convertPage([probe.snapshot], ...)` gives the clean text.
4. `Page.getFrameTree`; for each cross-origin frame without a snapshot,
   `Accessibility.getFullAXTree({ frameId })` → text and outline of that frame (outline.js).
5. Screenshot when chosen: `Page.getLayoutMetrics`, then `Page.captureScreenshot({ format: 'png',
   captureBeyondViewport: true, clip: { x: 0, y: 0, width: cssContentSize.width, height:
   min(cssContentSize.height, LIMITS.kitScreenshotMaxHeight), scale: 1 } })`, timeout
   `kitScreenshotTimeoutMs` → retry once without `clip`/`captureBeyondViewport` (viewport only) →
   skip with a note in INDEX.md.
6. When **Reload the page and record from the start** is on: `Page.reload({ ignoreCache: false })`,
   then wait for `Page.loadEventFired` and no request in flight for `LIMITS.kitReloadQuietMs`,
   capped at `kitReloadMaxMs`. Off: wait `LIMITS.kitSettleMs`.
7. Bodies: for finished requests in this order (`XHR`, `Fetch`, `Document`, `Script`,
   `Stylesheet`, `Other`; images, media and fonts never), `Network.getResponseBody({ requestId })`
   while the per-body cap and the total cap hold. Base64 or binary MIME bodies are omitted.
8. `Network.getCookies({ urls: [tab.url, ...frame URLs] })` → names, domain, path, flags, size,
   expiry. Values are dropped on receipt and never stored in a variable that outlives the call.
9. `chrome.debugger.detach({ tabId })` in `finally` (errors ignored). Post `kit/detached`.
10. Build, redact, zip, download, copy the index (7.4).

**Cancel on Chrome's bar** → `onDetach` with reason `canceled_by_user`: stop at once, drop every
captured item (debugger data and probe data), show the **Stopped** screen (`E_BAR_CLOSED`) with
**Try again** and **Make a basic kit**. Reason `target_closed` → `E_TAB_CLOSED`. **Cancel** in the
kit page → detach, drop everything, back to the checklist. The kit window closed mid-capture → the
port disconnects and `kit-guard.js` detaches.

### 7.3 Basic kit (no debugger)

Steps 3 and 10 only, plus `chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })` for the
screenshot (visible part, only when the tab is the active tab of its window; else skipped).
`loaded.har.json` comes from `probe.timing` (URLs, types, sizes, timing; no headers, no bodies),
`page-errors.jsonl` is not made, `storage-keys.json` has no cookies section. INDEX.md says
"Basic kit: made without page access." and lists what is missing.

### 7.4 Build and hand-off

- `src/lib/kit/*` builds every file from the capture (output-format.md §7), applies redaction when
  `hideSecrets` is on, and `zip.js` packs them: `STORE` for `screenshot.png`, `DEFLATE` through
  `CompressionStream('deflate-raw')` for the rest (the compressing call happens in `src/kit/build.js`;
  `zip.js` stays pure and takes already-compressed bytes plus CRC32 and sizes).
- `src/kit/download.js`: `chrome.downloads.download({ url: URL.createObjectURL(blob), filename:
  DOWNLOAD_FOLDER + '/' + zipName, saveAs: false, conflictAction: 'uniquify' })`, wait for
  `downloads.onChanged` state `complete` (`interrupted` → `E_DOWNLOAD_FAILED`), read the absolute
  path with `chrome.downloads.search({ id })`, revoke the object URL.
- Clipboard: `navigator.clipboard.writeText(clipIndex)`; failure → `ui/write-clipboard`; failure →
  the Done screen shows **Copy the index** with the note.
- Save `kitChoices` (without `hideSecrets`) when **Make kit** is pressed.

## 8. Manifest (final)

```json
{
  "manifest_version": 3,
  "name": "Thimble",
  "short_name": "Thimble",
  "version": "0.1.0",
  "description": "Thimble turns any web page into clean text for your AI in one click. Nothing leaves your browser.",
  "minimum_chrome_version": "120",
  "incognito": "not_allowed",
  "icons": { "16": "icons/icon-16.png", "32": "icons/icon-32.png", "48": "icons/icon-48.png", "128": "icons/icon-128.png" },
  "action": {
    "default_title": "Thimble: copy this page",
    "default_popup": "src/popup/popup.html",
    "default_icon": { "16": "icons/icon-16.png", "32": "icons/icon-32.png" }
  },
  "background": { "service_worker": "src/sw/sw.js", "type": "module" },
  "options_ui": { "page": "src/options/options.html", "open_in_tab": true },
  "permissions": ["activeTab", "clipboardWrite", "downloads", "scripting", "storage"],
  "optional_permissions": ["debugger"],
  "commands": {
    "copy-page": { "suggested_key": { "default": "Alt+Shift+C" }, "description": "Copy page" },
    "copy-part": { "suggested_key": { "default": "Alt+Shift+X" }, "description": "Copy this part" },
    "_execute_action": { "description": "Open Thimble" }
  },
  "content_security_policy": {
    "extension_pages": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'"
  }
}
```

- No `host_permissions`, `content_scripts`, `web_accessible_resources`, `externally_connectable`.
- `img-src 'self' blob:` means the result page never loads a page's images (no network); it shows
  image addresses as text.
- `frame-ancestors 'none'` is added to the existing CSP so no page can frame an extension page.
  The baseline in `scripts/permissions-baseline.json` changes with it.
- `debugger` gives the install-time warning only when requested; Chrome's prompt then says "Read and
  change all your data on all websites" and "Access the page debugger backend". The kit page explains
  this before the prompt (screens.md S5).

## 9. Error handling rules

- Every thrown error that reaches a user surface is a `ThimbleError`. Anything else becomes
  `E_INTERNAL` through `toErrorInfo`. Raw Chrome messages never reach the UI or a log line.
- The SW logs only error codes with `console.warn('[thimble]', code)`. No page text, URL or title
  is ever logged.
- `executeScript` rejection text "Cannot access", "chrome-extension://", "The extensions gallery" →
  the code from `classifyUrl` if any, else `E_INJECT_FAILED`. "No tab with id" → `E_TAB_CLOSED`.
  "Frame with ID 0 was removed" or a changed `documentId` between steps → `E_PAGE_CHANGED`.

## 10. Interfaces between builders

### B2 provides (`src/lib/convert.js`)

```js
/**
 * @param {FrameSnapshot[]|[PartSnapshot]} input  frames (top first) for 'page'; one PartSnapshot for 'part'
 * @param {ConvertOptions} opts
 * @returns {ConvertResult}  never throws on odd input; every field of the input is treated as optional
 */
export function convertPage(input, opts) {}

/** Re-render a stored Doc with other toggles (result page). @returns {RenderResult} */
export function renderMarkdown(doc, render) {}
```

Other exports B4/B5 may use: `src/lib/text.js` `estimateTokens(text) → number`
(`Math.ceil(chars / 4)`), `formatCount(n) → '2,140'` (en-US grouping); `src/lib/names.js`
`fileSlug(title, host) → string` (lowercase ASCII, hyphens, ≤ 60 chars, never empty, no dots at
the start); `src/lib/yaml.js` `yamlString(s) → string` (double-quoted scalar).

### B1 provides

The `__thimble.*` functions of section 5 and the messages it sends (section 3).

### B3 provides

`src/shared/*` (section 4), `injectPageScripts`, `snapshotTab` (2.6), `writeText` (2.8), the
router and the message handlers of section 3.

### B4 consumes

`MSG`, `makeMessage`, `ERROR_TEXT`, `WARN`, `LIMITS`, `PATHS`, settings helpers, `renderMarkdown`,
`fileSlug`, `formatCount`, `chrome.storage` keys of section 6.

### B5 provides and consumes

Provides `src/page/kit-probe.js`, `src/kit/*`, `src/lib/kit/*`. Consumes `snapshotTab`-style
injection from `src/sw/page-access.js` (`injectPageScripts`), `convertPage`, `hideSecretsInText`,
`isSensitiveName`, `CDP_METHODS`, `KIT_FILES`, `LIMITS`.

## 11. Policy check changes (B3, `scripts/lib/policy.mjs` and its tests)

The policy file came from Spool. Change it as follows and update `CONTRIBUTING.md` "Security rules"
in the same change:

1. Allow the `optional_permissions` key only when it equals `["debugger"]`; the baseline file gains
   `"optionalPermissions": ["debugger"]`. Keep every other forbidden key.
2. Baseline `permissions` becomes `["activeTab", "clipboardWrite", "downloads", "scripting",
   "storage"]`; the baseline CSP gains `frame-ancestors 'none'`.
3. `NO_MESSAGE_LISTENER_DIRS` becomes every folder of `src/` except `src/sw/`.
   `runtime.onConnect` likewise only in `src/sw/`.
4. `chrome.debugger` only in `src/kit/cdp.js` and `src/sw/kit-guard.js`.
5. `permissions.request` only in `src/kit/`. `permissions.remove` only in `src/options/`.
6. `downloads.` only in `src/result/` and `src/kit/`.
7. Every string literal matching `/^[A-Z][A-Za-z]+\.[a-z][A-Za-z]+$/` in `src/kit/` must be in
   `CDP_METHODS`.
8. `localStorage`, `sessionStorage`, `indexedDB` only in `src/page/kit-probe.js` (key names, sizes,
   database names). Remove the Spool `src/ui/folder-store.js` exception and the file-picker rules.
9. `setAccessLevel` forbidden everywhere.
10. `chrome.storage.sync` forbidden everywhere.
11. Keep: no `fetch`/XHR/WebSocket/EventSource/sendBeacon, no `http(s)://` text, no `innerHTML`,
    no eval, no dynamic import, no `world: 'MAIN'`, no external messaging, no clipboard reads, no
    synthetic clipboard or drag events, `// @ts-check` header.
12. Every file that calls `downloads.download(` also calls `URL.createObjectURL(`, and the call
    site passes a variable named `blobUrl`; the download helpers check at runtime that the URL
    starts with `blob:` and throw `ThimbleError(E_INTERNAL)` otherwise (threat model TH13).
13. `Object.assign(` and object spread of values that came from `JSON.parse` are flagged for
    review in `src/lib/meta.js` (warning, not failure): page data is read field by field (TH7).

## 12. Work split (5 parallel builders)

Phase 0 (B3, first, small): `src/shared/*` verbatim from section 4, `manifest.json`, the
baseline, the policy changes, empty stubs for every HTML entry so `npm run policy` passes. Merged
before the others start. After that each builder works in its own worktree and touches only its
files. A builder that needs a change in someone else's file writes it down in its hand-off; it does
not edit the file.

### B1: page scripts

- **Owns:** `src/page/core.js`, `styles.js`, `snapshot.js`, `picker.js`, `toast.js`, `gather.js`;
  `test/unit/page-styles.test.js`; `e2e/picker.spec.js`, `e2e/toast.spec.js`, `e2e/gather.spec.js`,
  `e2e/snapshot.spec.js`.
- **Provides:** section 5.1 to 5.6.
- **Consumes:** `PATHS`, `LIMITS`, `MSG`, `makeMessage`, `ERROR_TEXT`, `WARN`, `SENSITIVE_NAME` /
  `isSensitiveName` (copied as literal values into the classic scripts, because classic scripts cannot
  import; `test/unit/page-constants.test.js` (B1) fails when a copied value differs from
  `src/shared`).
- **Done:** `npm run check` passes. `e2e/snapshot.spec.js` loads `test/fixtures/pages/*.html` (B2's
  fixtures; until they land, its own minimal pages) and asserts: closed shadow root text present,
  `display:none` / white-on-white / `aria-hidden` text absent, password value absent, same-origin
  iframe text inlined, cross-origin iframe marked `frame: ''`, `stats.truncated` on the 200,000-node
  page, take() under 1.5 s on the 5,000-node page. `e2e/picker.spec.js` covers T-03 and T-04
  acceptance criteria; `e2e/toast.spec.js` covers T-02; `e2e/gather.spec.js` covers T-05.

### B2: text engine

- **Owns:** `src/lib/*.js` except `src/lib/kit/**`; `test/unit/*.test.js` for those modules;
  `test/fixtures/**` (`pages/*.html` fixture pages, `trees/*.json` hand-written page trees,
  `expected/*.md` golden outputs); `e2e/golden.spec.js`.
- **Provides:** section 10 "B2 provides".
- **Consumes:** `src/shared/types.js`, `secrets.js`, `errors.js` (`WARN`), `constants.js`.
- **Fixture pages (required):** `shopify-product.html`, `google-flights.html`, `article.html`,
  `docs-with-code.html`, `aria-grid.html`, `data-table.html` (colspan/rowspan), `specs-dl.html`,
  `forms.html`, `shadow-components.html`, `iframes.html` (+ a cross-origin frame served from a second
  test origin), `virtual-list.html`, `canvas-only.html`, `hostile.html` (prompt-injection text,
  `</pre>`, `<script>` as text, bidi and tag characters, a title with a newline and `---`),
  `secrets.html` (JWT, `sk-` key, AWS key in visible text), `cookie-banner.html`, `huge.html`
  (generated by script to 200,000 nodes).
- **Done:** `npm run check` passes with ≥ 1 unit test per rule in output-format.md §3–§5
  (each rule cites its section in the test name); `trees/shopify-product.json` and
  `trees/google-flights.json` render byte-for-byte to `expected/*.md`, which equal the worked
  examples in output-format.md §6 (front matter `clipped` fixed by the test); `convertPage` on the
  `huge` tree finishes in < 2 s in Node; `e2e/golden.spec.js` (after integration) runs **Copy page**
  on every fixture page and compares the clipboard to `expected/*.md`.

### B3: service worker, shared, manifest

- **Owns:** `src/shared/*`, `src/sw/*`, `manifest.json`, `scripts/permissions-baseline.json`,
  `scripts/lib/policy.mjs`, `test/unit/policy.test.js`, `test/unit/protocol.test.js`,
  `test/unit/urls.test.js`, `test/unit/settings.test.js`, `test/unit/secrets.test.js`,
  `CONTRIBUTING.md` (security rules section), `e2e/copy-page.spec.js`, `e2e/commands.spec.js`,
  `e2e/restricted.spec.js`, `e2e/build-extension.mjs` (test hooks only).
- **Provides:** section 10 "B3 provides".
- **Consumes:** `convertPage` (B2), `__thimble.*` (B1).
- **Done:** `npm run check` passes; `secrets.test.js` has a positive and a negative case for each
  pattern; `urls.test.js` covers every rule of 4.6; after integration `e2e/copy-page.spec.js`
  (Alt+Shift+C on the article fixture puts text on the clipboard and shows the toast),
  `e2e/restricted.spec.js` (chrome://settings, the Web Store URL, file:// without access → the right
  message; badge on the command path), `e2e/commands.spec.js` (both commands exist with their default
  keys) pass; a worker restart between `ui/copy-part` and `page/picked` still copies.

### B4: popup, result, options, welcome

- **Owns:** `src/popup/*`, `src/result/*`, `src/options/*`, `src/welcome/*`;
  `test/unit/` tests for any pure helper they add under their own folder; `e2e/popup.spec.js`,
  `e2e/result.spec.js`, `e2e/options.spec.js`, `e2e/welcome.spec.js`, `e2e/a11y.spec.js`.
- **Provides:** the four pages exactly as screens.md S1, S4, S6, S7.
- **Consumes:** section 10 "B4 consumes", `src/ui/*.css`, `icons/*.svg`.
- **Done:** `npm run check` passes; every string in those pages appears verbatim in screens.md;
  `e2e/a11y.spec.js` checks each page with `locator.ariaSnapshot()` against the expected tree in
  screens.md, full keyboard operation (Tab order as listed), visible focus, and no text below 4.5:1
  contrast (computed in the test from `getComputedStyle`); stories T-01, T-06, T-07, T-12, T-13,
  T-14 acceptance criteria pass.

### B5: the kit

- **Owns:** `src/kit/*`, `src/lib/kit/*`, `src/page/kit-probe.js`, `test/unit/kit/*.test.js`,
  `e2e/kit.spec.js`.
- **Provides:** section 7; files per output-format.md §7.
- **Consumes:** see section 10.
- **Done:** `npm run check` passes; unit tests: zip output opens with Node's `zlib.inflateRawSync`
  per entry and CRC32 matches; every redaction rule of output-format.md §7.9 has a case; HAR passes
  a HAR 1.2 shape check; size caps cut where specified. After integration `e2e/kit.spec.js`: basic
  kit end to end on the Shopify fixture (zip downloaded, files present, index on the clipboard);
  full kit with the permission granted through the test build (`--enable-features` flag or the e2e
  copy of the manifest moving `debugger` into `permissions`): requests recorded after **Reload**,
  `Authorization` header and a JWT in a JSON body hidden; the bar's **Cancel** simulated with
  `chrome.debugger.detach` from the test hook → Stopped screen and no download.
