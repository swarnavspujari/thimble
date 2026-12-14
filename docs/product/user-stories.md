# User stories

The user: a founder who pastes web pages into Claude all day. With Obsidian Web Clipper they hit
four walls: (1) some pages do not give up their text, so they drag-select by hand and the paste is
a mess; (2) the output is badly structured: a Shopify product page loses its price, variants, spec
list and brew guide into loose lines, and a flight-search page turns each flight into
"1 stop25 hr 15 minVirgin AtlanticDelta"; (3) they want zero network calls; (4) they want one
button that hands an AI agent everything DevTools knows, so the agent can scrape the page or
download its images.

Each story lists the trigger, the happy path with exact UI copy (verbatim from
[screens.md](screens.md)), edge and error states, acceptance criteria (each one becomes an e2e or
unit test; the test name starts with the criterion ID, for example `T-01.3`), and the screens it
touches. Fixture pages are in `test/fixtures/pages/` (contracts.md section 12, B2).

Conventions in the criteria: "the clipboard" means the text read back with
`navigator.clipboard.readText()` in a test page with clipboard-read granted. "Within N ms" is
measured from the trigger to the clipboard write in the e2e build on CI hardware.

---

## T-01 Copy a page with one click

**As a** founder reading a web page, **I want** one click on the Thimble button to put the page's
clean text on my clipboard, **so that** I can paste it into my AI without selecting anything.

**Trigger:** click the Thimble button in the toolbar.

**Happy path**
1. The popup opens. The status card shows "Copying this page…".
2. The page is read (all frames Chrome allows, shadow components included), pruned and converted.
3. The status card shows "Copied 2,140 words. Paste it into your AI." and "About 2,800 tokens",
   with the link "See what was copied". The same toast as T-02 appears in the page, so the message
   and the link stay after the popup closes.
4. The user presses Ctrl+V in their AI chat. The paste starts with the front matter and holds the
   page's headings, lists, tables and key/value lists.

**Edge and error states**
- `chrome://` pages, `chrome-extension://` pages, `view-source:`: status "Chrome does not let
  extensions read this page."; all three actions dimmed and disabled.
- The Chrome Web Store: "Chrome does not let extensions read the Chrome Web Store."
- New tab page or `about:blank`: "Open a web page, then click Thimble."
- A `file://` page without file access: "To copy files on your computer, turn on “Allow access to
  file URLs” for Thimble." with "Open Thimble’s details in Chrome".
- A PDF in Chrome's viewer: "This is a PDF file. Thimble copies web pages, not PDF files."
- No text at all: "Thimble found no text on this page. If it is still loading, wait and try
  again." with "Try again".
- Only a canvas (a drawing app, a game, a chart dashboard drawn in canvas): "This page draws its
  text as a picture, so there is no text to copy. Copy for agent saves a screenshot instead." Copy
  for agent stays enabled.
- A huge page (200,000 elements): the copy finishes with "This page is very long. Thimble copied
  the first part." and, over 100,000 tokens, "That is long for one message. Copy this part gives you
  less."
- After 1.5 s still working: "Still copying. This page is long."
- The page does not answer in 10 s: "The page took too long to answer. Try again when it has
  finished loading."
- Clipboard blocked: "Your browser blocked copying." with "Copy"; pressing it copies from the popup.
- Cross-origin iframes Thimble cannot read: copy succeeds; status adds "1 embedded part could not be
  read."; the text has `[Embedded part from maps.example.com: Thimble can't read it]` where it sat.
- Same-origin iframes and closed shadow roots: their text is in the copy, in place.
- Text aimed at AI tools on the page: status adds "This page has text aimed at AI tools. It is
  marked in the copy."; the text wraps it in the ⚠ note (output-format.md §5.4).
- Opened again within 2 minutes on the same page: no new copy; status "Copied 2,140 words from this
  page 40 seconds ago." (Recent state).
- "Copy the page right away" off: the popup opens with no status card; "Copy page" copies.

**Acceptance criteria**
- T-01.1 Opening the popup on `article.html` puts text on the clipboard that equals
  `expected/article.md` (with `clipped` normalized), within 1,000 ms.
- T-01.2 The status card text is exactly "Copied {words} words. Paste it into your AI." where
  `{words}` equals the word count of the body of the clipboard text, and the next line is
  "About {tokens} tokens" with `{tokens}` = `estimateTokens` rounded per screens.md §0.
