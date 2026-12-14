# Install Thimble

This guide tells you how to install Thimble in your browser from the zip file. The procedure takes
about five minutes.

You must have Chrome 120 or later. Brave and Edge are Chromium browsers, and the steps are almost
the same, but only Chrome is tested.

> **Note:** The browser identifies an unpacked extension by the path of its folder. Do not move the
> `Thimble` folder after you install it. Do not change its name. If the path changes, Thimble
> starts again with default settings.

The download link is the same for each version: `https://github.com/swarnavspujari/thimble/releases/latest/download/thimble.zip`. It always gives the newest release.
The [release page](https://github.com/swarnavspujari/thimble/releases/latest) has the release notes.

## Windows

Follow "Install Thimble on Windows" in the [README](../../README.md#install-thimble-on-windows).

## Mac and Linux

1. Download [thimble.zip](https://github.com/swarnavspujari/thimble/releases/latest/download/thimble.zip).
2. Extract it into a folder that you will keep, for example `~/Thimble`. The folder must hold
   `manifest.json` and the `src` folder directly. If it shows only one folder, move the files up.
3. Open `chrome://extensions`.
4. Turn on **Developer mode** (top right).
5. Click **Load unpacked** and pick the `Thimble` folder. A tab with the title "Welcome to
   Thimble" opens.
6. Click the puzzle-piece icon and pin Thimble.

## After you install

- The welcome tab shows the keys for **Copy page** and **Copy this part**. If it says a shortcut
  is not set, see [Shortcut not set](troubleshooting.md#shortcut-not-set).
- Thimble does not ask for any extra permission now. **Copy for agent** asks for one the first
  time you use it, and works without it. The [README](../../README.md#the-optional-debugger-permission)
  explains it.
- To copy files on your computer (`file://` addresses), open `chrome://extensions`, click
  **Details** on the Thimble card and turn on **Allow access to file URLs**.

## Check the download (optional)

`thimble.zip` is a byte-for-byte copy of `thimble-<version>.zip` on the release page, so it has the
same SHA-256 hash. The release notes show the hash.

- Mac and Linux: `shasum -a 256 thimble.zip`
- Windows (PowerShell): `Get-FileHash .\thimble.zip -Algorithm SHA256`
- Rebuild it yourself: check out the tagged commit and run `node scripts/package.mjs`. It prints
  the same SHA-256.
