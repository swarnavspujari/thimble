// @ts-check
/**
 * Policy checks for the extension. Pure functions: they take file text and return findings, so
 * they run in unit tests without a file system. scripts/check-policy.mjs reads the files.
 * The rules are listed in CONTRIBUTING.md ("Security rules").
 *
 * Limits: this is a regex lint that catches mistakes and plain misuse, not a sandbox. Computed
 * names, aliases and string tricks get past it, so code review stays the control for hostile code.
 */

import { extname } from 'node:path';
import { CDP_METHODS } from '../../src/shared/constants.js';

/**
 * @typedef {object} Finding
 * @property {string} file Path relative to the repository root, with forward slashes.
 * @property {number} line 1-based line number.
 * @property {string} message
 * @property {'warning'} [severity] A warning is printed and does not fail the check (absent: error).
 */

/**
 * @typedef {object} Baseline Reviewed manifest values (scripts/permissions-baseline.json).
 * @property {string[]} permissions Sorted.
 * @property {string[]} [optionalPermissions] Sorted. The only `optional_permissions` allowed
 *   (absent: none).
 * @property {string} csp The exact `content_security_policy.extension_pages` string.
 */

/** @typedef {Record<string, any>} JsonObject Parsed JSON. The checks verify its shape. */

export const MANIFEST_FILE = 'manifest.json';

/** File types under src/ that the policy scans. The package may ship no other type from src/. */
export const SCANNED_EXTENSIONS = Object.freeze(['.js', '.mjs', '.html', '.css', '.svg']);

/** The only value of `incognito` that keeps captures out of private windows. */
const REQUIRED_INCOGNITO = 'not_allowed';

/**
 * Top-level manifest keys that must not exist. Each one adds a way in or a surface that no review
 * has covered: host access, pages that web pages can reach, other code entry points, a fixed
 * extension ID (`key`), or UI that replaces browser pages. (`optional_permissions` is not here:
 * it may exist, and only with the baseline value `["debugger"]`. See checkManifest.)
 */
const FORBIDDEN_MANIFEST_KEYS = Object.freeze([
  'host_permissions',
  'optional_host_permissions',
  'content_scripts',
  'web_accessible_resources',
  'externally_connectable',
  'sandbox',
  'oauth2',
  'update_url',
  'key',
  'chrome_url_overrides',
  'devtools_page',
  'side_panel',
  'sidebar_action', // The name of the side panel in Firefox and Opera.
  'declarative_net_request',
]);

const CREATE_DOM_HINT = 'build DOM with createElement and textContent';
const NO_NETWORK_HINT = 'the extension makes no network requests';

/**
 * Checked against JS with comments removed. Every pattern needs the `g` flag.
 * @type {ReadonlyArray<{ pattern: RegExp, message: string }>}
 */
