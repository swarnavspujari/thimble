# Screens

Every surface of Thimble, every state, with all copy verbatim. Builders copy strings from here
exactly; `e2e/a11y.spec.js` and the story tests compare against them. Components are named by
their design-system class (`docs/design-system.md`, `src/ui/*.css`); icons by file name in
`icons/`. Behaviour behind each screen: [../contracts.md](../contracts.md). Stories:
[user-stories.md](user-stories.md).

## 0. Shared rules

- **Words.** Follow the banned-words table in `docs/design-system.md`. The UI says "page", "part",
  "clean text", "kit", "what the page loaded", "page errors", "how the page is built". It never says
  DOM, HTML, Markdown, HAR, console, selector, debugger, scrape or extract. The one exception is
  Chrome's own wording, quoted in curly quotes, when Thimble explains Chrome's prompt and bar.
  "tokens" appears only as an AI size ("About 2,800 tokens"), as decided in decisions.md. The
  design-system ban on "token" targets sign-in tokens and private links, not AI size.
- **Numbers.** en-US grouping ("2,140"). Singular and plural: "1 word", "2 words"; "1 secret was
  hidden.", "3 secrets were hidden."; "1 part", "2 parts". Token counts are rounded to 2
  significant figures above 1,000 ("About 2,800 tokens") and prefixed "About".
- **Keycaps.** Shortcuts come from `chrome.commands.getAll()` and render as `.n-keys` with one
  `.n-kbd` per key (`Alt` `Shift` `C`). An unset command shows "Not set" in `.n-muted`.
- **Focus.** Every interactive element shows the design-system focus ring. Nothing moves focus
  except where this file says so.
- **Motion.** Arrivals 180 ms `ease-out`, departures 120 ms `ease-in`; `prefers-reduced-motion`
  makes every change instant.
- **Live regions.** Each page has one `role="status"` (polite) region for progress and results
  and uses `role="alert"` only for errors that stop the action.
- **Page data is untrusted.** Page titles, URLs and copied text are set with `textContent` only.
  A source URL becomes a link only when its protocol is `http:`, `https:` or `file:`.

Warning lines (used by the popup, the toast and the result page; same text everywhere):

| Code | Text | Extra control |
|---|---|---|
| `W_SECRETS_HIDDEN` | "1 secret was hidden." / "{n} secrets were hidden." | none |
| `W_LONG` | "That is long for one message. Copy this part gives you less." | none |
| `W_FRAMES_UNREADABLE` | "1 embedded part could not be read." / "{n} embedded parts could not be read." | none |
| `W_ROWS_OFFSCREEN` | "Some rows are off screen." | button **Gather all rows** |
| `W_AI_INSTRUCTIONS` | "This page has text aimed at AI tools. It is marked in the copy." | none |
| `W_TRUNCATED` | "This page is very long. Thimble copied the first part." | none |
| `W_CANVAS` | "Part of this page is a picture, so its text was not copied." | none |
| `W_NOT_STORED` | "This copy is too large to preview." | none |

Order when several apply: the order of this table. The popup and the toast show at most two
lines; the result page shows all. The popup keeps the table order but `W_TRUNCATED` is always one
of its two lines: when it would fall outside the first two, it takes the second place (the first
line stays, the line it replaces is dropped). A control of a dropped line (Gather all rows) still
shows.

## S1. Popup

`src/popup/popup.html`. Width **340 px**, height fits content (max 600 px). Background `bg`.

### Layout (top to bottom)

1. **App bar** (`.n-appbar`, 48 px): `logo.svg` at 20 px, `.n-appname` "Thimble"; at the right an
   `.n-iconbtn` with `settings.svg`, accessible name "Settings" (opens the options page).
2. **Status card** (`.n-card .n-card-pad`, margin 12 px 12 px 0), inside a `role="status"`
   region. States below. Hidden (region empty) in state Idle.
3. **Actions** (`.n-list`, margin 12 px): three `.n-row` buttons, 56 px tall, full width, each
   `.n-row-lead` icon 20 px, `.n-row-text` with `.n-row-title` (and an optional `.n-row-meta`
   line), `.n-row-trail` with keycaps:
   - `page.svg` "Copy page" · keys of `copy-page`
   - `part.svg` "Copy this part" · keys of `copy-part`
   - `agent.svg` "Copy for agent" · meta "Everything an AI agent needs, in one zip file" · no keys
4. **Footer** (36 px, centred, `.n-caption .n-muted`): `lock.svg` 16 px + "Nothing leaves your browser."

### Wireframe (state Copied)

```text
+------------------------------------------+  340 px
| [logo] Thimble                       [⚙] |  app bar 48
+------------------------------------------+
| +--------------------------------------+ |
| | (✓) Copied 2,140 words.               | |  status card
| |     Paste it into your AI.            | |
| |     About 2,800 tokens                | |
| |     See what was copied               | |  link button
| |     1 secret was hidden.              | |  warning line
| +--------------------------------------+ |
| +--------------------------------------+ |
| | [page] Copy page        [Alt][⇧][C]  | |  56
| |--------------------------------------| |
| | [part] Copy this part   [Alt][⇧][X]  | |  56
| |--------------------------------------| |
| | [agent] Copy for agent               | |  56
| |   Everything an AI agent needs, in   | |
| |   one zip file                       | |
| +--------------------------------------+ |
|     [lock] Nothing leaves your browser.  |  36
+------------------------------------------+
```

