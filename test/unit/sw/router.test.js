// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ERR, ThimbleError } from '../../../src/shared/errors.js';
import { MSG, SCHEMA, makeMessage, ok } from '../../../src/shared/protocol.js';
import { createHandlers, createRouter } from '../../../src/sw/router.js';
import { EXT_ID, EXT_ORIGIN, quiet } from './fake-chrome.js';

const ENV = { extensionId: EXT_ID, extensionOrigin: EXT_ORIGIN };
const UUID = '123e4567-e89b-12d3-a456-426614174000';
const POPUP = { id: EXT_ID, url: `${EXT_ORIGIN}/src/popup/popup.html` };
/** @type {any} */
const PAGE = { id: EXT_ID, url: 'https://example.com/', tab: { id: 9, index: 1 }, frameId: 0 };

/** Records every call the handlers make. */
function deps() {
  /** @type {any[]} */
  const calls = [];
  /** @param {string} name @param {any} [value] */
  const rec = (name, value) => async (/** @type {any[]} */ ...a) => { calls.push([name, ...a]); return value; };
  return {
    calls,
    d: {
      copyPage: rec('copyPage', { id: 's' }),
      startPicker: rec('startPicker'),
      startGather: rec('startGather'),
      onPicked: rec('onPicked', ok({ summary: { id: 'p' } })),
      onGatherStart: rec('onGatherStart', ok({ gatherId: UUID })),
      onGathered: rec('onGathered', ok({ summary: { id: 'g' } })),
      getLastText: rec('getLastText', ok({ text: 'hi' })),
      openKit: rec('openKit'),
      openResult: rec('openResult'),
      writeText: rec('writeText', true),
    },
  };
}

/** @param {ReturnType<typeof createRouter>} router @param {any} msg @param {any} sender */
function send(router, msg, sender) {
  return new Promise((resolve) => {
    const keep = router(msg, sender, resolve);
    if (!keep) queueMicrotask(() => resolve('NO_REPLY'));
  });
}

/** One valid message of each type and its sender. @type {Record<string, [Record<string, unknown>, any]>} */
const CASES = {
  'ui/copy-page': [{ tabId: 3 }, POPUP],
  'ui/copy-part': [{ tabId: 3 }, POPUP],
  'ui/gather': [{ tabId: 3 }, POPUP],
  'ui/open-kit': [{ tabId: 3 }, POPUP],
  'ui/write-clipboard': [{ text: 'abc' }, POPUP],
  'page/picked': [{ pickId: UUID, snapshot: {} }, PAGE],
  'page/gather-start': [{}, PAGE],
  'page/gathered': [{ gatherId: UUID, snapshot: {} }, PAGE],
  'page/open-result': [{}, PAGE],
  'page/open-kit': [{}, PAGE],
  'page/get-last-text': [{ copyId: UUID }, PAGE],
};

test('every message type of the schema has a handler and a valid case here', () => {
  const { d } = deps();
  const handlers = createHandlers(d);
  assert.deepEqual(Object.keys(handlers).sort(), Object.values(MSG).sort());
  assert.deepEqual(Object.keys(CASES).sort(), Object.keys(SCHEMA).sort());
});

test('each type dispatches to its handler and replies { ok: true, ...data }', async () => {
  for (const [type, [fields, sender]] of Object.entries(CASES)) {
    const { d, calls } = deps();
    const router = createRouter(createHandlers(d), ENV);
    const reply = /** @type {any} */ (await send(router, makeMessage(type, fields), sender));
    assert.equal(reply.ok, true, type);
    assert.equal(calls.length, 1, `${type} called one handler`);
  }
});

test('reply data: summary, copied flag, gather id, text', async () => {
  const { d } = deps();
  const router = createRouter(createHandlers(d), ENV);
  assert.deepEqual(await send(router, makeMessage('ui/copy-page', { tabId: 1 }), POPUP), { ok: true, summary: { id: 's' } });
  assert.deepEqual(await send(router, makeMessage('ui/write-clipboard', { text: 'x' }), POPUP), { ok: true, copied: true });
  assert.deepEqual(await send(router, makeMessage('page/gather-start'), PAGE), { ok: true, gatherId: UUID });
  assert.deepEqual(await send(router, makeMessage('ui/copy-part', { tabId: 1 }), POPUP), { ok: true });
});