- T-01.3 On `chrome://settings` the status reads "Chrome does not let extensions read this page."
  and the three action rows have `aria-disabled="true"`; the clipboard is unchanged.
- T-01.4 On the Web Store URL the status reads "Chrome does not let extensions read the Chrome Web
  Store."
- T-01.5 On `canvas-only.html` the status reads the `E_CANVAS_ONLY` text and "Copy for agent" is
  enabled.
- T-01.6 On `huge.html` the copy completes within 5,000 ms, the clipboard ends with
  "*Thimble stopped reading here: the page is very large.*", and the warning line `W_TRUNCATED`
  shows.
- T-01.7 On `iframes.html` the clipboard contains the same-origin frame's text and the line
  `[Embedded part from {second test origin host}: Thimble can't read it]`, and the status shows
  "1 embedded part could not be read."
- T-01.8 On `shadow-components.html` the clipboard contains text that exists only inside a closed
  shadow root.
- T-01.9 With the worker's clipboard made to fail (test hook), the status shows "Your browser
  blocked copying." and pressing "Copy" puts the text on the clipboard.
- T-01.10 Opening the popup a second time within 120 s on the same URL does not write the clipboard
  (a sentinel value placed between the two opens stays) and shows the Recent text.
- T-01.11 With `copyOnOpen` false, opening the popup does not write the clipboard.
- T-01.12 During the whole test run, the browser's network log of the extension's own contexts
  (service worker and pages) has zero requests.

**Screens:** S1, S4 (via the link), S8.

---

## T-02 Copy a page with the shortcut

**As a** founder who keeps hands on the keyboard, **I want** Alt+Shift+C to copy the page and
show a small message, **so that** I never reach for the mouse.

**Trigger:** Alt+Shift+C (command `copy-page`) on any tab.

**Happy path**
1. The page is copied (same pipeline as T-01).
2. A toast appears bottom right: "Copied 2,140 words. Paste it into your AI." / "About 2,800
   tokens" / "See what was copied".
3. It leaves after 8 s; hovering keeps it.

**Edge and error states**
- Restricted page: no toast is possible; the toolbar button shows a red "!" for 4 s and its
  tooltip says the error text.
- A page that blocks the clipboard API (`Permissions-Policy: clipboard-write=()`): the worker
  writes the clipboard, so the copy still works. If the worker write also fails, the toast says
  "Your browser blocked copying." with "Copy"; if that is refused, "Your browser blocked copying on
  this page. Open the preview to copy it."
- "Show a message on the page" off: no toast after a successful copy; errors and blocked copies
  still show one.
- "Keep the message until I close it" on: the toast stays until Close or Esc.
- Pressing the shortcut again while a copy is running: the second press is ignored (`E_BUSY`, no
  toast).
- A page that removes foreign elements from its DOM: the toast may vanish early; the copy is
  unaffected.

**Acceptance criteria**
- T-02.1 Alt+Shift+C on `article.html` writes `expected/article.md` to the clipboard and shows a
  toast whose first line is "Copied {words} words. Paste it into your AI."
- T-02.2 The toast has `role="status"`, is inside a closed shadow root (the page's
  `document.querySelector('thimble-ui').shadowRoot` is `null`), and focus stays where it was.
- T-02.3 The toast is gone 8,000 ± 500 ms after it appeared; with the pointer over it at 7 s it is
  still there at 10 s.
- T-02.4 On `chrome://version` the badge text is "!" and the action title equals
  "Chrome does not let extensions read this page." for 4 s, then both return to normal.
- T-02.5 With `showToast` false, a successful copy shows no toast; a forced clipboard failure does.
- T-02.6 Esc with focus on the page body closes the toast; Esc while typing in a page `input` does
  not.

**Screens:** S3, S8.

---

## T-03 Copy this part (mouse and keyboard)

**As a** founder who only needs the spec table or the result list, **I want** to point at a part
and copy just that, **so that** my AI gets exactly what I mean and nothing else.

**Trigger:** popup "Copy this part", or Alt+Shift+X.

**Happy path (mouse)**
1. The popup closes. The hint bar appears: "Click the part you want." with "↑ ↓ wider or
   smaller", "Shift click adds more" and "Cancel".
