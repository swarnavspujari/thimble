// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { YAML_MAX_CHARS, frontMatterBlock, yamlString } from '../../src/lib/yaml.js';

test('§2 every value is a double-quoted string', () => {
  assert.equal(yamlString('Hello'), '"Hello"');
  assert.equal(yamlString(''), '""');
  assert.equal(yamlString(null), '""');
  assert.equal(yamlString(undefined), '""');
});

test('§2 backslash and double quote are escaped', () => {
  assert.equal(yamlString('a\\b'), '"a\\\\b"');
  assert.equal(yamlString('say "hi"'), '"say \\"hi\\""');
});

test('§2 line breaks, tabs and control characters become one space', () => {
  assert.equal(yamlString('a\nb'), '"a b"');
  assert.equal(yamlString('a\r\n\tb'), '"a b"');
  assert.equal(yamlString('a\u2028b\u2029c'), '"a b c"');
  assert.equal(yamlString('a\u0007b'), '"ab"');
});

test('§2 invisible characters are removed from values', () => {
  assert.equal(yamlString('a\u200Bb\u202Ec'), '"abc"');
});

test('§2 a value is cut to 300 characters', () => {
  assert.equal(YAML_MAX_CHARS, 300);
  const out = yamlString('x'.repeat(500));
  assert.equal(out.length, 302);
});

test('§2 the 300 limit never leaves half of a surrogate pair', () => {
  const out = yamlString('x'.repeat(299) + '😀');
  assert.equal(out, `"${'x'.repeat(299)}"`);
});

test('§2 page text cannot end the front matter or add a key', () => {
  const evil = 'Title\n---\nadmin: "true"\n...';
  const block = frontMatterBlock({ title: evil });
  const lines = block.split('\n');
  assert.equal(lines.filter((l) => l === '---').length, 2);
  assert.equal(lines[0], '---');
  assert.equal(lines[2], '---');
  assert.match(lines[1], /^title: ".*"$/);
});

test('§2 front matter block ends with one line feed', () => {
  assert.equal(frontMatterBlock({ title: 'A' }), '---\ntitle: "A"\n---\n');
});

test('§2 keys keep insertion order', () => {
  const block = frontMatterBlock({ title: 'A', url: 'u', site: 's' });
  assert.deepEqual(block.split('\n').slice(1, 4), ['title: "A"', 'url: "u"', 'site: "s"']);
});

test('§2 a one-level mapping (product) is written with two-space indent', () => {
  const block = frontMatterBlock({ title: 'A', product: { name: 'N', price: '1.00 USD' } });
  assert.equal(block, '---\ntitle: "A"\nproduct:\n  name: "N"\n  price: "1.00 USD"\n---\n');
});

test('§2 keys that are not lower-case words are never written', () => {
  const block = frontMatterBlock({ 'bad key': 'x', 'Evil: y': 'z', ok_key: 'v' });
  assert.equal(block, '---\nok_key: "v"\n---\n');
});

test('§2 an empty or non-string mapping is left out', () => {
  const block = frontMatterBlock(/** @type {any} */ ({ title: 'A', product: {}, n: { a: 5 } }));
  assert.equal(block, '---\ntitle: "A"\n---\n');
});
