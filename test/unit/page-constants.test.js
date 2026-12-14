// @ts-check
// The constants copied into src/page/core.js (classic scripts cannot import) equal src/shared.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';
import { LIMITS } from '../../src/shared/constants.js';
import { ERR, ERROR_TEXT, WARN } from '../../src/shared/errors.js';
import { MSG, PROTOCOL_VERSION, TARGET_SW } from '../../src/shared/protocol.js';
import { SENSITIVE_NAME, isSensitiveName, normalizeName } from '../../src/shared/secrets.js';

const ROOT = resolve(import.meta.dirname, '..', '..');
const source = readFileSync(join(ROOT, 'src/page/core.js'), 'utf8');
const match = /\/\/ BEGIN COPIED CONSTANTS[^\n]*\n\s*const K = ([\s\S]*?);\n\s*\/\/ END COPIED CONSTANTS/.exec(source);
assert.ok(match, 'core.js has no COPIED CONSTANTS block');
/** @type {any} */
const K = vm.runInNewContext(`(${match[1]})`);
/** @param {unknown} v */
const plain = (v) => JSON.parse(JSON.stringify(v));

test('page constants: LIMITS equals src/shared/constants.js', () => {
  assert.deepEqual(plain(K.LIMITS), plain(LIMITS));
});

test('page constants: MSG, PROTOCOL_VERSION and TARGET_SW equal src/shared/protocol.js', () => {
  assert.deepEqual(plain(K.MSG), plain(MSG));
  assert.equal(K.PROTOCOL_VERSION, PROTOCOL_VERSION);
  assert.equal(K.TARGET_SW, TARGET_SW);
});

test('page constants: ERR, ERROR_TEXT and WARN equal src/shared/errors.js', () => {
  assert.deepEqual(plain(K.ERR), plain(ERR));
  assert.deepEqual(plain(K.ERROR_TEXT), plain(ERROR_TEXT));
  assert.deepEqual(plain(K.WARN), plain(WARN));
});

test('page constants: SENSITIVE_NAME equals src/shared/secrets.js', () => {
  assert.equal(K.SENSITIVE_NAME.source, SENSITIVE_NAME.source);
  assert.equal(K.SENSITIVE_NAME.flags, SENSITIVE_NAME.flags);
});

/** @param {string} src @returns {string} the normalizeName function declared in a page script */
function normalizeSource(src) {
  const m = /\n\s*function normalizeName\(name\) \{[\s\S]*?\n\s*\}\n/.exec(src);
  assert.ok(m, 'no normalizeName copy');
  return m[0];
}
/** @param {string} s */
const squashSpace = (s) => s.replace(/\s+/g, ' ').trim();

test('page constants: normalizeName in core.js and kit-probe.js equals src/shared/secrets.js (security review HIGH names)', () => {
  const probe = readFileSync(join(ROOT, 'src/page/kit-probe.js'), 'utf8');
  for (const [file, src] of [['core.js', source], ['kit-probe.js', probe]]) {
    const copy = normalizeSource(src);
    assert.equal(squashSpace(copy), squashSpace(normalizeName.toString()), `${file} normalizeName differs`);
    const fn = vm.runInNewContext(`(${copy.trim()})`);
    for (const n of ['accessToken', 'X-CSRFToken', 'PHPSESSID', 'api_key', 'author']) assert.equal(fn(n), normalizeName(n));
  }
});

test('page constants: kit-probe.js SENSITIVE_NAME equals src/shared/secrets.js', () => {
  const probe = readFileSync(join(ROOT, 'src/page/kit-probe.js'), 'utf8');
  const m = /\/\/ BEGIN COPIED SECRETS[^\n]*\n\s*const SENSITIVE_NAME = (\/.*\/[a-z]*);/.exec(probe);
  assert.ok(m, 'kit-probe.js has no COPIED SECRETS block');
  const re = vm.runInNewContext(m[1]);
  assert.equal(re.source, SENSITIVE_NAME.source);
  assert.equal(re.flags, SENSITIVE_NAME.flags);
  // The page copies agree with isSensitiveName on camelCase names.
  for (const n of ['accessToken', 'clientSecret', 'X-CSRFToken', 'JSESSIONID', 'author']) {
    assert.equal(K.SENSITIVE_NAME.test(normalizeName(n)), isSensitiveName(n), n);
  }
});
