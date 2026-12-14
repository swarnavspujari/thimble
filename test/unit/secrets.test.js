// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  HIDDEN,
  SECRET_HINT,
  SECRET_PATTERNS,
  hideSecretsInText,
  hideUrlKeys,
  isSensitiveName,
  isSensitiveParam,
} from '../../src/shared/secrets.js';

/** Fake secrets only: built from pieces so no real-looking key sits in the repository. */
const A = (/** @type {string} */ ch, /** @type {number} */ n) => ch.repeat(n);

/** @type {Record<string, { yes: string[], no: string[] }>} */
const CASES = {
  jwt: {
    yes: [`token=eyJ${A('b', 12)}.${A('c', 12)}.${A('d', 12)}`,
      `eyJ${A('a', 10)}.${A('b', 10)}.${A('c', 10)}`,
      // security review HIGH: after %3D (no word boundary) and with a zero-width space inside
      `id_token%3DeyJ${A('a', 10)}.${A('b', 10)}.${A('c', 10)}`,
      `eyJ${A('a', 10)}\u200B.${A('b', 10)}.${A('c', 10)}`],
    no: ['eyJ.short.abc', 'a.b.c', 'version 1.2.3', `eyJ${A('a', 10)}.${A('b', 10)}`],
  },
  bearer: {
    yes: [`Authorization: Bearer ${A('a', 20)}`, `Bearer ${A('Z', 16)}`, `authorization: bearer ${A('a', 20)}`, `BEARER ${A('Z', 16)}`],
    no: ['Bearer short', 'the bearer of this note', `Bearer ${A('a', 15)}`],
  },
  'basic-auth': {
    yes: ['Authorization: Basic dXNlcjpwYXNzd29yZDEyMw==', 'authorization: basic dXNlcjpwYXNz',
      'header Basic dXNlcjpwYXNzd29yZDEyMw== sent'],
    no: ['Basic information about the plan', 'Basic Settings', 'the basic idea'],
  },
  'gitlab-token': { yes: [`glpat-${A('a', 20)}`], no: [`glpat-${A('a', 19)}`] },
  'npm-token': { yes: [`npm_${A('a', 36)}`], no: [`npm_${A('a', 10)}`, 'npm_install'] },
  'slack-webhook': { yes: [`hooks.slack.com/services/T0000/B0000/${A('X', 24)}`], no: ['hooks.slack.com/docs'] },
  'sendgrid-key': { yes: [`SG.${A('a', 22)}.${A('b', 43)}`], no: ['SG.short.x'] },
  'twilio-key': { yes: [`SK${A('0', 32)}`], no: [`SK${A('0', 31)}`, `SK${A('g', 32)}`] },
  'private-key': {
    yes: ['-----BEGIN PRIVATE KEY-----\nMIIabc\n-----END PRIVATE KEY-----',
      '-----BEGIN RSA PRIVATE KEY-----\nabc\ndef\n-----END RSA PRIVATE KEY-----'],
    no: ['-----BEGIN PUBLIC KEY-----\nabc\n-----END PUBLIC KEY-----',
      '-----BEGIN PRIVATE KEY----- with no end'],
  },
  'aws-key': {
    yes: [`AKIA${A('A', 16)}`, `id=ASIA${A('1', 16)} end`, `aws_secret_access_key=${A('w', 40)}`],
    no: [`AKIA${A('A', 15)}`, `AKIA${A('a', 16)}`, `XAKIA${A('A', 16)}`],
  },
  'github-token': {
    yes: [`ghp_${A('a', 36)}`, `gho_${A('B', 40)}`, `ghs_${A('c', 36)}`],
    no: [`ghp_${A('a', 35)}`, `ghx_${A('a', 36)}`, `ghp-${A('a', 36)}`],
  },
  'github-pat': {
    yes: [`github_pat_${A('a', 60)}`, `github_pat_11AB_${A('c', 70)}`],
    no: [`github_pat_${A('a', 59)}`, `github-pat_${A('a', 60)}`],
  },
  'slack-token': {
    yes: [`xoxb-${A('1', 12)}`, `xoxp-1234567890-${A('a', 10)}`],
    no: [`xoxb-${A('1', 9)}`, `xoxz-${A('1', 12)}`],
  },
  'stripe-key': {
    yes: [`sk_live_${A('a', 16)}`, `rk_test_${A('B', 24)}`, `sk_test_${A('1', 30)}`, `whsec_${A('a', 24)}`],
    no: [`sk_live_${A('a', 15)}`, `pk_live_${A('a', 24)}`, `sk_prod_${A('a', 24)}`],
  },
  'google-key': {
    yes: [`AIza${A('a', 35)}`, `AIza${A('-', 10)}${A('Z', 25)}`],
    no: [`AIza${A('a', 34)}`, `AIzb${A('a', 35)}`],
  },
  'ai-key': {
    yes: [`sk-${A('a', 20)}`, `sk-ant-${A('a', 24)}`, `sk-proj-${A('B', 30)}`, `hf_${A('a', 30)}`],
    no: [`sk-${A('a', 19)}`, 'risk-assessment-for-the-new-product', 'ask-me-anything-about-it-today'],
  },
  'url-credentials': {
    yes: ['ftp://user:pa55@host.test/x', 'postgres://admin:hunter2@db.internal:5432/app'],
    no: ['host:8080/path', 'ftp://user@host.test/x', 'mail me at a@b.test or see 10:30@home',
      'ftp://host.test/a:b'],
  },
};

