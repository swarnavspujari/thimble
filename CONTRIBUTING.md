# Contributing to Thimble

Thimble is small on purpose: no runtime dependencies, no build step, no network, and as few
permissions as the features allow. These rules keep it that way and keep each change easy to
review. Read [docs/development.md](docs/development.md) first for setup and the daily commands.

## Before you start

- Open an issue for anything bigger than a bug fix, so you do not build something that cannot
  merge. A change that adds a permission, a network call or a dependency needs a strong reason.
- Report a vulnerability privately, as described in [SECURITY.md](SECURITY.md).

## Setup and commands

```text
npm ci               Install the development tools from the lock file.
npm run check        Policy check, type check and unit tests. Run it before every commit.
npm run policy       The policy check alone.
npm run typecheck    The type check alone.
npm test             The unit tests alone.
npm run test:e2e     The end-to-end tests (Playwright, real Chromium).
npm run package      Build dist/thimble-<version>.zip, its .sha256 file and dist/thimble.zip.
                     (A release uploads the same three files.)
```

To try a change, load the repository folder with **Load unpacked** and click **Reload** on the
extension card after each edit. The details, including how to run one end-to-end spec, are in
[docs/development.md](docs/development.md).

## Code rules

- **Zero runtime dependencies.** The files in `src/` are the files the browser runs. Do not add a
  bundler or a build step.
- The service worker and the extension pages are ES modules.
- Put logic in pure functions in `src/lib/` (no `chrome.*`, no DOM). Keep the code that touches
  browser APIs thin.
- The service worker holds no state in memory, because the browser can stop it at any time.
- Start every JavaScript file with `// @ts-check` and describe types with JSDoc.
  `npm run typecheck` must be clean.
- Use 2 spaces, single quotes, semicolons and lines up to 100 characters. The `.editorconfig`
  file sets the rest.
