# Update Thimble

An extension that you load from a folder does not update itself. You replace the files in the same
folder, then you click **Reload** on the Thimble card in Chrome.

> **Note:** Read the [release notes](https://github.com/swarnavspujari/thimble/releases/latest) before you
> update. Chrome does not ask you to approve a new permission of an unpacked extension.

> **Note:** You must keep the same folder. Replace only the files in it. A new folder is a new
> extension with default settings.

> **Note:** Finish or cancel a **Copy for agent** kit before you click **Reload**. Reload stops
> Thimble, so a kit that is being made is not saved. An update keeps your settings. The last copy for **See what was copied** is cleared.

## Windows, by hand

1. Download [thimble.zip](https://github.com/swarnavspujari/thimble/releases/latest/download/thimble.zip). Delete an older `thimble.zip` in **Downloads** first, so the
   new file keeps its name.
2. Open your `Documents\Thimble` folder. Select all files and folders in it (Ctrl+A) and delete
   them.
3. Right-click `thimble.zip` in **Downloads**, click **Extract All...**, and extract into
   `Documents\Thimble`.
4. Open `chrome://extensions` and click **Reload** on the Thimble card.
5. Click **Details** on the card. The page shows the new version number.

## Windows, one PowerShell block

The block downloads the newest `thimble.zip`, checks that it is Thimble, and replaces the files in
`Documents\Thimble`. It does not change your folder if the download fails.

1. Press the Windows key, type `PowerShell` and press Enter.
2. Copy the block below, click in the PowerShell window and press Ctrl+V. If a box warns you about
   multiple lines, click **Paste anyway**.
3. Press Enter. A green line says "Done. Now click Reload on the Thimble card."
4. Open `chrome://extensions` and click **Reload** on the Thimble card.

```powershell
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  $dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'Thimble'
  $work = Join-Path $env:TEMP 'thimble-update'
  $isThimble = { param($file) (Test-Path $file) -and ((Get-Content $file -Raw | ConvertFrom-Json).name -eq 'Thimble') }
  $changed = $false
  try {
    if (-not (& $isThimble "$dir\manifest.json")) { throw "There is no Thimble at $dir" }
    if (Test-Path $work) { Remove-Item $work -Recurse -Force }
    New-Item $work -ItemType Directory | Out-Null
    Invoke-WebRequest 'https://github.com/swarnavspujari/thimble/releases/latest/download/thimble.zip' -OutFile "$work\thimble.zip" -UseBasicParsing
    if ([Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes("$work\thimble.zip")[0..1]) -ne 'PK') { throw 'The download is not a zip file' }
    try { Expand-Archive "$work\thimble.zip" "$work\new" | Out-Null } catch { throw 'The zip is damaged' }
    if (-not (& $isThimble "$work\new\manifest.json")) { throw 'The download is not Thimble' }
    $changed = $true
    Get-ChildItem $dir -Force | Remove-Item -Recurse -Force
    Copy-Item "$work\new\*" $dir -Recurse
    Remove-Item $work -Recurse -Force
    Write-Host 'Done. Now click Reload on the Thimble card.' -ForegroundColor Green
  } catch {
    Write-Host "Stopped: $($_.Exception.Message)" -ForegroundColor Red
    if ($changed) { Write-Host 'Thimble was only partly updated. Run the block again.' -ForegroundColor Red }
    else { Write-Host 'Your Thimble folder was not changed.' -ForegroundColor Red }
  }
}
```

The block expects the `manifest.json` name to be exactly "Thimble". The test builds of the
development repository have another name, so never run the block on one.

## Mac and Linux

1. Download [thimble.zip](https://github.com/swarnavspujari/thimble/releases/latest/download/thimble.zip).
2. Delete the files in your `Thimble` folder and extract the zip into the same folder.
3. Open `chrome://extensions` and click **Reload** on the Thimble card.
