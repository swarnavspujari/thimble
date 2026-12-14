// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileSlug } from '../../src/lib/names.js';

test('fileSlug makes lowercase ASCII words joined by hyphens', () => {
  assert.equal(fileSlug('Ethiopia Guji Hambela Natural', 'fernway.coffee'), 'ethiopia-guji-hambela-natural');
});

test('fileSlug strips accents', () => {
  assert.equal(fileSlug('Café Crème Brûlée', 'x.test'), 'cafe-creme-brulee');
});

test('fileSlug collapses punctuation and trims hyphens', () => {
  assert.equal(fileSlug('  --Hello,   World!!--  ', 'x.test'), 'hello-world');
});

test('fileSlug falls back to the host, without www and with dots as hyphens', () => {
  assert.equal(fileSlug('', 'www.example.com'), 'example-com');
  assert.equal(fileSlug('日本語', 'www.example.com'), 'example-com');
});

test('fileSlug is never empty', () => {
  assert.equal(fileSlug('', ''), 'page');
  assert.equal(fileSlug('!!!', undefined), 'page');
  assert.equal(fileSlug(/** @type {any} */ (null), /** @type {any} */ (null)), 'page');
});

test('fileSlug never starts with a dot or a hyphen', () => {
  const s = fileSlug('...hidden', 'x.test');
  assert.match(s, /^[a-z0-9]/);
  assert.equal(fileSlug('.env', 'x.test'), 'env');
});

test('fileSlug is at most 60 characters and cut at a hyphen when it can', () => {
  const s = fileSlug('word '.repeat(40), 'x.test');
  assert.ok(s.length <= 60);
  assert.ok(!s.endsWith('-'));
  assert.match(s, /^(word-)*word$/);
});

test('fileSlug cuts a long single word hard at 60', () => {
  assert.equal(fileSlug('a'.repeat(100), 'x.test').length, 60);
});

test('fileSlug never returns a Windows device name', () => {
  assert.equal(fileSlug('CON', 'x.test'), 'con-page');
  assert.equal(fileSlug('nul', 'x.test'), 'nul-page');
  assert.equal(fileSlug('COM1', 'x.test'), 'com1-page');
  assert.equal(fileSlug('lpt9', 'x.test'), 'lpt9-page');
});

test('fileSlug keeps only [a-z0-9-]', () => {
  assert.match(fileSlug('A/B\\C:D*E?F"G<H>I|J', 'x.test'), /^[a-z0-9-]+$/);
});
