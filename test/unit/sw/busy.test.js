// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS } from '../../../src/shared/constants.js';
import { acquire, release } from '../../../src/sw/busy.js';
import { installFakeChrome } from './fake-chrome.js';

test('a second acquire on the same tab fails, another tab is free', async () => {
  installFakeChrome();
  assert.equal(await acquire(1, 1000), true);
  assert.equal(await acquire(1, 1001), false);
  assert.equal(await acquire(2, 1001), true);
});

test('release frees the tab', async () => {
  installFakeChrome();
  await acquire(1, 1000);
  await release(1);
  assert.equal(await acquire(1, 1001), true);
});

test('an entry older than busyTtlMs is ignored (a crashed worker leaves one)', async () => {
  const fake = installFakeChrome();
  assert.equal(await acquire(1, 1000), true);
  assert.equal(await acquire(1, 1000 + LIMITS.busyTtlMs - 1), false);
  assert.equal(await acquire(1, 1000 + LIMITS.busyTtlMs), true);
  assert.deepEqual(Object.keys(fake.session['busy']), ['1']);
});

test('the lock lives in storage.session, so a restarted worker sees it', async () => {
  const fake = installFakeChrome();
  await acquire(7, 5000);
  assert.deepEqual(fake.session['busy'], { 7: 5000 });
});

test('two acquires started together: exactly one wins', async () => {
  installFakeChrome();
  const results = await Promise.all([acquire(3, 10), acquire(3, 10)]);
  assert.deepEqual(results.sort(), [false, true]);
});
