// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  cleanText, cutAtWord, cutChars, estimateTokens, formatCount, squash, stripInvisible, wordCount,
} from '../../src/lib/text.js';

test('§5.3 zero-width characters are removed', () => {
  assert.equal(stripInvisible('a\u200Bb\u200Cc\u200Dd\u2060e\uFEFFf'), 'abcdef');
});

test('§5.3 bidirectional controls are removed', () => {
  assert.equal(stripInvisible('a\u202Ab\u202Ec\u2066d\u2069e'), 'abcde');
});

test('§5.3 Unicode tag characters (hidden text smuggling) are removed', () => {
  const hidden = String.fromCodePoint(0xe0041, 0xe0042, 0xe007f);
  assert.equal(stripInvisible(`visible${hidden}text`), 'visibletext');
});

test('§5.3 C0 and C1 controls are removed, line feed and tab stay', () => {
  assert.equal(stripInvisible('a\u0007b\u0000c\u009Fd\u007Fe'), 'abcde');
  assert.equal(stripInvisible('a\tb\nc'), 'a\tb\nc');
});

test('§5.3 no-break spaces of every width become plain spaces', () => {
  assert.equal(stripInvisible('a\u00A0b\u202Fc\u2007d'), 'a b c d');
});

test('§5.3 soft hyphens are removed', () => {
  assert.equal(stripInvisible('co\u00ADoperate'), 'cooperate');
});

test('stripInvisible tolerates non-strings', () => {
  assert.equal(stripInvisible(/** @type {any} */ (null)), '');
  assert.equal(stripInvisible(/** @type {any} */ (undefined)), '');
  assert.equal(stripInvisible(/** @type {any} */ (42)), '42');
});

test('cleanText collapses whitespace runs but keeps edge spaces', () => {
  assert.equal(cleanText(' Hello \n\t world '), ' Hello world ');
});

test('cleanText with pre keeps whitespace and normalizes CRLF', () => {
  assert.equal(cleanText('a\r\n  b\tc', true), 'a\n  b\tc');
});

test('cleanText strips invisible characters in both modes', () => {
  assert.equal(cleanText('a\u200Bb'), 'ab');
  assert.equal(cleanText('a\u200Bb', true), 'ab');
});

test('squash trims and collapses', () => {
  assert.equal(squash('  a \n b\t\tc  '), 'a b c');
  assert.equal(squash(/** @type {any} */ (null)), '');
});

test('wordCount counts whitespace-separated words', () => {
  assert.equal(wordCount('one two\nthree\tfour'), 4);
  assert.equal(wordCount('   '), 0);
  assert.equal(wordCount(''), 0);
  assert.equal(wordCount(/** @type {any} */ (undefined)), 0);
});

test('estimateTokens is ceil(chars / 4)', () => {
  assert.equal(estimateTokens(''), 0);
  assert.equal(estimateTokens('abcd'), 1);
  assert.equal(estimateTokens('abcde'), 2);
  assert.equal(estimateTokens('a'.repeat(400)), 100);
});

test('formatCount groups thousands the en-US way', () => {
  assert.equal(formatCount(0), '0');
  assert.equal(formatCount(999), '999');
  assert.equal(formatCount(2140), '2,140');
  assert.equal(formatCount(2_000_000), '2,000,000');
  assert.equal(formatCount(-1234567), '-1,234,567');
});

test('formatCount rounds and survives non-finite numbers', () => {
  assert.equal(formatCount(1234.6), '1,235');
  assert.equal(formatCount(NaN), '0');
  assert.equal(formatCount(Infinity), '0');
});

test('cutChars never splits a surrogate pair', () => {
  const s = 'ab😀cd';
  assert.equal(cutChars(s, 3), 'ab');
  assert.equal(cutChars(s, 4), 'ab😀');
  assert.equal(cutChars('short', 10), 'short');
});

test('cutAtWord cuts at a word boundary when one is near the end', () => {
  assert.equal(cutAtWord('alpha beta gamma delta', 14), 'alpha beta');
  assert.equal(cutAtWord('alpha beta', 50), 'alpha beta');
});

test('cutAtWord cuts hard when the only space is early', () => {
  assert.equal(cutAtWord('ab cdefghijklmnop', 8), 'ab cdefg');
});
