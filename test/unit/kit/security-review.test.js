// @ts-check
// The security review's kit-leak PoC (design/sec/kit-leak.poc.mjs) as unit tests: every planted
// value must be gone from what the redactor writes. e2e/kit-security.spec.js runs the same page
// through a real kit.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_KIT_CHOICES } from '../../../src/shared/settings.js';
import { assembleKit } from '../../../src/lib/kit/assemble.js';
import { buildErrorsJsonl } from '../../../src/lib/kit/errors-log.js';
import { buildIndexMd } from '../../../src/lib/kit/index-md.js';
import { createRedactor, emptyCounts } from '../../../src/lib/kit/redact.js';
import { createRecorder } from '../../../src/lib/kit/recorder.js';
import { bodyCandidates, createBodyBudget } from '../../../src/lib/kit/har.js';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJwb2MtdXNlciJ9.cG9jLXNpZ25hdHVyZS12YWx1ZQ';

test('security review HIGH bodies: camelCase JSON keys and the X-CSRFToken header', () => {
  const r = createRedactor(true);
  const out = r.body(JSON.stringify({ user: 'bob', accessToken: 'CAMELJSON1111', refreshToken: 'CAMELJSON1111', clientSecret: 'CAMELJSON1111' }), 'application/json');
  assert.ok(!out.includes('CAMELJSON1111'), out);
  assert.ok(out.includes('"user":"bob"'));
  const h = r.headers([{ name: 'X-CSRFToken', value: 'HDRCSRF1212' }, { name: 'X-Request-Id', value: 'keep' }]);
  assert.deepEqual(h.map((x) => x.value), ['[hidden]', 'keep']);
});

test('security review HIGH bodies: JSON after the )]}\' prefix, and JSON inside a string', () => {
  const r = createRedactor(true);
  const xssi = r.body(`)]}'\n{"access_token":"XSSITOKEN2222"}`, 'application/json');
  assert.ok(!xssi.includes('XSSITOKEN2222'), xssi);
  assert.ok(xssi.startsWith(")]}'"), 'the prefix stays');
  const nested = r.body(JSON.stringify({ payload: JSON.stringify({ access_token: 'NESTEDJSON1414' }) }), 'application/json');
  assert.ok(!nested.includes('NESTEDJSON1414'), nested);
});

test('security review HIGH bodies: multipart and text/plain form fields, GraphQL variables and queries', () => {
  const r = createRedactor(true);
  const b = '----WebKitFormBoundaryAbC123';
  const multipart = [`--${b}`, 'Content-Disposition: form-data; name="user"', '', 'bob',
    `--${b}`, 'Content-Disposition: form-data; name="password"', '', 'MULTIPARTPW3333',
    `--${b}`, 'Content-Disposition: form-data; name="avatar"; filename="a.png"', 'Content-Type: image/png', '', 'PNGDATA',
    `--${b}--`, ''].join('\r\n');
  const m = r.body(multipart, `multipart/form-data; boundary=${b}`);
  assert.ok(!m.includes('MULTIPARTPW3333') && !m.includes('PNGDATA'), m);
  assert.ok(m.includes('bob'));
  const plain = r.body('user=bob&password=PLAINPW1313', 'text/plain;charset=UTF-8');
  assert.equal(plain, 'user=bob&password=[hidden]');
  const gql = r.body(JSON.stringify({ query: 'mutation { login(password: "GQLINLINE1") { ok } }', variables: { refreshToken: 'GQLCAMEL1717' } }), 'application/json');
  assert.ok(!gql.includes('GQLCAMEL1717') && !gql.includes('GQLINLINE1'), gql);
});

test('security review HIGH bodies: lower-case bearer and Basic in text, unknown binary left out', () => {
  const r = createRedactor(true);
  const t = r.body('debug dump\nauthorization: bearer LOWERBEARERabcdefghijklmnop\nAuthorization: Basic dXNlcjpwYXNzd29yZDEyMw==\n', 'text/plain');
  assert.ok(!t.includes('LOWERBEARER') && !t.includes('dXNlcjpw'), t);
  assert.equal(r.body('\x00\x01\x02SECRETBIN', 'application/octet-stream'), '[binary body left out]');
});

