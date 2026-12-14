// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRedactor, totalHidden } from '../../../src/lib/kit/redact.js';
import { buildStorageKeys, cookieName } from '../../../src/lib/kit/storage-keys.js';
import { buildHar } from '../../../src/lib/kit/har.js';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlc2lnbmF0dXJl';
const AI_KEY = 'sk-proj-abcdefghijklmnopqrstuvwxyz012345';

test('§7.9 headers: authorization, proxy-authorization, cookie, set-cookie are hidden', () => {
  const r = createRedactor(true);
  const out = r.headers([
    { name: 'Authorization', value: 'Bearer abc' },
    { name: 'Proxy-Authorization', value: 'Basic xyz' },
    { name: 'Cookie', value: 'a=1; b=2' },
    { name: 'set-cookie', value: 'sid=secret; HttpOnly' },
    { name: 'Accept', value: 'application/json' },
  ]);
  assert.deepEqual(out.map((h) => h.value), ['[hidden]', '[hidden]', '[hidden]', '[hidden]', 'application/json']);
  assert.equal(r.counts.headers, 4);
});

test('§7.9 headers: a name that matches SENSITIVE_NAME is hidden, others kept', () => {
  const r = createRedactor(true);
  const out = r.headers([
    { name: 'X-Api-Key', value: 'k1' },
    { name: 'x-csrf-token', value: 't1' },
    { name: 'X-Session-Id', value: 's1' },
    { name: 'X-Monkey', value: 'banana' },
  ]);
  assert.deepEqual(out.map((h) => h.value), ['[hidden]', '[hidden]', '[hidden]', 'banana']);
});

test('§7.9 headers: secret patterns and address keys inside kept header values', () => {
  const r = createRedactor(true);
  const out = r.headers([
    { name: 'Referer', value: 'https://a.example/p?access_token=abc&q=1' },
    { name: 'X-Debug', value: `token ${JWT}` },
  ]);
  assert.equal(out[0]?.value, 'https://a.example/p?access_token=[hidden]&q=1');
  assert.equal(out[1]?.value, 'token [hidden jwt]');
});

test('§7.9 URLs: sensitive query parameters and user:pass@ are hidden', () => {
  const r = createRedactor(true);
  assert.equal(r.url('https://a.example/x?id=7&api_key=K&sig=S#frag'), 'https://a.example/x?id=7&api_key=[hidden]&sig=[hidden]#frag');
  assert.equal(r.url('https://bob:pw@a.example/x'), 'https://[hidden]@a.example/x');
  assert.equal(r.url('https://a.example/plain?q=shoes'), 'https://a.example/plain?q=shoes');
  assert.equal(r.url('https://a.example/x?X-Amz-Signature=abc'), 'https://a.example/x?X-Amz-Signature=[hidden]');
  assert.equal(r.counts.urls, 4);
});

test('§7.9 JSON bodies: values of sensitive keys at any depth', () => {
  const r = createRedactor(true);
  const body = JSON.stringify({
    user: { name: 'Ann', session_id: 'S1', deep: [{ access_token: 'T', ok: 1 }] },
    password: { nested: 'object' },
    items: [1, 2],
  });
  const out = JSON.parse(r.body(body, 'application/json'));
  assert.equal(out.user.session_id, '[hidden]');
  assert.equal(out.user.deep[0].access_token, '[hidden]');
  assert.equal(out.user.deep[0].ok, 1);
  assert.equal(out.password, '[hidden]');
  assert.equal(out.user.name, 'Ann');
  assert.equal(r.counts.responses, 3);
});

test('§7.9 JSON bodies: a JWT in a non-sensitive key is hidden by the patterns', () => {
  const r = createRedactor(true);
  const out = r.body(JSON.stringify({ data: { note: `here ${JWT}` } }), 'application/json');
  assert.ok(!out.includes(JWT));
  assert.ok(out.includes('[hidden jwt]'));
});

test('§7.9 JSON bodies: __proto__ keys do not pollute and deep nesting does not overflow', () => {
  const r = createRedactor(true);
  const out = r.body('{"__proto__":{"token":"x"},"a":1}', 'application/json');
  assert.equal(/** @type {any} */ ({}).token, undefined);
  assert.ok(out.includes('"[hidden]"'));
  const deep = `${'['.repeat(5000)}{"secret":"s"}${']'.repeat(5000)}`;
  assert.ok(r.body(deep, 'application/json').includes('[hidden]'));
  assert.ok(!r.body(deep, 'application/json').includes('"s"'));
});

test('§7.9 form-encoded bodies: values of matching fields', () => {
  const r = createRedactor(true);
  assert.equal(
    r.body('user=ann&password=hunter2&csrf_token=abc&remember=1', 'application/x-www-form-urlencoded'),
    'user=ann&password=[hidden]&csrf_token=[hidden]&remember=1',
  );
});

