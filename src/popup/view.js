// @ts-check
// Pure text helpers shared by the popup, the result page, the options page and the welcome page:
// numbers, ages, warning lines, shortcut labels, links. No DOM, no chrome.*.

import { WARN } from '../shared/errors.js';
import { formatCount } from '../lib/text.js';

/** @typedef {import('../shared/types.js').CopySummary} CopySummary */

/**
 * @param {number} n
 * @param {string} one
 * @param {string} many
 * @returns {string} "1 word", "2,140 words"
 */
export function count(n, one, many) {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** @param {number} words @returns {string} */
export function wordsLabel(words) {
  return count(words, 'word', 'words');
}

/**
 * Two significant figures above 1,000 (2,763 becomes 2,800).
 * @param {number} tokens
 * @returns {number}
 */
export function roundTokens(tokens) {
  if (!Number.isFinite(tokens) || tokens <= 1000) return Math.max(0, Math.round(tokens || 0));
  const magnitude = 10 ** (Math.floor(Math.log10(tokens)) - 1);
  return Math.round(tokens / magnitude) * magnitude;
}

/** @param {number} tokens @returns {string} "About 2,800 tokens" */
export function tokensLabel(tokens) {
  return `About ${formatCount(roundTokens(tokens))} tokens`;
}

/**
 * @param {number} ms time since the copy
 * @returns {string} "just now", "12 seconds ago", "1 minute ago", "3 minutes ago"
 */
export function ageLabel(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 10) return 'just now';
  if (seconds < 60) return `${seconds} seconds ago`;
  const minutes = Math.floor(seconds / 60);
  return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
}

/** Order of the warning table in docs/product/screens.md section 0. */
const WARNING_ORDER = [
  WARN.SECRETS_HIDDEN,
  WARN.LONG,
  WARN.FRAMES_UNREADABLE,
  WARN.ROWS_OFFSCREEN,
  WARN.AI_INSTRUCTIONS,
  WARN.TRUNCATED,
  WARN.CANVAS,
  WARN.NOT_STORED,
];

/**
 * @param {readonly string[]} codes
 * @returns {string[]} known codes, de-duplicated, in table order
 */
export function orderWarnings(codes) {
  return WARNING_ORDER.filter((code) => codes.includes(code));
}

/**
 * The warning lines the popup shows: at most two, in table order, and `W_TRUNCATED` is always one
 * of them (it takes the second place when it would not fit).
 * @param {readonly string[]} codes
 * @returns {string[]}
 */
export function popupWarnings(codes) {
  const ordered = orderWarnings(codes);
  if (ordered.length <= 2) return ordered;
  const first = ordered.slice(0, 2);
  if (first.includes(WARN.TRUNCATED) || !ordered.includes(WARN.TRUNCATED)) return first;
  return [first[0], WARN.TRUNCATED];
}

/**
 * @param {string} code a WARN code
 * @param {{ secretsHidden?: number, framesUnreadable?: number }} [n]
 * @returns {string}
 */
export function warningText(code, n = {}) {
  const secrets = n.secretsHidden ?? 0;
  const frames = n.framesUnreadable ?? 0;
  switch (code) {
    case WARN.SECRETS_HIDDEN:
      return secrets === 1 ? '1 secret was hidden.' : `${formatCount(secrets)} secrets were hidden.`;
    case WARN.LONG:
      return 'That is long for one message. Copy this part gives you less.';
    case WARN.FRAMES_UNREADABLE:
      return frames === 1
        ? '1 embedded part could not be read.'
        : `${formatCount(frames)} embedded parts could not be read.`;
    case WARN.ROWS_OFFSCREEN:
      return 'Some rows are off screen.';
    case WARN.AI_INSTRUCTIONS:
      return 'This page has text aimed at AI tools. It is marked in the copy.';
    case WARN.TRUNCATED:
      return 'This page is very long. Thimble copied the first part.';
    case WARN.CANVAS:
      return 'Part of this page is a picture, so its text was not copied.';
    case WARN.NOT_STORED:
      return 'This copy is too large to preview.';
    default:
      return '';
  }
}

/**
 * @param {CopySummary} s
 * @returns {string} The headline of a finished copy (same words as the toast).
 */
export function copiedHeadline(s) {
  if (s.kind === 'gather') {
    return `Copied ${count(s.rows, 'row', 'rows')} (${wordsLabel(s.words)}). Paste it into your AI.`;
  }
  if (s.kind === 'part' && s.parts > 1) {
    return `Copied ${s.words === 1 ? '1 word' : `${formatCount(s.words)} words`} from ${s.parts} parts. Paste it into your AI.`;
  }
  return `Copied ${wordsLabel(s.words)}. Paste it into your AI.`;
}

/**
 * @param {CopySummary} s
 * @param {number} ageMs
 * @returns {string} The Recent state line.
 */
export function recentLine(s, ageMs) {
  const age = ageLabel(ageMs);
  if (s.kind === 'part') {
    return `Copied ${wordsLabel(s.words)} from ${count(s.parts, 'part', 'parts')} ${age}.`;
  }
  return `Copied ${wordsLabel(s.words)} from this page ${age}.`;
}

/**
 * @param {CopySummary} s
 * @returns {string} "Whole page", "2 parts" or "240 rows gathered"
 */
export function kindLabel(s) {
  if (s.kind === 'part') return count(s.parts, 'part', 'parts');
  if (s.kind === 'gather') return `${count(s.rows, 'row', 'rows')} gathered`;
  return 'Whole page';
}

/**
 * @param {string} shortcut "Alt+Shift+C" (Windows, Linux) or "⌥⇧C" (macOS); '' when not set
 * @returns {string[]} one entry per key, [] when not set
 */
export function splitShortcut(shortcut) {
  const text = (shortcut ?? '').trim();
  if (!text) return [];
  if (text.includes('+') && text.length > 1) {
    return text.split('+').filter((part) => part.length > 0);
  }
  return Array.from(text);
}

/**
 * @param {string[]} keys
 * @returns {string} "Alt Shift C", read by screen readers
 */
export function spokenShortcut(keys) {
  return keys.join(' ');
}

/**
 * @param {string} url
 * @returns {string|null} the same address when it is an http, https or file address
 */
export function safeLinkUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'file:'
      ? parsed.href
      : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} url
 * @returns {{ host: string, label: string }} host, and a short readable address without the scheme
 */
export function describeUrl(url) {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname === '/' ? '' : parsed.pathname;
    const host = parsed.host || parsed.protocol.replace(':', '');
    return { host: parsed.hostname || host, label: `${host}${path}`.replace(/\/$/, '') };
  } catch {
    return { host: '', label: url };
  }
}
