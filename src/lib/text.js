// @ts-check
// Text helpers: invisible characters, whitespace, word counts, token estimates, number format.

/**
 * Zero-width characters, word joiner and invisible operators, BOM, bidirectional controls, soft
 * hyphen, Mongolian vowel separator and Unicode tag characters (output-format.md §5.3).
 */
const INVISIBLE = /[​-‍⁠-⁤﻿‪-‮⁦-⁩­᠎\u{E0000}-\u{E007F}]/gu;
/** C0 and C1 controls except tab, line feed and carriage return. */
const CONTROLS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
/** No-break spaces of every width. */
const NBSP = /[   ]/g;

/**
 * Removes invisible characters and controls (§5.3). Line feeds and tabs stay.
 * @param {string} s
 * @returns {string}
 */
export function stripInvisible(s) {
  return String(s ?? '').replace(INVISIBLE, '').replace(CONTROLS, '').replace(NBSP, ' ');
}

/**
 * Cleans one text run: invisible characters removed, no-break spaces become spaces, and (unless
 * `pre`) every whitespace run becomes one space. Edge spaces are kept: they decide whether two
 * inline runs are separated.
 * @param {string} s
 * @param {boolean} [pre]
 * @returns {string}
 */
export function cleanText(s, pre = false) {
  const out = stripInvisible(s);
  if (pre) return out.replace(/\r\n?/g, '\n');
  return out.replace(/[\s]+/g, ' ');
}

/**
 * Whitespace runs to one space, trimmed.
 * @param {string} s
 * @returns {string}
 */
export function squash(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} s
 * @returns {number} whitespace-separated words
 */
export function wordCount(s) {
  const m = String(s ?? '').match(/\S+/g);
  return m ? m.length : 0;
}

/**
 * Rough token count used for the "long" warning (contracts.md section 10).
 * @param {string} text
 * @returns {number}
 */
export function estimateTokens(text) {
  return Math.ceil(String(text ?? '').length / 4);
}

/**
 * en-US digit grouping: 2140 → '2,140'. Deterministic (no Intl).
 * @param {number} n
 * @returns {string}
 */
export function formatCount(n) {
  const v = Number.isFinite(n) ? Math.round(n) : 0;
  const sign = v < 0 ? '-' : '';
  return sign + String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Cuts at most `max` UTF-16 units without splitting a surrogate pair.
 * @param {string} s
 * @param {number} max
 * @returns {string}
 */
export function cutChars(s, max) {
  if (s.length <= max) return s;
  let end = max;
  const code = s.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end--;
  return s.slice(0, end);
}

/**
 * Cuts at a word boundary at or before `max` chars.
 * @param {string} s
 * @param {number} max
 * @returns {string}
 */
export function cutAtWord(s, max) {
  if (s.length <= max) return s;
  const head = cutChars(s, max);
  const space = head.lastIndexOf(' ');
  return (space > max * 0.5 ? head.slice(0, space) : head).trim();
}