2. Moving the pointer outlines the part under it, with a chip such as "Table · 8 rows".
3. ↑ makes it wider (parent), ↓ smaller (child).
4. A click copies it. The toast says "Copied 214 words. Paste it into your AI."

**Happy path (keyboard)**
1. Alt+Shift+X. The outline starts on the page's main region; a screen reader hears "Choose a part
   to copy. Arrow keys move, Enter copies, Space adds more, Escape stops."
2. ↓ and → walk to the spec list; each move announces the chip, for example "Section, 140 words".
3. Enter copies. Focus returns to where it was.

**Edge and error states**
- Esc: the overlay goes, "Stopped. Nothing was copied." is announced, the clipboard is unchanged.
- A cross-origin frame: chip "Embedded part · can't be read"; copying it gives the placeholder
  line only.
- A component in a closed shadow root: the picker outlines parts inside it and copies its text.
- Links and buttons on the page do not react to clicks while picking.
- The page navigates away while picking: the overlay goes, nothing is sent.
- Restricted page: the popup shows the error, the picker does not start (shortcut: badge).
- A part with no text (a spacer): ↓ skips elements smaller than 16 × 16 px or without text/image.

**Acceptance criteria**
- T-03.1 After Alt+Shift+X on `shopify-product.html`, the hint bar text includes
  "Click the part you want." and the focused element has `role="application"` and the accessible
  name "Choose a part to copy".
- T-03.2 Hovering the specs block shows a chip whose text matches `/^Section · \d+ words$/`;
  hovering the variants table shows "Table · 8 rows".
- T-03.3 Clicking the specs block writes a clipboard text whose body (after the front matter)
  equals the "## Specs" section of `expected/shopify-product.md` without its heading line, and the
  front matter has `part: "Section · {n} words"`.
- T-03.4 ↑ from a table cell reaches the table in ≤ 3 presses; ↓ from the table goes to its first
  row group; Enter copies the outlined element.
- T-03.5 Esc removes the `thimble-ui` host and the clipboard keeps its sentinel value.
- T-03.6 A click on a link while picking does not change `location.href`.
- T-03.7 Picking inside the closed shadow root of `shadow-components.html` copies text that only
  exists inside that root.
- T-03.8 After copy or Esc, `document.activeElement` is the element focused before the picker
  started.
- T-03.9 Every chip text and announcement in screens.md S2 is produced by a fixture case.

**Screens:** S1, S2, S3.

---

## T-04 Add several parts

**As a** founder comparing two parts of a page (the price box and the spec list), **I want** to
pick several parts and copy them together, **so that** I paste once.

**Trigger:** in the picker, Shift+click (mouse) or Space (keyboard).

**Happy path**
1. Shift+click the price box: it stays outlined with "1 · Section · 24 words". The hint bar says
   "1 part chosen." and shows "Copy 1 part".
2. Shift+click the spec list: "2 parts chosen."; button "Copy 2 parts".
3. Click "Copy 2 parts" (or Enter, or a plain click on a third part, which is added and copied).
4. Toast: "Copied 186 words from 2 parts. Paste it into your AI."

**Edge and error states**
- Shift+click on a chosen part removes it ("Removed. 1 part chosen.").
- Choosing a part inside another chosen part: the inner one is dropped and the outer one stays.
- More than 20 parts: the 21st is refused with the announcement "You can copy up to 20 parts at
  once."
- Parts are copied in page order, not click order.

**Acceptance criteria**
- T-04.1 Shift+click two blocks, then Enter: the clipboard has both parts in page order with a
  `---` rule between them (no part headings) and front matter `part: "2 parts"`.
- T-04.2 The hint bar texts and button labels match screens.md S2 for 1 and 2 parts.
- T-04.3 Space on the outlined part announces "Added. 1 part chosen."; Space again announces
  "Removed. 0 parts chosen." and the outline loses `data-state="chosen"`.
- T-04.4 Choosing a parent of a chosen part leaves exactly one chosen part (the parent).
- T-04.5 The 21st Space press leaves 20 chosen parts.

**Screens:** S2, S3.

---

## T-05 Scroll and gather a long list

**As a** founder copying a long result list that only renders rows near the screen (a virtualized
table, an infinite feed), **I want** Thimble to scroll through it and collect every row, **so that**
my AI gets the whole list, not the 20 rows that happened to be on screen.