test('T-10.1 every secret kind has a case, and every case has a pattern', () => {
  const kinds = [...new Set(SECRET_PATTERNS.map((p) => p.kind))].sort();
  assert.deepEqual(Object.keys(CASES).sort(), kinds);
  for (const { re } of SECRET_PATTERNS) assert.ok(re.flags.includes('g'), `${re} needs the g flag`);
});

for (const [kind, { yes, no }] of Object.entries(CASES)) {
  test(`${kind}: hidden when present`, () => {
    for (const input of yes) {
      const out = hideSecretsInText(`before ${input} after`);
      assert.ok(SECRET_HINT.test(input), `SECRET_HINT misses ${input}`);
      assert.ok(out.count >= 1, `not found: ${input}`);
      assert.ok((out.kinds[kind] ?? 0) >= 1, `${input} was not hidden as ${kind}`);
      assert.ok(out.text.includes(`[hidden ${kind}]`), `${input} → ${out.text}`);
    }
  });
  test(`${kind}: left alone when it only looks similar`, () => {
    for (const input of no) {
      const out = hideSecretsInText(input);
      assert.equal(out.kinds[kind] ?? 0, 0, `${input} was hidden as ${kind}`);
      if (out.count === 0) assert.equal(out.text, input);
    }
  });
}

test('the text around a secret stays, and the kind is named', () => {
  const out = hideSecretsInText(`key: sk-${A('a', 24)}, done`);
  assert.equal(out.text, 'key: [hidden ai-key], done');
  assert.equal(out.count, 1);
  assert.deepEqual(out.kinds, { 'ai-key': 1 });
});

test('url-credentials hides only the user:password part', () => {
  const out = hideSecretsInText('open ftp://user:pa55@host.test/x now');
  assert.equal(out.text, 'open ftp://[hidden url-credentials]@host.test/x now');
});

test('a Bearer jwt is counted once, as the jwt', () => {
  const out = hideSecretsInText(`Authorization: Bearer eyJ${A('a', 10)}.${A('b', 10)}.${A('c', 10)}`);
  assert.equal(out.count, 1);
  assert.deepEqual(out.kinds, { jwt: 1 });
});

test('several matches are counted and calls do not leak lastIndex state', () => {
  const input = `AKIA${A('A', 16)} and AKIA${A('B', 16)} and ghp_${A('a', 36)}`;
  const first = hideSecretsInText(input);
  const second = hideSecretsInText(input);
  assert.equal(first.count, 3);
  assert.deepEqual(first.kinds, { 'aws-key': 2, 'github-token': 1 });
  assert.deepEqual(second, first);
});

test('plain text and non-strings pass through', () => {
  assert.deepEqual(hideSecretsInText('Nothing to see here.'), {
    text: 'Nothing to see here.', count: 0, kinds: {},
  });
  assert.deepEqual(hideSecretsInText(/** @type {any} */ (undefined)), { text: '', count: 0, kinds: {} });
  assert.equal(HIDDEN, '[hidden]');
});

