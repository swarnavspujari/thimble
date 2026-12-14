// @ts-check
import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { LIMITS } from '../../../src/shared/constants.js';
import { ERR, ThimbleError, WARN } from '../../../src/shared/errors.js';
import { DEFAULT_SETTINGS } from '../../../src/shared/settings.js';
import { createCopy } from '../../../src/sw/copy.js';
import { frame, fakeConvert, installFakeChrome, quiet } from './fake-chrome.js';

const PICK_ID = '123e4567-e89b-12d3-a456-426614174000';
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

/** @param {import('./fake-chrome.js').Fake} fake @param {{ frames?: any[], toast?: any[] }} [o] */
function wire(fake, o = {}) {
  const toasts = o.toast ?? [];
  const frames = o.frames ?? [{ frameId: 0, documentId: 'd0', result: frame() }];
  fake.state.executeScript = (inj) => {
    if (inj.files) return [{ frameId: 0, documentId: 'd0' }];
    const src = String(inj.func);
    if (src.includes('toast')) {
      toasts.push(inj.args[0]);
      return [{ frameId: 0, result: null }];
    }
    if (src.includes('picker') || src.includes('gather')) return [{ frameId: 0, result: null }];
    // The page answers its tree as JSON text (page-access.js).
    return frames.map((r) => (r.result && typeof r.result === 'object' ? { ...r, result: JSON.stringify(r.result) } : r));
  };
  return toasts;
}

/** Fakes the clipboard of the worker. @param {boolean} works */
function clipboard(works) {
  /** @type {string[]} */
  const written = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { clipboard: { writeText: async (/** @type {string} */ t) => {
      if (!works) throw new Error('blocked');
      written.push(t);
    } } },
  });
  return written;
}

test('copy page: reads, converts, writes the clipboard, stores last, shows the toast, replies a summary', async () => {
  const fake = installFakeChrome();
  const written = clipboard(true);
  const toasts = wire(fake);
  const copy = createCopy({ convertPage: fakeConvert(), uuid, now: () => 1_700_000_000_000 });
  const summary = await copy.copyPage(1);
  assert.deepEqual(written, ['hello world']);
  assert.equal(summary.kind, 'page');
  assert.equal(summary.words, 2);
  assert.equal(summary.copied, true);
  assert.equal(summary.title, 'Example page');
  assert.equal(summary.at, '2023-11-14T22:13:20.000Z');
  const last = fake.session['last'];
  assert.equal(last.id, summary.id);
  assert.equal(last.tabId, 1);
  assert.equal(last.text, 'hello world');
  assert.deepEqual(last.options, { links: true, images: true, frontMatter: true, hideSecrets: true });
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].state, 'copied');
  assert.deepEqual(toasts[0].keys, { page: 'Alt+Shift+C', part: 'Alt+Shift+X' });
  assert.equal(toasts[0].sticky, false);
  assert.equal(fake.session['busy']?.['1'], undefined, 'the lock is released');
});

test('copy page passes the page options and the settings to convertPage', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  fake.local['settings'] = { ...DEFAULT_SETTINGS, links: false, hideSecrets: false };
  /** @type {any} */
  let seen;
  const convert = fakeConvert();
  const copy = createCopy({ convertPage: (i, o) => { seen = o; return convert(i, o); }, uuid });
  await copy.copyPage(1);
  assert.equal(seen.mode, 'page');
  assert.deepEqual(seen.render, { links: false, images: true, frontMatter: true, hideSecrets: false });
  assert.match(seen.clippedAt, /^\d{4}-\d\d-\d\dT.*Z$/);
});

test('copy page: showToast off means no toast after a good copy, but a blocked copy still shows one', async () => {
  const fake = installFakeChrome();
  fake.local['settings'] = { ...DEFAULT_SETTINGS, showToast: false };
  const toasts = wire(fake);
  clipboard(true);
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  await copy.copyPage(1);
  assert.equal(toasts.length, 0);
  clipboard(false);
  const summary = await copy.copyPage(1);
  assert.equal(summary.copied, false);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0].summary.copied, false);
});