### States of the status card

| State | When | Icon | Content (verbatim) | Controls |
|---|---|---|---|---|
| Copying | `ui/copy-page` sent | `.n-progress-indeterminate` bar on top of the card | "Copying this page…" ; after 1.5 s the line becomes "Still copying. This page is long." | none |
| Copied | reply `copied: true` | `check.svg` in `success` | "Copied {words} words. Paste it into your AI." / "About {tokens} tokens" / warning lines | `.n-btn-link` "See what was copied"; "Gather all rows" when `W_ROWS_OFFSCREEN` |
| Recent | recent-copy rule (contracts 2.1) | `check.svg` | "Copied {words} words from this page {age}." (kind `page`/`gather`) or "Copied {words} words from {n} part(s) {age}." (kind `part`); `{age}` = "just now" (< 10 s), "{n} seconds ago", "1 minute ago" / "About {tokens} tokens" / the copy's warning lines (as in Copied) | "See what was copied"; "Gather all rows" when `W_ROWS_OFFSCREEN` (as in Copied) |
| Blocked | reply `copied: false` | `warning.svg` in `warn` | "Your browser blocked copying." | `.n-btn-primary .n-btn-sm` "Copy" → popup writes the text itself → state Copied; fails again → "Your browser still blocked copying. Open the preview to copy it." + "See what was copied" |
| Error | error reply | `error.svg` in `danger` | `ERROR_TEXT[code]` (contracts 4.2) | `E_FILE_ACCESS`: `.n-btn-sm` "Open Thimble’s details in Chrome"; `E_EMPTY`, `E_PAGE_TIMEOUT`, `E_PAGE_CHANGED`, `E_INJECT_FAILED`: "Try again"; `E_CANVAS_ONLY`: none (Copy for agent stays enabled) |
| Can't read | `classifyUrl` gives `E_NO_PAGE`, `E_RESTRICTED_PAGE`, `E_WEB_STORE` | `info.svg` in `muted` | `ERROR_TEXT[code]` | none; all three action rows are `aria-disabled="true"` and dimmed |
| Idle | `copyOnOpen` off and no recent copy | none | card hidden | none |

### Focus and keyboard

- On open with no card to show (Idle, or Copying), focus goes to the **Copy page** row. When a
  card with a result appears (Copied, Recent, Blocked, Error, Can't read), focus moves to the
  card's first line (`tabindex="-1"`, no focus ring: it is not a control), so the result is read
  out and no row keeps a ring that reads as "click this next". On a page Thimble cannot read, no
  action row takes the focus on open. Tab order: Settings, status-card controls (in order), Copy
  page, Copy this part, Copy for agent. Shift+Tab reverses. The dimmed rows of Can't read stay
  focusable with Tab (and show the focus ring then), so keyboard users reach their description.
- Enter or Space activates. Esc closes the popup (Chrome).
- **Copy this part** and **Copy for agent** close the popup after sending their message.
- **See what was copied** opens the result page next to the current tab and closes the popup.

### Screen reader

- The status region announces "Copying this page" and then "Copied 2,140 words. Paste it into
  your AI. About 2,800 tokens." plus the warning lines.
- Rows are `<button>` elements; the accessible name is the title, the description
  (`aria-describedby`) is the meta line and the shortcut ("Shortcut Alt Shift C").
- Disabled rows keep focusability with `aria-disabled="true"` and announce the card's message as
  their description.

## S2. Picker (in the page)

Injected UI in a closed shadow root (contracts 5.3), styles from `thimble.css` copied into
`styles.js`.

### Parts

1. **Hint bar** (`.n-pick-hint`, top centre, 44 px, one line, `z-page-controls`):
   - `pointer-pick.svg` (accent)
   - text "Click the part you want."
   - keys `↑` `↓` + "wider or smaller"
   - keys `Shift` + "click adds more"
   - button "Cancel"
   With ≥ 1 part chosen the text becomes "{n} part(s) chosen." and a `.n-btn-primary` button
   "Copy {n} part(s)" appears before "Cancel" (it says what Enter does). The bar never wraps: the
   key hints are hidden when the window is narrower than 760 px. The key-hint text is `on-ink` at
   78 % over `ink` (≥ 8:1 in light and dark), not `muted`, which is tuned for `bg`.
2. **Outline** (`.n-pick-outline`) over the current part, with a **label chip** (`.n-pick-chip`)
   that is always in view and never covers the hint bar or another chip. Its place, in order:
   above the top-left corner (`data-side="above"`); for a part whose top is off screen, inside it
   at the visible top edge, on the hint bar's line (`data-side="inside"`); below a short part at
   the top of the window (`data-side="below"`). When that spot holds a chosen part's numbered
   chip, the chip moves to its right. When the current part is a chosen one, only its numbered
   chip shows. Chip content: icon + kind + `.n-pick-chip-meta`:

   | Kind | Icon | Chip text |
   |---|---|---|
   | table or grid | `table.svg` | "Table · {n} rows" |
   | repeated cards | `list.svg` | "Results · {n} items" |
   | list | `list.svg` | "List · {n} items" |
   | form | `page.svg` | "Form · {n} fields" |
   | code | `code.svg` | "Code · {n} lines" |
   | image | `image.svg` | "Image · {w} × {h}" |
   | heading | `page.svg` | "Heading · {n} words" |
   | anything else | `page.svg` | "Section · {n} words" |
   | cross-origin frame | `external.svg` | "Embedded part · can't be read" |

3. **Chosen parts** keep a `data-state="chosen"` outline with a numbered chip: "1 · Table · 12 rows".
4. **Copying**: the outline of every part to copy turns `chosen`, the hint bar shows "Copying…",
   then the overlay goes and the toast (S3) appears.

### Wireframe

```text
  ( [pick] Click the part you want.  [↑][↓] wider or smaller  [Shift] click adds more  (Cancel) )

  two chosen, still one line:
  ( [pick] 2 parts chosen.  [↑][↓] wider or smaller  [Shift] click adds more  (Copy 2 parts) (Cancel) )

   [table] Table · 12 rows
   +==========================================+
   |  Specs                                    |
   |  Origin ........ Hambela Wamena, Guji     |
   |  Process ....... Natural                  |
   |  ...                                      |
   +==========================================+
```

### Keyboard (the picker owns these keys while it is open)

| Key | Action |
|---|---|
| ↑ | Wider: the nearest block around the part with a bigger box |
| ↓ | Smaller: the first block inside the part with a smaller box (stays when there is none) |
| ← / → | The previous / next block at the same level; at the end of a level, the previous / next block in reading order (a table or list there is taken whole, other blocks are entered back down to the same level) |
| Enter | Copy the chosen parts; with none chosen, the current part |
| Space | Add the current part to the chosen ones, or remove it |
| Esc | Stop. Nothing is copied |
| Tab / Shift+Tab | Move between the hint bar buttons and the picker |

A **block** is a paragraph, list or list item, table or table row, code block, quote, card,
section, heading, figure or form: an element laid out as a block (not inside a line of text) that
is at least 16 × 16 px and shown with some content. Links, buttons, form fields and inline spans
are never blocks of their own (a link that wraps a card is the card); pictures are blocks from
48 × 48 px. The arrow keys may also stop on a table cell and a small picture.

Mouse: moving snaps the outline to a block: the element under the pointer when it is a block with
at least 2 words (or a large picture), else its nearest such ancestor. A bold word outlines its
paragraph, a cell its row, a one-word list item its list, a one-word card label its card. Click
copies (chosen parts plus this one);
Shift+click adds or removes; the wheel scrolls the page; ↑/↓ work on the part under the pointer.
Clicks on the page do nothing else while picking (no link opens).

Starting from the keyboard (Alt+Shift+X), the first part is the page's main region (or the element
at the centre of the window when there is none).