**Trigger:** "Gather all rows" in the toast, the popup or the result page, shown when a copy found
a list with rows off screen ("Some rows are off screen.").

**Happy path**
1. Copy page on `virtual-list.html`. The toast adds "Some rows are off screen." and the button
   "Gather all rows".
2. Press it. The toast shows "Gathering rows… 140 so far." / "Press Esc to stop." with "Stop".
3. The list scrolls by itself to the end, then back to where it was.
4. Toast: "Copied 1,240 rows (18,400 words). Paste it into your AI." The table in the clipboard
   has every row once.

**Edge and error states**
- Esc or Stop: the rows so far are copied; "Stopped at 380 rows. Copied 5,600 words. Paste it into
  your AI."
- The list stops growing for 3 steps at the end: done.
- 2,000 rows or 60 s reached: done with what was gathered, warning `W_TRUNCATED`.
- The list needs a "Load more" click: Thimble never clicks; it gathers what scrolling shows.
- The page navigates during the gather: nothing is copied; the toast goes.
- An ARIA grid with `aria-rowcount`: the copy before gathering ends with "*Showing 50 of 1,240
  rows. The page only shows rows near where you scroll.*"

**Acceptance criteria**
- T-05.1 On `virtual-list.html` (1,240 rows, 30 rendered), after "Gather all rows" the clipboard
  table has 1,240 data rows with no duplicate and in source order.
- T-05.2 The scroll position after the gather equals the one before (± 1 px).
- T-05.3 Pressing Esc after the second step copies fewer than 1,240 rows, and the toast text matches
  `/^Stopped at \d+ rows\. Copied [\d,]+ words\. Paste it into your AI\.$/`.
- T-05.4 No `click` event is dispatched by Thimble on the page during the gather (page listener
  counts zero trusted or untrusted clicks).
- T-05.5 With the 2,000-row cap lowered to 100 by the test build, the copy has 100 rows and
  `W_TRUNCATED`.

**Screens:** S1, S3, S4.

---

## T-06 See what was copied and change it

**As a** founder who wants to check the copy before pasting, **I want** a preview with simple
switches that re-copy at once, **so that** I can drop links or images without starting over.

**Trigger:** "See what was copied" in the popup or the toast.

**Happy path**
1. A tab opens next to the page: "What was copied", the page title, the source address,
   "Copied at 21:58 · Whole page".
2. The preview shows exactly the clipboard text. Below: "2,140 words", "About 2,800 tokens",
   "4 tables", "12 links", "2 images".
3. The user turns off "Links". The text re-renders, is copied again, and the status says "Copied
   again with your changes. 2,010 words."
4. "Each change copies again. Your choice is kept for next time." The next copy also has no links.

**Edge and error states**
- "Hide secrets" off: the real values come back; notice "Secrets are shown. Be careful where you
  paste this."
- A copy too large to keep for changes: switches disabled; "This copy is too large to change here.
  Change these in Settings for the next copy."
- A newer copy happened in another tab: "You copied something newer." with "Show it".
- Opened with nothing copied (browser restarted): "Nothing copied yet." / "Copy a page with the
  Thimble button or Alt Shift C, and it shows up here."
- Re-copy blocked: "Your browser blocked copying. Press Copy to try again."
- A hostile page whose text contains `</pre><script>…`: it shows as literal text.

**Acceptance criteria**
- T-06.1 The preview `<pre>` `textContent` equals the clipboard text byte for byte.
- T-06.2 Toggling "Links" off writes a clipboard text with no `](` link syntax and updates the
  stats; `settings.links` in storage is now `false`.
- T-06.3 Toggling "Images" off replaces `![alt](src)` with `[Image: alt]`.
- T-06.4 Toggling "Page facts at the top" off removes the front matter (the text starts with `# `).
- T-06.5 On `hostile.html` the result page's DOM has no element created from page text (the
  preview holds only text nodes, plus the one span that folds the page facts) and no script runs (a `window.__pwned` canary stays
  undefined in the result page).
- T-06.6 With `last.doc` null, the four switches are disabled and the caption text matches
  screens.md.
- T-06.7 A copy made in another tab while the result page is open shows "You copied something
  newer." and "Show it" loads the new copy.
- T-06.8 The result page makes no network request and shows no image from the page (no `<img>` in
  the preview).

**Screens:** S4.

---

## T-07 Save as file