test('copy page: a failed toast injection does not fail the copy', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  const base = fake.state.executeScript;
  fake.state.executeScript = (inj) => {
    if (inj.func && String(inj.func).includes('toast')) throw new Error('gone');
    return base(inj);
  };
  const summary = await createCopy({ convertPage: fakeConvert(), uuid }).copyPage(1);
  assert.equal(summary.words, 2);
});

test('copy page: a restricted URL is refused before anything is injected', async () => {
  const fake = installFakeChrome();
  wire(fake);
  fake.state.tabs[1].url = 'chrome://settings/';
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  await assert.rejects(copy.copyPage(1), (e) => e instanceof ThimbleError && e.code === ERR.RESTRICTED_PAGE);
  fake.state.tabs[1].url = 'file:///C:/a.html';
  await assert.rejects(copy.copyPage(1), (e) => e instanceof ThimbleError && e.code === ERR.FILE_ACCESS);
  fake.state.fileAccess = true;
  await copy.copyPage(1);
  fake.state.tabs[1].url = 'https://chromewebstore.google.com/detail/x';
  await assert.rejects(copy.copyPage(1), (e) => e instanceof ThimbleError && e.code === ERR.WEB_STORE);
  await assert.rejects(copy.copyPage(404), (e) => e instanceof ThimbleError && e.code === ERR.TAB_CLOSED);
});

test('copy page: a second copy of the same tab while one runs is E_BUSY, and the first still finishes', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  const results = await Promise.allSettled([copy.copyPage(1), copy.copyPage(1)]);
  const codes = results.map((r) => (r.status === 'rejected' ? r.reason.code : 'ok')).sort();
  assert.deepEqual(codes, [ERR.BUSY, 'ok']);
  await copy.copyPage(1);
});

test('copy page: the lock is released after an error', async () => {
  const fake = installFakeChrome();
  wire(fake, { frames: [{ frameId: 0, documentId: 'd0', result: frame({ root: { tag: 'body', ref: 0 } }) }] });
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  await assert.rejects(copy.copyPage(1), (e) => e instanceof ThimbleError && e.code === ERR.EMPTY);
  assert.deepEqual(fake.session['busy'], {});
});

test('copy page: no words becomes E_CANVAS_ONLY, E_PDF or E_EMPTY, in that order', async () => {
  const fake = installFakeChrome();
  const emptyFrame = frame({ root: { tag: 'body', ref: 0 } });
  /** @param {any} f @param {string[]} warnings */
  const run = (f, warnings) => {
    wire(fake, { frames: [{ frameId: 0, documentId: 'd0', result: f }] });
    return createCopy({ convertPage: fakeConvert({ warnings }), uuid }).copyPage(1);
  };
  await assert.rejects(run(emptyFrame, [WARN.CANVAS]), (/** @type {any} */ e) => e.code === ERR.CANVAS_ONLY);
  const pdf = frame({ root: { tag: 'body', ref: 0 }, stats: { ...frame().stats, pdf: true } });
  await assert.rejects(run(pdf, []), (/** @type {any} */ e) => e.code === ERR.PDF);
  await assert.rejects(run(pdf, [WARN.CANVAS]), (/** @type {any} */ e) => e.code === ERR.CANVAS_ONLY);
  await assert.rejects(run(emptyFrame, []), (/** @type {any} */ e) => e.code === ERR.EMPTY);
});

test('copy page: the clipboard failing gives copied false and keeps the text for the toast', async () => {
  const fake = installFakeChrome();
  clipboard(false);
  const toasts = wire(fake);
  const summary = await createCopy({ convertPage: fakeConvert(), uuid }).copyPage(1);
  assert.equal(summary.copied, false);
  assert.equal(fake.session['last'].text, 'hello world');
  assert.equal(toasts[0].summary.copied, false);
});

