# Troubleshooting

Find what you see in the list, read the cause, and follow the fix. If nothing here helps,
[open an issue](https://github.com/swarnavspujari/thimble/issues/new/choose) and say what you did and what you
saw. Do not attach a screenshot that shows private data.

## Thimble does not start

- **The card shows an error on `chrome://extensions`.** Click **Errors** on the card and read the
  message. A message about a missing file means the zip was extracted one level too deep: the
  folder must hold `manifest.json` and the `src` folder directly.
- **The Thimble button is not in the toolbar.** Click the puzzle-piece icon and pin Thimble.
- **Chrome says the manifest is not valid.** You need Chrome 120 or later. Open
  `chrome://settings/help` to update.

## Shortcut not set

The welcome page or Settings says "Not set" next to **Copy page** or **Copy this part**, or a
notice says "The shortcut for Copy page is not set."

Thimble suggests Alt+Shift+C and Alt+Shift+X, but Chrome decides. When it does not assign a key,
for example because another extension already has it, Chrome leaves Thimble's shortcut empty.
Thimble cannot set a key itself.

1. Click **Set shortcuts** on the welcome page, or **Change shortcuts** in Thimble's settings. Or
   type `chrome://extensions/shortcuts` in the address bar and press Enter.
2. Find **Thimble** on the page.
3. Click the pencil icon next to **Copy page**, and press the keys you want.
4. Do the same for **Copy this part**.

**Open Thimble** has no key at first. Give it one here if you want to open the popup from the
keyboard.

## The debugging bar

While **Copy for agent** makes a full kit, Chrome shows a bar at the top of the window that says
Thimble "started debugging this browser".

- **What it is.** Chrome shows this bar whenever an extension uses the `debugger` permission.
  Thimble uses that permission to record what the page loaded and the page's errors, and to take a
  screenshot of the whole page. Chrome gives none of that to an ordinary extension.
- **It is expected.** The kit window says so too: "Chrome shows a bar at the top of the window
  while this runs. That is expected." Thimble uses it only on the tab you chose, and nothing
  leaves your browser.
- **It goes away when the kit is done.** Thimble disconnects when the kit is saved, when you click
  **Cancel** in the kit window, or when you close the kit window.
- **Cancel stops it.** Click **Cancel** on Chrome's bar at any time. Thimble stops and says "You
  closed Chrome’s bar, so Thimble stopped. Nothing was saved." Click **Try again**, or **Make a
  basic kit**, which does not need the bar.
- **You do not want it at all.** Use **Make a basic kit**. To take the permission back, open
  Thimble's settings and click **Remove access** under **Copy for agent**.

If the bar stays after the kit window is closed, close the tab, or click **Cancel** on the bar.

## Copy for agent says another tool is connected

"Another tool is already connected to this tab. Close DevTools for this tab, then try again."

Only one tool can connect to a tab at a time. Close DevTools (F12) for that tab, or the other
extension that uses the tab, then click **Try again**.

## Copy for agent stopped: the page went to another site

"The page went to another site while Thimble was recording, so Thimble stopped. Nothing was saved."

Thimble records only the site you chose. If the page moves to another site, for example to a login
page, Thimble stops. Open the page you want again, wait until it has loaded, and make the kit
again.

## Thimble cannot read this page

| What you see | Cause | Fix |
|---|---|---|
| "Chrome does not let extensions read this page." | A browser page such as `chrome://`, another extension's page, or `view-source:`. | None. Copy from a normal web page. |
| "Chrome does not let extensions read the Chrome Web Store." | Chrome blocks every extension there. | None. |
| "This is a PDF file. Thimble copies web pages, not PDF files." | Chrome's PDF viewer. | Open the PDF in another app to copy its text. |
| "To copy files on your computer, turn on “Allow access to file URLs” for Thimble." | A `file://` address. | Click **Open Thimble’s details in Chrome** in the popup and turn on **Allow access to file URLs**. |
| "Thimble could not read this page. Reload the page and try again." | Chrome could not run Thimble's reader in the page, for example while the page was loading. | Reload the page, then try again. |
| "Thimble found no text on this page. If it is still loading, wait and try again." | The page has not drawn its text yet. | Wait, then try again. |
| "This page draws its text as a picture, so there is no text to copy. Copy for agent saves a screenshot instead." | The text is on a canvas or in an image. | Use **Copy for agent** for a screenshot. |
| "The page took too long to answer. Try again when it has finished loading." | The page was busy for more than 10 seconds. | Wait, then try again. |

Thimble does not work in private (Incognito) windows. This is on purpose.

## The copy is missing something

- **"Some rows are off screen."** The page draws only the rows near the screen. Click **Gather
  all rows**. Thimble scrolls the list and collects up to 2,000 rows.
- **"1 embedded part could not be read."** A frame from another site sits in the page. Thimble
  cannot read it. Open the frame's address in its own tab.
- **"This page is very long. Thimble copied the first part."** The copy stops at 2,000,000
  characters. Use **Copy this part** for the part you need.
- **Text you cannot see on the page is not copied.** That is on purpose. A collapsed section you
  could open with one click is copied.
- **Text that shows `[hidden]`.** Thimble hid a value that looked like a secret. If it is not a
  secret, open **See what was copied** and turn off **Hide secrets**. The text is copied again.
- **A login page or a "check that you are human" page.** Thimble copies what the page shows you.
  Sign in or pass the check in the tab first.

## "Your browser blocked copying."

Chrome did not let Thimble write the clipboard. Click **Copy** in the popup. If that fails too,
click **See what was copied** and copy from there.

## Settings disappeared

Chrome identifies an unpacked extension by the path of its folder. If you moved or renamed the
folder, Chrome made a new extension with default settings. Load the folder again, and keep it in
one place.

## After an update the old version still runs

Click **Reload** on the Thimble card on `chrome://extensions`. Check the version under **Details**.