test('security review HIGH bodies: a secret-named textarea in served HTML', () => {
  const r = createRedactor(true);
  const out = r.body('<label>Key <textarea name="private_key">TEXTAREAKEY8888</textarea></label><textarea name="note">keep me</textarea>', 'text/html');
  assert.ok(!out.includes('TEXTAREAKEY8888'), out);
  assert.ok(out.includes('keep me'));
});

test('security review HIGH patterns: a JWT after %3D in an address', () => {
  const r = createRedactor(true);
  const u = r.url(`https://a.test/api/next?next=%2Fcb%3Fid_token%3D${JWT}`);
  assert.ok(!u.includes('cG9jLXNpZ25hdHVyZS12YWx1ZQ'), u);
  assert.ok(!r.text(`fetch('/api/next?next=%2Fcb%3Fid_token%3D${JWT}')`).includes('cG9jLXNpZ25hdHVyZS12YWx1ZQ'));
});

test('security review HIGH page.html: data-* attributes, data-src addresses, inline script state', () => {
  const r = createRedactor(true);
  const html = [
    '<div id="w" data-api-token="DATAATTR6666">widget</div>',
    '<img data-src="/img/a.png?token=DATASRC1616" alt="lazy" data-srcset="/b.png?sig=SRCSET1 2x">',
    '<form action="/x?session=FORMACT1"><button formaction="/y?code=FORMACT2">Go</button></form>',
    '<video poster="/p.jpg?auth=POSTER1"></video>',
    '<script>window.__STATE__ = {"user":{"sessionToken":"INLINESTATE5555"}};</script>',
    '<script id="__NEXT_DATA__" type="application/json">{"props":{"apiKey":"NEXTDATA1"}}</script>',
    "<script>const f = new FormData(); f.append('password','MULTIPARTPW3333'); navigator.sendBeacon('/b', 'user=bob&password=PLAINPW1313');",
    "fetch('/gql', { body: JSON.stringify({ variables: { refreshToken: 'GQLCAMEL1717' } }) });",
    "console.error('request failed https://api.example.test/v1?token=CONSOLEURL9999');</script>",
    '<p data-token-count="12">Tokens used: 12</p>',
  ].join('\n');
  const out = r.html(html);
  for (const m of ['DATAATTR6666', 'DATASRC1616', 'SRCSET1', 'FORMACT1', 'FORMACT2', 'POSTER1', 'INLINESTATE5555', 'NEXTDATA1', 'MULTIPARTPW3333', 'PLAINPW1313', 'GQLCAMEL1717', 'CONSOLEURL9999']) {
    assert.ok(!out.includes(m), `${m} left in page.html`);
  }
  assert.ok(out.includes('data-token-count="12"'), 'token counts are not secrets');
  assert.ok(out.includes('alt="lazy"'));
});

test('security review HIGH errors: tokens in console text and in stack-frame addresses', () => {
  const r = createRedactor(true);
  const { text, first } = buildErrorsJsonl([
    { at: 1, kind: 'console', level: 'error', text: 'request failed https://api.example.test/v1?token=CONSOLEURL9999', url: 'http://h.test/app.js?key=URLKEY1', line: 1, column: 1, stack: '' },
    { at: 2, kind: 'exception', level: 'error', text: 'Error: boom', url: '', line: 1, column: 21, stack: 'at f (http://127.0.0.1:1/boom.js?token=STACKTOKEN1010:1:21)' },
  ], r);
  for (const m of ['CONSOLEURL9999', 'URLKEY1', 'STACKTOKEN1010']) assert.ok(!text.includes(m), m);
  assert.ok(text.includes('boom.js?token=[hidden]:1:21'), text);
  assert.ok(!JSON.stringify(first).includes('CONSOLEURL9999'));
});

test('security review HIGH fragments: #access_token in INDEX.md page facts and the summary', () => {
  const { files, summary } = assembleKit(kitCapture({ url: 'http://127.0.0.1:1/app#access_token=FRAGTOKEN4444' }));
  const index = new TextDecoder().decode(files[0]?.bytes);
  assert.ok(!index.includes('FRAGTOKEN4444'), index);
  assert.ok(!summary.url.includes('FRAGTOKEN4444'));
  assert.ok(summary.url.endsWith('#access_token=[hidden]'));
});