test('page messages pass the sender tab on', async () => {
  const { d, calls } = deps();
  const router = createRouter(createHandlers(d), ENV);
  await send(router, makeMessage('page/open-result'), PAGE);
  await send(router, makeMessage('page/open-kit'), PAGE);
  assert.deepEqual(calls[0], ['openResult', PAGE.tab]);
  assert.deepEqual(calls[1], ['openKit', 9]);
});

test('an unknown sender is ignored without a reply', async () => {
  const { d, calls } = deps();
  const router = createRouter(createHandlers(d), ENV);
  assert.equal(await send(router, makeMessage('ui/copy-page', { tabId: 1 }), { id: 'other', url: 'https://x.test/' }), 'NO_REPLY');
  assert.equal(await send(router, makeMessage('ui/copy-page', { tabId: 1 }), { id: EXT_ID }), 'NO_REPLY');
  assert.equal(calls.length, 0);
});

test('a bad message or a wrong sender gets its error and runs no handler', async () => {
  const { d, calls } = deps();
  const router = createRouter(createHandlers(d), ENV);
  /** @type {any} */
  const bad = await send(router, makeMessage('ui/copy-page', { tabId: 'x' }), POPUP);
  assert.equal(bad.error.code, ERR.BAD_MESSAGE);
  /** @type {any} */
  const extra = await send(router, makeMessage('ui/copy-page', { tabId: 1, more: 1 }), POPUP);
  assert.equal(extra.error.code, ERR.BAD_MESSAGE);
  /** @type {any} */
  const wrong = await send(router, makeMessage('ui/copy-page', { tabId: 1 }), PAGE);
  assert.equal(wrong.error.code, ERR.FORBIDDEN_SENDER);
  /** @type {any} */
  const nothing = await send(router, null, POPUP);
  assert.equal(nothing.error.code, ERR.BAD_MESSAGE);
  assert.equal(calls.length, 0);
});

test('a ThimbleError becomes { ok: false, error }, a raw error becomes E_INTERNAL without its text', async () => {
  const { d } = deps();
  d.copyPage = async () => { throw new ThimbleError(ERR.RESTRICTED_PAGE); };
  d.startPicker = async () => { throw new Error('secret https://private.example/page'); };
  const router = createRouter(createHandlers(d), ENV);
  await quiet(async () => {
    /** @type {any} */
    const a = await send(router, makeMessage('ui/copy-page', { tabId: 1 }), POPUP);
    assert.deepEqual(a, { ok: false, error: { code: ERR.RESTRICTED_PAGE, message: 'Chrome does not let extensions read this page.' } });
    /** @type {any} */
    const b = await send(router, makeMessage('ui/copy-part', { tabId: 1 }), POPUP);
    assert.equal(b.error.code, ERR.INTERNAL);
    assert.equal(JSON.stringify(b).includes('private'), false);
  });
});

test('a handler that throws synchronously is answered, and the router replies once', async () => {
  const { d } = deps();
  d.openKit = () => { throw new ThimbleError(ERR.TAB_CLOSED); };
  const router = createRouter(createHandlers(d), ENV);
  let replies = 0;
  const reply = await quiet(() => new Promise((resolve) => {
    router(makeMessage('ui/open-kit', { tabId: 1 }), POPUP, (r) => { replies += 1; resolve(r); });
  }));
  await new Promise((r) => setImmediate(r));
  assert.equal(replies, 1);
  assert.equal(/** @type {any} */ (reply).error.code, ERR.TAB_CLOSED);
});

test('the router keeps the channel open (returns true) for accepted messages only', () => {
  const { d } = deps();
  const router = createRouter(createHandlers(d), ENV);
  assert.equal(router(makeMessage('ui/copy-page', { tabId: 1 }), POPUP, () => undefined), true);
  assert.equal(router(makeMessage('ui/copy-page', { tabId: 1 }), PAGE, () => undefined), false);
  assert.equal(router({}, { id: 'x' }, () => undefined), false);
});

test('page messages without a sender tab id are refused by the handler', async () => {
  const { d } = deps();
  const router = createRouter(createHandlers(d), ENV);
  // routeCheck already needs sender.tab for kind "page"; this is the second line of defence.
  const handlers = createHandlers(d);
  await assert.rejects(
    Promise.resolve(handlers[MSG.PAGE_OPEN_KIT]?.({}, /** @type {any} */ ({ id: EXT_ID }))),
    (e) => e instanceof ThimbleError && e.code === ERR.FORBIDDEN_SENDER,
  );
  assert.ok(router);
});
