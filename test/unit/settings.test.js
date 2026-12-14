// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_KIT_CHOICES,
  DEFAULT_SETTINGS,
  normalizeKitChoices,
  normalizeSettings,
  renderOptionsFrom,
} from '../../src/shared/settings.js';

test('defaults', () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeKitChoices(undefined), DEFAULT_KIT_CHOICES);
  assert.equal(DEFAULT_SETTINGS.copyOnOpen, true);
  assert.equal(DEFAULT_SETTINGS.toastStays, false);
  assert.equal(DEFAULT_KIT_CHOICES.reload, false);
});

test('anything that is not an object gives the defaults and never throws', () => {
  for (const raw of [null, undefined, 1, 'x', true, [], [1, 2], () => 1, Symbol('s')]) {
    assert.deepEqual(normalizeSettings(raw), DEFAULT_SETTINGS);
    assert.deepEqual(normalizeKitChoices(raw), DEFAULT_KIT_CHOICES);
  }
});

test('valid values are kept', () => {
  const raw = {
    v: 1, copyOnOpen: false, links: false, images: false, frontMatter: false,
    hideSecrets: false, showToast: false, toastStays: true,
  };
  assert.deepEqual(normalizeSettings(raw), raw);
  const kit = {
    v: 1, text: false, outline: false, html: false, requests: false, errors: false,
    media: false, storageKeys: false, styles: false, screenshot: false, reload: true,
  };
  assert.deepEqual(normalizeKitChoices(kit), kit);
});

test('T-13.2 unknown keys are dropped and wrong types take the default', () => {
  const settings = normalizeSettings({ links: 'no', images: 0, extra: true, toastStays: true, v: 7 });
  assert.deepEqual(settings, { ...DEFAULT_SETTINGS, toastStays: true });
  assert.ok(!('extra' in settings));
  const kit = normalizeKitChoices({ reload: 'yes', text: null, hideSecrets: false, screenshot: false });
  assert.deepEqual(kit, { ...DEFAULT_KIT_CHOICES, screenshot: false });
  assert.ok(!('hideSecrets' in kit));
});

test('inherited and prototype keys are ignored, and the result is a fresh object', () => {
  const raw = Object.create({ links: false });
  assert.equal(normalizeSettings(raw).links, true);
  const polluted = JSON.parse('{"__proto__": {"links": false}}');
  assert.equal(normalizeSettings(polluted).links, true);
  const a = normalizeSettings({});
  assert.notEqual(a, DEFAULT_SETTINGS);
  assert.ok(!Object.isFrozen(a));
});

test('renderOptionsFrom copies the four render fields only', () => {
  const settings = normalizeSettings({ links: false, hideSecrets: false });
  assert.deepEqual(renderOptionsFrom(settings), {
    links: false, images: true, frontMatter: true, hideSecrets: false,
  });
});
