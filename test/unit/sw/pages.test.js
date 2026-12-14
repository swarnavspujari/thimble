// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ERR } from '../../../src/shared/errors.js';
import { onInstalled, openKit, openResult, openWelcome } from '../../../src/sw/pages.js';
import { EXT_ORIGIN, installFakeChrome } from './fake-chrome.js';

const UUID = '123e4567-e89b-12d3-a456-426614174000';

test('the welcome page opens on install only', async () => {
  const fake = installFakeChrome();
  assert.equal(await onInstalled({ reason: 'update' }), false);
  assert.equal(await onInstalled({ reason: 'chrome_update' }), false);
  assert.equal(fake.calls.filter((c) => c.api === 'tabs.create').length, 0);
  assert.equal(await onInstalled({ reason: 'install' }), true);
  assert.deepEqual(fake.calls.find((c) => c.api === 'tabs.create')?.args[0], { url: `${EXT_ORIGIN}/src/welcome/welcome.html` });
});

test('openWelcome never throws', async () => {
  const fake = installFakeChrome();
  fake.chrome.tabs.create = async () => { throw new Error('no window'); };
  assert.equal(await openWelcome(), false);
});

test('openResult opens next to the tab with the id of the last copy', async () => {
  const fake = installFakeChrome();
  fake.session['last'] = { id: UUID };
  await openResult(/** @type {any} */ ({ id: 1, index: 4 }));
  assert.deepEqual(fake.calls.find((c) => c.api === 'tabs.create')?.args[0], {
    url: `${EXT_ORIGIN}/src/result/result.html?id=${UUID}`,
    index: 5,
    openerTabId: 1,
  });
});

test('openResult without a last copy is E_NOTHING_COPIED', async () => {
  installFakeChrome();
  await assert.rejects(openResult(undefined), (e) => /** @type {any} */ (e).code === ERR.NOTHING_COPIED);
});

test('openKit stores the session and opens a popup window at the right edge of the tab window', async () => {
  const fake = installFakeChrome();
  await openKit(1, { now: () => 777, uuid: () => UUID });
  assert.deepEqual(fake.session['kitSession'], {
    nonce: UUID, tabId: 1, windowId: 10, url: 'https://example.com/a', title: 'Example', at: 777, attached: false,
  });
  assert.deepEqual(fake.calls.find((c) => c.api === 'windows.create')?.args[0], {
    url: `${EXT_ORIGIN}/src/kit/kit.html#${UUID}`,
    type: 'popup',
    width: 440,
    height: 680,
    focused: true,
    left: 100 + 1200 - 440 - 20,
    top: 130,
  });
});

test('openKit on a restricted page still opens the window, and a missing tab is E_TAB_CLOSED', async () => {
  const fake = installFakeChrome();
  fake.state.tabs[1].url = 'chrome://version/';
  await openKit(1);
  assert.equal(fake.calls.filter((c) => c.api === 'windows.create').length, 1);
  assert.equal(fake.session['kitSession'].url, 'chrome://version/');
  await assert.rejects(openKit(404), (e) => /** @type {any} */ (e).code === ERR.TAB_CLOSED);
});

test('openKit still opens the window when the window position is unknown', async () => {
  const fake = installFakeChrome();
  delete fake.state.windows[10];
  await openKit(1);
  const props = fake.calls.find((c) => c.api === 'windows.create')?.args[0];
  assert.equal(props.left, undefined);
  assert.equal(props.top, undefined);
});
