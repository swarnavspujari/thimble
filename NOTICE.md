# Notices

Thimble has no runtime dependencies. This file lists code that was adapted from other
projects, with its license, and the projects whose ideas were studied. Take code only from MIT,
BSD or Apache-2.0 sources.

## Adapted code

- The policy check, the package script, the CI and release workflows and the test harness were
  adapted from Spool (MIT, same author).

## References studied

These projects were read for ideas: what to keep from a page, what to drop, and how to describe
what a page loaded. No code was copied from them. A search of `src/` for their distinctive names
(for example Readability's `_grabArticle`, `REGEXPS`, `unlikelyCandidates` and
`DEFAULT_CHAR_THRESHOLD`, Defuddle's name, and chrome-har's `harFromMessages`) finds none of them.

| Project | License | What was studied |
|---|---|---|
| [Mozilla Readability](https://github.com/mozilla/readability) | Apache-2.0 | How to find the main content of a page and drop the rest. |
| [Defuddle](https://github.com/kepano/defuddle) | MIT | How to clean a page into Markdown for reading and for AI tools. |
| [Trafilatura](https://github.com/adbar/trafilatura) | Its license changed over time; see its repository. | Main-text extraction and metadata. Only its documentation and behaviour were studied. |
| [Playwright](https://github.com/microsoft/playwright) aria snapshots | Apache-2.0 | The shape of a role-and-name outline of a page, used for `page-outline.yaml`. Playwright is also a development tool for the end-to-end tests; it is not shipped. |
| [chrome-har](https://github.com/sitespeedio/chrome-har) | MIT | How to turn Chrome's network events into a HAR file, used for `loaded.har.json`. |
| [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/) | Specification | The format of `loaded.har.json`. |
