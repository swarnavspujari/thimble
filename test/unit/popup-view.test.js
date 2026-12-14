// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ageLabel,
  copiedHeadline,
  describeUrl,
  orderWarnings,
  recentLine,
  roundTokens,
  safeLinkUrl,
  splitShortcut,
  tokensLabel,
  warningText,
} from '../../src/popup/view.js';

/** @param {Partial<import('../../src/shared/types.js').CopySummary>} [o] */
const summary = (o = {}) => ({
  id: 'x', kind: /** @type {const} */ ('page'), parts: 1, words: 2140, tokens: 2763, rows: 0,
  secretsHidden: 0, framesUnreadable: 0, warnings: [], copied: true, gatherable: false,
  title: 't', at: '2026-12-13T00:00:00Z', ...o,
});

test('tokens are rounded to two significant figures above 1,000', () => {
  assert.equal(roundTokens(2763), 2800);
  assert.equal(roundTokens(840), 840);
  assert.equal(roundTokens(1000), 1000);
  assert.equal(roundTokens(1049), 1000);
  assert.equal(roundTokens(123456), 120000);
  assert.equal(tokensLabel(2763), 'About 2,800 tokens');
});

test('the age reads like the screens file', () => {
  assert.equal(ageLabel(0), 'just now');
  assert.equal(ageLabel(9_999), 'just now');
  assert.equal(ageLabel(10_000), '10 seconds ago');
  assert.equal(ageLabel(40_000), '40 seconds ago');
  assert.equal(ageLabel(60_000), '1 minute ago');
  assert.equal(ageLabel(150_000), '2 minutes ago');
});

test('copied and recent lines', () => {
  assert.equal(copiedHeadline(summary()), 'Copied 2,140 words. Paste it into your AI.');
  assert.equal(copiedHeadline(summary({ words: 1 })), 'Copied 1 word. Paste it into your AI.');
  assert.equal(
    copiedHeadline(summary({ kind: 'part', parts: 3, words: 90 })),
    'Copied 90 words from 3 parts. Paste it into your AI.',
  );
  assert.equal(
    copiedHeadline(summary({ kind: 'gather', rows: 240, words: 1800 })),
    'Copied 240 rows (1,800 words). Paste it into your AI.',
  );
  assert.equal(recentLine(summary(), 40_000), 'Copied 2,140 words from this page 40 seconds ago.');
  assert.equal(
    recentLine(summary({ kind: 'part', parts: 1 }), 3_000),
    'Copied 2,140 words from 1 part just now.',
  );
});

test('warning lines: singular, plural and order', () => {
  assert.equal(warningText('W_SECRETS_HIDDEN', { secretsHidden: 1 }), '1 secret was hidden.');
  assert.equal(warningText('W_SECRETS_HIDDEN', { secretsHidden: 3 }), '3 secrets were hidden.');
  assert.equal(warningText('W_FRAMES_UNREADABLE', { framesUnreadable: 1 }), '1 embedded part could not be read.');
  assert.equal(warningText('W_FRAMES_UNREADABLE', { framesUnreadable: 2 }), '2 embedded parts could not be read.');
  assert.equal(warningText('W_ROWS_OFFSCREEN'), 'Some rows are off screen.');
  assert.deepEqual(
    orderWarnings(['W_TRUNCATED', 'W_ROWS_OFFSCREEN', 'W_SECRETS_HIDDEN', 'W_TRUNCATED', 'bogus']),
    ['W_SECRETS_HIDDEN', 'W_ROWS_OFFSCREEN', 'W_TRUNCATED'],
  );
});

test('shortcuts split into keys', () => {
  assert.deepEqual(splitShortcut('Alt+Shift+C'), ['Alt', 'Shift', 'C']);
  assert.deepEqual(splitShortcut('Ctrl+Shift++'), ['Ctrl', 'Shift']);
  assert.deepEqual(splitShortcut('⌥⇧C'), ['⌥', '⇧', 'C']);
  assert.deepEqual(splitShortcut(''), []);
});

test('a source address is a link only for http, https and file', () => {
  assert.equal(safeLinkUrl('https://fernway.coffee/a'), 'https://fernway.coffee/a');
  assert.equal(safeLinkUrl('file:///C:/notes.html'), 'file:///C:/notes.html');
  assert.equal(safeLinkUrl('javascript:alert(1)'), null);
  assert.equal(safeLinkUrl('chrome://settings'), null);
  assert.equal(safeLinkUrl('not a url'), null);
});

test('describeUrl gives a short address and the host', () => {
  assert.deepEqual(describeUrl('https://fernway.coffee/products/x?utm=1#top'), {
    host: 'fernway.coffee',
    label: 'fernway.coffee/products/x',
  });
  assert.deepEqual(describeUrl('https://fernway.coffee/'), { host: 'fernway.coffee', label: 'fernway.coffee' });
});