**As a** founder who keeps research notes, **I want** to save the copy as a file, **so that** I
can attach it or keep it.

**Trigger:** "Save as file" on the result page.

**Happy path**
1. Press "Save as file". The button shows "Saving…", then "Saved".
2. "Show in folder" appears; the status says "Saved to Downloads/thimble/ethiopia-guji-hambela-
   natural-2026-12-13.md".

**Edge and error states**
- A second save of the same page the same day: Chrome adds " (1)" to the name.
- Title with `/ \ : * ? " < > |`, dots at the start, or 200 characters: the name is cleaned and cut
  to 60 characters; an empty result uses the host.
- Chrome cannot save (folder not writable, disk full): "Chrome could not save the file. Check that
  Chrome can save to your Downloads folder."
- The file holds the current preview text (with the switches as set).

**Acceptance criteria**
- T-07.1 The downloaded file's bytes equal the preview text in UTF-8, without a byte-order mark.
- T-07.2 The file path ends with `thimble/{fileSlug}-{yyyy-mm-dd}.md` and `fileSlug` matches
  `/^[a-z0-9][a-z0-9-]{0,59}$/`.
- T-07.3 A title of `../../etc/passwd` gives a file inside `Downloads/thimble/`.
- T-07.4 A forced interrupted download shows the failure notice text exactly.

**Screens:** S4.

---

## T-08 Copy for agent: the first time

**As a** founder handing a page to a coding agent, **I want** Thimble to explain the access it
needs before Chrome asks, **so that** I can say yes knowing what it means, or choose less.

**Trigger:** "Copy for agent" in the popup, toast or result page, with page access not yet allowed.

**Happy path**
1. A small window opens: "Copy for agent", the page title and host.
2. It explains the kit and the access: "To see what the page loaded, Thimble needs page access.
   Chrome will ask you to allow Thimble to “Read and change all your data on all websites”. …" and
   the bar: "While the kit is made, Chrome shows a bar that says Thimble “started debugging this
   browser”. …"
3. "Allow access" → Chrome's prompt → Allow.
4. The checklist appears (T-09).

**Edge and error states**
- The user denies Chrome's prompt: "Thimble did not get access, so it can’t make the full kit." /
  "You can make a basic kit now. To allow access later, press Copy for agent again." with
  "Make a basic kit" and "Try again".
- The browser cannot show the prompt at all (Brave does this from the small window): "Your browser
  could not show its access question in this small window." / "Open this page in a tab and Thimble
  will ask again. Or make a basic kit now." with "Open in a tab" and "Make a basic kit", and the
  browser's own message in small grey text. "Open in a tab" moves the same page into a tab next to
  the page being copied and closes the small window; "Allow access" there asks again. If that tab
  cannot ask either: "Your browser could not show its access question." with "Make a basic kit" and
  "Try again".