test('copy page: a copy too large for storage keeps the summary with W_NOT_STORED', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  const big = 'x'.repeat(LIMITS.maxStoredBytes + 1);
  wire(fake, { frames: [{ frameId: 0, documentId: 'd0', result: frame({ root: { tag: 'body', ref: 0, text: big } }) }] });
  const summary = await createCopy({ convertPage: fakeConvert(), uuid }).copyPage(1);
  assert.ok(summary.warnings.includes(WARN.NOT_STORED));
  assert.equal(fake.session['last'].doc, null);
  assert.equal(fake.session['last'].text, '');
  assert.ok(fake.session['last'].summary.warnings.includes(WARN.NOT_STORED));
});

test('copy page: a storage write error retries without the document; two errors still return the summary', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  fake.state.sessionSetFails = 0;
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  // busy.acquire and busy.release write too, so let the quota error hit the `last` write only.
  const set = fake.chrome.storage.session.set;
  let failLast = 1;
  fake.chrome.storage.session.set = async (/** @type {any} */ items) => {
    if ('last' in items && failLast-- > 0) throw new Error('QUOTA_BYTES');
    return set(items);
  };
  const summary = await copy.copyPage(1);
  assert.ok(summary.warnings.includes(WARN.NOT_STORED));
  assert.equal(fake.session['last'].doc, null);
  failLast = 2;
  delete fake.session['last'];
  const summary2 = await quiet(() => copy.copyPage(1));
  assert.ok(summary2.warnings.includes(WARN.NOT_STORED));
  assert.equal(summary2.words, 2);
  assert.equal(fake.session['last'], undefined);
});

test('copy page: gatherable follows the converter gather hint; counts become the summary', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake, { frames: [{ frameId: 0, documentId: 'd0', result: frame({ stats: { ...frame().stats, framesUnreadable: 2 } }) }] });
  const hint = { ref: 3, rows: 20, expected: 500, reason: 'aria-count' };
  const s = await createCopy({ convertPage: fakeConvert({ gather: hint, warnings: [WARN.ROWS_OFFSCREEN] }), uuid }).copyPage(1);
  assert.equal(s.gatherable, true);
  assert.equal(s.framesUnreadable, 2);
  assert.deepEqual(s.warnings, [WARN.ROWS_OFFSCREEN]);
});

test('copy part: the picker starts with a one-time ticket in storage, and onPicked copies', async () => {
  const fake = installFakeChrome();
  const written = clipboard(true);
  wire(fake);
  const copy = createCopy({ convertPage: fakeConvert(), uuid, now: () => 5_000 });
  await copy.startPicker(1);
  const cfgCall = fake.calls.map((c) => c.args[0]).find((a) => a.func && String(a.func).includes('picker'));
  const cfg = cfgCall.args[0];
  assert.deepEqual(fake.session['pick'], { tabId: 1, pickId: cfg.pickId, at: 5_000 });
  assert.deepEqual(Object.keys(cfg).sort(), ['keys', 'pickId', 'showToast', 'sticky']);
  const snapshot = {
    meta: { title: 'Part title' },
    parts: [{ tag: 'p', ref: 0, text: 'one two three' }, { tag: 'p', ref: 1, text: 'four' }],
    labels: ['Paragraph', 'Paragraph'],
    stats: frame().stats,
    viewport: frame().viewport,
  };
  const sender = { tab: { id: 1, url: 'https://example.com/a', title: 'T' }, frameId: 0 };
  const reply = await copy.onPicked({ pickId: cfg.pickId, snapshot }, /** @type {any} */ (sender));
  assert.equal(reply['ok'], true);
  const summary = /** @type {any} */ (reply['summary']);
  assert.equal(summary.kind, 'part');
  assert.equal(summary.parts, 2);
  assert.equal(summary.words, 4);
  assert.deepEqual(written, ['one two three\nfour']);
  assert.equal(fake.session['last'].summary.kind, 'part');
  assert.equal(fake.session['pick'], undefined, 'a ticket works once');
});