### Focus and screen reader

- On start, focus moves to an element in the shadow root with `role="application"`,
  `aria-roledescription="part picker"`, accessible name "Choose a part to copy", so screen readers
  pass the arrow keys through. On stop, focus returns to the element that had it before.
- A polite live region in the shadow root announces:
  - start: "Choose a part to copy. Arrow keys move, Enter copies, Space adds more, Escape stops."
  - each move: "{chip text}", for example "Table, 12 rows" (the "·" is read as a comma)
  - Space: "Added. {n} part(s) chosen." / "Removed. {n} part(s) chosen."
  - Esc: "Stopped. Nothing was copied."

## S3. Toast (in the page)

`.n-toast` in a closed shadow root, bottom right, 24 px from both edges, width 360 px (max
`100vw - 48px`), `z-page-controls`. Error states use `.n-toast-danger`. It never takes focus.
It follows every copy (popup, shortcut, picker, gather) while "Show a message on the page" is on,
and always when the copy was blocked. Popup errors stay in the popup (no toast).

### Layout

```text
                                  +------------------------------------+
                                  | (✓) Copied 2,140 words.         [x]|
                                  |     Paste it into your AI.          |
                                  |     About 2,800 tokens              |
                                  |     Some rows are off screen.       |
                                  |     ( Gather all rows )             |
                                  |     See what was copied             |
                                  +------------------------------------+
```

Row 1: status icon 20 px + message (`.n-strong`) + close `.n-iconbtn-sm` (`close.svg`, name
"Close"). Row 2: `.n-caption` token line. Rows 3–4: up to two warning lines with their control.
Last row: `.n-btn-link` "See what was copied".

### States

| State | Icon | Text (verbatim) | Controls |
|---|---|---|---|
| Copied (page) | `check.svg` | "Copied {words} words. Paste it into your AI." / "About {tokens} tokens" | See what was copied |
| Copied (parts) | `check.svg` | "Copied {words} words from {n} parts. Paste it into your AI." (one part: the page sentence) | See what was copied |
| Gathering | `.n-progress-indeterminate` | "Gathering rows… {n} so far." / "Press Esc to stop." | "Stop" |
| Gathered | `check.svg` | "Copied {rows} rows ({words} words). Paste it into your AI." / "About {tokens} tokens" | See what was copied |
| Gather stopped early | `check.svg` | "Stopped at {rows} rows. Copied {words} words. Paste it into your AI." | See what was copied |
| Blocked | `warning.svg` | "Your browser blocked copying." | "Copy" (writes in the click) → Copied; refused again → "Your browser blocked copying on this page. Open the preview to copy it." + See what was copied |
| Error | `error.svg`, danger | `ERROR_TEXT[code]` | `E_CANVAS_ONLY`: "Copy for agent"; `E_EMPTY`, `E_PAGE_TIMEOUT`: none (use the shortcut again) |

