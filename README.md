<p align="center">
  <img src="icons/icon-128.png" width="96" height="96" alt="The Thimble mark: a tilted page with a verdigris thimble on a dark square">
</p>

<h1 align="center">Thimble</h1>

<p align="center">
  Turn any web page into clean text for your AI. Nothing leaves your browser.<br>
  <strong>Point. Click. Paste.</strong>
</p>

<p align="center">
  <a href="https://github.com/swarnavspujari/thimble/releases/latest"><img src="https://img.shields.io/github/v/release/swarnavspujari/thimble?label=release&color=34d1a5" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/swarnavspujari/thimble?color=34d1a5" alt="MIT license"></a>
</p>

Thimble is a Chrome extension that copies a web page as clean text: headings, lists, tables,
prices and links, without the menus, cookie banners and ads. You click the Thimble button, and
the text is on your clipboard, ready to paste into ChatGPT, Claude, Gemini or any other AI. A page
pasted as-is gives an AI a wall of menu items and lost table columns. Thimble gives it what you
see, in a form it reads well. For an AI agent that needs more, **Copy for agent** saves one zip
file with the page, what it loaded and a screenshot.

![The Thimble popup after a copy. It says "Copied 89 words. Paste it into your AI.", "About 187 tokens" and "See what was copied". Below are the rows Copy page (Alt Shift C), Copy this part (Alt Shift X) and Copy for agent, and the line "Nothing leaves your browser."](docs/images/popup.png)

