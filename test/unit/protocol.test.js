// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LIMITS } from '../../src/shared/constants.js';
import { ERR, ERROR_TEXT } from '../../src/shared/errors.js';
import {
  KIT_PORT,
  MSG,
  PROTOCOL_VERSION,
  SCHEMA,
  TARGET_SW,
  fail,
  makeMessage,
  ok,
  routeCheck,
  senderKind,
} from '../../src/shared/protocol.js';

const ID = 'abcdefghijklmnopabcdefghijklmnop';
const ORIGIN = `chrome-extension://${ID}`;
const ENV = { extensionId: ID, extensionOrigin: ORIGIN };
const UUID = '123e4567-e89b-12d3-a456-426614174000';

/** @type {Record<string, any>} */
const SENDERS = {
  popup: { id: ID, url: `${ORIGIN}/src/popup/popup.html` },
  result: { id: ID, url: `${ORIGIN}/src/result/result.html?id=${UUID}`, tab: { id: 5 }, frameId: 0 },
  kit: { id: ID, url: `${ORIGIN}/src/kit/kit.html#${UUID}`, tab: { id: 6 }, frameId: 0 },
  options: { id: ID, url: `${ORIGIN}/src/options/options.html`, tab: { id: 7 }, frameId: 0 },
  welcome: { id: ID, url: `${ORIGIN}/src/welcome/welcome.html`, tab: { id: 8 }, frameId: 0 },
  page: { id: ID, url: 'https://example.com/a', tab: { id: 9 }, frameId: 0 },
};

/** A valid message of each type: the fields the row of section 3 lists. */
/** @type {Record<string, Record<string, unknown>>} */
const VALID = {
  'ui/copy-page': { tabId: 3 },
  'ui/copy-part': { tabId: 3 },
  'ui/gather': { tabId: 3 },
  'ui/open-kit': { tabId: 3 },
  'ui/write-clipboard': { text: 'hello' },
  'page/picked': { pickId: UUID, snapshot: { parts: [] } },
  'page/gather-start': {},
  'page/gathered': { gatherId: UUID, snapshot: { root: {} } },
  'page/open-result': {},
  'page/open-kit': {},
  'page/get-last-text': { copyId: UUID },
};

/** One wrong value per field name. */
/** @type {Record<string, unknown[]>} */
const WRONG = {
  tabId: ['3', -1, 1.5, null, NaN],
  text: [5, null, 'x'.repeat(LIMITS.maxOutputChars + 1)],
  pickId: ['abc', 5, UUID.toUpperCase(), UUID + 'x'],
  gatherId: ['abc', 5, null],
  copyId: ['abc', 5, null],
  snapshot: ['x', 5, null, [], undefined],
};

test('every row of section 3 has a schema entry, and the other way round', () => {
  assert.deepEqual(Object.keys(SCHEMA).sort(), Object.keys(VALID).sort());
  assert.deepEqual(Object.values(MSG).sort(), Object.keys(VALID).sort());
});

test('makeMessage, ok and fail build the envelope and the replies', () => {
  assert.deepEqual(makeMessage(MSG.UI_COPY_PAGE, { tabId: 1 }), {
    v: PROTOCOL_VERSION, target: TARGET_SW, type: 'ui/copy-page', tabId: 1,
  });
  assert.equal(PROTOCOL_VERSION, 1);
  assert.equal(TARGET_SW, 'sw');
  assert.equal(KIT_PORT, 'kit');
  assert.deepEqual(ok(), { ok: true });
  assert.deepEqual(ok({ copied: true }), { ok: true, copied: true });
  assert.deepEqual(fail(ERR.EMPTY), { ok: false, error: { code: 'E_EMPTY', message: ERROR_TEXT.E_EMPTY } });
  assert.deepEqual(fail('E_X', 'm'), { ok: false, error: { code: 'E_X', message: 'm' } });
  assert.equal(fail('E_UNKNOWN').error.message, ERROR_TEXT.E_INTERNAL);
});

test('senderKind: each extension page, by folder', () => {
  for (const kind of ['popup', 'result', 'kit', 'options', 'welcome']) {
    assert.equal(senderKind(SENDERS[kind], ENV), kind);
  }
});

test('senderKind: a web page is "page" only for the top frame of a tab', () => {
  assert.equal(senderKind(SENDERS.page, ENV), 'page');
  assert.equal(senderKind({ ...SENDERS.page, frameId: 3 }, ENV), 'unknown');
  assert.equal(senderKind({ ...SENDERS.page, tab: undefined }, ENV), 'unknown');
  assert.equal(senderKind({ ...SENDERS.page, frameId: undefined }, ENV), 'unknown');
});