test('copy part: a worker restart between ui/copy-part and page/picked still copies (state is in storage)', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  await createCopy({ convertPage: fakeConvert(), uuid }).startPicker(1);
  const pickId = fake.session['pick'].pickId;
  const afterRestart = createCopy({ convertPage: fakeConvert(), uuid });
  const snapshot = { meta: {}, parts: [{ tag: 'p', ref: 0, text: 'kept' }], labels: ['P'], stats: frame().stats, viewport: frame().viewport };
  const reply = await afterRestart.onPicked({ pickId, snapshot }, /** @type {any} */ ({ tab: { id: 1 }, frameId: 0 }));
  assert.equal(/** @type {any} */ (reply['summary']).words, 1);
});

test('page/picked: wrong tab, wrong id, old ticket or no ticket is E_FORBIDDEN_SENDER and keeps nothing', async () => {
  const fake = installFakeChrome();
  const written = clipboard(true);
  wire(fake);
  let now = 1_000;
  const copy = createCopy({ convertPage: fakeConvert(), uuid, now: () => now });
  const snapshot = { meta: {}, parts: [{ tag: 'p', ref: 0, text: 'x y' }], labels: ['P'], stats: frame().stats, viewport: frame().viewport };
  /** @param {number} tabId @param {string} id */
  const send = (tabId, id) => copy.onPicked({ pickId: id, snapshot }, /** @type {any} */ ({ tab: { id: tabId }, frameId: 0 }));
  const forbidden = (/** @type {any} */ e) => e.code === ERR.FORBIDDEN_SENDER;
  await assert.rejects(send(1, PICK_ID), forbidden, 'no ticket');
  await copy.startPicker(1);
  const id = fake.session['pick'].pickId;
  await assert.rejects(send(2, id), forbidden, 'wrong tab');
  await assert.rejects(send(1, PICK_ID), forbidden, 'wrong id');
  now += LIMITS.pickTtlMs;
  await assert.rejects(send(1, id), forbidden, 'expired');
  assert.deepEqual(written, []);
  assert.equal(fake.session['last'], undefined);
});

test('page/picked: more parts than maxParts are cut; no words is E_EMPTY', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  /** @type {any} */
  let seen;
  const convert = fakeConvert();
  const copy = createCopy({ convertPage: (i, o) => { seen = i; return convert(i, o); }, uuid });
  await copy.startPicker(1);
  const parts = Array.from({ length: LIMITS.maxParts + 5 }, (_, i) => ({ tag: 'p', ref: i, text: 'w' }));
  const labels = parts.map(() => 'P');
  await copy.onPicked({ pickId: fake.session['pick'].pickId, snapshot: { meta: {}, parts, labels, stats: frame().stats, viewport: frame().viewport } }, /** @type {any} */ ({ tab: { id: 1 }, frameId: 0 }));
  assert.equal(seen[0].parts.length, LIMITS.maxParts);
  assert.equal(seen[0].labels.length, LIMITS.maxParts);
  await copy.startPicker(1);
  await assert.rejects(
    copy.onPicked({ pickId: fake.session['pick'].pickId, snapshot: { meta: {}, parts: [], labels: [] } }, /** @type {any} */ ({ tab: { id: 1 }, frameId: 0 })),
    (/** @type {any} */ e) => e.code === ERR.EMPTY,
  );
});

test('gather: ticket from the toast, then page/gathered converts with mode page', async () => {
  const fake = installFakeChrome();
  const written = clipboard(true);
  wire(fake);
  /** @type {any} */
  let opts;
  const convert = fakeConvert({ warnings: [WARN.ROWS_OFFSCREEN] });
  const copy = createCopy({ convertPage: (i, o) => { opts = o; return convert(i, o); }, uuid, now: () => 9_000 });
  const started = await copy.onGatherStart(/** @type {any} */ ({ tab: { id: 1 }, frameId: 0 }));
  const gatherId = /** @type {string} */ (started['gatherId']);
  assert.deepEqual(fake.session['gather'], { tabId: 1, gatherId, at: 9_000 });
  const snapshot = frame({ gather: { ref: 2, rows: 87, expected: null, reason: 'window' } });
  const reply = await copy.onGathered({ gatherId, snapshot }, /** @type {any} */ ({ tab: { id: 1, url: 'https://example.com/a' }, frameId: 0 }));
  const summary = /** @type {any} */ (reply['summary']);
  assert.equal(opts.mode, 'page');
  assert.equal(summary.kind, 'gather');
  assert.equal(summary.rows, 87);
  assert.equal(summary.gatherable, false);
  assert.deepEqual(summary.warnings, []);
  assert.deepEqual(written, ['hello world']);
  await assert.rejects(copy.onGathered({ gatherId, snapshot }, /** @type {any} */ ({ tab: { id: 1 }, frameId: 0 })), (/** @type {any} */ e) => e.code === ERR.FORBIDDEN_SENDER);
});

