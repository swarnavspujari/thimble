// @ts-check
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { LIMITS } from '../../../src/shared/constants.js';
import { ERR, ERROR_TEXT } from '../../../src/shared/errors.js';
import { BADGE_COLOR, showBadgeError } from '../../../src/sw/badge.js';
import { installFakeChrome } from './fake-chrome.js';

test('showBadgeError sets "!", the red colour and the error text, then clears after badgeMs', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const fake = installFakeChrome();
  await showBadgeError(4, ERR.RESTRICTED_PAGE);
  assert.equal(fake.state.badge[4], '!');
  assert.equal(fake.state.title[4], ERROR_TEXT.E_RESTRICTED_PAGE);
  const color = fake.calls.find((c) => c.api === 'action.setBadgeBackgroundColor');
  assert.deepEqual(color?.args[0], { tabId: 4, color: BADGE_COLOR });
  assert.equal(BADGE_COLOR, '#B3261E');
  mock.timers.tick(LIMITS.badgeMs);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(fake.state.badge[4], '');
  assert.equal(fake.state.title[4], 'Thimble: copy this page');
});

test('an older error timer does not clear a newer error', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const fake = installFakeChrome();
  await showBadgeError(4, ERR.NO_PAGE);
  mock.timers.tick(LIMITS.badgeMs - 1000);
  await showBadgeError(4, ERR.WEB_STORE);
  mock.timers.tick(1000);
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  assert.equal(fake.state.badge[4], '!', 'still showing the newer error');
});

test('showBadgeError never throws when the tab is gone', async () => {
  const fake = installFakeChrome();
  fake.chrome.action.setBadgeText = async () => { throw new Error('No tab with id: 4.'); };
  await showBadgeError(4, ERR.NO_PAGE);
});