test('senderKind: other extensions, other pages of this extension and junk are unknown', () => {
  assert.equal(senderKind({ ...SENDERS.popup, id: 'other' }, ENV), 'unknown');
  assert.equal(senderKind({ ...SENDERS.page, id: 'other' }, ENV), 'unknown');
  assert.equal(senderKind({ ...SENDERS.page, id: undefined }, ENV), 'unknown');
  // The worker's own URL and a non-page file of this extension.
  assert.equal(senderKind({ id: ID, url: `${ORIGIN}/src/sw/sw.js`, tab: { id: 1 }, frameId: 0 }, ENV), 'unknown');
  assert.equal(senderKind({ id: ID, url: `${ORIGIN}/src/popup`, tab: { id: 1 }, frameId: 0 }, ENV), 'unknown');
  // A web page cannot pose as a folder of the extension.
  assert.equal(
    senderKind({ id: ID, url: `https://evil.test/${ORIGIN}/src/popup/popup.html`, tab: { id: 1 }, frameId: 0 }, ENV),
    'page',
  );
  assert.equal(
    senderKind({ id: ID, url: `${ORIGIN}.evil.test/src/popup/popup.html` }, ENV),
    'unknown',
  );
  for (const bad of [null, undefined, 5, 'x', {}]) assert.equal(senderKind(bad, ENV), 'unknown');
  assert.equal(senderKind(SENDERS.popup, { extensionId: '', extensionOrigin: '' }), 'unknown');
});

for (const [type, fields] of Object.entries(VALID)) {
  const spec = /** @type {Record<string, { from: string[] }>} */ (/** @type {unknown} */ (SCHEMA))[type];
  assert.ok(spec);

  test(`${type}: accepted from each allowed sender`, () => {
    for (const from of spec.from) {
      assert.equal(routeCheck(makeMessage(type, fields), SENDERS[from], ENV), 'ok', `${type} from ${from}`);
    }
  });

  test(`${type}: refused from every other sender kind`, () => {
    const others = Object.keys(SENDERS).filter((kind) => !spec.from.includes(kind));
    assert.ok(others.length > 0);
    for (const from of others) {
      assert.deepEqual(
        routeCheck(makeMessage(type, fields), SENDERS[from], ENV),
        fail(ERR.FORBIDDEN_SENDER),
        `${type} from ${from}`,
      );
    }
  });

  test(`${type}: one extra field is E_BAD_MESSAGE`, () => {
    const sender = SENDERS[spec.from[0] ?? 'popup'];
    assert.deepEqual(routeCheck(makeMessage(type, { ...fields, extra: 1 }), sender, ENV), fail(ERR.BAD_MESSAGE));
  });

  test(`${type}: a missing or wrongly typed field is E_BAD_MESSAGE`, () => {
    const sender = SENDERS[spec.from[0] ?? 'popup'];
    for (const name of Object.keys(fields)) {
      const { [name]: _gone, ...rest } = fields;
      assert.deepEqual(routeCheck(makeMessage(type, rest), sender, ENV), fail(ERR.BAD_MESSAGE), `${name} missing`);
      for (const value of WRONG[name] ?? []) {
        assert.deepEqual(
          routeCheck(makeMessage(type, { ...fields, [name]: value }), sender, ENV),
          fail(ERR.BAD_MESSAGE),
          `${name} = ${String(value).slice(0, 20)}`,
        );
      }
    }
  });
}

test('the envelope: not an object, wrong version, wrong target, unknown type', () => {
  const sender = SENDERS.popup;
  for (const msg of [null, undefined, 5, 'ui/copy-page', [], [1]]) {
    assert.deepEqual(routeCheck(msg, sender, ENV), fail(ERR.BAD_MESSAGE));
  }
  const base = makeMessage('ui/copy-page', { tabId: 1 });
  assert.equal(routeCheck(base, sender, ENV), 'ok');
  assert.deepEqual(routeCheck({ ...base, v: 2 }, sender, ENV), fail(ERR.BAD_MESSAGE));
  assert.deepEqual(routeCheck({ ...base, v: '1' }, sender, ENV), fail(ERR.BAD_MESSAGE));
  assert.deepEqual(routeCheck({ ...base, target: 'page' }, sender, ENV), fail(ERR.BAD_MESSAGE));
  assert.deepEqual(routeCheck({ ...base, type: 'ui/nope' }, sender, ENV), fail(ERR.BAD_MESSAGE));
  assert.deepEqual(routeCheck({ ...base, type: 5 }, sender, ENV), fail(ERR.BAD_MESSAGE));
  assert.deepEqual(routeCheck({ ...base, type: 'toString' }, sender, ENV), fail(ERR.BAD_MESSAGE));
  assert.deepEqual(routeCheck({ ...base, type: '__proto__' }, sender, ENV), fail(ERR.BAD_MESSAGE));
  const { type: _type, ...noType } = base;
  assert.deepEqual(routeCheck(noType, sender, ENV), fail(ERR.BAD_MESSAGE));
});

test('an unknown sender is ignored without a reply, whatever the message', () => {
  const msg = makeMessage('ui/copy-page', { tabId: 1 });
  assert.equal(routeCheck(msg, { id: 'other', url: `${ORIGIN}/src/popup/popup.html` }, ENV), null);
  assert.equal(routeCheck(msg, {}, ENV), null);
  assert.equal(routeCheck(null, {}, ENV), null);
  assert.equal(routeCheck(msg, { ...SENDERS.page, frameId: 2 }, ENV), null);
});

test('text at the limit is accepted, one over is not', () => {
  const sender = SENDERS.popup;
  assert.equal(routeCheck(makeMessage('ui/write-clipboard', { text: 'x'.repeat(LIMITS.maxOutputChars) }), sender, ENV), 'ok');
  assert.deepEqual(
    routeCheck(makeMessage('ui/write-clipboard', { text: 'x'.repeat(LIMITS.maxOutputChars + 1) }), sender, ENV),
    fail(ERR.BAD_MESSAGE),
  );
});