- "Make a basic kit" from the start: the checklist in basic mode ("Basic kit: Thimble does not
  have page access."), errors row "Needs page access".
- The window is opened from an old link or by another program: "This window is out of date. Click
  the Thimble button and choose Copy for agent again." with "Close".
- The tab moved to a page Chrome protects (for example `chrome://settings`) before the window
  opened: the window shows that page's error text with "Close" and touches no tab.

**Acceptance criteria**
- T-08.1 Without the permission, the kit window shows state A with the verbatim copy and focus on
  "Allow access".
- T-08.2 `chrome.permissions.request` is called only from the "Allow access" click handler (unit:
  policy rule 5; e2e: no prompt appears on load).
- T-08.3 Declining shows state B; "Make a basic kit" leads to the checklist with the basic notice.
- T-08.3b A rejected `permissions.request` shows state B2, not B; "Open in a tab" creates a tab with
  the same `#nonce` URL and closes the popup (unit: `test/unit/kit/access.test.js`).
- T-08.4 Loading `kit.html` with a wrong or old nonce shows `E_KIT_LINK_OLD` and never calls
  `chrome.debugger.attach` or injects into any tab.
- T-08.5 The manifest lists `debugger` only under `optional_permissions`; the installed extension
  has no `debugger` permission until granted.

**Screens:** S1, S5 (A, B, C), S6.

---

## T-09 Copy for agent: make the kit

**As a** founder, **I want** one button that saves everything DevTools knows about the page in a
zip and puts a short index on my clipboard, **so that** my agent can scrape the page, call its data
sources or download its images without me opening DevTools.

**Trigger:** "Make kit" on the checklist.

**Happy path**
1. Checklist with remembered choices and counts: "The clean text · 2,140 words", "How the page is
   built · 1,204 parts", "The page as it looks now · 1.8 MB", "What the page loaded · 184 requests",
   "Errors on the page", "Images, videos and files · 48 images", "Cookie and storage names · 22
   names", "Fonts and colours", "Screenshot"; switches "Reload the page and record from the start"
   (off) and "Hide passwords, keys and cookies" (on).
2. "Make kit". Chrome's bar appears on the page's window. The kit window shows "Making your kit",
   "Step 1 of 8", and the steps "Connecting to the page", "Reading the page", "Taking a screenshot",
   "Recording what the page loads", "Collecting what the page loaded 84 of 184", "Hiding secrets",
   "Packing the zip file", "Saving to your Downloads folder".
3. Chrome's bar goes away. "Your kit is ready." / "The index is on your clipboard. Paste it into
   your AI agent." The file card shows `thimble-kit-fernway.coffee-20261213-2204.zip`, "3.2 MB" and
   "Show in folder". Summary: "What the page loaded 184 requests, 4.1 MB", "Images, videos and files
   48 images, 1 video, 6 fonts", "Errors on the page 2 errors, 5 warnings", "Hidden for safety
   31 values".
4. The user pastes the index into the agent; it contains the absolute path of the zip.

**Edge and error states**
- Reload on: the page reloads during "Reloading and recording"; API responses from the page load
  are in the kit.
- Reload off: requests finished before the kit started are listed by address and size only, and
  INDEX.md says how to get them.
- Cancel on Chrome's bar: "Thimble stopped" / "You closed Chrome’s bar, so Thimble stopped. Nothing
  was saved." with "Try again" and "Make a basic kit". No file is saved.
- Cancel in the kit window: back to the checklist, "Stopped. Nothing was saved."
- DevTools or another tool already attached: "Another tool is already connected to this tab. Close
  DevTools for this tab, then try again."
- The tab is closed during the kit: "The page was closed, so Thimble stopped."
- The kit window is closed during the kit: the page access is released at once (Chrome's bar goes).
- The tab went to another page before "Make kit": "The page changed while Thimble was reading it.
  Try again." with "Start again".
- A canvas-only page: the kit is still made; the screenshot is the useful part; the clean text
  section says no text was found.
- A page with hundreds of large responses: bodies stop at 25 MB; INDEX.md and the HAR say which were
  left out.
- Chrome cannot save the zip: "Chrome could not save the kit. Check that Chrome can save to your
  Downloads folder." with "Try again".
- The clipboard write fails: "Your browser blocked copying." with "Copy the index".
- Basic kit: no "Connecting", no recording steps; summary "Errors on the page: Not included in a
  basic kit".

**Acceptance criteria**
- T-09.1 On the Shopify fixture with the permission granted, the zip contains exactly the files of
  output-format.md §7.1 for the checked items, in that order, and each deflated entry inflates and
  matches its CRC32.
- T-09.2 With Reload on, `loaded.har.json` has an entry for the fixture's `/products/…json` XHR with
  `_thimble.body` `"included"` and its JSON body.
- T-09.3 The clipboard holds the index of output-format.md §7.11 and its "Kit file:" line equals the
  absolute path reported by `chrome.downloads.search`.
- T-09.4 `chrome.debugger.detach` has been called (no attached target remains) when the Done state
  shows, and also after Cancel, after the bar's Cancel, and after the kit window is closed mid-run.
- T-09.5 Simulating the bar's Cancel (`onDetach` reason `canceled_by_user`) shows state F and no
  download is created.
- T-09.6 Every CDP method sent during the run is in `CDP_METHODS` (test build wraps `sendCommand`).
- T-09.7 Unchecking "Screenshot" and "What the page loaded" gives a zip without `screenshot.png` and
  `loaded.har.json`, and INDEX.md has no "What the page loaded" section.
- T-09.8 The checklist choices (except "Hide passwords, keys and cookies") are the same the next
  time the kit window opens.
- T-09.9 A basic kit on the same fixture has no `page-errors.jsonl`, a HAR whose entries all have
  `_thimble.source` `"timing"`, and INDEX.md says "Basic kit: made without page access."
- T-09.10 The kit run on the Shopify fixture completes within 15 s with Reload off.

**Screens:** S5 (C, D, E, F, G).

---

## T-10 Secrets are hidden

**As a** founder who copies logged-in dashboards, **I want** keys, tokens, cookies and passwords
hidden by default, **so that** I never paste a secret into a chat or hand one to an agent by
accident.

**Trigger:** any copy or kit (default on).

**Happy path**
1. Copy page on a dashboard that shows an API key and a JWT in visible text, and has a password
   field: the copy has `[hidden ai-key]`, `[hidden jwt]` and `Password: (hidden)`. The popup/toast
   says "2 secrets were hidden."
2. A kit of the same page: `Authorization` and `Cookie` headers show `[hidden]`; a
   `?access_token=` parameter shows `[hidden]`; JSON keys like `"session_id"` show `"[hidden]"`;
   cookie and storage values never appear; INDEX.md lists the counts under "Hidden for safety".

**Edge and error states**
- The user turns "Hide secrets" off on the result page: the values come back with the notice
  "Secrets are shown. Be careful where you paste this."
- The user turns "Hide passwords, keys and cookies" off in the kit: notice "The kit will contain your
  login details. Do not share it."; Done shows "This kit contains your login details. Do not share
  it."; the next kit starts with the switch on again.
- Password field values are never read, even with hiding off.
- Cookie and storage values are never read, even with hiding off.

**Acceptance criteria**
- T-10.1 Every `SECRET_PATTERNS` kind has a positive and a negative unit case
  (`test/unit/secrets.test.js`).
- T-10.2 On `secrets.html` with defaults, the clipboard contains none of the fixture's secret
  strings and contains one `[hidden <kind>]` per secret; the summary `secretsHidden` equals the
  fixture's count.
- T-10.3 The page tree of `secrets.html` (snapshot e2e) contains no password value and no
  `input[type=hidden]` node.
- T-10.4 In a kit of `secrets.html`, a full-text search of every file in the zip finds none of the
  fixture's secret strings, cookie values or storage values.
- T-10.5 With the kit switch off, the header values appear in the HAR, but cookie and storage
  values still appear nowhere; the next kit window opens with the switch on.

**Screens:** S1, S3, S4, S5.

---

## T-11 Shortcuts

**As a** founder, **I want** working default shortcuts and an easy way to change them, **so that**
copying is one key press.

**Trigger:** installing Thimble; Settings → "Change shortcuts".

**Happy path**
1. After install, Alt+Shift+C copies the page and Alt+Shift+X starts the picker.
2. The popup rows show the keys as keycaps.
3. Settings → Shortcuts lists "Copy page", "Copy this part", "Open Thimble" with their keys.
   "Change shortcuts" opens Chrome's shortcut page.

**Edge and error states**
- Chrome has not assigned Alt+Shift+C (another extension uses it, or Chrome left it unset): the
  welcome page says the shortcut is not set (screens.md S7) and offers one "Set shortcuts" button.
  The popup row shows no keycaps; Settings shows "Not set".
- The user sets a key for "Open Thimble": the popup opens with it.
- Keys are read fresh each time a page opens, so changes show without a reload.

**Acceptance criteria**
- T-11.1 `chrome.commands.getAll()` returns `copy-page` with `Alt+Shift+C`, `copy-part` with
  `Alt+Shift+X`, and `_execute_action` with no key.
- T-11.2 The popup's row descriptions include "Shortcut Alt Shift C" and "Shortcut Alt Shift X".
- T-11.3 With `copy-page` unset (test build), the popup row has no keycaps, Settings shows
  "Not set", and the welcome page shows the warning text.
- T-11.4 "Change shortcuts" opens a tab whose URL is `chrome://extensions/shortcuts`.

**Screens:** S1, S6, S7.

---

## T-12 First run

**As a** new user, **I want** a short welcome that shows the three actions and their keys, **so
that** I use Thimble within a minute.

**Trigger:** installing the extension.

**Happy path**
1. A tab opens: "Point. Click. Paste." / "Thimble turns any web page into clean text for your AI in
   one click. Nothing leaves your browser."
2. Four steps: "Pin Thimble", "Copy a page", "Copy just a part", "Give an agent everything", with
   the real keys.
3. Privacy card: "Nothing leaves your browser." / "Thimble has no account, no tracking and never
   connects to the internet. Your settings stay on this computer."
4. "Got it" closes the tab.

**Edge and error states**
- An update does not open the welcome page.
- Shortcut taken: the warning of T-11.

**Acceptance criteria**
- T-12.1 Installing the test build opens exactly one tab with `src/welcome/welcome.html`.
- T-12.2 Reloading the extension (update) opens no tab.
- T-12.3 The page's `h1` is "Point. Click. Paste." and all strings match screens.md S7.
- T-12.4 "Got it" closes the tab; "Open settings" opens the options page.

**Screens:** S7.

---

## T-13 Settings

**As a** founder with habits, **I want** a few clear settings that save at once, **so that** Thimble
copies the way I like without a "Save" step.

**Trigger:** the Settings button in the popup or result page, or Chrome's extension menu.

**Happy path**
1. "Settings" with the sections of screens.md S6.
2. Turning "Images" off: "Saved." is announced; the next copy has `[Image: …]` instead of images.
3. "Remove access" under "Copy for agent": the pill becomes "Not allowed"; the next "Copy for
   agent" shows the access screen again.
4. "Reset settings": "Settings are back to the start."

**Edge and error states**
- "Show a message on the page" off disables "Keep the message until I close it".
- Settings stored by an older or broken version are normalized on read (unknown keys dropped,
  wrong types replaced by defaults).
- Settings never sync to other computers (local storage only).

**Acceptance criteria**
- T-13.1 Each switch writes `settings` in `chrome.storage.local` within 200 ms and the status region
  announces "Saved."
- T-13.2 `normalizeSettings({ links: 'yes', extra: 1 })` returns the defaults with `links: true` and
  no `extra` key (unit).
- T-13.3 "Remove access" calls `chrome.permissions.remove({ permissions: ['debugger'] })` and the
  pill reads "Not allowed".
- T-13.4 No code path writes `chrome.storage.sync` (policy rule 10).
- T-13.5 "Reset settings" restores `DEFAULT_SETTINGS` and `DEFAULT_KIT_CHOICES`.

**Screens:** S6, S1.

---

## T-14 Use Thimble with the keyboard and a screen reader only

**As a** founder who uses a screen reader (or just never touches the mouse), **I want** every
action to work and be announced, **so that** Thimble is as fast for me as for anyone.

**Trigger:** any of the above, by keyboard, with NVDA, JAWS or VoiceOver running.

**Happy path**
1. Alt+Shift+C: "Copied 2,140 words. Paste it into your AI. About 2,800 tokens." is announced from
   the toast.
2. Alt+Shift+X: "Choose a part to copy. Arrow keys move, Enter copies, Space adds more, Escape
   stops." Arrows announce each part; Enter copies; the copy is announced; focus returns.
3. Alt+Shift+T (Chrome's toolbar focus) to the Thimble button, Enter: the popup's Recent state is
   read ("Copied 2,140 words from this page 30 seconds ago."). Tab to "See what was copied", Enter.
4. On the result page: Tab through the four switches (announced as switches with their state and
   description), the Copy button, the labelled preview, Save as file.
5. Copy for agent: each state change moves focus to the state's heading and is announced; the
   checklist is native checkboxes.

**Edge and error states**
- High contrast (forced colors): outlines, chips and focus rings use system colours.
- Reduced motion: no transitions, no spinner animation (progress has a text label).
- 200 % zoom: the popup scrolls; the result page reflows to one column below 640 px.

**Acceptance criteria**
- T-14.1 `e2e/a11y.spec.js`: the aria snapshot of every screen state in screens.md matches the
  expected tree stored next to the test.
- T-14.2 Every interactive element in S1, S4, S5, S6, S7 is reachable with Tab in the order listed
  in screens.md and has a visible focus indicator (computed outline or box-shadow differs from the
  unfocused state).
- T-14.3 All text/background pairs on every page meet 4.5:1 (3:1 for large text and UI outlines),
  computed in the test.
- T-14.4 The picker is fully usable with keys only: T-03.4, T-03.8 and T-04.3 pass without a single
  pointer event.
- T-14.5 With `prefers-reduced-motion: reduce` emulated, no element has a running CSS animation or a
  transition duration above 0.
- T-14.6 With `forced-colors: active` emulated, the picker outline and the focus ring are visible
  (non-transparent outline colour).

**Screens:** S1–S7.
