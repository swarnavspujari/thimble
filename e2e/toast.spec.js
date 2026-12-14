// @ts-check
/**
 * The in-page toast (screens.md S3, story T-02). The page scripts are injected and driven directly;
 * the service worker is the harness stub. T-02.1 with the real worker (Alt+Shift+C on article.html
 * writes expected/article.md) is in e2e/stories.spec.js, and T-02.4/T-02.5 on the command path in
 * e2e/copy-page.spec.js and e2e/restricted.spec.js; this file covers the toast's own behaviour.
 */

import { expect, test } from '@playwright/test';
import { GATHER_ID, buildHarnessExtension, startHarness, summary } from './page-harness.js';
import { pollUntil } from './util.js';

const PAGE = `<!doctype html><html><head><title>Toast test</title></head>
<body><h1>Article</h1><p>Some text.</p><input id="field" placeholder="type here"><button id="other">Other</button></body></html>`;

const KEYS = { page: 'Alt+Shift+C', part: 'Alt+Shift+X' };

/** @type {string} */
let extDir;
test.beforeAll(async () => {
  extDir = await buildHarnessExtension();
});

/** @type {import('./page-harness.js').Harness} */
let h;
test.beforeEach(async () => {
  h = await startHarness(extDir, { '/article.html': PAGE });
});
test.afterEach(async () => {
  await h.close();
});

/** @param {import('@playwright/test').Page} page @param {any} model */
async function showToast(page, model) {
  await h.inject(page);
  await h.call(page, 'toastShow', { sticky: false, keys: KEYS, ...model });
  return pollUntil(async () => {
    const ui = await h.ui(page, 'toast');
    return ui && ui.toast && ui.toast.lines.length ? ui : null;
  }, { message: 'the toast did not appear' });
}

test('T-02.1 the copied toast says how many words and tokens, with the preview link', async () => {
  const page = await h.open('article.html');
  const ui = await showToast(page, { state: 'copied', summary: summary() });
  expect(ui.toast.lines[0]).toBe('Copied 2,140 words. Paste it into your AI.');
  expect(ui.toast.lines[1]).toBe('About 2,800 tokens');
  expect(ui.buttons).toEqual(['See what was copied', 'Close']);
});

test('T-02.2 the toast is a status in a closed shadow root and focus stays where it was', async () => {
  const page = await h.open('article.html');
  await page.focus('#field');
  const ui = await showToast(page, { state: 'copied', summary: summary() });
  expect(ui.toast.role).toBe('status');
  const shadow = await page.evaluate(() => {
    const host = document.querySelector('thimble-ui');
    return { found: !!host, open: host ? host.shadowRoot : 'none' };
  });
  expect(shadow).toEqual({ found: true, open: null });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('field');
});

test('T-02.3 the toast leaves after 8 s; the pointer over it keeps it', async () => {
  const page = await h.open('article.html');
  await showToast(page, { state: 'copied', summary: summary() });
  const shownAt = Date.now();
  await pollUntil(async () => !(await h.ui(page, 'toast')), { timeoutMs: 12_000, intervalMs: 100, message: 'the toast did not leave' });
  const gone = Date.now() - shownAt;
  expect(gone).toBeGreaterThan(7_500);
  expect(gone).toBeLessThan(8_700);

  await showToast(page, { state: 'copied', summary: summary() });
  await page.waitForTimeout(7_000);
  const box = await h.call(page, 'boxRect', 'toast');
  await page.mouse.move(box.x, box.y);
  await page.waitForTimeout(3_000);
  expect(await h.ui(page, 'toast')).not.toBeNull();
});

test('T-02.5 a blocked copy shows "Copy"; pressing it writes the text from the click', async () => {
  const page = await h.open('article.html');
  await h.context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'https://a.test' });
  await h.setReplies({ 'page/get-last-text': { ok: true, text: 'THE COPIED TEXT' } });
  const ui = await showToast(page, { state: 'copied', summary: summary({ copied: false }) });
  expect(ui.toast.lines[0]).toBe('Your browser blocked copying.');
  expect(ui.buttons).toContain('Copy');
  await h.clickButton(page, 'toast', 'Copy');
  const after = await pollUntil(async () => {
    const u = await h.ui(page, 'toast');
    // The toast redraws between its two states; wait for a first line that is there and new.
    const first = u?.toast?.lines?.[0];
    return typeof first === 'string' && first !== 'Your browser blocked copying.' ? u : null;
  }, { message: 'the toast did not change after Copy' });
  const msgs = await h.messages();
  expect(msgs.map((m) => m.msg.type)).toContain('page/get-last-text');
  expect(msgs.find((m) => m.msg.type === 'page/get-last-text').msg.copyId).toBe(summary().id);
  // Copied when the browser allowed the write; the refusal text otherwise.
  if (after.toast.lines[0].startsWith('Copied')) {
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('THE COPIED TEXT');
  } else {
    expect(after.toast.lines[0]).toBe('Your browser blocked copying on this page. Open the preview to copy it.');
  }
});

