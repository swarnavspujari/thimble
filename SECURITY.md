# Security policy

## Report a vulnerability

Report it privately through GitHub's private vulnerability reporting:
[Report a vulnerability](https://github.com/swarnavspujari/thimble/security/advisories/new). You can
also open the repository's **Security** tab and click **Report a vulnerability**. Only you and the
maintainer see the report. Do not open a public issue and do not post details in a public place.

Include:

1. The Thimble version (shown on `chrome://extensions`).
2. The browser, its version and your operating system.
3. The steps that trigger the problem. A small test page helps.
4. What you saw and what you expected.

Do not attach a screenshot or a kit that shows private data. Describe the data instead, or plant
fake secrets on a test page.

## Supported versions

Only the latest release gets fixes. If you run an older one, update first and check that the
problem is still there.

## Scope

In scope:

- The extension code in `src/` and `manifest.json`.
- The release pipeline in `ci/`, `.github/` and `scripts/`, and the zip that it builds.
- Any way for page data to leave the browser: a network request, a loaded resource, a link or a
  download that carries page data.
- A way for a web page, another extension or another program to read the text that Thimble
  extracts, press Thimble's buttons, send it messages or make it act without a real user gesture.
- Use of the optional `debugger` permission beyond what the [threat model](docs/threat-model.md)
  allows: another tab, a command outside `CDP_METHODS`, or staying connected after the kit is done
  or cancelled.
- A secret that Thimble should hide by its own rules but does not: a value under a secret-looking
  name, a known key shape, a secret part of an address, or a password or secret field in the kit
  screenshot, with hiding on.
- Page text that runs code or loads content in Thimble's own pages, or that escapes the structure
  of the copy or of `INDEX.md`.
- A permission that is broader than the feature needs.
- A statement in the documentation that the code does not meet.

Out of scope:

- Anything that needs code already running on your computer as your user. Such a program can read
  your clipboard, your Downloads folder and your browser profile without Thimble. The
  [threat model](docs/threat-model.md) lists these residual risks.
- A web page that shows different content when Thimble reads it. A page can detect that an
  extension reads it, and Thimble cannot hide that. See the threat model.
- A secret in a format Thimble does not claim to know, or text in a picture. Secret hiding is
  pattern-based, and the threat model says so. A report that adds a common key format is still
  welcome as a normal issue.
- Text aimed at AI tools that is visible on the page. Thimble labels obvious cases; it cannot
  stop an AI from reading visible text.
- Findings in a browser or in an operating system. Report those to their vendors.
- Denial of service that a user can end by closing the tab.

## What to expect

This is a small project with one maintainer.

- You get an acknowledgement within 7 days.
- You get an assessment, or a request for more detail, within 14 days.
- Fixes ship as a new release, and the release notes say what changed. A serious problem gets a
  fix first and a short public note after users had time to update.
- Say in your report if you want credit. Thimble credits the reporter by name in the release notes
  unless you ask it not to.

The permissions, the data Thimble handles and the controls that protect them are described in the
[threat model](docs/threat-model.md) and the [privacy policy](docs/privacy.md).