test('§7.9 all text: SECRET_PATTERNS become [hidden <kind>]', () => {
  const r = createRedactor(true);
  assert.equal(r.text(`key ${AI_KEY} and AKIAABCDEFGHIJKLMNOP`), 'key [hidden ai-key] and [hidden aws-key]');
  assert.equal(r.counts.text, 2);
  assert.equal(r.text('nothing secret here'), 'nothing secret here');
});

test('§7.9 page.html: addresses in URL attributes and patterns in text', () => {
  const r = createRedactor(true);
  const html = `<a href="/x?a=1&amp;token=abc">x</a><img srcset="/i.png?sig=1 1x, /j.png 2x"><p>${JWT}</p><div title="?token=keep">`;
  const out = r.html(html);
  assert.ok(out.includes('href="/x?a=1&amp;token=[hidden]"'));
  assert.ok(out.includes('srcset="/i.png?sig=[hidden] 1x, /j.png 2x"'));
  assert.ok(out.includes('<p>[hidden jwt]</p>'));
  // Security review: a token=value pair is hidden in any attribute, not only in address attributes.
  assert.ok(out.includes('title="?token=[hidden]"'), out);
});

test('§7.9 HTML response bodies: hidden and password inputs, csrf meta and nonces', () => {
  const r = createRedactor(true);
  const src = '<meta name="csrf-token" content="C1"><input type="hidden" name="a" value="H1">'
    + "<input type=password value='P1'><input name=\"api_key\" value=K1><input name=\"q\" value=\"shoes\">"
    + '<script nonce="N1"></script><meta name="description" content="keep">';
  const out = r.body(src, 'text/html; charset=utf-8');
  for (const s of ['C1', 'H1', 'P1', 'K1', 'N1']) assert.ok(!out.includes(s), s);
  assert.ok(out.includes('value="shoes"'));
  assert.ok(out.includes('content="keep"'));
  assert.equal(r.counts.forms, 5);
  // already replaced by the probe: not counted twice
  r.html('<input type="hidden" value="[hidden]">');
  assert.equal(r.counts.forms, 5);
});

test('§7.9 page.html: probe-replaced form fields are counted', () => {
  const r = createRedactor(true);
  r.addForms(3);
  assert.equal(r.counts.forms, 3);
});

test('§7.9 cookies and storage: values are never collected', () => {
  const c = cookieName({ name: 'sid', value: 'SECRET-VALUE', domain: '.a.example', path: '/', size: 20, secure: true, httpOnly: true, sameSite: 'Lax', expires: 1797199440 });
  assert.ok(c);
  assert.ok(!JSON.stringify(c).includes('SECRET-VALUE'));
  const { json, names, values } = buildStorageKeys(
    { local: [{ key: 'cart', bytes: 5 }], session: [{ key: 'tab', bytes: 3 }], indexedDb: [{ name: 'db', version: 2 }] },
    c ? [c] : [],
  );
  assert.equal(names, 4);
  assert.equal(values, 3);
  assert.deepEqual(Object.keys(json), ['cookies', 'localStorage', 'sessionStorage', 'indexedDB']);
  const basic = buildStorageKeys({ local: [], session: [], indexedDb: [] }, null);
  assert.ok(!('cookies' in basic.json), 'a basic kit has no cookies key');
});

test('§7.9 HAR cookies are always []', () => {
  const r = createRedactor(false);
  const { har } = buildHar({
    requests: [{
      id: '1', url: 'https://a.example/', method: 'GET', headers: [{ name: 'Cookie', value: 'a=1' }], postData: null,
      resourceType: 'Document', frameId: 'F', wallTime: 1, start: 1, end: 2, encodedBytes: 10, failed: null,
      redirectURL: '', finished: true, body: null,
      response: { status: 200, statusText: 'OK', headers: [{ name: 'Set-Cookie', value: 'b=2' }], mimeType: 'text/html', protocol: 'h2', timing: null },
    }],
    timing: [], timeOrigin: 0, title: 't', pageUrl: 'https://a.example/', startedAt: new Date(0), version: '0.1.0', redactor: r,
  });
  assert.deepEqual(har.log.entries[0].request.cookies, []);
  assert.deepEqual(har.log.entries[0].response.cookies, []);
});

test('switch off: nothing is hidden and nothing is counted', () => {
  const r = createRedactor(false);
  assert.equal(r.url('https://a.example/?token=x'), 'https://a.example/?token=x');
  assert.equal(r.headers([{ name: 'Authorization', value: 'Bearer x' }])[0]?.value, 'Bearer x');
  assert.equal(r.text(JWT), JWT);
  assert.equal(r.body('{"password":"p"}', 'application/json'), '{"password":"p"}');
  r.addStorage(4);
  r.addForms(2);
  assert.equal(totalHidden(r.counts), 0);
});
