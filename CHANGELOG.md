# Changelog

All notable changes to Thimble are in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[Semantic Versioning](https://semver.org/).

## [0.1.2] - 2026-12-14

### Changed

- **New icon.** A tilted page with a thimble on its corner, in the same dark tile and thread as
  Spool and Shuttle. The thimble is straight-sided so it no longer reads as a bell at toolbar
  size, and the 16 and 32 px icons are drawn for their size.

### Fixed

- **Less widget clutter.** Headings that only sit over buttons, tabs or empty widgets ("Ask
  Alexa", "Feedback / Would you like to") and image-viewer hints ("Click to see full view") are
  left out. FAQ answers, one-line specs and ratings are kept.
- **View tabs.** Tabs that switch views are no longer loose words. Tabs that carry a number
  become one line (`Best (selected) · Cheapest from $294`); tabs that are only names are dropped.
  The open panel is kept.

## [0.1.1] - 2026-12-14

### Fixed

- **Copy for agent in Brave.** Brave could not show the page access question from Thimble's small
  window, so it went straight to "did not get access". Thimble now says the browser could not ask,
  shows the browser's own message, and offers **Open in a tab**, where the question can be shown.
  Saying no still shows the usual screen.
- **No names from the site header.** Greetings such as "Hello, <name>", account menus and the
  site's top bar are left out, even when the header holds a heading or a price. A small cart
  panel is left out too.
- **Prices and ratings kept.** On shops that hide the readable copy of a price or rating and show
  a separate visual copy (Amazon), exactly one copy is kept. Buy boxes keep their price and stock,
  and a quantity picker reads "Quantity: 1".
- **Reviews read as text.** Unnamed review parts are plain lines, not "Details 2", "Details 3".
- **Less clutter.** No notes for tiny frames, ad frames, or a drawn backdrop wider than the page.
- **Comparison tables** whose first header cell is empty are kept as tables, price row included.
- **Flight results.** A hidden second tab of the same results is no longer copied twice, lone
  "Loading" and "Unsupported" words are dropped, and an opened result keeps its details on one
  line with the time and place no longer run together.

## [0.1.0] - 2026-12-14

The first release. Thimble turns any web page into clean text for your AI. Nothing leaves your
browser.

### Added

- **Copy page.** Click the Thimble button, or press Alt+Shift+C. The clean text of the page is on
  your clipboard: headings, lists, tables, prices and links, without menus, cookie banners and ads.
  The popup and a short message on the page say how many words, and about how many tokens, were
  copied.
- **Copy this part.** Press Alt+Shift+X, point at a part of the page and click. Arrow keys make
  the part wider or smaller. Shift-click adds more parts, up to 20. Enter copies, Esc stops.
- **Copy for agent.** Saves one zip file to `Downloads/thimble` with the clean text, how the page
  is built, the page as it looks now, what the page loaded, the page's errors, images and files,
  cookie and storage names (never values), fonts and colours, and a screenshot. A short index goes
  on your clipboard. You choose what goes in.
- **Basic kit.** Copy for agent works without the optional page access. It leaves out the page's
  errors and the details of what the page loaded.
- **See what was copied.** A page that shows the text as it went to your clipboard, with switches
  for links, images, page facts and secret hiding, and **Save as file**.
- **Gather all rows.** For a list that only draws the rows near the screen, Thimble scrolls it and
  collects up to 2,000 rows.
- **Secrets are hidden.** API keys, login tokens, secret parts of addresses and similar values
  show as `[hidden]` in the copy and in the kit. The popup says how many were hidden. In the kit,
  the switch starts on every time, and password and secret fields are blacked out in the
  screenshot.
- **Text aimed at AI tools is marked.** Page text that gives orders to AI tools is labelled in the
  copy, and the popup says so. Text you cannot see on the page is not copied.
- **Settings.** Copy the page right away or choose first, what the copy includes, the message on
  the page, shortcuts, and **Remove access** for the optional permission.
- A welcome page on install. It says when Chrome did not set a shortcut, with a button to set one.
- Full keyboard and screen reader use, light and dark themes, and high contrast support.

### Known limits

- Text drawn as a picture or on a canvas is not copied. Frames from another site cannot be read.
- Thimble copies what the page shows you. It does not get past logins or bot checks.
- Only Chrome 120 or later is supported. Edge, Brave and other Chromium browsers have not been
  tested.

### Technical detail

- Manifest V3, a module service worker, zero runtime dependencies and no build step. The zip holds
  `manifest.json`, `LICENSE`, `NOTICE.md`, `icons/` and `src/`.
- Permissions: `activeTab`, `clipboardWrite`, `downloads`, `scripting`, `storage`. Optional:
  `debugger`, asked for only from the **Allow access** button of the kit window. No host
  permissions, no content scripts, no `web_accessible_resources`, no `externally_connectable`.
  Incognito is `not_allowed`.
- Content Security Policy of the extension pages: `default-src 'none'`, `connect-src 'none'`,
  `script-src 'self'`, `require-trusted-types-for 'script'`, `trusted-types 'none'`,
  `frame-ancestors 'none'`.
- Page scripts run only in the isolated world, with their UI in closed shadow roots, and react
  only to trusted events. Every runtime message is checked for its sender and its exact shape.
  Picked and gathered parts need a one-time id the service worker issued for that tab.
- The debugger is used only in `src/kit/cdp.js` and `src/sw/kit-guard.js`, only with the 11
  methods in `CDP_METHODS`, only on the chosen tab. The service worker tracks the tabs each kit
  window attached in `storage.session` (`kitAttached`), detaches exactly those when that window
  closes, and detaches leftovers when it starts.
- A kit stops with "Nothing was saved." when the top page goes to another site while it records,
  and checks the tab's site again before it packs the zip. Cookie names come from the top page's
  address only. Request bodies count against the body budget.
- Secret hiding (`src/shared/secrets.js`, `src/lib/kit/redact.js`) matches normalized names
  (`accessToken`, `X-CSRFToken`, `PHPSESSID`), known key shapes (JWT, bearer and basic
  credentials, GitHub, GitLab, npm, Slack, Stripe, SendGrid, Twilio, Hugging Face, AWS and more),
  secret query and fragment parameters of addresses, request and response bodies (JSON, form,
  multipart, GraphQL variables), page markup attributes and inline script values, and page error
  text.
- `npm run policy` (`scripts/check-policy.mjs`) pins the permissions and the Content Security
  Policy to `scripts/permissions-baseline.json` and fails on network APIs, code or markup from
  strings, inline script, address writes and navigation in page scripts, computed `chrome[...]`
  access, URL schemes built from strings, debugger methods outside `CDP_METHODS`,
  `chrome.storage.sync`, clipboard reads, and storage APIs outside the kit probe.
- Caps on page size, output length, stored bytes, gather time and kit size (`LIMITS` in
  `src/shared/constants.js`). The last copy is kept only in `storage.session`.
- The release zip is reproducible: `node scripts/package.mjs` builds the same file from the same
  commit, so you can rebuild it and compare the SHA-256.
