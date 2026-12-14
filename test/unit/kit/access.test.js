// @ts-check
// Page access on the kit page: a "no" is not the same as a browser that cannot ask (Brave, from the
// small window), and "Open in a tab" moves the same kit page into a normal tab.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { askForAccess, hostedInPopup, openKitInTab } from '../../../src/kit/access.js';
import { onKitConnect } from '../../../src/sw/kit-guard.js';
import { classifyUrl } from '../../../src/shared/urls.js';
import { EXT_ID, EXT_ORIGIN, installFakeChrome } from '../sw/fake-chrome.js';

const NONCE = '123e4567-e89b-12d3-a456-426614174000';
const KIT_URL = `${EXT_ORIGIN}/src/kit/kit.html#${NONCE}`;

/** @param {() => Promise<boolean>} request @param {{ type?: string, id?: number }} [win] */
function install(request, win = { type: 'popup', id: 55 }) {
  const fake = installFakeChrome();
  fake.chrome.permissions = { request: async (/** @type {any} */ o) => { fake.calls.push({ api: 'permissions.request', args: [o] }); return request(); } };
  fake.chrome.windows.getCurrent = async () => win;
  fake.chrome.windows.remove = async (/** @type {number} */ id) => { fake.calls.push({ api: 'windows.remove', args: [id] }); };
  fake.chrome.windows.update = async (/** @type {number} */ id, /** @type {any} */ o) => { fake.calls.push({ api: 'windows.update', args: [id, o] }); };
  return fake;
}

/** @param {() => Promise<boolean>} request */
async function ask(request) {
  const fake = install(request);
  /** @type {string[]} */
  const seen = [];
  await askForAccess({
    onGranted: () => seen.push('granted'),
    onDeclined: () => seen.push('declined'),
    onUnavailable: (m) => seen.push(`unavailable:${m}`),
  });
  return { fake, seen };
}

test('the request names the debugger permission and nothing else', async () => {
  const { fake } = await ask(async () => true);
  assert.deepEqual(fake.calls.find((c) => c.api === 'permissions.request')?.args[0], { permissions: ['debugger'] });
});

test('granted goes to the checklist, "no" goes to the declined screen', async () => {
  assert.deepEqual((await ask(async () => true)).seen, ['granted']);
  assert.deepEqual((await ask(async () => false)).seen, ['declined']);
});

test('a rejected request is "the browser could not ask", with the browser message', async () => {
  const { seen } = await ask(async () => { throw new Error('This function must be called during a user gesture'); });
  assert.deepEqual(seen, ['unavailable:This function must be called during a user gesture']);
});

test('a request that throws at once, and a rejection that is not an Error, are also "could not ask"', async () => {
  const fake = install(async () => true);
  fake.chrome.permissions.request = () => { throw new TypeError('bad call'); };
  /** @type {string[]} */
  const seen = [];
  const handlers = { onGranted: () => seen.push('granted'), onDeclined: () => seen.push('declined'), onUnavailable: (/** @type {string} */ m) => seen.push(`unavailable:${m}`) };
  await askForAccess(handlers);
  fake.chrome.permissions.request = () => Promise.reject('plain text');
  await askForAccess(handlers);
  fake.chrome.permissions.request = () => Promise.reject(undefined);
  await askForAccess(handlers);
  assert.deepEqual(seen, ['unavailable:bad call', 'unavailable:plain text', 'unavailable:']);
});

test('a long browser message is cut for the caption', async () => {
  const { seen } = await ask(async () => { throw new Error(`x${' y'.repeat(400)}`); });
  assert.ok(seen[0] && seen[0].length <= 'unavailable:'.length + 200, seen[0]?.length.toString());
});

test('hostedInPopup: popup yes, tab no, unknown no', async () => {
  install(async () => true, { type: 'popup' });
  assert.equal(await hostedInPopup(), true);
  install(async () => true, { type: 'normal' });
  assert.equal(await hostedInPopup(), false);
  const fake = install(async () => true);
  fake.chrome.windows.getCurrent = async () => { throw new Error('no window'); };
  assert.equal(await hostedInPopup(), false);
});