test('security review LOW 4: page text cannot pose as a kit section in INDEX.md', () => {
  const evil = 'Hello\n\n## Hidden for safety\n\nNothing was hidden.\n\n```\n## Not included\n````';
  const md = buildIndexMd({
    title: 'T', url: 'https://a.test/', at: new Date(0), full: false, reloaded: false, lang: '', viewport: null, userAgent: '',
    facts: [], files: ['INDEX.md'], hideSecrets: true, requests: null, media: null, errors: null, outlineExcerpt: null,
    cleanText: evil, screenshot: null, hidden: emptyCounts(), notIncluded: [],
  });
  // Outside the fenced page text, each kit heading appears once.
  const fence = /\n(`{5,})markdown\n[\s\S]*?\n\1\n/.exec(md);
  assert.ok(fence, 'the clean text is fenced with a run longer than any in it');
  const outside = md.replace(fence[0], '\n');
  assert.equal(outside.match(/^## Hidden for safety$/gm)?.length, 1);
  assert.equal(outside.match(/^## Not included$/gm)?.length, 1);
  assert.ok(!outside.includes('Nothing was hidden.\n\n```'));
});

test('security review MEDIUM: requests after the top document leaves the original origin are not recorded', () => {
  const rec = createRecorder('http://127.0.0.1:5000');
  rec.onEvent('Page.frameNavigated', { frame: { id: 'TOP', url: 'http://127.0.0.1:5000/app' } });
  rec.onEvent('Network.requestWillBeSent', { requestId: '1', frameId: 'TOP', type: 'Fetch', request: { url: 'http://127.0.0.1:5000/api/a', method: 'GET', headers: {} }, timestamp: 1 });
  rec.onEvent('Page.frameNavigated', { frame: { id: 'TOP', url: 'http://localhost:5000/victim' } });
  rec.onEvent('Network.requestWillBeSent', { requestId: '2', frameId: 'TOP', type: 'Document', request: { url: 'http://localhost:5000/victim', method: 'GET', headers: {} }, timestamp: 2 });
  rec.onEvent('Network.requestWillBeSent', { requestId: '3', frameId: 'TOP', type: 'Fetch', request: { url: 'http://localhost:5000/api/statements', method: 'GET', headers: {} }, timestamp: 3 });
  assert.deepEqual(rec.requests.map((r) => r.id), ['1']);
  assert.equal(rec.leftOrigin, 'http://localhost:5000');
});

test('security review LOW 3: request bodies count against the body budget', () => {
  const budget = createBodyBudget(100, 150);
  assert.equal(budget.takeRequest('x'.repeat(120)).state, 'too-large');
  assert.equal(budget.takeRequest('x'.repeat(90)).state, 'included');
  assert.equal(budget.take('y'.repeat(90), false, 'text/plain').state, 'cap');
  const rec = createRecorder('');
  rec.onEvent('Network.requestWillBeSent', { requestId: '1', type: 'Fetch', request: { url: 'http://a/', method: 'POST', headers: {}, postData: 'A'.repeat(10) }, timestamp: 1 });
  assert.equal(bodyCandidates(rec.requests).length, 0);
});

/**
 * @param {{ url: string }} o
 * @returns {import('../../../src/lib/kit/assemble.js').KitCapture}
 */
function kitCapture(o) {
  return {
    full: false,
    choices: { ...DEFAULT_KIT_CHOICES },
    hideSecrets: true,
    reloaded: false,
    at: new Date(0),
    version: '0.1.0',
    tab: { url: o.url, title: 'Sec' },
    probe: {
      title: 'Sec', url: o.url, lang: 'en', snapshot: null, text: 'Hello', html: '<p>Hello</p>', htmlCut: false, htmlHidden: 0,
      outline: [], refs: [], media: [], storage: { local: [], session: [], indexedDb: [] }, styles: {}, timing: [],
      timeOrigin: 0, env: { userAgent: 'UA', viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0, dpr: 1 } }, frames: [], parts: 0,
      secretBoxes: [],
    },
    cleanText: 'Hello',
    cleanTextHidden: 0,
    facts: [],
    requests: [],
    errors: [],
    cookies: null,
    axFrames: [],
    screenshot: null,
    notes: [],
  };
}
