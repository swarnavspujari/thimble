// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildErrorsJsonl, networkErrors } from '../../../src/lib/kit/errors-log.js';
import { bodyCandidates, buildHar, createBodyBudget, isTextMime } from '../../../src/lib/kit/har.js';
import { createRecorder } from '../../../src/lib/kit/recorder.js';
import { createRedactor } from '../../../src/lib/kit/redact.js';

const T0 = 1_000; // CDP monotonic seconds

/** A recorder fed with one XHR, one image, one redirect and one failure. */
function sampleRecorder() {
  const rec = createRecorder();
  rec.onEvent('Network.requestWillBeSent', {
    requestId: '1', type: 'Document', frameId: 'TOP', timestamp: T0, wallTime: 1_765_000_000,
    request: { url: 'https://shop.example/p', method: 'GET', headers: { Accept: 'text/html' } },
  });
  rec.onEvent('Network.responseReceived', {
    requestId: '1', type: 'Document',
    response: { status: 200, statusText: 'OK', headers: { 'Content-Type': 'text/html' }, mimeType: 'text/html', protocol: 'h2',
      timing: { requestTime: T0, dnsStart: 0, dnsEnd: 1, connectStart: 1, connectEnd: 5, sslStart: 2, sslEnd: 5, sendStart: 5, sendEnd: 6, receiveHeadersEnd: 30 } },
  });
  rec.onEvent('Network.loadingFinished', { requestId: '1', timestamp: T0 + 0.05, encodedDataLength: 5000 });
  rec.onEvent('Network.requestWillBeSent', {
    requestId: '2', type: 'XHR', frameId: 'TOP', timestamp: T0 + 0.1, wallTime: 1_765_000_000.1,
    request: { url: 'https://shop.example/api/cart?token=abc', method: 'POST', postData: '{"password":"x","q":1}',
      headers: { Authorization: 'Bearer abcdefghijklmnopqrstuvwxyz', 'Content-Type': 'application/json' } },
  });
  rec.onEvent('Network.responseReceived', {
    requestId: '2', type: 'XHR',
    response: { status: 200, statusText: 'OK', headers: { 'Set-Cookie': 'sid=1' }, mimeType: 'application/json', protocol: 'http/1.1' },
  });
  rec.onEvent('Network.loadingFinished', { requestId: '2', timestamp: T0 + 0.2, encodedDataLength: 120 });
  rec.onEvent('Network.requestWillBeSent', {
    requestId: '3', type: 'Image', frameId: 'TOP', timestamp: T0 + 0.3, wallTime: 1_765_000_000.3,
    request: { url: 'https://shop.example/old.png', method: 'GET', headers: {} },
  });
  rec.onEvent('Network.requestWillBeSent', {
    requestId: '3', type: 'Image', frameId: 'TOP', timestamp: T0 + 0.35, wallTime: 1_765_000_000.35,
    request: { url: 'https://cdn.example/new.png', method: 'GET', headers: {} },
    redirectResponse: { status: 301, statusText: 'Moved', headers: { Location: 'https://cdn.example/new.png' }, mimeType: '' },
  });
  rec.onEvent('Network.responseReceived', { requestId: '3', type: 'Image', response: { status: 200, headers: {}, mimeType: 'image/png' } });
  rec.onEvent('Network.loadingFinished', { requestId: '3', timestamp: T0 + 0.4, encodedDataLength: 9000 });
  rec.onEvent('Network.requestWillBeSent', {
    requestId: '4', type: 'Fetch', frameId: 'TOP', timestamp: T0 + 0.5, wallTime: 1_765_000_000.5,
    request: { url: 'https://shop.example/api/missing', method: 'GET', headers: {} },
  });
  rec.onEvent('Network.responseReceived', { requestId: '4', type: 'Fetch', response: { status: 404, statusText: 'Not Found', headers: {}, mimeType: 'application/json' } });
  rec.onEvent('Network.loadingFinished', { requestId: '4', timestamp: T0 + 0.6, encodedDataLength: 20 });
  rec.onEvent('Network.requestWillBeSent', {
    requestId: '5', type: 'Script', frameId: 'TOP', timestamp: T0 + 0.7, wallTime: 1_765_000_000.7,
    request: { url: 'https://shop.example/app.js', method: 'GET', headers: {} },
  });
  return rec;
}

