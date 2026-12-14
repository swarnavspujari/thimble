# Chrome Web Store listing (draft)

Draft text for the Chrome Web Store dashboard, for version 0.1.0. Thimble is not in the store yet.
Keep this file true to `manifest.json` and [docs/privacy.md](../privacy.md); change it in the same
commit as a permission or data change.

## Name

Thimble

## Short description

The store allows 132 characters. This text has 126.

```text
Turn any web page into clean text for your AI. Copy a page or a part, or save a kit for an agent. Nothing leaves your browser.
```

## Category

A productivity category; choose the closest one the dashboard offers. Language: English.

## Long description

```text
Point. Click. Paste.

Thimble copies a web page as clean text for ChatGPT, Claude, Gemini or any other AI: headings, lists, tables, prices and links, without the menus, cookie banners and ads. Paste it, and your AI reads what you see.

COPY PAGE
Click the Thimble button, or press Alt+Shift+C. The clean text of the page is on your clipboard. Thimble says how many words it copied, and about how many tokens that is.

COPY THIS PART
Press Alt+Shift+X, point at the part you want and click. Arrow keys make it wider or smaller. Shift-click adds more parts. Enter copies, Esc stops.

COPY FOR AGENT
Save one zip file an AI agent can work from: the clean text, how the page is built, the page as it looks now, what it loaded, its errors, its images and files, and a screenshot. A short index goes on your clipboard. You choose what goes in.

SEE WHAT WAS COPIED
Check the text before you paste it. Turn links, images and page facts on or off, or save it as a file.

SAFE BY DEFAULT
- Secrets such as API keys and login tokens show as [hidden].
- Text you cannot see on the page is not copied.
- Text that gives orders to AI tools is marked in the copy.

NOTHING LEAVES YOUR BROWSER
Thimble has no account, no server, no analytics and no tracking. It never connects to the internet. It reads a page only when you click its button or press its shortcut, and it has no access to all websites.

Limits: Thimble cannot read text drawn as a picture, frames from another site, or pages behind a login you have not passed. It does not run in private windows.

Open source under the MIT license.
```

## Single purpose

```text
Thimble copies the web page the user is on, or a part of it, as clean text for an AI tool, and on request saves that page as one zip file for an AI agent.
```

## Permission justifications

| Permission | Justification |
|---|---|
| `activeTab` | Thimble reads the current tab only after the user clicks the Thimble button, chooses an action in its popup, or presses a Thimble shortcut. It needs no access to other tabs or sites. |
| `scripting` | Runs Thimble's own packaged scripts in the current tab, on the user's request, to read the page's text and show the part picker. No script runs on a page without a user action, and no remote code is run. |
| `clipboardWrite` | Puts the clean text, or the kit's index, on the clipboard after the user's action. Thimble never reads the clipboard. |
| `storage` | Keeps the user's settings and kit choices in local storage, and the last copy in session storage for the "See what was copied" page. Session storage is cleared when Chrome closes. Nothing is synced. |
| `downloads` | Saves the zip file the user asks for with "Copy for agent", and the text when the user clicks "Save as file", to the Downloads/thimble folder. |
| `debugger` (optional) | Requested only when the user clicks "Allow access" in the "Copy for agent" window, after an explanation. Used only on the tab the user chose and only while the kit is made, to record the requests the page made and their responses, the page's errors, a full-page screenshot and the page outline. Chrome gives none of these to an extension without this permission. Thimble sends only a fixed list of read commands (plus a page reload only when the user turns that on), never runs code in the page, and disconnects when the kit is done or cancelled. Chrome shows its debugging bar the whole time. The user can remove the permission in Thimble's settings, and a basic kit works without it. |

Host permissions: none.

## Remote code

```text
No, I am not using remote code.
```

Thimble runs only the JavaScript in its package. The Content Security Policy of its pages is
`script-src 'self'` with `connect-src 'none'`, and the policy check forbids `eval`, `new Function`,
dynamic `import()` and `importScripts`.

## Data usage

What user data does Thimble collect? None. Thimble handles page text on the user's computer to do
what the user asked, and sends it nowhere.

| Data type | Collected |
|---|---|
| Personally identifiable information | No |
| Health information | No |
| Financial and payment information | No |
| Authentication information | No |
| Personal communications | No |
| Location | No |
| Web history | No |
| User activity | No |
| Website content | No |

Certifications (all three checked):

- I do not sell or transfer user data to third parties, outside of the approved use cases.
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose.
- I do not use or transfer user data to determine creditworthiness or for lending purposes.

"Website content" is read on the user's computer only to make the copy or the kit the user asked
for. It goes to the user's own clipboard or Downloads folder and is never sent to the developer or
anyone else, so it is not collected in the store's sense. If the store reviewer reads it
otherwise, the answer is: Website content, used only for the single purpose, never transferred.

## Privacy policy

Link to `docs/privacy.md` in the repository at the release tag.

## Screenshots

The store needs 1280 × 800 or 640 × 400. `docs/images/picker.png` is 1280 × 800 and can be used
as it is. `docs/images/result.png` is 1280 × 955 and needs cropping. `docs/images/popup.png` is
340 × 400 and needs a 1280 × 800 canvas around it.