test('"Open in a tab" opens the same address next to the target tab, active, then closes the popup', async () => {
  const fake = install(async () => true);
  await openKitInTab(KIT_URL, 1);
  const created = fake.calls.filter((c) => c.api === 'tabs.create');
  assert.equal(created.length, 1);
  assert.deepEqual(created[0]?.args[0], { url: KIT_URL, active: true, windowId: 10, index: 3, openerTabId: 1 });
  assert.ok(created[0]?.args[0].url.endsWith(`#${NONCE}`), 'same nonce');
  assert.deepEqual(fake.calls.filter((c) => c.api === 'windows.remove').map((c) => c.args[0]), [55]);
  assert.deepEqual(fake.calls.find((c) => c.api === 'windows.update')?.args, [10, { focused: true }]);
  const order = fake.calls.map((c) => c.api);
  assert.ok(order.indexOf('tabs.create') < order.indexOf('windows.remove'), 'the tab exists before the popup goes');
});

test('"Open in a tab" with the target tab gone still opens the page (it shows the error itself)', async () => {
  const fake = install(async () => true);
  await openKitInTab(KIT_URL, 404);
  assert.deepEqual(fake.calls.find((c) => c.api === 'tabs.create')?.args[0], { url: KIT_URL, active: true });
  assert.equal(fake.calls.filter((c) => c.api === 'windows.remove').length, 1);
});

test('if the tab cannot be created, the popup stays open and the call rejects', async () => {
  const fake = install(async () => true);
  fake.chrome.tabs.create = async () => { throw new Error('no'); };
  await assert.rejects(openKitInTab(KIT_URL, 1));
  assert.equal(fake.calls.filter((c) => c.api === 'windows.remove').length, 0);
});

test('a kit page already in a tab never closes a window', async () => {
  const fake = install(async () => true, { type: 'normal', id: 10 });
  await openKitInTab(KIT_URL, 1);
  assert.equal(fake.calls.filter((c) => c.api === 'windows.remove').length, 0);
});

/** @param {Record<string, unknown>} sender */
function fakePort(sender) {
  /** @type {string[]} */
  const log = [];
  /** @type {(m: unknown) => void} */
  let onMessage = () => undefined;
  /** @type {() => void} */
  let onDisconnect = () => undefined;
  const port = {
    name: 'kit',
    sender,
    disconnect: () => log.push('disconnect'),
    onMessage: { addListener: (/** @type {any} */ f) => { onMessage = f; } },
    onDisconnect: { addListener: (/** @type {any} */ f) => { onDisconnect = f; } },
  };
  return { port: /** @type {any} */ (port), log, message: (/** @type {unknown} */ m) => onMessage(m), disconnect: () => onDisconnect() };
}
const settle = () => new Promise((r) => setTimeout(r, 5));

test('a kit page hosted in a normal tab passes the guard and its tab is detached when it goes away', async () => {
  const fake = install(async () => true);
  fake.session['kitSession'] = { nonce: NONCE, tabId: 1, windowId: 10, url: 'https://example.com/a', title: 't', at: 1, attached: false };
  // As Chrome and Brave report a port from an extension page in a tab: sender.tab is the kit tab.
  const p = fakePort({ id: EXT_ID, url: KIT_URL, tab: { id: 99, windowId: 10, index: 3 }, frameId: 0 });
  onKitConnect(p.port);
  assert.deepEqual(p.log, [], 'not disconnected');
  p.message({ type: 'kit/attached', tabId: 1 });
  await settle();
  assert.equal(fake.session['kitSession'].attached, true);
  p.disconnect();
  await settle();
  assert.deepEqual(fake.calls.find((c) => c.api === 'debugger.detach')?.args[0], { tabId: 1 });
  assert.equal(fake.session['kitSession'].attached, false);
});

test('the kit tab itself can never be the capture target: its own address is a restricted page', () => {
  assert.equal(classifyUrl(KIT_URL, false), 'E_RESTRICTED_PAGE');
  assert.equal(classifyUrl(KIT_URL, true), 'E_RESTRICTED_PAGE');
});