/** Minimal HAR 1.2 shape check (the fields HAR 1.2 requires). @param {any} har */
function assertHar12(har) {
  assert.equal(har.log.version, '1.2');
  assert.equal(har.log.creator.name, 'Thimble');
  assert.equal(typeof har.log.creator.version, 'string');
  assert.ok(Array.isArray(har.log.pages) && har.log.pages.length === 1);
  const page = har.log.pages[0];
  assert.equal(page.id, 'page_1');
  assert.ok(!Number.isNaN(Date.parse(page.startedDateTime)));
  assert.equal(typeof page.title, 'string');
  assert.equal(typeof page.pageTimings, 'object');
  for (const e of har.log.entries) {
    assert.ok(!Number.isNaN(Date.parse(e.startedDateTime)), 'startedDateTime');
    assert.equal(typeof e.time, 'number');
    for (const key of ['method', 'url', 'httpVersion']) assert.equal(typeof e.request[key], 'string', `request.${key}`);
    for (const key of ['headers', 'queryString', 'cookies']) assert.ok(Array.isArray(e.request[key]), `request.${key}`);
    assert.equal(typeof e.request.headersSize, 'number');
    assert.equal(typeof e.request.bodySize, 'number');
    if (e.request.postData) assert.equal(typeof e.request.postData.mimeType, 'string');
    assert.equal(typeof e.response.status, 'number');
    assert.equal(typeof e.response.statusText, 'string');
    assert.equal(typeof e.response.httpVersion, 'string');
    assert.ok(Array.isArray(e.response.headers));
    assert.ok(Array.isArray(e.response.cookies));
    assert.equal(typeof e.response.content.size, 'number');
    assert.equal(typeof e.response.content.mimeType, 'string');
    assert.equal(typeof e.response.redirectURL, 'string');
    assert.equal(typeof e.cache, 'object');
    for (const key of ['send', 'wait', 'receive']) assert.ok(e.timings[key] >= 0, `timings.${key}`);
    for (const key of ['blocked', 'dns', 'connect', 'ssl']) assert.ok(e.timings[key] >= -1, `timings.${key}`);
    assert.ok(!('serverIPAddress' in e));
    assert.ok(['network', 'timing'].includes(e._thimble.source));
    assert.ok(['included', 'binary', 'too-large', 'cap', 'unavailable', 'not-recorded'].includes(e._thimble.body));
  }
}

test('recorder: requests, responses, a redirect hop and in-flight counting', () => {
  const rec = sampleRecorder();
  assert.equal(rec.requests.length, 6, 'the redirect hop is its own entry');
  const hop = rec.requests.find((r) => r.url === 'https://shop.example/old.png');
  assert.equal(hop?.response?.status, 301);
  assert.equal(hop?.redirectURL, 'https://cdn.example/new.png');
  assert.equal(rec.inFlight(), 1, 'app.js has not finished');
  rec.clear();
  assert.equal(rec.requests.length, 0);
});

test('recorder: exceptions, console errors and log entries become error records', () => {
  const rec = createRecorder();
  rec.onEvent('Runtime.exceptionThrown', {
    timestamp: 1_765_000_000_000,
    exceptionDetails: { text: 'Uncaught', url: 'https://a.example/app.js', lineNumber: 213, columnNumber: 16,
      exception: { description: "TypeError: Cannot read properties of undefined (reading 'price')\n    at x" },
      stackTrace: { callFrames: [{ functionName: 'renderPrice', url: 'https://a.example/app.js', lineNumber: 213, columnNumber: 16 }] } },
  });
  rec.onEvent('Runtime.consoleAPICalled', { type: 'log', args: [{ type: 'string', value: 'ignored' }], timestamp: 1 });
  rec.onEvent('Runtime.consoleAPICalled', { type: 'warning', args: [{ type: 'string', value: 'careful' }, { type: 'number', value: 3 }], timestamp: 2 });
  rec.onEvent('Log.entryAdded', { entry: { source: 'javascript', level: 'error', text: 'log error', timestamp: 3 } });
  rec.onEvent('Log.entryAdded', { entry: { source: 'network', level: 'error', text: 'dup of a network error', timestamp: 4 } });
  assert.equal(rec.errors.length, 3);
  assert.equal(rec.errors[0]?.text, "TypeError: Cannot read properties of undefined (reading 'price')");
  assert.equal(rec.errors[0]?.line, 214);
  assert.equal(rec.errors[1]?.text, 'careful 3');
  assert.equal(rec.errors[1]?.level, 'warning');
});