const JS_RULES = [
  { pattern: /\beval\s*\(/g, message: 'eval() is forbidden' },
  {
    pattern: /\bnew\s+Function\b|\bFunction\s*\(/g,
    message: 'the Function constructor is forbidden',
  },
  {
    pattern: /\b(?:setTimeout|setInterval)\s*\(\s*['"`]/g,
    message: 'a string argument to setTimeout or setInterval is forbidden',
  },
  {
    pattern: /\b(?:innerHTML|outerHTML)\b/g,
    message: `innerHTML and outerHTML are forbidden: ${CREATE_DOM_HINT}`,
  },
  {
    pattern: /\binsertAdjacentHTML\b/g,
    message: `insertAdjacentHTML is forbidden: ${CREATE_DOM_HINT}`,
  },
  { pattern: /\bdocument\s*\.\s*write(?:ln)?\b/g, message: 'document.write is forbidden' },
  { pattern: /\bfetch\s*\(/g, message: `fetch() is forbidden: ${NO_NETWORK_HINT}` },
  {
    pattern: /\b(?:XMLHttpRequest|WebSocket|EventSource|sendBeacon)\b/g,
    message: `network API is forbidden: ${NO_NETWORK_HINT}`,
  },
  { pattern: /\bimportScripts\b/g, message: 'importScripts is forbidden: no dynamic code loading' },
  {
    // The end-to-end build adds these in its own copy (e2e/build-extension.mjs). Production code
    // must not have a hook that returns capture data or starts a capture.
    pattern: /\b(?:thimbleDebug|__thimbleTest)\b/g,
    message: 'test hooks are forbidden in src/: only e2e/build-extension.mjs adds them to its copy',
  },
  {
    // `obj.import(x)` is a method call, not the keyword, so a `.` before the word is skipped.
    pattern: /(?<![.\w$])import\s*\(/g,
    message: 'dynamic import() is forbidden: no dynamic code loading, use static imports',
  },
  {
    // Without `externally_connectable` web pages cannot send messages to the extension, but every
    // other extension can. Only a listener lets a message in, so no code may register one.
    pattern: /\b(?:onMessageExternal|onConnectExternal)\b/g,
    message:
      'runtime.onMessageExternal and runtime.onConnectExternal are forbidden: no other ' +
      'extension may send Thimble messages',
  },
  {
    // `setAccessLevel` would open storage.session to content scripts, and page scripts must never
    // read it (contracts section 6).
    pattern: /\bsetAccessLevel\b/g,
    message: 'setAccessLevel is forbidden: chrome.storage.session stays in trusted contexts',
  },
  {
    // Chrome sync would send the data to Google.
    pattern: /\bstorage\s*(?:\?\.|\.)\s*sync\b|\bstorage\s*\[\s*['"`]sync['"`]\s*\]/g,
    message: 'chrome.storage.sync is forbidden: Chrome sync would send the data to Google',
  },
  {
    // `world: 'MAIN'` (also as a quoted key, and with " or `) runs a script in the page's own
    // JavaScript world, where the page can read and change it. Page scripts stay in the isolated
    // world, which is the default.
    pattern: /\bworld\b['"`]?\s*:\s*['"`]MAIN['"`]/g,
    message:
      "world: 'MAIN' is forbidden: page scripts run in the isolated world, never in the " +
      "page's own",
  },
];

/**
 * Only the service worker (`src/sw/`) may listen for runtime messages and connections. Every
 * other folder of `src/` may not: a second listener would receive messages that the router
 * checks and answers only in the worker. Extension pages learn about new copies through
 * `chrome.storage.onChanged`, and the worker calls into page scripts with `executeScript`.
 * @param {string} path Relative to the repository root, with forward slashes.
 * @returns {boolean}
 */
function mayNotListen(path) {
  return path.startsWith('src/') && !path.startsWith('src/sw/');
}

/**
 * `runtime.onMessage` (also `?.`, spaces and line breaks), and a bare `onMessage` name, for
 * example `const { onMessage } = chrome.runtime` or `runtime['onMessage']`. `port.onMessage` is
 * not a runtime message listener, so it stays allowed. Needs the `g` flag. The external events
 * (`onMessageExternal`, `onConnectExternal`) are forbidden in all of `src/` by a JS rule.
 */
const MESSAGE_LISTENER_PATTERN = /\bruntime\s*(?:\?\.|\.)\s*onMessage\b|(?<![.\w$])onMessage\b/g;
const MESSAGE_LISTENER_MESSAGE =
  'runtime.onMessage is allowed only in src/sw/: the service worker is the only listener';

/** `runtime.onConnect` and a bare `onConnect` name. `port.onDisconnect` is not a listener. */
const CONNECT_LISTENER_PATTERN = /\bruntime\s*(?:\?\.|\.)\s*onConnect\b|(?<![.\w$])onConnect\b/g;
const CONNECT_LISTENER_MESSAGE =
  'runtime.onConnect is allowed only in src/sw/: the service worker is the only listener';

/**
 * APIs that only some places may use. A file or folder in `allowed` may use the API. A path that
 * ends in `/` is a folder, any other path is one file. An empty list means that no file may.
 * Every pattern needs the `g` flag. The files are scanned with comments removed.
 *
 * The rules keep the debugger, the permission prompt and the downloads in the few files that
 * need them, keep page storage names out of everything but the kit probe, and keep synthetic
 * paste and drop events out of every file. A file in `keyNamesIn` may hold the words as complete
 * quoted string literals only (`'localStorage'` as a JSON key name), never as code.
 * @type {ReadonlyArray<{ pattern: RegExp, allowed: readonly string[], message: string, keyNamesIn?: readonly string[] }>}
 */
const RESTRICTED_APIS = [
  {
    pattern: /\b(?:chrome|browser)\s*(?:\?\.|\.)\s*debugger\b/g,
    allowed: ['src/kit/cdp.js', 'src/sw/kit-guard.js'],
    message:
      'chrome.debugger is allowed only in src/kit/cdp.js and src/sw/kit-guard.js (the one ' +
      'place that sends debugger commands, and the worker that detaches it)',
  },
  {
    pattern: /\bpermissions\s*(?:\?\.|\.)\s*request\b/g,
    allowed: ['src/kit/'],
    message:
      'permissions.request is allowed only in src/kit/ (the Allow access click on the kit page)',
  },
  {
    pattern: /\bpermissions\s*(?:\?\.|\.)\s*remove\b/g,
    allowed: ['src/options/'],
    message: 'permissions.remove is allowed only in src/options/ (Remove access in settings)',
  },
  {
    pattern: /\b(?:chrome|browser)\s*(?:\?\.|\.)\s*downloads\b/g,
    allowed: ['src/result/', 'src/kit/'],
    message: 'downloads are allowed only in src/result/ and src/kit/ (they follow a user click)',
  },
  {
    pattern: /\b(?:indexedDB|webkitIndexedDB|IDBFactory)\b/g,
    allowed: ['src/page/kit-probe.js'],
    keyNamesIn: ['src/lib/kit/storage-keys.js'],
    message:
      'IndexedDB is allowed only in src/page/kit-probe.js (database names and versions, never ' +
      'data)',
  },
  {
    pattern: /\b(?:localStorage|sessionStorage)\b/g,
    allowed: ['src/page/kit-probe.js'],
    keyNamesIn: ['src/lib/kit/storage-keys.js'],
    message:
      'localStorage and sessionStorage are allowed only in src/page/kit-probe.js (key names ' +
      'and sizes, never values)',
  },
  {
    pattern: /\b(?:openDatabase|CacheStorage)\b|\bcaches\s*\./g,
    allowed: [],
    message: 'web SQL and Cache Storage are forbidden: page data is never stored',
  },
  {
    pattern: /\bgetDirectory\s*\(/g,
    allowed: [],
    message: 'the origin private file system is forbidden: page data is never stored',
  },
  {
    pattern: /\brequestPermission\b/g,
    allowed: [],
    message: 'requestPermission is forbidden (for the debugger use permissions.request in src/kit/)',
  },
  {
    pattern: /\bclipboard\s*(?:\?\.|\.)\s*read(?:Text)?\b/g,
    allowed: [],
    message: 'reading the clipboard is forbidden: Thimble only writes it',
  },
  {
    // The user pastes with their own key, and Thimble only writes the clipboard. A made-up paste
    // or drop event would be a way to insert text into a page.
    pattern: /\bnew\s+(?:ClipboardEvent|DragEvent|DataTransfer)\b/g,
    allowed: [],
    message:
      'synthetic paste and drop events are forbidden: the user pastes, Thimble only writes the ' +
      'clipboard',
  },
];

/** `return /x/` and similar: a `/` after one of these words starts a regex literal. */
const REGEX_KEYWORDS = new Set([
  'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'void', 'yield', 'await', 'delete',
  'instanceof', 'throw', 'new',
]);
/** A `/` after one of these characters starts a regex literal. Otherwise it divides. */
const REGEX_PREFIX_CHARS = '(,=:[!&|?{};+-*%<>~^';
/**
 * `if (a) /x/.test(s)`: the `)` that closes the head of one of these statements ends a condition,
 * not a value, so a `/` after it starts a regex literal. A `)` that closes a call or a group
 * (`f(a) / 2`, `(a + b) / 2`) is the end of a value, and the `/` after it divides.
 */
const CONTROL_KEYWORDS = new Set(['if', 'while', 'for', 'with']);

/** @param {string} text @returns {string} The text with every character but line breaks blanked. */
function blank(text) {
  return text.replace(/[^\n\r]/g, ' ');
}

/** @param {string} char @returns {boolean} */
function isIdentifierChar(char) {
  return /[\w$]/.test(char);
}

/** @param {string} text @param {number} index @returns {number} 1-based line of `index`. */
function lineAt(text, index) {
  return text.slice(0, index).split('\n').length;
}

/**
 * @param {string} file
 * @param {string} text
 * @param {RegExp} pattern Needs the `g` flag.
 * @param {string} message
 * @returns {Finding[]}
 */
function findMatches(file, text, pattern, message) {
  return [...text.matchAll(pattern)].map((match) => ({
    file,
    line: lineAt(text, match.index),
    message,
  }));
}

/** @param {string} source @param {number} from @returns {number} Index of the next line break. */
function lineEndIndex(source, from) {
  const lineBreak = /[\n\r]/g;
  lineBreak.lastIndex = from;
  const match = lineBreak.exec(source);
  return match ? match.index : source.length;
}

/**
 * @param {string} source
 * @param {number} start Index of the opening quote.
 * @returns {number} Index after the closing quote. An unterminated string ends at the line end.
 */
function quotedEnd(source, start) {
  const quote = source[start];
  let i = start + 1;
  while (i < source.length) {
    const char = source[i];
    if (char === '\\') i += 2;
    else if (char === quote) return i + 1;
    else if (char === '\n' || char === '\r') return i;
    else i++;
  }
  return source.length;
}

/**
 * @param {string} source
 * @param {number} start Index of the opening `/`.
 * @returns {number} Index after the closing `/` and flags, or -1 when the line has no closing `/`
 *   (then the `/` was a division after all).
 */
function regexEnd(source, start) {
  let inClass = false;
  let i = start + 1;
  while (i < source.length) {
    const char = source[i];
    if (char === '\n' || char === '\r') return -1;
    if (char === '\\') i += 2;
    else if (char === '/' && !inClass) {
      i++;
      while (i < source.length && /[a-z]/i.test(source[i] ?? '')) i++;
      return i;
    } else {
      if (char === '[') inClass = true;
      else if (char === ']') inClass = false;
      i++;
    }
  }
  return -1;
}

/**
 * @param {string} source
 * @param {number} start First character after the opening backtick or after the `}` that
 *   closes a `${...}`.
 * @returns {{ end: number, opensExpr: boolean }} `end` is after the closing backtick or after
 *   the next `${`.
 */
function templateTextEnd(source, start) {
  let i = start;
  while (i < source.length) {
    const char = source[i];
    if (char === '\\') i += 2;
    else if (char === '`') return { end: i + 1, opensExpr: false };
    else if (char === '$' && source[i + 1] === '{') return { end: i + 2, opensExpr: true };
    else i++;
  }
  return { end: source.length, opensExpr: false };
}

/**
 * The word that ends `code` (white space at the end is skipped), or '' when it ends in another
 * character. A word after a dot (`x.if`) is a property name, not a keyword: it gives ''.
 * @param {string} code
 * @returns {string}
 */
function lastWord(code) {
  let end = code.length;
  while (end > 0 && /\s/.test(code[end - 1] ?? '')) end--;
  let start = end;
  while (start > 0 && isIdentifierChar(code[start - 1] ?? '')) start--;
  if (start === end) return '';
  let before = start;
  while (before > 0 && /\s/.test(code[before - 1] ?? '')) before--;
  return code[before - 1] === '.' ? '' : code.slice(start, end);
}

/**
 * Guesses whether a `/` that follows `code` starts a regex literal (true) or divides (false).
 * @param {string} code Output so far.
 * @param {number} controlCloseAt Index in `code` just after the last `)` that closed the head of
 *   an `if`, `while`, `for` or `with` (-1 when there is none).
 * @returns {boolean}
 */
function startsRegex(code, controlCloseAt) {
  let end = code.length;
  while (end > 0 && /\s/.test(code[end - 1] ?? '')) end--;
  const previous = code[end - 1];
  if (previous === undefined || REGEX_PREFIX_CHARS.includes(previous)) return true;
  if (previous === ')') return end === controlCloseAt;
  if (!isIdentifierChar(previous)) return false;
  return REGEX_KEYWORDS.has(lastWord(code));
}

/**
 * Replaces JS comments with spaces. Line breaks stay, so line numbers do not change. Strings,
 * template literals (also nested `${}`) and regex literals keep their text, and `//` or `/*`
 * inside them do not start a comment. Regex literals are found by a heuristic, and an unusual
 * one can be read as code. A `/` after the `)` of `if`, `while`, `for` and `with` starts a regex
 * (the lexer pairs each `)` with its `(`). A string that has no closing quote ends at the line end.
 * @param {string} source
 * @returns {string}
 */
export function stripComments(source) {
  let out = '';
  let i = 0;
  /** @type {number[]} One entry per open `${`: the count of its unclosed `{`. */
  const exprBraces = [];
  /** @type {boolean[]} One entry per open `(`: it follows `if`, `while`, `for` or `with`. */
  const parens = [];
  /** Index in `out` just after the last `)` that closed such a head. */
  let controlCloseAt = -1;

  /** @param {number} end Copies source[i, end) unchanged. */
  const copyTo = (end) => {
    out += source.slice(i, end);
    i = end;
  };
  /** Copies one template part. source[i] is the opening backtick or the `}` that ends a `${`. */
  const copyTemplatePart = () => {
    const { end, opensExpr } = templateTextEnd(source, i + 1);
    copyTo(end);
    if (opensExpr) exprBraces.push(0);
  };

  while (i < source.length) {
    const char = source[i];
    const next = source[i + 1];
    const open = exprBraces.length - 1;
    if (char === '/' && next === '/') {
      const end = lineEndIndex(source, i);
      out += blank(source.slice(i, end));
      i = end;
    } else if (char === '/' && next === '*') {
      const close = source.indexOf('*/', i + 2);
      const end = close === -1 ? source.length : close + 2;
      out += blank(source.slice(i, end));
      i = end;
    } else if (char === '"' || char === "'") {
      copyTo(quotedEnd(source, i));
    } else if (char === '`') {
      copyTemplatePart();
    } else if (char === '/' && startsRegex(out, controlCloseAt)) {
      const end = regexEnd(source, i);
      copyTo(end === -1 ? i + 1 : end);
    } else if (char === '(') {
      parens.push(CONTROL_KEYWORDS.has(lastWord(out)));
      copyTo(i + 1);
    } else if (char === ')') {
      const control = parens.pop() === true;
      copyTo(i + 1);
      if (control) controlCloseAt = out.length;
    } else if (char === '{' && open >= 0) {
      exprBraces[open]++;
      copyTo(i + 1);
    } else if (char === '}' && open >= 0 && exprBraces[open] === 0) {
      exprBraces.pop();
      copyTemplatePart();
    } else if (char === '}' && open >= 0) {
      exprBraces[open]--;
      copyTo(i + 1);
    } else {
      copyTo(i + 1);
    }
  }
  return out;
}

/**
 * @param {string} file
 * @param {string} source
 * @returns {Finding[]} A finding when the first line is not `// @ts-check`.
 */
export function checkTsCheckHeader(file, source) {
  const firstLine = source.replace(/^﻿/, '').split(/\r?\n/, 1)[0];
  return firstLine === '// @ts-check'
    ? []
    : [{ file, line: 1, message: 'the first line must be "// @ts-check"' }];
}

/** String literals that look like a debugger command: `Domain.method`. */
const CDP_LITERAL = /(["'`])([A-Z][A-Za-z]+\.[a-z][A-Za-z]+)\1/g;
/** `downloads.download(` (also `?.`, spaces and line breaks). */
const DOWNLOAD_CALL = /\bdownloads\s*(?:\?\.|\.)\s*download\s*\(/g;
/** Object spread and `Object.assign`: in src/lib/meta.js they are flagged for review. */
const META_REVIEW_PATTERN = /\bObject\s*\.\s*assign\s*\(|\{[^{}]*\.\.\.\s*[\w$(]/g;
const META_REVIEW_MESSAGE =
  'review: Object.assign and object spread must not copy parsed page data (JSON-LD, ' +
  'microdata); read the fields one by one (threat model TH7)';

/**
 * @param {string} code Source with comments removed.
 * @param {number} open Index of the `(` that opens a call.
 * @returns {string} The text of the arguments, up to the matching `)`.
 */
function callArguments(code, open) {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === '(') depth++;
    else if (code[i] === ')' && --depth === 0) return code.slice(open + 1, i);
  }
  return code.slice(open + 1);
}

const URL_ATTRIBUTES = 'src|href|action|formaction|poster|srcset|data|ping|background|srcdoc';

/**
 * Extra rules for page scripts (`src/page/`): they run under the page's own CSP and origin, so a
 * `src`, `href` or form `action` that holds page text would send it to a server (an image
 * request, a navigation, a form post). Network APIs (fetch, XMLHttpRequest, WebSocket,
 * EventSource, sendBeacon) and `import()` are already forbidden in all of src/ by JS_RULES.
 * Every pattern needs the `g` flag.
 * @type {ReadonlyArray<{ pattern: RegExp, message: string }>}
 */
const PAGE_RULES = [
  {
    // `el.src = x`, `el.href += x`, `el['src'] = x`. A comparison (`==`) and an arrow (`=>`) stay.
    pattern: new RegExp(
      `\\.\\s*(?:src|href|action|formAction|data|poster|srcset|srcdoc|ping)\\s*\\+?=(?![=>])` +
        `|\\[\\s*(['"\`])(?:${URL_ATTRIBUTES})\\1\\s*\\]\\s*\\+?=(?![=>])`,
      'gi',
    ),
    message: 'page scripts cannot set src, href, action, data, poster or srcset: ' + NO_NETWORK_HINT,
  },
  {
    // `setAttribute('src', x)` and `setAttributeNS(ns, 'xlink:href', x)`, any letter case.
    pattern: new RegExp(
      `\\bsetAttribute\\s*\\(\\s*(['"\`])\\s*(?:${URL_ATTRIBUTES})\\s*\\1` +
        `|\\bsetAttributeNS\\s*\\([^,)]*,\\s*(['"\`])\\s*(?:[\\w-]+:)?(?:${URL_ATTRIBUTES})\\s*\\2`,
      'gi',
    ),
    message:
      'page scripts cannot set the src, href, action, formaction, poster, srcset, data, ping or ' +
      `background attribute: ${NO_NETWORK_HINT}`,
  },
  {
    // `location = x`, `location.href = x`, `window.location.assign(x)`, `location.replace(x)`.
    pattern:
      /\blocation\s*=(?!=)|\blocation\s*\.\s*(?:href|protocol|host|hostname|port|pathname|search|hash)\s*=(?!=)|\blocation\s*\.\s*(?:assign|replace)\s*\(/g,
    message: `page scripts cannot navigate (location): ${NO_NETWORK_HINT}`,
  },
  {
    // `window.open(`, `globalThis.open(` and a bare `open(` (not `x.open(`, `reopen(`).
    pattern: /\b(?:window|self|globalThis|top|parent)\s*\.\s*open\s*\(|(?<![.\w$])open\s*\(/g,
    message: `page scripts cannot open windows (window.open): ${NO_NETWORK_HINT}`,
  },
  {
    pattern: /\.\s*(?:submit|requestSubmit)\s*\(/g,
    message: `page scripts cannot submit forms: ${NO_NETWORK_HINT}`,
  },
  {
    // A quoted member name that dodges the plain-name rules: `window['fetch'](x)`.
    pattern:
      /\[\s*(['"`])(?:fetch|open|sendBeacon|XMLHttpRequest|WebSocket|EventSource|submit|requestSubmit|assign|replace|location)\1\s*\]/g,
    message: `page scripts cannot reach network or navigation APIs by quoted name: ${NO_NETWORK_HINT}`,
  },
];

/**
 * Rules for all of src/. Computed access on the `chrome` object (or an alias of it) hides
 * `chrome.debugger` and `chrome.downloads` from RESTRICTED_APIS. Text that builds a URL scheme
 * from pieces hides a URL from checkRemoteUrls. Every pattern needs the `g` flag. The words
 * `http` and `https` followed by `://` are left to checkRemoteUrls.
 * @type {ReadonlyArray<{ pattern: RegExp, message: string }>}
 */
const SRC_RULES = [
  {
    pattern: /\b(?:chrome|browser)\s*(?:\?\.)?\s*\[|\[\s*(['"`])(?:chrome|browser)\1\s*\]/g,
    message: 'computed access on chrome is forbidden: write chrome.name so the rules can see it',
  },
  {
    // `const c = chrome;`, `x = chrome,`, `const { runtime } = chrome;`, `= globalThis.chrome`.
    pattern: /=(?![=>])\s*(?:(?:globalThis|window|self)\s*\.\s*)?(?:chrome|browser)\b(?!\s*(?:\?\.|\.|\[|\())/g,
    message: 'do not store the chrome object in a variable: write chrome.name so the rules can see it',
  },
  {
    // `'//' + host`, `` `//${x}` ``, `"//evil"`: a string that starts with // is a
    // protocol-relative URL. A regex literal with // inside is written `\/\/` and does not match.
    pattern: /(['"`])\/\/|(['"`])\/\2\s*\+\s*(['"`])\//g,
    message: 'strings that start with // are forbidden (protocol-relative URL): ' + NO_NETWORK_HINT,
  },
  {
    // `'ht' + 'tps'`, `'wss' + ':'`, `'tps://x'`, `'ws://x'`: a URL scheme built in parts. The
    // SVG namespace literal is blanked before this runs, and http(s):// is checkRemoteUrls' job.
    pattern: /(?<=\w)(?<!\b(?:https?|chrome|chrome-extension)):\/\/|\+\s*(['"`]):\/\/\1|(['"`])(?:ht|htt|http|https|ws|wss)(?::\/{0,2})?\2\s*\+|\+\s*(['"`])(?:ttps?|tps?):?\/{0,2}\3/g,
    message: 'strings that build a URL scheme (http, https, ws, wss) are forbidden: ' + NO_NETWORK_HINT,
  },
];

/** The SVG namespace as a whole quoted literal: the one allowed `://` text in code. */
const SVG_NAMESPACE_IN_CODE = /(["'`])http:\/\/www\.w3\.org\/2000\/svg\1/g;

/** The start of a debugger command call: `cdp.send(`, `chrome.debugger.sendCommand(`. */
const CDP_CALL = /\bcdp\s*(?:\?\.|\.)\s*send\s*\(|\bsendCommand\s*\(/g;
/** A first argument that is one plain string literal (a backtick one has no `${`). */
const LITERAL_FIRST_ARGUMENT = /^\s*(?:'[^'\\\n]*'|"[^"\\\n]*"|`[^`$\\]*`)\s*(?:,|\)|$)/;

/** A storage word as a whole quoted string literal (a key name in storage-keys.json). */
const STORAGE_KEY_NAME_LITERAL = /(["'`])(?:localStorage|sessionStorage|indexedDB)\1/g;

/**
 * A debugger command name must be one plain string literal, so the CDP_METHODS check above sees
 * it. src/kit/cdp.js is the one gate: its own `sendCommand(target, method, ...)` passes a
 * variable that it checks against CDP_METHODS first.
 * @param {string} file
 * @param {string} code Source with comments removed.
 * @param {string} path
 * @returns {Finding[]}
 */
function checkCdpCalls(file, code, path) {
  /** @type {Finding[]} */
  const findings = [];
  for (const call of code.matchAll(CDP_CALL)) {
    if (path === 'src/kit/cdp.js' && call[0].startsWith('sendCommand')) continue;
    if (path === 'src/kit/cdp.js' && /\bchrome\s*\.\s*debugger\s*\.\s*sendCommand/.test(code.slice(Math.max(0, call.index - 24), call.index + call[0].length))) continue;
    const rest = code.slice(call.index + call[0].length, call.index + call[0].length + 200);
    if (!LITERAL_FIRST_ARGUMENT.test(rest)) {
      findings.push({
        file,
        line: lineAt(code, call.index),
        message:
          'a debugger command name must be one plain string literal (no variable, no ${}), ' +
          'so the CDP_METHODS list is checked',
      });
    }
  }
  return findings;
}

/**
 * Forbidden APIs in JS code. Comments are ignored, strings are not. Only the service worker may
 * listen for runtime messages and connections (mayNotListen), some APIs are allowed in some
 * places only (RESTRICTED_APIS), debugger command names in src/kit/ must be in CDP_METHODS, a
 * downloads.download call must pass a blob URL made in the same file, and src/lib/meta.js gets
 * review warnings for copying parsed page data.
 * @param {string} file Path relative to the repository root, with forward slashes.
 * @param {string} source
 * @returns {Finding[]}
 */
export function checkJs(file, source) {
  const code = stripComments(source);
  const findings = JS_RULES.flatMap(({ pattern, message }) =>
    findMatches(file, code, pattern, message),
  );
  const path = file.replaceAll('\\', '/');
  if (mayNotListen(path)) {
    findings.push(...findMatches(file, code, MESSAGE_LISTENER_PATTERN, MESSAGE_LISTENER_MESSAGE));
    findings.push(...findMatches(file, code, CONNECT_LISTENER_PATTERN, CONNECT_LISTENER_MESSAGE));
  }
  for (const { pattern, allowed, message, keyNamesIn } of RESTRICTED_APIS) {
    const isAllowed = allowed.some((place) =>
      place.endsWith('/') ? path.startsWith(place) : path === place,
    );
    const scanned = keyNamesIn?.includes(path) ? code.replace(STORAGE_KEY_NAME_LITERAL, blank) : code;
    if (!isAllowed) findings.push(...findMatches(file, scanned, pattern, message));
  }
  if (path.startsWith('src/kit/')) {
    const allowedMethods = /** @type {readonly string[]} */ (CDP_METHODS);
    for (const match of code.matchAll(CDP_LITERAL)) {
      const method = match[2] ?? '';
      if (!allowedMethods.includes(method)) {
        findings.push({
          file,
          line: lineAt(code, match.index),
          message: `"${method}" looks like a debugger command but is not in CDP_METHODS`,
        });
      }
    }
  }
  if (path.startsWith('src/')) {
    for (const { pattern, message } of SRC_RULES) {
      findings.push(...findMatches(file, code.replace(SVG_NAMESPACE_IN_CODE, blank), pattern, message));
    }
  }
  if (path.startsWith('src/page/')) {
    for (const { pattern, message } of PAGE_RULES) {
      findings.push(...findMatches(file, code, pattern, message));
    }
  }
  if (path.startsWith('src/kit/')) findings.push(...checkCdpCalls(file, code, path));
  const downloadCalls = [...code.matchAll(DOWNLOAD_CALL)];
  if (downloadCalls.length > 0 && !/\bURL\s*\.\s*createObjectURL\s*\(/.test(code)) {
    findings.push({
      file,
      line: lineAt(code, downloadCalls[0]?.index ?? 0),
      message:
        'downloads.download needs a blob URL: call URL.createObjectURL in the same file ' +
        '(threat model TH13)',
    });
  }
  for (const call of downloadCalls) {
    const open = call.index + call[0].length - 1;
    if (!/\bblobUrl\b/.test(callArguments(code, open))) {
      findings.push({
        file,
        line: lineAt(code, call.index),
        message:
          'downloads.download must pass a variable named blobUrl (the URL from ' +
          'URL.createObjectURL), never another URL (threat model TH13)',
      });
    }
  }
  if (path === 'src/lib/meta.js') {
    findings.push(
      ...findMatches(file, code, META_REVIEW_PATTERN, META_REVIEW_MESSAGE).map((finding) => ({
        ...finding,
        severity: /** @type {const} */ ('warning'),
      })),
    );
  }
  return findings;
}

/**
 * The one URL-shaped text allowed: the SVG namespace, an XML name that is never contacted, as a
 * complete quoted string literal (`createElementNS` needs it). Nothing before or after it.
 */
const SVG_NAMESPACE_LITERAL = /(["'`])http:\/\/www\.w3\.org\/2000\/svg\1/g;

/**
 * `http://` or `https://` anywhere, comments and strings included, except SVG_NAMESPACE_LITERAL.
 * @param {string} file
 * @param {string} source
 * @returns {Finding[]}
 */
export function checkRemoteUrls(file, source) {
  return findMatches(
    file,
    source.replace(SVG_NAMESPACE_LITERAL, blank),
    /https?:\/\//gi,
    `http(s):// URLs are forbidden: ${NO_NETWORK_HINT}`,
  );
}

/**
 * Inline code, event handlers, `javascript:` URLs and non-module scripts in HTML.
 * The extension pages CSP blocks them, and this check finds them before the browser does.
 * HTML comments are ignored. Character references in attribute values are not decoded.
 * @param {string} file
 * @param {string} source
 * @returns {Finding[]}
 */
export function checkHtml(file, source) {
  const html = source.replace(/<!--[\s\S]*?(?:-->|$)/g, blank);
  // A tag name, then attributes. Quoted values may contain `>`.
  const tags = html.matchAll(/<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g);
  /** @type {Finding[]} */
  const findings = [];
  for (const tag of tags) {
    const name = (tag[1] ?? '').toLowerCase();
    const attributes = parseAttributes(tag[2] ?? '');
    const line = lineAt(html, tag.index);
    /** @param {string} message */
    const add = (message) => findings.push({ file, line, message });

    if (name === 'script') {
      if (!attributes.has('src')) add('inline <script> is forbidden: use a module file');
      if ((attributes.get('type') ?? '').trim().toLowerCase() !== 'module') {
        add('<script> must have type="module"');
      }
    }
    if (name === 'style') add('<style> is forbidden: use a stylesheet file');
    for (const [attribute, value] of attributes) {
      if (attribute === 'style') add('style="..." attribute is forbidden: use a stylesheet file');
      if (/^on[a-z]/.test(attribute)) add(`${attribute}="..." handler is forbidden`);
      // Browsers ignore tabs, line breaks and spaces inside the scheme.
      if (/^javascript:/i.test(value.replace(/[\u0000- ]/g, ''))) {
        add('javascript: URLs are forbidden');
      }
    }
  }
  return findings;
}

/**
 * @param {string} text The part of a tag after its name.
 * @returns {Map<string, string>} Attribute values by lower-case name. The first one wins.
 */
function parseAttributes(text) {
  const attributes = new Map();
  const pattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const match of text.matchAll(pattern)) {
    const name = (match[1] ?? '').toLowerCase();
    if (!attributes.has(name)) attributes.set(name, match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attributes;
}

/**
 * `@import` and remote `url()` in CSS. CSS comments are ignored.
 * @param {string} file
 * @param {string} source
 * @returns {Finding[]}
 */
export function checkCss(file, source) {
  const css = source.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, blank);
  return [
    ...findMatches(file, css, /@import\b/gi, '@import is forbidden: the CSP allows own files only'),
    // Also protocol-relative URLs (//host), which the generic http(s):// rule does not see.
    ...findMatches(file, css, /url\(\s*["']?\s*(?:https?:)?\/\//gi, 'remote url() is forbidden'),
  ];
}

/**
 * Scripts, foreign content, handlers, `javascript:` URLs and references to other files in SVG.
 * The xmlns declarations are namespace names, not requests, so they are ignored.
 * @param {string} file
 * @param {string} source
 * @returns {Finding[]}
 */
export function checkSvg(file, source) {
  const svg = source
    .replace(/<!--[\s\S]*?(?:-->|$)/g, blank)
    .replace(/\sxmlns(?::[\w-]+)?\s*=\s*(?:"[^"]*"|'[^']*')/g, blank);
  /** @type {Finding[]} */
  const findings = [];
  const tags = svg.matchAll(/<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g);
  for (const tag of tags) {
    const name = (tag[1] ?? '').toLowerCase();
    const attributes = parseAttributes(tag[2] ?? '');
    const line = lineAt(svg, tag.index);
    /** @param {string} message */
    const add = (message) => findings.push({ file, line, message });
    if (name === 'script') add('<script> is forbidden in SVG');
    if (name === 'foreignobject') add('<foreignObject> is forbidden in SVG');
    if (name === 'style') add('<style> is forbidden in SVG: use attributes or a stylesheet file');
    for (const [attribute, value] of attributes) {
      if (/^on[a-z]/.test(attribute)) add(`${attribute}="..." handler is forbidden`);
      // Browsers ignore tabs, line breaks and spaces inside the scheme.
      if (/^javascript:/i.test(value.replace(/[\u0000- ]/g, ''))) {
        add('javascript: URLs are forbidden');
      }
      if (/^(?:xlink:)?href$/.test(attribute) && !value.trim().startsWith('#')) {
        add(`${attribute} may point only inside the file (#id) in SVG`);
      }
    }
  }
  findings.push(...findMatches(file, svg, /<!ENTITY\b/gi, 'XML entity declarations are forbidden'));
  findings.push(...checkRemoteUrls(file, svg));
  return findings;
}

/**
 * Fails for every file that the package would ship from src/ and that no rule scans, so a file
 * cannot reach the zip unchecked (a `.json`, a `.wasm`, or a stray `.DS_Store`).
 * @param {string[]} files Paths relative to the repository root, with forward slashes. The files
 *   under src/ that go into the zip (declaration files do not).
 * @returns {Finding[]}
 */
export function checkPackagedFileTypes(files) {
  return files
    .filter((file) => !SCANNED_EXTENSIONS.includes(extname(file).toLowerCase()))
    .map((file) => ({
      file,
      line: 1,
      message:
        `the package would ship this file type, but the policy does not scan it: remove the ` +
        `file, or add a scanner for ${extname(file) || 'files without an extension'}`,
    }));
}

/**
 * Whether the package ships a file of src/. Declaration files are only for the type check, and a
 * README.md only explains a folder to the developer.
 * @param {string} file Path relative to the repository root, with forward slashes.
 * @returns {boolean}
 */
export function isPackagedSourceFile(file) {
  return !file.endsWith('.d.ts') && !file.endsWith('/README.md');
}

/**
 * Runs every rule that applies to one file under src/.
 * @param {string} file Path relative to the repository root, with forward slashes.
 * @param {string} source
 * @returns {Finding[]} Empty for file types that are not scanned.
 */
export function checkSourceFile(file, source) {
  switch (extname(file).toLowerCase()) {
    case '.js':
    case '.mjs':
      return [
        ...checkTsCheckHeader(file, source),
        ...checkJs(file, source),
        ...checkRemoteUrls(file, source),
      ];
    case '.html':
      return [...checkHtml(file, source), ...checkRemoteUrls(file, source)];
    case '.css':
      return [...checkCss(file, source), ...checkRemoteUrls(file, source)];
    case '.svg':
      return checkSvg(file, source);
    default:
      return [];
  }
}

/**
 * Extension-relative paths that the manifest points to (icons, service worker, pages).
 * @param {JsonObject} manifest
 * @returns {string[]} Without duplicates, in manifest order.
 */
export function manifestReferencedFiles(manifest) {
  /** @param {unknown} icons A path, or an object whose values are paths. @returns {unknown[]} */
  const iconPaths = (icons) => {
    if (typeof icons === 'string') return [icons];
    return icons !== null && typeof icons === 'object' ? Object.values(icons) : [];
  };
  const references = [
    ...iconPaths(manifest.icons),
    ...iconPaths(manifest.action?.default_icon),
    manifest.action?.default_popup,
    manifest.background?.service_worker,
    manifest.options_ui?.page,
    manifest.options_page,
  ];
  const paths = references.filter((path) => typeof path === 'string' && path !== '');
  return [...new Set(paths)];
}

/**
 * Compares the manifest with the reviewed baseline and the rules for the manifest.
 * @param {JsonObject} manifest
 * @param {Baseline} baseline
 * @param {(path: string) => boolean} exists Tells whether an extension-relative file exists.
 * @returns {Finding[]}
 */
export function checkManifest(manifest, baseline, exists) {
  /** @type {Finding[]} */
  const findings = [];
  /** @param {string} message */
  const add = (message) => findings.push({ file: MANIFEST_FILE, line: 1, message });

  if (manifest.manifest_version !== 3) add('manifest_version must be 3');
  if (manifest.background?.type !== 'module') add('background.type must be "module"');
  if (isObject(manifest.background) && Object.hasOwn(manifest.background, 'scripts')) {
    add('"background.scripts" is forbidden: the only background code is "service_worker"');
  }
  if (manifest.incognito !== REQUIRED_INCOGNITO) {
    add(`"incognito" must be "${REQUIRED_INCOGNITO}": captures must not run in private windows`);
  }

  const permissions = toStrings(manifest.permissions).sort();
  const reviewed = toStrings(baseline.permissions);
  if (permissions.join('\n') !== reviewed.join('\n')) {
    add(
      `permissions must equal the baseline [${reviewed.join(', ')}] but are ` +
        `[${permissions.join(', ')}]. Change the baseline only after a security review.`,
    );
  }
  // `optional_permissions` may exist only with the reviewed value (the debugger, asked for on the
  // kit page). Absent equals an empty list.
  const hasOptional = Object.hasOwn(manifest, 'optional_permissions');
  const optional = hasOptional ? toStrings(manifest.optional_permissions).sort() : [];
  const reviewedOptional = toStrings(baseline.optionalPermissions).sort();
  if (
    (hasOptional && !Array.isArray(manifest.optional_permissions)) ||
    optional.join('\n') !== reviewedOptional.join('\n')
  ) {
    add(
      `optional_permissions must equal the baseline [${reviewedOptional.join(', ')}] but are ` +
        `[${optional.join(', ')}]. Change the baseline only after a security review.`,
    );
  }
  if (manifest.content_security_policy?.extension_pages !== baseline.csp) {
    add('content_security_policy.extension_pages must equal the baseline CSP');
  }
  for (const key of FORBIDDEN_MANIFEST_KEYS) {
    if (Object.hasOwn(manifest, key)) add(`"${key}" is forbidden`);
  }
  for (const path of manifestReferencedFiles(manifest)) {
    if (!exists(path)) add(`the file "${path}" is referenced but missing`);
  }
  return findings;
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
function isObject(value) {
  return typeof value === 'object' && value !== null;
}

/** @param {unknown} value @returns {string[]} A copy, or an empty list for a non-array. */
function toStrings(value) {
  return Array.isArray(value) ? value.map(String) : [];
}

/**
 * @param {Finding} finding
 * @returns {string} `file:line: message`
 */
export function formatFinding({ file, line, message }) {
  return `${file}:${line}: ${message}`;
}