test('isSensitiveName: names that are hidden', () => {
  for (const name of [
    'Authorization', 'authorization', 'Cookie', 'Set-Cookie', 'session', 'sessionid',
    'sid', 'token', 'access_token', 'id_token', 'refresh_token', 'csrf', 'xsrf', 'x-csrf-token',
    'secret', 'client_secret', 'password', 'passwd', 'pwd', 'api_key', 'api-key', 'apikey',
    'x-api-key', 'key', 'signature', 'sig', 'X-Amz-Signature', 'x-amz-credential',
    'x-amz-security-token', 'x-goog-signature', 'x-goog-api-key', 'otp', 'code_verifier',
    'private_key', 'private-key', 'user.password', 'auth-token',
    // security review HIGH: camelCase and glued names
    'accessToken', 'refreshToken', 'clientSecret', 'apiToken', 'csrfToken', 'X-CSRFToken', 'PHPSESSID',
    'JSESSIONID', 'connect.sid', 'laravel_session', 'sessionToken', 'idToken', 'secretKey', 'privateKey',
    'apiKey', 'bearerToken', 'userPassword', 'passcode', 'pin', 'credentials', 'jwt', 'mfaCode', 'otpCode',
    'totp', 'webhookSecret', 'signingKey', 'oauth_verifier', 'authority', 'X-Auth-Token',
  ]) {
    assert.ok(isSensitiveName(name), `${name} should be sensitive`);
  }
});

test('isSensitiveName: names that are not hidden', () => {
  for (const name of ['monkey', 'keyboard', 'author', 'authors', 'author_id', 'authorName', 'title', 'content-type', 'accept',
    'tokens', 'max_tokens', 'tokenCount', 'input_tokens', 'tokenizer', 'sidebar', 'assessment', 'possession',
    'spinner', 'keyword', 'description', 'passenger', 'client_id', 'code', 'state', 'x-request-id', '']) {
    assert.ok(!isSensitiveName(name), `${name} should not be sensitive`);
  }
  // Repeated calls give the same answer (no lastIndex state).
  assert.equal(isSensitiveName('token'), true);
  assert.equal(isSensitiveName('token'), true);
});

test('isSensitiveParam: OAuth codes and SSO tickets in addresses and forms (security review HIGH)', () => {
  for (const n of ['code', 'ticket', 'SAMLResponse', 'assertion', 'token', 'X-Amz-Signature', 'sig', 'key', 'auth', 'session']) {
    assert.ok(isSensitiveParam(n), n);
  }
  for (const n of ['q', 'page', 'state', 'client_id', 'redirect_uri', 'codes', 'zip_code']) assert.ok(!isSensitiveParam(n), n);
});

test('hideUrlKeys: query, fragment and encoded nested addresses (security review HIGH fragments)', () => {
  assert.deepEqual(hideUrlKeys('https://a.test/app#access_token=abc&x=1'), { url: 'https://a.test/app#access_token=[hidden]&x=1', count: 1 });
  assert.deepEqual(hideUrlKeys('https://a.test/#/cb?code=abc'), { url: 'https://a.test/#/cb?code=[hidden]', count: 1 });
  assert.deepEqual(hideUrlKeys('https://s3.test/o?X-Amz-Signature=ff&X-Amz-Date=1&sig=2'), { url: 'https://s3.test/o?X-Amz-Signature=[hidden]&X-Amz-Date=1&sig=[hidden]', count: 2 });
  assert.equal(hideUrlKeys('https://a.test/b?next=%2Fcb%3Fid_token%3Dabc&q=1').url, 'https://a.test/b?next=%2Fcb%3Fid_token%3D[hidden]&q=1');
  assert.deepEqual(hideUrlKeys('https://a.test/b?q=1#top'), { url: 'https://a.test/b?q=1#top', count: 0 });
  // Idempotent.
  assert.equal(hideUrlKeys('https://a.test/?token=[hidden]').count, 0);
});

test('hideSecretsInText: addresses in text lose their secret parameters, stack positions stay', () => {
  const out = hideSecretsInText('at f (http://h.test/boom.js?token=abc:1:21) and [x](https://h.test/?code=zz#access_token=q)');
  assert.equal(out.text, 'at f (http://h.test/boom.js?token=[hidden]:1:21) and [x](https://h.test/?code=[hidden]#access_token=[hidden])');
  assert.equal(out.kinds['url-key'], 3);
});

test('hideSecretsInText: a key shape in a secret parameter leaves a whole link, not "[hidden aws-key]" cut at its space', () => {
  const out = hideSecretsInText(`[api](https://x.test/?api_key=AKIA${A('B', 16)}) and AKIA${A('C', 16)}`);
  assert.equal(out.text, '[api](https://x.test/?api_key=[hidden]) and [hidden aws-key]');
  assert.deepEqual(out.kinds, { 'url-key': 1, 'aws-key': 1 });
});