### Timing and keys

- Stays 8 s (`LIMITS.toastMs`), then leaves. Hover or focus inside pauses the timer; leaving
  restarts it at 4 s. With "Keep the message until I close it" on, it stays. Gathering, Blocked and
  Error states stay until closed or done.
- Esc closes it when focus is inside it, or when it is visible and focus is not in an editable
  field. During Gathering, Esc stops gathering instead.
- A new copy replaces the toast.

### Screen reader

The toast is `role="status"` (Error: `role="alert"`) and is announced once with all its lines.
Its buttons are reachable with Tab at the end of the page; for keyboard users the popup's "See what
was copied" (Recent state) is the main path.

## S4. Result page ("See what was copied")

`src/result/result.html?id={copyId}`, opened next to the source tab. Tab title:
"Thimble: {page title}". Content max width 960 px, centred, 24 px side padding.

### Layout

1. **App bar**: logo, "Thimble", `settings.svg` icon button "Settings".
2. **Header**: `h1.n-title` "What was copied". Under it, `.n-strong` page title, then a line
   `.n-caption .n-muted`: source URL (link, `external.svg` 16 px, opens in the source tab's window)
   · "Copied at {local time}" · "Whole page" | "{n} part(s)" | "{rows} rows gathered".
3. **Notices**: one `.n-notice` per warning (warning table, all of them), `-info` or `-warn` style
   (`W_AI_INSTRUCTIONS`, `W_TRUNCATED` and a shown-secrets state are `-warn`). The
   `W_ROWS_OFFSCREEN` notice carries its **Gather all rows** `.n-btn-sm` at its right edge, so the
   notice and its button are one thing.
4. **Choices** (`.n-card`): four `.n-switch` rows in a 2 × 2 grid (one column below 640 px):
   - "Links" — "Keep link addresses"
   - "Images" — "Keep image addresses and descriptions"
   - "Page facts at the top" — "Title, address, date and product facts"
   - "Hide secrets" — "Keys and passwords show as [hidden]"
   Caption under the grid: "Each change copies again. Your choice is kept for next time."
5. **Preview** (`.n-preview`, height `calc(100vh - 360px)`, min 320 px):
   - `.n-preview-head`: `.n-preview-title` with `<strong>` page title and the URL below; at the
     right a `.n-btn-primary .n-btn-sm` with `copy.svg` "Copy".
   - **Page facts line** (`.fold`, only when the text starts with front matter): a full-width
     button, `aria-expanded`, `chevron-right.svg` 16 px + **Page facts at the top** (`.n-strong`) +
     the fact names in `.n-muted` ("title, url, site, clipped, price", one line, ellipsis) + "Show"
     at the right (→ "Hide" and the chevron turns down when open). Folded by default every time
     the page opens; it keeps its state across switch changes. It folds the view only: the `<pre>`
     still holds the whole copied text.
   - `.n-preview-body`: a `<pre>` with the exact copied text (`textContent`), `tabindex="0"`,
     `aria-label="Copied text"`. The front matter (through the blank line after it) sits in one
     `span` that is hidden while folded; `textContent` of the `<pre>` is the copied text either way.
     Lines that start with `#`, `-`, `|` or `>` get a `.n-mark` highlight on that first character
     run (structure marks only; no rendering of the text).
   - `.n-preview-foot`: `.n-preview-stats` "{words} words", "About {tokens} tokens", "{n} tables",
     "{n} links", "{n} images"; then `.n-btn` with `download.svg` "Save as file".
6. **More** (below the preview, left aligned): `.n-btn-quiet` `agent.svg` "Copy for agent".
   ("Gather all rows" is in the notice, step 3.)

### Wireframe

```text
+--------------------------------------------------------------------------------+
| [logo] Thimble                                                            [⚙]  |
+--------------------------------------------------------------------------------+
|  What was copied                                                               |
|  Ethiopia Guji Hambela Natural                                                 |
|  fernway.coffee/products/ethiopia-guji-hambela [↗] · Copied at 21:58 · Whole page |
|  (i) 1 secret was hidden.                                                      |
|  (i) Some rows are off screen.                              ( Gather all rows ) |
|  +--------------------------------------+-------------------------------------+ |
|  | (o) Links   Keep link addresses      | (o) Images  Keep image addresses... | |
|  | (o) Page facts at the top  Title,... | (o) Hide secrets  Keys and pass...  | |
|  +--------------------------------------+-------------------------------------+ |
|  Each change copies again. Your choice is kept for next time.                  |
|  +----------------------------------------------------------------------------+ |
|  | Ethiopia Guji Hambela Natural                                   [ Copy ]   | |
|  | fernway.coffee/products/...                                                | |
|  |----------------------------------------------------------------------------| |
|  | > Page facts at the top  title, url, site, clipped, price             Show | |
|  |----------------------------------------------------------------------------| |
|  | # Ethiopia Guji Hambela Natural                                            | |
|  | - **Price:** $22.00 (was $26.00) · Sale                                    | |
|  |----------------------------------------------------------------------------| |
|  | 2,140 words  About 2,800 tokens  4 tables  12 links  2 images [Save as file]| |
|  +----------------------------------------------------------------------------+ |
|  [agent] Copy for agent                                                        |
+--------------------------------------------------------------------------------+
```

### States

| State | Content (verbatim) |
|---|---|
| Normal | as above |
| Re-copied after a switch change | status: "Copied again with your changes. {words} words." |
| Re-copy blocked | `.n-notice-warn` "Your browser blocked copying. Press Copy to try again." |
| Copy button | after a click the button shows the `done` state "Copied" for 2 s |
| Secrets shown | `.n-notice-warn` "Secrets are shown. Be careful where you paste this." |
| Too large for changes (`W_NOT_STORED` or `doc` null) | switches disabled; caption "This copy is too large to change here. Change these in Settings for the next copy." |
| Newer copy exists (`last.id` ≠ `?id`) | `.n-notice-info` "You copied something newer." + `.n-btn-sm` "Show it" |
| Nothing copied (no `last`) | `.n-empty`: `page.svg` art, "Nothing copied yet.", "Copy a page with the Thimble button or {copy-page keys}, and it shows up here." |
| Page facts open | the line reads "Hide"; the front matter shows above the heading, in the same text |
| Saving | Save button `busy` state "Saving…" |
| Saved | button `done` state "Saved"; next to it `.n-btn-link` `folder.svg` "Show in folder"; status "Saved to Downloads/thimble/{file name}" |
| Save failed | `.n-notice-danger` "Chrome could not save the file. Check that Chrome can save to your Downloads folder." |

File name: `{fileSlug(title, host)}-{yyyy-mm-dd}.md`, folder `Downloads/thimble/`, `uniquify`.

### Focus and keyboard

- On load, focus stays on the document (no jump). Tab order: Settings, source link, notice
  buttons, the four switches (row by row), Copy, the preview, Save as file, Show in folder,
  Copy for agent, Gather all rows.
- Space toggles a switch. The preview scrolls with the arrow keys when focused; Ctrl+A inside it
  selects only the preview's text; Ctrl+C copies the selection (the browser's own copy).