test('gather from an extension page injects and stores the ticket', async () => {
  const fake = installFakeChrome();
  wire(fake);
  const copy = createCopy({ convertPage: fakeConvert(), uuid, now: () => 3 });
  await copy.startGather(1);
  const call = fake.calls.map((c) => c.args[0]).find((a) => a.func && String(a.func).includes('gather'));
  assert.equal(call.args[0].gatherId, fake.session['gather'].gatherId);
});

test('page/get-last-text answers only the tab and the copy id of the last copy', async () => {
  const fake = installFakeChrome();
  clipboard(true);
  wire(fake);
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  await assert.rejects(copy.getLastText({ copyId: PICK_ID }, /** @type {any} */ ({ tab: { id: 1 } })), (/** @type {any} */ e) => e.code === ERR.NOTHING_COPIED);
  const summary = await copy.copyPage(1);
  const ok = await copy.getLastText({ copyId: summary.id }, /** @type {any} */ ({ tab: { id: 1 } }));
  assert.equal(ok['text'], 'hello world');
  await assert.rejects(copy.getLastText({ copyId: summary.id }, /** @type {any} */ ({ tab: { id: 2 } })), (/** @type {any} */ e) => e.code === ERR.FORBIDDEN_SENDER);
  await assert.rejects(copy.getLastText({ copyId: PICK_ID }, /** @type {any} */ ({ tab: { id: 1 } })), (/** @type {any} */ e) => e.code === ERR.FORBIDDEN_SENDER);
  fake.session['last'].text = '';
  await assert.rejects(copy.getLastText({ copyId: summary.id }, /** @type {any} */ ({ tab: { id: 1 } })), (/** @type {any} */ e) => e.code === ERR.STORAGE);
});

test('command errors: restricted pages get the badge, readable pages get an error toast, E_BUSY is silent', async (t) => {
  t.after(() => mock.timers.reset());
  mock.timers.enable({ apis: ['setTimeout'] });
  const fake = installFakeChrome();
  const toasts = wire(fake);
  const copy = createCopy({ convertPage: fakeConvert(), uuid });
  await quiet(async () => {
    await copy.reportCommandError(1, new ThimbleError(ERR.RESTRICTED_PAGE));
    assert.equal(fake.state.badge[1], '!');
    assert.equal(toasts.length, 0);
    fake.state.badge[1] = '';
    await copy.reportCommandError(1, new ThimbleError(ERR.BUSY));
    assert.equal(fake.state.badge[1], '');
    assert.equal(toasts.length, 0);
    await copy.reportCommandError(1, new ThimbleError(ERR.EMPTY));
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].state, 'error');
    assert.equal(toasts[0].errorCode, ERR.EMPTY);
    assert.equal(fake.state.badge[1], '');
    // The toast cannot be shown: fall back to the badge.
    fake.state.executeScript = () => { throw new Error('gone'); };
    await copy.reportCommandError(1, new ThimbleError(ERR.PAGE_TIMEOUT));
    assert.equal(fake.state.badge[1], '!');
    // A raw error is E_INTERNAL, never its own text.
    fake.state.badge[1] = '';
    await copy.reportCommandError(1, new Error('secret detail'));
    assert.equal(fake.state.title[1], 'Something went wrong inside Thimble. Try again.');
  });
});