test('§7.5 HAR 1.2 shape, redaction and _thimble fields', () => {
  const rec = sampleRecorder();
  const xhr = rec.requests.find((r) => r.id === '2');
  assert.ok(xhr);
  xhr.body = { text: '{"session_id":"S","items":[1]}', state: 'included' };
  const redactor = createRedactor(true);
  const { har, rows, byKind } = buildHar({
    requests: rec.requests,
    timing: [{ name: 'https://shop.example/early.json', type: 'resource', start: 5, duration: 10, transferSize: 300, encodedBodySize: 200, initiatorType: 'fetch' }],
    timeOrigin: 1_765_000_000_000 - 1000,
    title: 'Shop', pageUrl: 'https://shop.example/p', startedAt: new Date(1_765_000_000_000), version: '0.1.0', redactor,
    topFrameId: 'TOP',
  });
  assertHar12(har);
  const entry = har.log.entries.find((/** @type {any} */ e) => e._thimble.resourceType === 'XHR');
  assert.equal(entry.request.url, 'https://shop.example/api/cart?token=[hidden]');
  assert.equal(entry.request.headers.find((/** @type {any} */ h) => h.name === 'Authorization').value, '[hidden]');
  assert.equal(entry.response.headers[0].value, '[hidden]');
  assert.equal(JSON.parse(entry.request.postData.text).password, '[hidden]');
  assert.equal(JSON.parse(entry.response.content.text).session_id, '[hidden]');
  assert.deepEqual(entry._thimble, { resourceType: 'XHR', source: 'network', frame: 'top', body: 'included' });
  const early = har.log.entries.find((/** @type {any} */ e) => e._thimble.source === 'timing');
  assert.equal(early._thimble.body, 'not-recorded');
  assert.equal(early.response.status, 0);
  assert.equal(early.request.headers.length, 0);
  assert.equal(rows[0]?.url, 'https://shop.example/early.json', 'rows in start order');
  assert.equal(byKind.api.n, 3);
  const doc = har.log.entries.find((/** @type {any} */ e) => e._thimble.resourceType === 'Document');
  assert.equal(doc.request.httpVersion, 'HTTP/2');
  assert.equal(doc.timings.dns, 1);
  assert.equal(doc.timings.wait, 24);
});

test('§7.10 HAR entries beyond the cap are dropped with log.comment', () => {
  const timing = Array.from({ length: 12 }, (_, i) => ({
    name: `https://a.example/${i}.js`, type: 'resource', start: i, duration: 1, transferSize: 10, encodedBodySize: 10, initiatorType: 'script',
  }));
  const { har, dropped } = buildHar({
    requests: [], timing, timeOrigin: 0, title: '', pageUrl: '', startedAt: new Date(0), version: 'x',
    redactor: createRedactor(true), maxEntries: 10,
  });
  assert.equal(har.log.entries.length, 10);
  assert.equal(dropped, 2);
  assert.match(har.log.comment, /left out 2 more/);
});

test('§7.10 body caps: binary, too-large and the total cap', () => {
  const budget = createBodyBudget(10, 15);
  assert.equal(budget.take('abc', true, 'application/json').state, 'binary');
  assert.equal(budget.take('abc', false, 'image/png').state, 'binary');
  assert.equal(budget.take('x'.repeat(11), false, 'text/plain').state, 'too-large');
  assert.equal(budget.take('x'.repeat(10), false, 'application/json').state, 'included');
  assert.equal(budget.take('x'.repeat(6), false, 'text/css').state, 'cap');
  assert.equal(budget.take('x'.repeat(5), false, 'text/css').state, 'included');
  assert.ok(budget.full());
  assert.ok(isTextMime('application/vnd.api+json'));
  assert.ok(!isTextMime('font/woff2'));
});

test('contracts 7.2 step 7: bodies are read XHR, Fetch, Document, Script ...; never images', () => {
  const rec = sampleRecorder();
  rec.onEvent('Network.loadingFinished', { requestId: '5', timestamp: T0 + 0.8, encodedDataLength: 1 });
  rec.onEvent('Network.responseReceived', { requestId: '5', type: 'Script', response: { status: 200, headers: {}, mimeType: 'text/javascript' } });
  const order = bodyCandidates(rec.requests).map((r) => r.resourceType);
  assert.deepEqual(order, ['XHR', 'Fetch', 'Document', 'Script']);
});

test('§7.6 errors: time order, network errors, caps on lines and characters', () => {
  const rec = sampleRecorder();
  const redactor = createRedactor(true);
  const records = [
    { at: 3, kind: /** @type {const} */ ('console'), level: /** @type {const} */ ('warning'), text: 'w'.repeat(50), url: 'https://a.example/x.js?sig=1', line: 1, column: 2, stack: '' },
    { at: 1, kind: /** @type {const} */ ('exception'), level: /** @type {const} */ ('error'), text: 'boom', url: '', line: null, column: null, stack: 'at a' },
    ...networkErrors(rec.requests, redactor),
  ];
  const out = buildErrorsJsonl(records, redactor, { maxLines: 2, maxChars: 20 });
  const lines = out.text.trim().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 2);
  assert.equal(out.dropped, 1);
  assert.equal(lines[0].text, 'boom');
  assert.equal(lines[1].text.length, 20);
  assert.ok(lines[1].text.endsWith('…'));
  assert.equal(lines[1].url, 'https://a.example/x.js?sig=[hidden]');
  assert.equal(out.errors, 2);
  assert.equal(out.warnings, 1);
  const net = networkErrors(rec.requests, redactor);
  assert.equal(net.length, 1);
  assert.equal(net[0]?.text, 'GET https://shop.example/api/missing → 404');
});