- No page-level shortcuts are added.

### Screen reader

- `h1` "What was copied". Switches are `role="switch"` with `aria-checked` and the description as
  `aria-describedby`.
- The status region announces re-copies, saves and the newer-copy notice. The preview is a
  labelled, focusable region; its text is read as plain text.

## S5. Kit page ("Copy for agent")

`src/kit/kit.html#{nonce}`, a Chrome popup window 440 × 680. Window title:
"Thimble: Copy for agent". Padding 20 px. Every state has, at the top, `.n-title`-sized heading
(`.n-subtitle`, 20/28) and, under it, the page title (`.n-strong`, one line, ellipsis) and host
(`.n-caption .n-muted`).

### A. Access (first time, no permission yet)

One plain promise and the action come first; Chrome's own wording sits below them.

```text
+------------------------------------------+ 440
| Copy for agent                           |
| Ethiopia Guji Hambela Natural            |
| fernway.coffee                           |
|                                          |
| Thimble packs this page into one zip     |
| file an AI agent can work from, and puts |
| a short index on your clipboard. Nothing |
| leaves your browser.                     |
| [        Allow access         ]          |  primary, block, lg
| [      Make a basic kit       ]          |  secondary, block
| A basic kit skips the page’s errors and |
| the details of what it loaded.           |
|                                          |
| What Chrome will show you                |
| (shield) Chrome will ask you to allow    |
|  Thimble to “Read and change all your    |
|  data on all websites”. ...              |
| (info) While the kit is made, Chrome     |
|  shows a bar ...                         |
+------------------------------------------+
```

Copy (verbatim):
- Heading: "Copy for agent"
- Promise: "Thimble packs this page into one zip file an AI agent can work from, and puts a short
  index on your clipboard. Nothing leaves your browser."
- Buttons: "Allow access" (`.n-btn-primary .n-btn-lg .n-btn-block`), "Make a basic kit"
  (`.n-btn .n-btn-block`).
- Caption: "A basic kit skips the page’s errors and the details of what it loaded."
- Section heading (`h2`, `.n-strong`): "What Chrome will show you"
- `.n-notice-info` with `shield.svg`: "Chrome will ask you to allow Thimble to “Read and change all
  your data on all websites”. That is Chrome’s name for page access. Thimble uses it only when you
  press Make kit, only on the tab you chose, and nothing leaves your browser."
- `.n-notice-info` with `info.svg`: "While the kit is made, Chrome shows a bar that says Thimble
  “started debugging this browser”. That is how Chrome tells you. Press Cancel on that bar at any
  time to stop."
- Focus on load: "Allow access".

### B. Access declined

- `.n-notice-warn` `warning.svg`: "Thimble did not get access, so it can’t make the full kit."
- Body: "You can make a basic kit now. To allow access later, press Copy for agent again."
- Buttons: "Make a basic kit" (primary, focused), "Try again" (secondary; asks again).

### B2. The browser could not ask

