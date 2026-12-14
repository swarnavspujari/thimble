// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detachLeftovers, onKitConnect } from '../../../src/sw/kit-guard.js';
import { EXT_ID, EXT_ORIGIN, installFakeChrome } from './fake-chrome.js';

/** @param {{ name?: string, id?: string, url?: string }} [o] */
function fakePort(o = {}) {
  /** @type {any[]} */
  const log = [];
  /** @type {(m: unknown) => void} */
  let onMessage = () => undefined;
  /** @type {() => void} */
  let onDisconnect = () => undefined;
  const port = {
    name: o.name ?? 'kit',
    sender: { id: o.id ?? EXT_ID, url: o.url ?? `${EXT_ORIGIN}/src/kit/kit.html#abc` },
    disconnect: () => log.push('disconnect'),
    onMessage: { addListener: (/** @type {any} */ f) => { onMessage = f; } },
    onDisconnect: { addListener: (/** @type {any} */ f) => { onDisconnect = f; } },
  };
  return { port: /** @type {any} */ (port), log, message: (/** @type {unknown} */ m) => onMessage(m), disconnect: () => onDisconnect() };
}

const settle = () => new Promise((r) => setTimeout(r, 5));
const session = (/** @type {boolean} */ attached) => ({ nonce: 'n', tabId: 1, windowId: 10, url: 'u', title: 't', at: 1, attached });

test('a port that is not the kit page is disconnected at once', () => {
  installFakeChrome();
  for (const o of [{ name: 'other' }, { id: 'someone-else' }, { url: 'https://evil.example/kit.html' }, { url: `${EXT_ORIGIN}/src/popup/popup.html` }]) {
    const p = fakePort(o);
    onKitConnect(p.port);
    assert.deepEqual(p.log, ['disconnect'], JSON.stringify(o));
  }
  const noUrl = fakePort();
  noUrl.port.sender = { id: EXT_ID };
  onKitConnect(noUrl.port);
  assert.deepEqual(noUrl.log, ['disconnect']);
});

test('kit/attached and kit/detached set kitSession.attached for the kit tab only', async () => {
  const fake = installFakeChrome();
  fake.session['kitSession'] = session(false);
  const p = fakePort();
  onKitConnect(p.port);
  assert.deepEqual(p.log, []);
  p.message({ type: 'kit/attached', tabId: 2 });
  await settle();
  assert.equal(fake.session['kitSession'].attached, false, 'another tab is ignored');
  p.message({ type: 'kit/attached', tabId: 1 });
  await settle();
  assert.equal(fake.session['kitSession'].attached, true);
  p.message({ type: 'kit/detached', tabId: 1 });
  await settle();
  assert.equal(fake.session['kitSession'].attached, false);
  p.message('junk');
  p.message({ type: 'kit/attached', tabId: 'x' });
  await settle();
  assert.equal(fake.session['kitSession'].attached, false);
});

test('port disconnect with the debugger still attached detaches it and clears the flag', async () => {
  const fake = installFakeChrome();
  fake.session['kitSession'] = session(false);
  const p = fakePort();
  onKitConnect(p.port);
  p.message({ type: 'kit/attached', tabId: 1 });
  await settle();
  assert.equal(fake.session['kitSession'].attached, true);
  assert.deepEqual(fake.session['kitAttached'], [1]);
  p.disconnect();
  await settle();
  assert.deepEqual(fake.calls.find((c) => c.api === 'debugger.detach')?.args[0], { tabId: 1 });
  assert.equal(fake.session['kitSession'].attached, false);
  assert.deepEqual(fake.session['kitAttached'], []);
});

test('port disconnect when not attached detaches nothing; a failing detach is ignored', async () => {
  const fake = installFakeChrome();
  fake.session['kitSession'] = session(false);
  const p = fakePort();
  onKitConnect(p.port);
  p.disconnect();
  await settle();
  assert.equal(fake.calls.filter((c) => c.api === 'debugger.detach').length, 0);
  const q = fakePort();
  onKitConnect(q.port);
  q.message({ type: 'kit/attached', tabId: 1 });
  await settle();
  fake.chrome.debugger.detach = async () => { throw new Error('not attached'); };
  q.disconnect();
  await settle();
  assert.equal(fake.session['kitSession'].attached, false);
});

test('without the debugger permission chrome.debugger is missing and nothing throws', async () => {
  const fake = installFakeChrome();
  delete fake.chrome.debugger;
  fake.session['kitSession'] = session(false);
  const p = fakePort();
  onKitConnect(p.port);
  p.message({ type: 'kit/attached', tabId: 1 });
  await settle();
  p.disconnect();
  await settle();
  assert.equal(fake.session['kitSession'].attached, false);
});

test('security review LOW 2: closing the first kit window detaches its tab even after a second kit window opened', async () => {
  const fake = installFakeChrome();
  fake.session['kitSession'] = session(false);
  const first = fakePort();
  onKitConnect(first.port);
  first.message({ type: 'kit/attached', tabId: 1 });
  await settle();
  // A second kit window for tab 2 overwrites kitSession (pages.js openKit) and is not started.
  fake.session['kitSession'] = { ...session(false), nonce: 'm', tabId: 2 };
  const second = fakePort();
  onKitConnect(second.port);
  first.disconnect();
  await settle();
  assert.deepEqual(fake.calls.filter((c) => c.api === 'debugger.detach').map((c) => c.args[0]), [{ tabId: 1 }]);
  second.disconnect();
  await settle();
  assert.equal(fake.calls.filter((c) => c.api === 'debugger.detach').length, 1, 'the second window attached nothing');
});

test('security review LOW 2: at worker start, tabs a gone kit window left attached are detached', async () => {
  const fake = installFakeChrome();
  fake.session['kitAttached'] = [4, 5];
  assert.equal(await detachLeftovers(), 2);
  assert.deepEqual(fake.calls.filter((c) => c.api === 'debugger.detach').map((c) => c.args[0]), [{ tabId: 4 }, { tabId: 5 }]);
  assert.deepEqual(fake.session['kitAttached'], []);
  assert.equal(await detachLeftovers(), 0);
});
