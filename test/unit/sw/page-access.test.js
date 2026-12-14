// @ts-check
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { LIMITS, PATHS } from '../../../src/shared/constants.js';
import { ERR, ThimbleError } from '../../../src/shared/errors.js';
import {
  callPage, injectPageScripts, mapChromeError, snapshotTab,
} from '../../../src/sw/page-access.js';
import { frame, installFakeChrome } from './fake-chrome.js';

/** @param {unknown} e @returns {string} */
const codeOf = (e) => (e instanceof ThimbleError ? e.code : 'not a ThimbleError');

test('mapChromeError: the rules of contracts section 9', () => {
  assert.equal(mapChromeError(new Error('No tab with id: 5.')).code, ERR.TAB_CLOSED);
  assert.equal(mapChromeError(new Error('Frame with ID 0 was removed.')).code, ERR.PAGE_CHANGED);
  assert.equal(mapChromeError(new Error('Cannot access a chrome-extension:// URL')).code, ERR.INJECT_FAILED);
  assert.equal(mapChromeError(new Error('Cannot access contents of url'), ERR.RESTRICTED_PAGE).code, ERR.RESTRICTED_PAGE);
  assert.equal(mapChromeError(new Error('The extensions gallery cannot be scripted.'), ERR.WEB_STORE).code, ERR.WEB_STORE);
  assert.equal(mapChromeError(new Error('something else')).code, ERR.INJECT_FAILED);
  assert.equal(mapChromeError('not an error').code, ERR.INJECT_FAILED);
  const mine = new ThimbleError(ERR.EMPTY);
  assert.equal(mapChromeError(mine), mine);
});

test('mapChromeError never keeps the raw Chrome text', () => {
  const e = mapChromeError(new Error('Cannot access contents of url "https://secret.example/x"'));
  assert.equal(e.message.includes('secret'), false);
});

test('injectPageScripts injects the top frame files, then core and snapshot into every frame', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = () => [{ frameId: 0, documentId: 'd0' }];
  await injectPageScripts(1, { allFrames: true, extra: [PATHS.kitProbe] });
  const injections = fake.calls.filter((c) => c.api === 'scripting.executeScript').map((c) => c.args[0]);
  assert.deepEqual(injections[0].files, [...PATHS.pageScripts, PATHS.kitProbe]);
  assert.deepEqual(injections[0].target, { tabId: 1, frameIds: [0] });
  assert.deepEqual(injections[1].files, [...PATHS.frameScripts]);
  assert.deepEqual(injections[1].target, { tabId: 1, allFrames: true });
});

test('injectPageScripts without allFrames injects the top frame only', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = () => [{ frameId: 0 }];
  await injectPageScripts(1);
  assert.equal(fake.calls.filter((c) => c.api === 'scripting.executeScript').length, 1);
});

test('a failing frame injection is skipped, a failing top frame is an error', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = (inj) => {
    if (inj.target.allFrames) throw new Error('Cannot access contents of frame');
    return [{ frameId: 0 }];
  };
  await injectPageScripts(1, { allFrames: true });
  fake.state.executeScript = () => { throw new Error('Cannot access contents of the page'); };
  fake.state.tabs[1].url = 'chrome://version/';
  await assert.rejects(injectPageScripts(1), (e) => codeOf(e) === ERR.RESTRICTED_PAGE);
  fake.state.tabs[1].url = 'https://example.com/a';
  await assert.rejects(injectPageScripts(1), (e) => codeOf(e) === ERR.INJECT_FAILED);
});

test('snapshotTab: top frame first, keys are frame ids, empty frames are skipped', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = (inj) => {
    if (inj.files) return [{ frameId: 0, documentId: 'd0' }];
    return [
      { frameId: 7, documentId: 'd7', result: JSON.stringify(frame({ top: false, url: 'https://example.com/b' })) },
      { frameId: 3, documentId: 'd3', result: null },
      { frameId: 0, documentId: 'd0', result: JSON.stringify(frame()) },
      { frameId: 4, documentId: 'd4' },
    ];
  };
  const frames = await snapshotTab(1, { mode: 'page' });
  assert.deepEqual(frames.map((f) => f.key), ['0', '7']);
  const call = fake.calls.map((c) => c.args[0]).find((a) => a.func);
  assert.deepEqual(call.args, [{ mode: 'page' }]);
  assert.deepEqual(call.target, { tabId: 1, allFrames: true });
  assert.equal(call.world, undefined, 'isolated world only');
});

test('snapshotTab: no top frame result is E_INJECT_FAILED', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = (inj) =>
    inj.files ? [{ frameId: 0 }] : [{ frameId: 2, result: JSON.stringify(frame({ top: false })) }];
  await assert.rejects(snapshotTab(1, { mode: 'page' }), (e) => codeOf(e) === ERR.INJECT_FAILED);
});

test('snapshotTab: another document answered than the one injected is E_PAGE_CHANGED', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = (inj) =>
    inj.files ? [{ frameId: 0, documentId: 'A' }] : [{ frameId: 0, documentId: 'B', result: JSON.stringify(frame()) }];
  await assert.rejects(snapshotTab(1, { mode: 'page' }), (e) => codeOf(e) === ERR.PAGE_CHANGED);
});

test('snapshotTab: a page that never answers is E_PAGE_TIMEOUT after snapshotTimeoutMs', async () => {
  const fake = installFakeChrome();
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    fake.state.executeScript = () => new Promise(() => undefined);
    const run = snapshotTab(1, { mode: 'page' });
    const settled = assert.rejects(run, (e) => codeOf(e) === ERR.PAGE_TIMEOUT);
    await Promise.resolve();
    mock.timers.tick(LIMITS.snapshotTimeoutMs);
    await settled;
  } finally {
    mock.timers.reset();
  }
});

test('callPage returns the result of the top frame and maps failures', async () => {
  const fake = installFakeChrome();
  fake.state.executeScript = () => [{ frameId: 0, result: 42 }];
  assert.equal(await callPage(1, (/** @type {number} */ n) => n, [1]), 42);
  fake.state.executeScript = () => { throw new Error('No tab with id: 1.'); };
  await assert.rejects(callPage(1, () => 1, []), (e) => codeOf(e) === ERR.TAB_CLOSED);
});