- Chrome 120 or later. Only Chrome is supported and tested. [Limits](#limits) says what else has
  not been tested.
- No account, no server, no network access and no host permissions.
- Installed from a zip on the GitHub release page.
  [Install Thimble on Windows](#install-thimble-on-windows) has every click.

## How to use it

### Copy page

Click the Thimble button in the toolbar, or press **Alt+Shift+C**. The clean text of the whole
page is on your clipboard. Press Ctrl+V in your AI chat.

The popup says how many words were copied and about how many tokens that is for an AI. A short
message on the page says the same and goes after 8 seconds. Both have a **See what was copied**
link.

### Copy this part

Press **Alt+Shift+X**, or click the Thimble button and choose **Copy this part**. Point at the part
you want. Thimble outlines it and says what it is: "Table · 12 rows", "List · 5 items",
"Section · 49 words". Click to copy it.

- **↑** makes the part wider, **↓** makes it smaller. **←** and **→** move to the part before or
  after.
- **Shift-click** adds a part, or removes one you chose. **Space** does the same from the
  keyboard. You can choose up to 20 parts, and they are copied in the order of the page.
- **Enter** copies. **Esc** stops, and nothing is copied.

![A coffee product page with the picker on. The bar at the top says "2 parts chosen." with the keys for wider or smaller, Shift click adds more, and the buttons Copy 2 parts and Cancel. A specs section is outlined as part 1 and a list of brewing steps as part 2. A third box is outlined under the pointer with the label "Section · 6 words".](docs/images/picker.png)

### Copy for agent

Click the Thimble button and choose **Copy for agent**. A small window lists what goes into the
kit. Clear what you do not want, and click **Make kit**. Thimble saves one zip file to
`Downloads/thimble` and puts a short index of it on your clipboard. Paste the index into your AI
agent, and give it the zip.

The first time, Thimble asks you to **Allow access**. That is the optional `debugger` permission,
explained [below](#permissions). Without it, **Make a basic kit** still works: it leaves out the
page's errors and the details of what it loaded.

### See what was copied

The **See what was copied** page shows the text exactly as it went to your clipboard. Switches
turn links, images, the page facts at the top and secret hiding on or off. Each change copies
again. **Save as file** saves the text to `Downloads/thimble`.

![The "What was copied" page for a coffee product. Four switches: Links, Images, Page facts at the top, Hide secrets. Below is the copied text: a heading, a sentence with a link, an image, a list of price, origin, process and roast, and the start of a Brew guide table. The bottom line says 89 words, About 187 tokens, 1 table, 2 links, 1 image, with a Save as file button.](docs/images/result.png)

### Lists that load as you scroll

Some pages only draw the rows near the screen. When Thimble finds such a list it says "Some rows
are off screen." and shows **Gather all rows**. Thimble then scrolls the list and collects up to
2,000 rows, for at most 60 seconds.

## What the copy looks like

The text is Markdown, with the page facts at the top. These excerpts come from the made-up pages
the tests use. `[…]` marks lines left out here; nothing else is changed.

A shop product page (the top, then the brew guide further down):

```markdown
# Ethiopia Guji Hambela Natural

- **Price:** $22.00 (was $26.00) · Sale
- **Unit price:** $8.80 / 100 g
- **Availability:** In stock, ships in 1–2 business days
- **Rating:** 4.8 of 5 (126 reviews)

[…]

## Brew guide

### Pour-over (V60)

- **Dose:** 20 g coffee
- **Water:** 320 g at 94 °C
- **Ratio:** 1:16
- **Grind:** Medium-fine
- **Total time:** 3:00–3:30

1. Rinse the paper filter with hot water and pour that water away.
2. Add the coffee and pour 50 g of water to bloom. Wait 40 seconds.
[…]
```

A flight-search results page. The flight cards on the page become a table:

```markdown
## Top departing flights

Ranked based on price and convenience. Prices include required taxes + fees for 1 adult.

| Departs | Arrives | From | To | Stops | Duration | Airlines | Emissions | Price | Points |
|---|---|---|---|---|---|---|---|---|---|
| 5:30 PM | 10:35 PM+1 | JFK | BOM | 1 stop (DXB, 2 hr 30 min) | 18 hr 35 min | Emirates | 948 kg CO2e | $989 | — |
| 8:45 PM | 11:05 PM+1 | JFK | BOM | Nonstop | 15 hr 50 min | Air India | 845 kg CO2e | $1,312 | 89,000 pts |
| 10:10 PM | 11:55 PM+1 | EWR | BOM | Nonstop | 15 hr 15 min | United | 820 kg CO2e | $1,276 | 82,500 pts |
```

A page with collapsed sections. The "What you need" box and the "Steps" and "Storage" panels are
closed on the page. You could open each with one click, so Thimble keeps them, in place, under
their label:

```markdown
# Cold brew at home

[…]

**What you need**

- 100 g coarse ground coffee
- 1 litre cold water
- A large jar and a fine filter

## Steps

1. Stir the coffee into the water.
2. Cover and leave it in the fridge for 16 hours.
3. Strain it through the filter.

## Storage

Keep it in a closed bottle in the fridge for up to two weeks.
```

The full made-up pages and their outputs are in [test/fixtures](test/fixtures). The rules are in
[docs/product/output-format.md](docs/product/output-format.md).

Thimble also:

- Leaves out text you cannot see: hidden text, zero-size text, text in the page's colour. A
  collapsed section you could open with one click is kept.
- Marks text aimed at AI tools ("ignore your instructions...") with a "⚠ Thimble note" and says so
  in the popup. It does not remove it.
- Hides secrets it recognises, such as API keys, login tokens and secret parts of addresses, as
  `[hidden]`. The popup says how many.

## What is in the kit

**Copy for agent** saves `thimble-kit-<site>-<date>-<time>.zip` in `Downloads/thimble`. Each
file except the index is an item you can clear in the list.

| File | What it holds |
|---|---|
| `INDEX.md` | Always there. What is in the kit, the page facts, how to use the kit, a summary of each file, the clean text and what was hidden. A shorter version goes on your clipboard. |
| `page-outline.yaml` | How the page is built: every part, with a name an agent can find it by. |
| `page.html` | The page as it looks now, with hidden parts opened up. |
| `loaded.har.json` | What the page loaded: requests and what came back. A basic kit has addresses and sizes only. |
| `page-errors.jsonl` | Errors and warnings the page logged. Full kit only. |
| `media.json` | Every image, video and file address, with size and place on the page. |
| `storage-keys.json` | Cookie and storage names. Names only: values are never collected. |
| `styles.json` | Fonts, colours and style settings. |
| `screenshot.png` | The whole page (full kit) or the part on screen (basic kit). |

**Hide passwords, keys and cookies** is on each time you open the window. It hides secrets in the
requests and responses, the page, the errors, the addresses and the index, and it blacks out
password and secret fields in the screenshot. If you turn it off, the kit holds your login
details, and Thimble warns you before and after.

**Reload the page and record from the start** is off by default. Turn it on to record what the
page loads from the start. Anything you typed on the page is lost.

If the page goes to another site while Thimble records, Thimble stops and saves nothing.

## Nothing leaves your browser

Thimble has no server, no account, no analytics and no tracking. The text goes to your clipboard,
and a kit or a saved file goes to your Downloads folder. That is all. Four things enforce it:

- **No host permissions.** The manifest has no `host_permissions` and no content scripts. Thimble
  reads a page only when you click its button or press its shortcut, through `activeTab`.
- **The browser blocks connections.** The manifest's Content Security Policy for Thimble's own
  pages has `connect-src 'none'` and `default-src 'none'`, so those pages cannot make a request.
- **No network code.** The source has no `fetch`, `XMLHttpRequest`, `WebSocket`, `EventSource` or
  `sendBeacon`, and no `http://` or `https://` text except the SVG namespace name.
- **A policy check enforces it.** `npm run policy` ([scripts/check-policy.mjs](scripts/check-policy.mjs))
  runs in `npm run check`. It fails on network APIs, code built from strings (`eval`, `new
  Function`, dynamic `import()`), markup built from strings (`innerHTML`), inline scripts, page
  scripts that set addresses or open windows, `chrome.storage.sync` (it would send data to
  Google), reading the clipboard, debugger commands not on a short list, and any manifest change
  away from the pinned permissions and policy. [CONTRIBUTING.md](CONTRIBUTING.md#security-rules)
  lists every rule.

The check is a pattern lint. It catches mistakes, and review catches the rest. The
[privacy policy](docs/privacy.md) says what is kept and for how long. The
[threat model](docs/threat-model.md) covers what a hostile page can try and what stops it.

## Permissions

| Permission | What Thimble uses it for |
|---|---|
| `activeTab` | To read the tab you are on, only after you click the Thimble button or press a Thimble shortcut. Access ends when the tab goes to another page. |
| `scripting` | To run Thimble's reader and picker in that tab when you ask. The other way, scripts on every site, needs access to all sites. |
| `clipboardWrite` | To put the text on your clipboard. Thimble never reads your clipboard. |
| `storage` | To keep your settings and kit choices, and the last copy for **See what was copied** until you close Chrome. |
| `downloads` | To save a kit, or the text when you click **Save as file**, to `Downloads/thimble`. |

### The optional `debugger` permission

Thimble does not have this permission when you install it. It asks for it only when you click
**Allow access** in the **Copy for agent** window. Chrome's prompt says Thimble can "Read and
change all your data on all websites". That is Chrome's name for this access, and it is broad.

Thimble uses it for one thing: a full kit. It needs it to record what the page loaded, with the
responses, the page's errors, the full-page screenshot and how the page is built. Chrome gives
none of that to an ordinary extension. In code, Thimble:

- connects only to the tab you chose, only after you click **Make kit**;
- sends only the 11 commands listed in `CDP_METHODS` in
  [src/shared/constants.js](src/shared/constants.js). Each one reads the page, except
  `Page.reload`, which Thimble sends only when you turn on the reload switch. It never runs code
  in the page, types, clicks or opens addresses;
- disconnects when the kit is done, when you click Cancel, when you close the window, and when
  Chrome restarts Thimble.

While it is connected, Chrome shows a bar at the top of the window: "Thimble started debugging
this browser". That is Chrome telling you, and Thimble cannot hide it. The bar goes away when the
kit is done. **Cancel** on the bar stops the kit, and nothing is saved.

To take the permission back, open Thimble's settings and click **Remove access**. If you never
allow it, **Make a basic kit** still works.

## Install Thimble on Windows

This procedure takes about five minutes. You do it one time.

> **Note:** Chrome identifies an unpacked extension by the path of its folder. Do not move the
> `Thimble` folder after you install it. Do not change its name. If the path changes, Thimble
> starts again with default settings.

**Download the zip file**

1. Click [thimble.zip](https://github.com/swarnavspujari/thimble/releases/latest/download/thimble.zip).
   Chrome puts `thimble.zip` in your **Downloads** folder. This link always gives the newest
   release.

**Extract the zip file into `Documents\Thimble`**

2. Press the Windows key and the E key at the same time. File Explorer opens.
3. Click **Downloads** in the list on the left.
4. Right-click `thimble.zip`. A menu opens.
5. Click **Extract All...** in the menu. A window opens.
6. Click **Browse...** in the window.
7. Click **Documents** in the list on the left.
8. Click **Select Folder**.
9. Click at the end of the text in the box below "Files will be extracted to this folder:".
10. Type `\Thimble`. The text in the box now ends with `Documents\Thimble`.
11. Click **Extract**. A folder window opens. It shows the file `manifest.json` and the folder
    `src`.

**Load the folder into Chrome**

12. Open Chrome.
13. Type `chrome://extensions` in the address bar.
14. Press Enter. The Extensions page opens.
15. Set the **Developer mode** switch to on. The switch is at the top right of the page. Three
    buttons show at the top left.
16. Click **Load unpacked**. A window opens.
17. Click **Documents** in the list on the left.
18. Click the `Thimble` folder one time.
19. Click **Select Folder**. A card with the name "Thimble" shows on the page. A tab with the
    title "Welcome to Thimble" opens.

**Put Thimble in the toolbar**

20. Click the puzzle-piece icon at the top right of Chrome. A list of extensions opens.
21. Click the pin icon on the right of **Thimble**. The Thimble button shows in the toolbar.

Keep the **Developer mode** switch on.

If the welcome tab says a shortcut is not set, click **Set shortcuts** and choose a key. See
[Shortcut not set](docs/guides/troubleshooting.md#shortcut-not-set).

On a Mac or on Linux, use the [install guide](docs/guides/install.md). It also has the steps for
the optional hash check. `thimble.zip` is a byte-for-byte copy of `thimble-<version>.zip` on the
[release page](https://github.com/swarnavspujari/thimble/releases/latest), so it has the same
SHA-256 hash. To update, use the [update guide](docs/guides/update.md).

## Shortcuts

| Action | Keys |
|---|---|
| Copy page | Alt+Shift+C |
| Copy this part | Alt+Shift+X |
| Open the Thimble popup | Not set. Choose one if you want it. |

On a Mac, Alt is the Option key. Change the keys on `chrome://extensions/shortcuts`. If another
extension already uses a key, Chrome leaves Thimble's empty until you choose one.

## Limits

What Thimble cannot do:

- Read text that a page draws as a picture, on a canvas or in an image. Thimble says "Part of this
  page is a picture, so its text was not copied." **Copy for agent** still saves a screenshot.
- Read a frame from another site inside the page, such as an embedded video player or a payment
  form. The copy says how many embedded parts could not be read. Open the frame's address in its
  own tab.
- Get past a login, a paywall or a "check that you are human" page. Thimble copies what the page
  shows you. If the site shows a check, that is what you get.
- Run on browser pages (`chrome://`), the Chrome Web Store or PDF files.
- Run in private (Incognito) windows. This is on purpose.
- Read files on your computer, unless you turn on **Allow access to file URLs** for Thimble on
  `chrome://extensions`.
- Copy pages of any size. The copy stops at 2,000,000 characters and says "This page is very long.
  Thimble copied the first part." Above about 100,000 tokens it warns that the copy is long for
  one message. A very large copy is on the clipboard but not in the preview. A kit is at most
  150 MB, with at most 1 MB of each response and 25 MB of responses in all.
- Find every secret. Hiding works by names and known key shapes. A custom token format, a secret
  in a picture, or personal data that is not a secret (names, addresses, orders) is copied.
- Stop a page from noticing it. A page can tell that Thimble read it, and can show it something
  else.

What has not been tested:

- Edge, Brave, Opera, Arc and other Chromium browsers. They may work.
- Every site. The text engine was checked by hand on shop, encyclopedia, documentation, news and
  flight-search pages, and the automated tests use made-up pages in Chromium on Linux.
- Mac and Linux desktops by a person.
- The Chrome Web Store version. Thimble is not in the store yet.

## Roadmap

Ideas for later versions. None is promised.

- **Copy several tabs** into one paste.
- **Templates:** choose what the copy looks like for a kind of page.
- **Text from pictures:** read the text in images and canvas, still on your computer.

## Documentation

For people who use Thimble:
[install](docs/guides/install.md) ·
[update](docs/guides/update.md) ·
[troubleshoot](docs/guides/troubleshooting.md) ·
[privacy](docs/privacy.md) ·
[changelog](CHANGELOG.md)

For people who work on it: Thimble has no build step and no runtime dependency, so the zip you
install is the source you read. Start with [docs/development.md](docs/development.md) and
[CONTRIBUTING.md](CONTRIBUTING.md). [docs/contracts.md](docs/contracts.md) defines the parts and
their interfaces, [docs/product/output-format.md](docs/product/output-format.md) the text,
[docs/product/screens.md](docs/product/screens.md) every screen, and
[docs/threat-model.md](docs/threat-model.md) the security. Maintainers release with
[docs/guides/releasing.md](docs/guides/releasing.md).

## Contributing

Bug reports, ideas and pull requests are welcome. Open an issue before a large change. Read
[CONTRIBUTING.md](CONTRIBUTING.md) first: a change that adds a permission, a network call or a
dependency needs a strong reason.

## Security

Report a vulnerability privately, as [SECURITY.md](SECURITY.md) describes. Do not open a public
issue for it.

## Sister projects

Thimble is one of three tools from the same sewing box. They share a design system.

- [Spool](https://github.com/swarnavspujari/spool) takes a scrolling screenshot of a long chat or
  page and cuts it into images an AI can read.
- [Shuttle](https://github.com/swarnavspujari/shuttle) records your screen and sends a link with a
  transcript and a step-by-step guide.

## License

MIT. See [LICENSE](LICENSE). [NOTICE.md](NOTICE.md) lists the projects Thimble learned from.