Shown when `permissions.request` is rejected (not when it resolves `false`, which is B). Brave does
this from the small window: it shows no prompt at all.

- Small window: `.n-notice-warn` `warning.svg`: "Your browser could not show its access question
  in this small window." Body: "Open this page in a tab and Thimble will ask again. Or make a basic
  kit now." Buttons: "Open in a tab" (primary, focused), "Make a basic kit" (secondary).
- Already in a tab: `.n-notice-warn`: "Your browser could not show its access question." Body: the
  text of B. Buttons: "Make a basic kit" (primary, focused), "Try again".
- Last, `.n-caption .n-muted`: "Your browser said: <the browser's message, up to 200 characters>"
  (left out when the browser gave none). If the tab cannot be opened, a `.n-caption` line above it
  says "Thimble could not open a tab. Try again, or make a basic kit."
- "Open in a tab" opens the same kit page (same `#nonce`) in the window of the tab being copied,
  next to it and active, then closes the small window. The kit page there starts as usual and
  "Allow access" asks again. In a tab, "Close" closes the tab. A basic kit made from a tab leaves
  the screenshot out ("the tab was not on screen"), because the kit tab is the visible one.

### C. Checklist

```text
+------------------------------------------+
| Copy for agent                           |
| Ethiopia Guji Hambela Natural            |
| fernway.coffee                           |
| +--------------------------------------+ |  .n-kit
| |[x][page] The clean text     2,140 wd | |
| |          Headings, lists and tables… | |
| |[x][list] How the page is built  1,204| |
| |[x][code] The page as it looks  1.8 MB| |
| |[x][net]  What the page loaded    184 | |
| |[x][bug]  Errors on the page          | |
| |[x][fold] Images, videos and files  48| |
| |[x][lock] Cookie and storage names  22| |
| |[x][eye]  Fonts and colours           | |  the list scrolls
| |[x][img]  Screenshot                  | |
| +--------------------------------------+ |
|==========================================|  sticky footer: always in view
| (o) Reload the page and record from the  |
|     start                                |
| (o) Hide passwords, keys and cookies  ●  |
| [            Make kit            ]       |
| Saved to Downloads/thimble. Nothing      |
| leaves your browser.                     |
+------------------------------------------+
```

`.n-kit` with one `.n-kit-row` per item: `.n-check` checkbox, icon, `.n-kit-text`
(`.n-kit-name`, `.n-kit-desc`), `.n-kit-size`. The whole row is the checkbox's label.

| Row | Icon | Name | Description | Size column |
|---|---|---|---|---|
| text | `page.svg` | "The clean text" | "Headings, lists and tables, ready to read" | "{n} words" |
| outline | `list.svg` | "How the page is built" | "Every part, with a name an agent can find" | "{n} parts" |
| html | `code.svg` | "The page as it looks now" | "The full page, hidden parts opened up" | "{size}" |
| requests | `network.svg` | "What the page loaded" | "Requests and what came back" | "about {n} requests" |
| errors | `bug.svg` | "Errors on the page" | "Errors and warnings the page logged" | empty |
| media | `folder.svg` | "Images, videos and files" | "Every address, with size and place" | "about {n} images" (or "about {n} files") |
| storageKeys | `lock.svg` | "Cookie and storage names" | "Names only. Values are never included." | "about {n} names" |
| styles | `eye.svg` | "Fonts and colours" | "Fonts, colours and style settings" | empty |
| screenshot | `image.svg` | "Screenshot" | "The whole page" (basic kit: "The part on screen") | empty |

- Rows are compact (about 44 px) and the list scrolls. The switches, "Make kit" and its caption sit
  in a sticky footer (`.k-footer`), so the action and "Hide passwords, keys and cookies" are in
  view at 440 × 680 without scrolling.
- Rows show `.n-skeleton-line` in the size column until the counts arrive.
- Counts for requests, images or files and names are estimates from a quick look at the page
  before the kit is made (Reload re-records, and the zip merges duplicates), so they read "about
  {n}". The Done summary shows the exact counts of what went into the zip.
- An item with nothing on the page (0 images and files, 0 names) is `data-empty`, unchecked and
  disabled, description "None on this page".
- Basic kit: a `.n-notice-info` above the list: "Basic kit: Thimble does not have page access." +
  `.n-btn-link` "Allow access". Row errors is `data-empty` with description "Needs page access";
  requests description "Addresses and sizes only"; the Reload switch is hidden.
- Switches (`.n-switch` rows in the sticky footer, above the button):
  - "Reload the page and record from the start" — "Also records what the page loaded before you
    opened this. The page reloads, so anything you typed on it is lost." (default off, remembered).
  - "Hide passwords, keys and cookies" — "Recommended. Values show as [hidden]." (on every time;
    not remembered). Turned off → `.n-notice-warn` under it: "The kit will contain your login
    details. Do not share it."
- Button "Make kit" (`.n-btn-primary .n-btn-lg .n-btn-block`), disabled with no item checked.
  Caption: "Saved to Downloads/thimble. Nothing leaves your browser."
- Focus on load: the first checkbox.

### D. Working

