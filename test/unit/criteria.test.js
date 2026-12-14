// @ts-check
/**
 * Acceptance criteria checked in Node (see e2e/criteria.spec.js for the browser ones).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { onInstalled } from '../../src/sw/pages.js';
import { EXT_ORIGIN, installFakeChrome } from './sw/fake-chrome.js';

test('T-12.2 an extension update (and a Chrome update) opens no tab; an install opens exactly one', async () => {
  const fake = installFakeChrome();
  const tabsCreated = () => fake.calls.filter((c) => c.api === 'tabs.create').length;

  assert.equal(await onInstalled({ reason: 'update' }), false);
  assert.equal(await onInstalled({ reason: 'chrome_update' }), false);
  assert.equal(await onInstalled({ reason: 'shared_module_update' }), false);
  assert.equal(tabsCreated(), 0);

  assert.equal(await onInstalled({ reason: 'install' }), true);
  assert.equal(tabsCreated(), 1);
  assert.deepEqual(fake.calls.find((c) => c.api === 'tabs.create')?.args[0], { url: `${EXT_ORIGIN}/src/welcome/welcome.html` });
});