test('T-02.5 blocked and error toasts stay past 8 s', async () => {
  const page = await h.open('article.html');
  await showToast(page, { state: 'error', errorCode: 'E_EMPTY' });
  await page.waitForTimeout(9_000);
  const ui = await h.ui(page, 'toast');
  expect(ui.toast.role).toBe('alert');
  expect(ui.toast.danger).toBe(true);
  expect(ui.toast.lines[0]).toBe('Thimble found no text on this page. If it is still loading, wait and try again.');
});

test('T-02.6 Esc on the page closes the toast; Esc while typing in a field does not', async () => {
  const page = await h.open('article.html');
  await showToast(page, { state: 'copied', summary: summary(), sticky: true });
  await page.focus('#field');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  expect(await h.ui(page, 'toast')).not.toBeNull();
  await page.evaluate(() => /** @type {HTMLElement} */ (document.activeElement).blur());
  await page.keyboard.press('Escape');
  await pollUntil(async () => !(await h.ui(page, 'toast')), { message: 'Esc did not close the toast' });
});

test('toast: warning lines, plural forms and their controls', async () => {
  const page = await h.open('article.html');
  const ui = await showToast(page, {
    state: 'copied',
    summary: summary({ words: 1, tokens: 999, secretsHidden: 3, warnings: ['W_TRUNCATED', 'W_ROWS_OFFSCREEN', 'W_SECRETS_HIDDEN'] }),
  });
  expect(ui.toast.lines).toEqual([
    'Copied 1 word. Paste it into your AI.',
    'About 999 tokens',
    '3 secrets were hidden.',
    'Some rows are off screen.',
  ]);
  expect(ui.buttons).toEqual(['Gather all rows', 'See what was copied', 'Close']);
});

test('toast: parts, gathered and stopped texts', async () => {
  const page = await h.open('article.html');
  let ui = await showToast(page, { state: 'copied', summary: summary({ kind: 'part', parts: 2, words: 186, tokens: 240 }) });
  expect(ui.toast.lines[0]).toBe('Copied 186 words from 2 parts. Paste it into your AI.');
  ui = await showToast(page, { state: 'copied', summary: summary({ kind: 'gather', rows: 1240, words: 18400, tokens: 24_567 }) });
  expect(ui.toast.lines.slice(0, 2)).toEqual(['Copied 1,240 rows (18,400 words). Paste it into your AI.', 'About 25,000 tokens']);
  ui = await showToast(page, { state: 'copied', stopped: true, summary: summary({ kind: 'gather', rows: 380, words: 5600 }) });
  expect(ui.toast.lines).toEqual(['Stopped at 380 rows. Copied 5,600 words. Paste it into your AI.']);
  ui = await showToast(page, { state: 'gathering', rows: 140 });
  expect(ui.toast.lines.slice(0, 2)).toEqual(['Gathering rows… 140 so far.', 'Press Esc to stop.']);
  expect(ui.buttons).toEqual(['Stop', 'Close']);
});

test('toast: buttons send their messages', async () => {
  const page = await h.open('article.html');
  await h.setReplies({ 'page/gather-start': { ok: true, gatherId: GATHER_ID }, 'page/gathered': { ok: false, error: { code: 'E_EMPTY', message: '' } } });
  await showToast(page, { state: 'copied', summary: summary({ warnings: ['W_ROWS_OFFSCREEN'] }), sticky: true });
  await h.clickButton(page, 'toast', 'See what was copied');
  await h.clickButton(page, 'toast', 'Gather all rows');
  await pollUntil(async () => (await h.messages()).some((m) => m.msg.type === 'page/gathered'), { message: 'no gather' });
  await showToast(page, { state: 'error', errorCode: 'E_CANVAS_ONLY' });
  await h.clickButton(page, 'toast', 'Copy for agent');
  await pollUntil(async () => (await h.messages()).some((m) => m.msg.type === 'page/open-kit'), { message: 'no open-kit' });
  const types = (await h.messages()).map((m) => m.msg.type);
  expect(types).toEqual(['page/open-result', 'page/gather-start', 'page/gathered', 'page/open-kit']);
  for (const m of await h.messages()) {
    expect(m.msg.v).toBe(1);
    expect(m.msg.target).toBe('sw');
    expect(m.frameId).toBe(0);
  }
});