```text
+------------------------------------------+
| Making your kit                          |
| Ethiopia Guji Hambela Natural            |
| [=========-------------]  Step 3 of 8    |
|  (✓) Connecting to the page              |
|  (✓) Reading the page                    |
|  (◌) Taking a screenshot                 |
|  ( ) Recording what the page loads       |
|  ( ) Collecting what the page loaded     |
|  ( ) Hiding secrets                      |
|  ( ) Packing the zip file                |
|  ( ) Saving to your Downloads folder     |
| (i) Chrome shows a bar at the top of     |
|     the window while this runs. That is  |
|     expected.                            |
|                       [ Cancel ]         |
+------------------------------------------+
```

- Heading "Making your kit". `.n-progress` determinate with `.n-progress-label` "Step {i} of {n}".
- Step list (`.n-list`, compact rows): done `check.svg` (success), current a busy spinner,
  pending `.n-dot`. Steps, in order, only those that apply:
  1. "Connecting to the page" (full kit)
  2. "Reading the page"
  3. "Taking a screenshot"
  4. "Reloading and recording" (Reload on) or "Recording what the page loads" (full kit, Reload off)
  5. "Collecting what the page loaded" with meta "{done} of {total}" (full kit)
  6. "Hiding secrets" (switch on)
  7. "Packing the zip file"
  8. "Saving to your Downloads folder"
- `.n-notice-info` (full kit only): "Chrome shows a bar at the top of the window while this runs.
  That is expected."
- Button "Cancel" (`.n-btn`), focused. Esc = Cancel.
- Cancel → detach, drop everything, back to C with status "Stopped. Nothing was saved."

### E. Done

```text
+------------------------------------------+
| (✓) Your kit is ready.                   |
| The index is on your clipboard. Paste it |
| into your AI agent.                      |
| +--------------------------------------+ |
| |[fold] thimble-kit-fernway.coffee-... | |
| |       3.2 MB          [Show in folder]| |
| +--------------------------------------+ |
|  What the page loaded   184 requests, 4.1 MB |
|  Images, videos and files  48 images, 1 video |
|  Errors on the page     2 errors, 5 warnings |
|  Hidden for safety      31 values         |
| [ Copy the index again ]   [ Close ]     |
+------------------------------------------+
```

- Heading with `check.svg` (success): "Your kit is ready."
- Body: "The index is on your clipboard. Paste it into your AI agent."
- File card (`.n-card`): `folder.svg`, file name (`.n-mono`, ellipsis in the middle), size, and
  `.n-btn-sm` "Show in folder" (`chrome.downloads.show`).
- Summary (`.n-list`, label/value rows):
  - "What the page loaded" — "{n} requests, {size}" (basic: "{n} requests, addresses only")
  - "Images, videos and files" — "{n} images, {n} videos, {n} fonts" (zero parts left out)
  - "Errors on the page" — "{n} errors, {n} warnings" (basic: "Not included in a basic kit")
  - "Hidden for safety" — "{n} values" (switch off: "Nothing was hidden")
- Secrets not hidden → `.n-notice-warn`: "This kit contains your login details. Do not share it."
- Clipboard refused (page write and `ui/write-clipboard` both failed) → `.n-notice-warn`
  "Your browser blocked copying." and the first button becomes primary "Copy the index".
- Buttons: "Copy the index again" (`.n-btn`, `copy.svg`; after a click `done` "Copied" for 2 s),
  "Close" (`.n-btn-quiet`, closes the window). Focus on load: "Copy the index again".

### F. Stopped (Chrome's bar was cancelled)

- `warning.svg`, heading "Thimble stopped"
- Body: "You closed Chrome’s bar, so Thimble stopped. Nothing was saved."
- Buttons: "Try again" (primary, focused), "Make a basic kit".

### G. Errors

`.n-notice-danger` with `ERROR_TEXT[code]` and these buttons:

| Code | Buttons |
|---|---|
| `E_DEBUGGER_BUSY` | "Try again", "Make a basic kit" |
| `E_TAB_CLOSED` | "Close" |
| `E_PAGE_CHANGED` | "Start again" (re-reads the tab and returns to C) |
| `E_KIT_LINK_OLD` | "Close" |
| `E_RESTRICTED_PAGE`, `E_WEB_STORE`, `E_NO_PAGE`, `E_FILE_ACCESS` | "Close" |
| `E_DOWNLOAD_FAILED` | "Try again" (re-saves the built zip; it is still in memory) |
| `E_INJECT_FAILED`, `E_PAGE_TIMEOUT`, `E_INTERNAL` | "Try again", "Close" |

### Screen reader

- Each state change moves focus to the state's heading (`tabindex="-1"`) and the status region
  announces it: "Making your kit. Step 2 of 8: Reading the page.", "Your kit is ready. The index is
  on your clipboard.", "Thimble stopped. You closed Chrome’s bar." Errors use `role="alert"`.
- Checklist rows are native checkboxes labelled by name, described by description and size.

## S6. Options ("Settings")

`src/options/options.html` in a tab. Max width 720 px. Every change saves at once; the status
region says "Saved." (polite, no visual toast).