- Name units: a plain name is CSS px, `...Px` is device px, `...Ms` is milliseconds.
- A message for the user is short, plain, and contains no page data.
- Use the words in [Words we use](#words-we-use) in the interface and in user documents, and keep
  the code's internal names out of them.

## Words we use

Thimble's interface names what the person sees, never how it works. Copy strings from
[docs/product/screens.md](docs/product/screens.md) exactly, and follow the voice rules and the
banned-words table in [docs/design-system.md](docs/design-system.md#voice).

| Say | Means | Do not say |
|---|---|---|
| **Copy page** | Copy the clean text of the whole page. | extract, scrape, clip |
| **Copy this part** | Point at a part of the page and copy only that. | select an element, DOM node |
| **Copy for agent** | Save a kit for an AI agent and put its index on the clipboard. | export, dump |
| **kit** | The zip file that Copy for agent saves. | bundle, archive, package |
| **basic kit** | A kit made without the optional page access. | lite mode |
| **See what was copied** | The page that shows the copied text. | preview window, result view |
| clean text | What Thimble puts on the clipboard. | Markdown, HTML |
| part | A block of the page you can point at. | element, selector, node |
| page facts | The title, address, date and product facts at the top of the copy. | front matter, metadata |
| how the page is built | The outline of the page in a kit. | accessibility tree, ARIA |
| what the page loaded | The requests and responses in a kit. | HAR, network log |
| page errors | The errors and warnings the page logged. | console |
| page access | The optional `debugger` permission, in the interface. | debugger, CDP |
| `[hidden]` | A secret value Thimble left out. | redacted, masked |

Chrome's own wording ("Read and change all your data on all websites", "started debugging this
browser") is quoted in curly quotes when Thimble explains Chrome's prompt and bar. That is the
only place the interface says "debugging".

## Security rules

Two groups of rules apply. `npm run policy` enforces the first group. A reviewer enforces the
second, because a script cannot.

### Enforced by `npm run policy`

The command reads `manifest.json` and every `.js`, `.mjs`, `.html`, `.css` and `.svg` file in
`src/`, and the `.svg` files in `icons/`. It prints `file:line: message` for each finding and
exits with code 1. The code is in `scripts/lib/policy.mjs`, and the tests are in
`test/unit/policy.test.js`.

It is a pattern-based lint. It catches mistakes and plain misuse. It does not stop a determined
author, because computed names and aliases get past it. Review is the control for that.

- **Code from strings.** No `eval`, no `new Function`, no string argument to `setTimeout` or
  `setInterval`, no `importScripts` and no dynamic `import()`.
- **Markup from strings.** No `innerHTML`, `outerHTML`, `insertAdjacentHTML` or `document.write`.
  Build DOM with `createElement` and `textContent`.
- **Network.** No `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` or `sendBeacon`. No
  `http://` or `https://` text in `src/`, except the SVG namespace
  `'http://www.w3.org/2000/svg'` as a whole string literal (an XML name, never contacted). No
  `@import` and no remote `url()` in CSS.
- **Inline code in HTML.** No inline `<script>` or `<style>`, no `style` attribute, no `on...`
  handler and no `javascript:` URL. Every script has `type="module"`.
- **Type check header.** Every JavaScript file in `src/` starts with `// @ts-check`.
- **Message listeners.** Only `src/sw/` has `runtime.onMessage` and `runtime.onConnect`. Every
  other folder of `src/` does not (a port's `onMessage` is fine).
- **Other extensions and the page's world.** No `onMessageExternal` and no `onConnectExternal` in
  `src/`. No `world: 'MAIN'` in `src/`: page scripts run in the isolated world and never in the
  page's own.
- **Page scripts load nothing.** Scripts in `src/page/` do not set `src`, `href`, `action`,
  `formAction`, `data`, `poster`, `srcset`, `srcdoc` or `ping`, do not assign `location`, do not call `window.open`, do not submit
  forms and do not name network or navigation APIs in strings.
- **No hidden names.** No computed access on `chrome` (`chrome[name]`) and no `chrome` object
  stored in a variable, so the rules can see every call. No string that starts with `//` and no
  string that builds a URL scheme (`'ht' + 'tp'`).
- **Debugger.** `chrome.debugger` only in `src/kit/cdp.js` and `src/sw/kit-guard.js`. Every string
  in `src/kit/` shaped like a debugger command (`Page.enable`) must be in `CDP_METHODS`
  (`src/shared/constants.js`).
- **Permission prompts.** `permissions.request` only in `src/kit/`. `permissions.remove` only in
  `src/options/`. `requestPermission` nowhere.
- **Downloads.** `chrome.downloads` only in `src/result/` and `src/kit/`. A file that calls
  `downloads.download(` also calls `URL.createObjectURL(`, and the call passes a variable named
  `blobUrl`. The download helpers check at run time that the URL starts with `blob:`.
- **Storage and file APIs.** `localStorage`, `sessionStorage` and IndexedDB only in
  `src/page/kit-probe.js` (key names, sizes and database names, never values);
  `src/lib/kit/storage-keys.js` may write the three words as whole string literals (the JSON key
  names of `storage-keys.json`), never as code. No Cache Storage
  and no origin private file system. No `setAccessLevel`, and no `chrome.storage.sync`: Chrome
  sync would send the data to Google. No `clipboard.read` and no `clipboard.readText`: Thimble only
  writes the clipboard. No `new ClipboardEvent`, `new DragEvent` or `new DataTransfer` anywhere in
  `src/`.
- **Parsed page data.** `Object.assign` and object spread in `src/lib/meta.js` are printed as
  warnings for review. They do not fail the check. Read page data field by field.
- **Test hooks.** The names `thimbleDebug` and `__thimbleTest` do not appear in `src/`. Only
  `e2e/build-extension.mjs` may add hooks, to its own copy of the extension.
- **Manifest.** `permissions` equals `scripts/permissions-baseline.json`, and
  `optional_permissions` is allowed only as the baseline's `["debugger"]`. The Content Security
  Policy of the extension pages equals the baseline (it includes `frame-ancestors 'none'`).
  `incognito` is `not_allowed`. It is Manifest V3 with a module service worker. Keys that open new
  surfaces are forbidden, for example `host_permissions`, `optional_host_permissions`,
  `content_scripts`, `web_accessible_resources`, `externally_connectable` and `key`. Every file
  that the manifest names exists.
- **Package contents.** Every file type that the zip would ship from `src/` has a policy scanner.
  (`*.d.ts` and `README.md` are not shipped.)

### Enforced by review

Nothing in the policy command checks these. A reviewer looks for each one in every change.

1. **Permissions.** The policy command compares the manifest with the baseline, but a person
   decides whether a permission is right. A new permission needs a security review, and an update
   that adds a permission with a warning disables the extension for every store user until they
   accept it. The steps are in [docs/development.md](docs/development.md#add-a-permission).
2. **Message receivers.** Every message receiver checks the sender and the exact shape of the
   message before it does anything else.
3. **The clipboard is write-only.** Thimble never reads it. A write starts in a trusted gesture.
4. **Trusted events only.** A page script that reacts to input checks `event.isTrusted`.
5. **No network, no exceptions.** Page text never leaves the browser. A change that adds a
   network call, an analytics call or a remote resource is rejected.
6. **No new external surface.** No `onMessageExternal`, no `onConnectExternal`, no `world: 'MAIN'`,
   no synthetic event.

## Tests

- Unit tests use `node:test`, one file per module: `test/unit/<module>.test.js`. Run `npm test`.
- End-to-end tests use Playwright with the extension loaded in Chromium. Run `npm run test:e2e`.
  [docs/development.md](docs/development.md) shows how to run one spec.
- A fix comes with a test that fails without it.
- `npm run check` must pass before a commit. Once CI is on, it runs the same check, plus the
  end-to-end tests. CI is parked for now (see [ci/README.md](ci/README.md)), so run
  `npm run test:e2e` yourself before you push a change to `src/`.

## Documents

- Change a document in the same commit as the code it describes.
- Write plainly: short sentences, active voice, one idea per sentence. Lead with what the reader
  needs. State the reason when a rule looks odd.
- Put user-facing steps in `docs/guides/`. Put engineering detail in the other files under `docs/`.

## Commits and pull requests

- Use Conventional Commits: `feat(scope): ...`, `fix(scope): ...`, `test(scope): ...`,
  `docs: ...`, `ci: ...`, `chore: ...`.
- The pull request title becomes the squash commit message, so write it as a Conventional Commit.
- Once CI is on, merge only when the **CI result** check is green. Until then, merge only after
  `npm run check` and the end-to-end tests pass on your machine.

## Borrowed code

Take code only from MIT, BSD or Apache-2.0 sources. Record each source in [NOTICE.md](NOTICE.md)
with its license. Do not copy code from GPL or AGPL projects.
