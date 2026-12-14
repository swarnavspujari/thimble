// @ts-check
// The CSS and icons embedded in src/page/styles.js are verbatim copies of src/ui/*.css and icons/.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import vm from 'node:vm';

const ROOT = resolve(import.meta.dirname, '..', '..');
/** @param {string} p */
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

/** Runs styles.js in a bare context (it needs no DOM until sheet() is called). */
function loadStyles() {
  /** @type {any} */
  const context = { CSSStyleSheet: class { replaceSync() {} } };
  vm.createContext(context);
  vm.runInContext(read('src/page/styles.js'), context, { filename: 'styles.js' });
  return context.__thimble.styles;
}

/** @param {string} svg @returns {[string, Record<string, string>][]} children of the <svg> */
function svgShapes(svg) {
  const inner = svg.replace(/^\s*<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  return [...inner.matchAll(/<([a-z]+)([^>]*?)\/>/g)].map((m) => [
    m[1],
    Object.fromEntries([...m[2].matchAll(/([a-z-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])),
  ]);
}

const styles = loadStyles();

test('styles.js: TOKENS is a verbatim copy of src/ui/tokens.css', () => {
  assert.equal(styles.TOKENS, read('src/ui/tokens.css'));
});

test('styles.js: every copied base rule appears verbatim in src/ui/base.css', () => {
  const base = read('src/ui/base.css');
  assert.ok(styles.BASE.length > 20);
  for (const rule of styles.BASE) assert.ok(base.includes(rule), `not in base.css:\n${rule}`);
});

test('styles.js: every copied picker rule appears verbatim in src/ui/thimble.css', () => {
  const css = read('src/ui/thimble.css');
  for (const rule of styles.PICK) assert.ok(css.includes(rule), `not in thimble.css:\n${rule}`);
});

test('styles.js: the rules the page UI uses are present', () => {
  const selectors = [...styles.BASE, ...styles.PICK].map((r) => r.split('{')[0].trim());
  for (const want of [
    '.n-btn', '.n-btn-link', '.n-btn-primary', '.n-btn-sm', '.n-iconbtn', '.n-iconbtn-sm', '.n-kbd',
    '.n-keys', '.n-icon', '.n-toast', '.n-toast-danger > .n-icon', '.n-progress-indeterminate',
    '.n-vh', '.n-notice', ':focus-visible,\n.is-focus', '@keyframes n-rise', '.n-pick-outline',
    ".n-pick-outline[data-state='chosen']", '.n-pick-chip', ".n-pick-chip[data-side='below']",
    '.n-pick-chip-meta', '.n-pick-hint', '@media (prefers-reduced-motion: reduce)', '@media (forced-colors: active)',
  ]) {
    assert.ok(selectors.includes(want), `missing rule ${want}`);
  }
});

test('styles.js: the in-page CSS loads nothing (no url(), no @import)', () => {
  assert.doesNotMatch(styles.CSS_TEXT, /url\(/);
  assert.doesNotMatch(styles.CSS_TEXT, /@import/);
  assert.match(styles.CSS_TEXT, /^:host \{ all: initial; \}/);
});

test('styles.js: every icon shape equals its icons/<name>.svg', () => {
  const names = Object.keys(styles.ICONS);
  assert.ok(names.length >= 10);
  for (const name of names) {
    const want = svgShapes(read(`icons/${name}.svg`));
    assert.deepEqual(JSON.parse(JSON.stringify(styles.ICONS[name])), want, `icon ${name} differs`);
  }
});