```text
+------------------------------------------------------------+
| [logo] Thimble                                             |
| Settings                                                   |
| When you click the Thimble button                          |
|  (●) Copy the page right away                              |
|      Your text is on the clipboard with one click. Turn    |
|      this off to choose first.                             |
| What the copy includes                                     |
|  (●) Links            Keep link addresses                  |
|  (●) Images           Keep image addresses and descriptions|
|  (●) Page facts at the top   Title, address, date and ...  |
|  (●) Hide secrets     Keys and passwords show as [hidden]  |
| After a copy                                               |
|  (●) Show a message on the page                            |
|  ( ) Keep the message until I close it                     |
| Shortcuts                                                  |
|  Copy page        [Alt][Shift][C]                          |
|  Copy this part   [Alt][Shift][X]                          |
|  Open Thimble     Not set                                  |
|  [Change shortcuts ↗]                                      |
| Copy for agent                                             |
|  Page access      (Allowed)        [Remove access]         |
| Privacy                                                    |
|  Nothing leaves your browser. ...                          |
|  [Reset settings]                       Thimble 0.1.0      |
+------------------------------------------------------------+
```

Sections (`h2.n-subtitle`), each a `.n-card` of `.n-row`s:

1. "When you click the Thimble button": switch "Copy the page right away" — "Your text is on the
   clipboard with one click. Turn this off to choose first."
2. "What the copy includes": switches "Links" — "Keep link addresses"; "Images" — "Keep image
   addresses and descriptions"; "Page facts at the top" — "Title, address, date and product
   facts"; "Hide secrets" — "Keys and passwords show as [hidden]".
3. "After a copy": switch "Show a message on the page" — "Shows how much was
   copied, with a link to the preview"; switch "Keep the message until I close it" — "Otherwise it
   goes after 8 seconds" (disabled while the first is off).
4. "Shortcuts": rows "Copy page", "Copy this part", "Open Thimble" with keycaps or "Not set";
   `.n-btn` with `external.svg` "Change shortcuts" (opens `chrome://extensions/shortcuts`);
   caption "Chrome keeps shortcuts in its own settings."
5. "Copy for agent": row "Page access" with `.n-pill` "Allowed" (success) or "Not allowed"
   (muted). Allowed: `.n-btn-danger .n-btn-sm` "Remove access" — caption "Thimble asks again the
   next time you use Copy for agent." Not allowed: caption "Thimble asks for it the first time you
   use Copy for agent."
6. "Privacy": `lock.svg` + "Nothing leaves your browser. Thimble never connects to the internet,
   has no tracking, and keeps your last copy only until you close Chrome."
7. Footer: `.n-btn-quiet` "Reset settings" → status "Settings are back to the start."; caption
   "Thimble {version}".

Focus: none moved on load. Tab order is document order. Switches are `role="switch"`.

## S7. Welcome (first run)

`src/welcome/welcome.html`, opened once after install. Max width 720 px.

```text
+------------------------------------------------------------+
|                       [logo 48]                            |
|                 Point. Click. Paste.                       |
|  Thimble turns any web page into clean text for your AI    |
|  in one click. Nothing leaves your browser.                |
|                                                            |
|  1 Pin Thimble           Click the puzzle piece next to    |
|                          the address bar, then the pin...  |
|  2 Copy a page           Click the Thimble button, or      |
|                          press [Alt][Shift][C]. ...        |
|  3 Copy just a part      Press [Alt][Shift][X], point...   |
|  4 Give an agent         Copy for agent saves a zip ...    |
|    everything                                              |
|                                                            |
|  [lock] Nothing leaves your browser. ...                   |
|  [ Got it ]   [ Open settings ]                            |
+------------------------------------------------------------+
```

- `logo.svg` 48 px; `h1.n-display` "Point. Click. Paste."; lead `.n-body-lg` "Thimble turns any
  web page into clean text for your AI in one click. Nothing leaves your browser."
- Four numbered `.n-row`s (`ol`):
  1. "Pin Thimble" — "Click the puzzle piece next to the address bar, then the pin next to Thimble."
  2. "Copy a page" — "Click the Thimble button, or press {copy-page keys}. The text is on your
     clipboard."
  3. "Copy just a part" — "Press {copy-part keys}, point at the part you want and click. Arrow keys
     make it wider or smaller. Shift-click adds more."
  4. "Give an agent everything" — "Copy for agent saves a zip file with the page, what it loaded and
     a screenshot, and puts a short index on your clipboard."
- A command with no key (Chrome did not assign the suggested one; the page does not guess why):
  one `.n-notice-warn` for all missing keys, with one `.n-btn-sm` "Set shortcuts" (opens
  `chrome://extensions/shortcuts`). One missing: "The shortcut for {Copy page | Copy this part} is
  not set. Choose a key in Chrome’s shortcut settings." Both missing: "The shortcuts for Copy page
  and Copy this part are not set. Choose keys in Chrome’s shortcut settings."
- `.n-card` with `lock.svg`: "Nothing leaves your browser." / "Thimble has no account, no tracking
  and never connects to the internet. Your settings stay on this computer."
- Buttons: "Got it" (`.n-btn-primary`, closes the tab), "Open settings" (`.n-btn`).
- Focus: none moved; `h1` is first in reading order.

## S8. Toolbar button

- Title (tooltip): "Thimble: copy this page".
- Command errors where no toast can show (restricted page, failed injection): badge "!" on
  `danger` background for 4 s; the title becomes the error text for those 4 s, then returns.
- No badge otherwise (no counts, no states).
