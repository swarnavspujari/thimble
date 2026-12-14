# Privacy

This policy covers Thimble 0.1.0.

## Summary

Thimble reads a page only when you ask it to: you click its button, press its shortcut, or choose
**Copy this part** or **Copy for agent**. The text goes to your clipboard. A kit or a saved file
goes to your Downloads folder. Nothing else leaves Thimble. Thimble makes no network request, has
no account, no analytics and no tracking, and the author receives no data.

## What Thimble handles

| Data | Why | Where it goes | How long |
|---|---|---|---|
| The text of the page or part you copy | To make the clean text you asked for | Your clipboard | Until something else is copied. Your system's clipboard history can keep it longer. |
| The last copy (text and its structure) | So **See what was copied** can show it and copy it again | `chrome.storage.session`, in memory | Until the next copy, or until you close Chrome. A copy larger than about 8 MB is not kept. |
| Your settings and your kit choices | To remember them | `chrome.storage.local` in your browser | Until you remove Thimble. They hold no page data. |
| A kit (**Copy for agent**) | You asked for it | A zip file in `Downloads/thimble`, and a short index on your clipboard | Until you delete the file. Thimble does not delete it. |
| A saved text file (**Save as file**) | You asked for it | `Downloads/thimble` | Until you delete it. |
| Short-lived ids (which tab is busy, which picker or kit window belongs to which tab, which tabs a kit window has connected to) | To make sure a result goes to the right tab and the debugger is always disconnected | `chrome.storage.session` | Minutes, and never past closing Chrome. |

Thimble never reads your clipboard. It does not use Chrome sync, so nothing is sent to your
Google account.

## Secrets

**Hide secrets** is on by default for every copy. Values that look like API keys, login tokens,
passwords or session ids show as `[hidden]`. That includes secret parts of a page's address, such
as `?access_token=` or `#code=`, in the page facts and in links.

In a kit, **Hide passwords, keys and cookies** is on each time you open the window, even if you
turned it off last time. It hides secrets in the requests and responses, the page, the page's
errors, the addresses and the index, and it blacks out password and secret fields in the
screenshot. If the blackout fails, the screenshot is left out. Thimble never collects cookie or
storage values, only their names, and never reads the value of a password field, a card field,
a one-time code field or a hidden field.

Hiding works by names and known key shapes. It can miss a custom format or a secret in a picture,
and it does not hide personal data that is not a secret, such as your name or address. Check the
text on **See what was copied** before you paste it somewhere you do not trust. With hiding off, a
kit holds your login details: do not share it.

## Network

Thimble makes no network request at all.

- It has no host permissions.
- The Content Security Policy of its own pages sets `connect-src 'none'`, so Chrome blocks any
  request from them.
- The source has no network code. The policy check (`npm run policy`) fails on any network API,
  any `http://` or `https://` text, and any page-script code that sets an address, opens a
  window or submits a form.

One exception you choose: if you turn on **Reload the page and record from the start** in the
kit window, the page reloads from its own site, as it would if you pressed F5.

## Permissions

Thimble asks for these when you install it:

| Permission | What Thimble uses it for |
|---|---|
| `activeTab` | Read the page you are on, only after you click the Thimble button or press its shortcut. |
| `scripting` | Run Thimble's reader and picker inside that page when you ask for it. |
| `clipboardWrite` | Put the clean text on your clipboard. Thimble never reads your clipboard. |
| `storage` | Keep your settings and kit choices, and keep the last copy for the preview until you close Chrome. |
| `downloads` | Save the "Copy for agent" kit in `Downloads/thimble`, and the preview when you click **Save as file**. |

Thimble can also ask for one more permission, only when you want it:

| Permission | What Thimble uses it for |
|---|---|
| `debugger` (optional) | Lets "Copy for agent" record what the page loaded and the page's errors, which Chrome does not give to a normal extension. Thimble asks only when you click **Allow access** in the kit window, after it explains why. Chrome's own warning for this permission says it can "Read and change all your data on all websites". Thimble uses it only on the one tab you chose, only while it makes the kit, and Chrome shows its "started debugging this browser" bar while it does. You can take it back at any time with **Remove access** in Thimble's settings. If you never allow it, Thimble still makes a basic kit. |

Thimble has no access to all websites. It has no `host_permissions` and no script that runs on
its own in your pages. It does not work in private windows.

## What a page can see

A web page can tell that Thimble read it, for example from the picker's outline or the message
Thimble shows on the page. Thimble writes the clipboard itself, so the page gets no copy event.
Every program on your computer, and any site you allowed to read your clipboard, can read what is
on it, as with anything you copy.

## Contact

Report a privacy problem as a [vulnerability](../SECURITY.md).
