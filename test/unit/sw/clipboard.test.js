// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writeText } from '../../../src/sw/clipboard.js';

test('writeText writes through navigator.clipboard', async () => {
  /** @type {string[]} */
  const written = [];
  const env = { navigator: { clipboard: { writeText: async (/** @type {string} */ t) => void written.push(t) } } };
  assert.equal(await writeText('hello', env), true);
  assert.deepEqual(written, ['hello']);
});

test('writeText returns false when the write is refused', async () => {
  const env = { navigator: { clipboard: { writeText: async () => { throw new Error('denied'); } } } };
  assert.equal(await writeText('x', env), false);
});

test('writeText returns false, without throwing, when the API is missing', async () => {
  assert.equal(await writeText('x', {}), false);
  assert.equal(await writeText('x', { navigator: {} }), false);
});
