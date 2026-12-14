// @ts-check
/**
 * Scroll and gather (story T-05), driven directly in the page with the harness stub as service
 * worker, on its own virtual list (test/fixtures/pages/virtual-list.html has no script, so it cannot
 * load more rows). T-05.1 with the real worker, started from the popup, is in e2e/stories.spec.js.
 */

import { expect, test } from '@playwright/test';
import { GATHER_ID, buildHarnessExtension, startHarness } from './page-harness.js';
import { pollUntil } from './util.js';

/** @typedef {import('../src/shared/types.js').PageNode} PageNode */

const LIST = `<!doctype html><html><head><title>Long list</title>
<style>body { margin: 0; font: 14px sans-serif; } .row { height: 30px; display: flex; gap: 8px; align-items: center; }</style>
</head><body>
<h1>Results</h1>
<div id="scroller" style="height:600px;overflow:auto;border:1px solid #888">
  <div id="spacer" style="position:relative">
    <div id="rows" style="position:absolute;left:0;right:0;top:0"></div>
  </div>
</div>
<p style="height:2000px">After the list.</p>
<script>
  const N = 1240, H = 30, WIN = 40;
  const scroller = document.getElementById('scroller');
  const rows = document.getElementById('rows');
  document.getElementById('spacer').style.height = (N * H) + 'px';
  function render() {
    const start = Math.max(0, Math.floor(scroller.scrollTop / H) - 5);
    rows.style.top = (start * H) + 'px';
    const list = [];
    for (let i = start; i < Math.min(N, start + WIN); i++) {
      const d = document.createElement('div'); d.className = 'row';
      const a = document.createElement('a'); a.href = '/item/' + i; a.textContent = 'Item ' + i;
      const s = document.createElement('span'); s.textContent = 'costs ' + (i * 3);
      d.append(a, s); list.push(d);
    }
    rows.replaceChildren(...list);
  }
  scroller.addEventListener('scroll', render);
  render();
  window.__clicks = 0;
  document.addEventListener('click', () => { window.__clicks++; }, true);
  window.addEventListener('click', () => { window.__clicks++; }, true);
</script>
</body></html>`;

const SUMMARY = { id: '22222222-2222-4333-8444-555555555555', kind: 'gather', parts: 1, words: 5600, tokens: 7400, secretsHidden: 0, framesUnreadable: 0, warnings: [], copied: true, gatherable: false, title: 'Long list', at: '' };

/** @param {PageNode} n @returns {string} */
const allText = (n) => (n.tag === '#text' ? (n.text ?? '') : (n.kids ?? []).map(allText).join(''));
/** @param {PageNode} n @param {(n: PageNode) => boolean} pred @returns {PageNode | null} */
function find(n, pred) {
  if (pred(n)) return n;
  for (const k of n.kids ?? []) {
    const f = find(k, pred);
    if (f) return f;
  }
  return null;
}

/**
 * @param {string} extDir
 * @returns {Promise<{ h: import('./page-harness.js').Harness, page: import('@playwright/test').Page }>}
 */
async function open(extDir) {
  const h = await startHarness(extDir, { '/list.html': LIST });
  await h.setReplies({ 'page/gathered': { summaryFromRows: SUMMARY } });
  const page = await h.open('list.html');
  await page.waitForLoadState('load');
  await page.bringToFront();
  await page.evaluate(() => {
    const s = /** @type {HTMLElement} */ (document.getElementById('scroller'));
    s.scrollTop = 150;
    window.scrollTo(0, 40);
  });
  await h.inject(page);
  return { h, page };
}

/** @param {import('./page-harness.js').Harness} h @returns {Promise<any>} */
async function gathered(h) {
  return pollUntil(
    async () => (await h.messages()).find((m) => m.msg.type === 'page/gathered') ?? null,
    { timeoutMs: 70_000, intervalMs: 250, message: 'no page/gathered message' },
  );
}

test.describe('gather', () => {
  /** @type {string} */
  let extDir;
  test.beforeAll(async () => {
    extDir = await buildHarnessExtension();
  });

  test('T-05.1 T-05.2 T-05.4 gathers every row once, in order, puts the scroll back and never clicks', async () => {
    test.setTimeout(120_000);
    const { h, page } = await open(extDir);
    try {
      const before = await page.evaluate(() => ({ top: document.getElementById('scroller')?.scrollTop, y: scrollY }));
      // The page copy found the list (gather hint) before gathering.
      const snap = await h.call(page, 'take', { mode: 'page' });
      expect(snap.gather).toMatchObject({ reason: 'scroll-container', expected: null });
      expect(find(snap.root, (n) => n.ref === snap.gather.ref)?.attrs?.id).toBe('rows');

      await h.call(page, 'gatherStart', { gatherId: GATHER_ID, sticky: false });
      const progress = await pollUntil(async () => (await h.ui(page, 'toast'))?.toast?.lines?.[0], { message: 'no progress toast' });
      expect(progress).toMatch(/^Gathering rows… [\d,]+ so far\.$/);
      const msg = await gathered(h);
      expect(msg.msg.gatherId).toBe(GATHER_ID);
      const tree = msg.msg.snapshot;
      // The gathered count travels in the hint; the worker puts it in summary.rows.
      expect(tree.gather).toMatchObject({ rows: 1240 });
      const list = /** @type {PageNode} */ (find(tree.root, (n) => n.attrs?.id === 'rows'));
      const texts = (list.kids ?? []).map((k) => allText(k).replace(/\s+/g, ' ').trim());
      expect(texts).toHaveLength(1240);
      expect(new Set(texts).size).toBe(1240);
      expect(texts).toEqual(Array.from({ length: 1240 }, (_, i) => `Item ${i}costs ${i * 3}`));
      const refs = new Set();
      /** @param {PageNode} n */
      const walk = (n) => {
        expect(refs.has(n.ref)).toBe(false);
        refs.add(n.ref);
        (n.kids ?? []).forEach(walk);
      };
      walk(tree.root);

      const after = await page.evaluate(() => ({ top: document.getElementById('scroller')?.scrollTop, y: scrollY }));
      expect(Math.abs(/** @type {number} */ (after.top) - /** @type {number} */ (before.top))).toBeLessThanOrEqual(1);
      expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
      expect(await page.evaluate(() => /** @type {any} */ (window).__clicks)).toBe(0);
      const toast = await pollUntil(async () => {
        const t = await h.ui(page, 'toast');
        return t?.toast?.lines?.[0]?.startsWith('Copied') ? t : null;
      }, { message: 'no gathered toast' });
      expect(toast.toast.lines[0]).toBe('Copied 1,240 rows (5,600 words). Paste it into your AI.');
    } finally {
      await h.close();
    }
  });

  test('T-05.3 Esc after the second step copies the rows so far and says it stopped', async () => {
    const { h, page } = await open(extDir);
    try {
      await h.call(page, 'gatherStart', { gatherId: GATHER_ID, sticky: false });
      let first = 0;
      await pollUntil(async () => {
        const line = (await h.ui(page, 'toast'))?.toast?.lines?.[0] ?? '';
        const n = Number((/([\d,]+) so far/.exec(line)?.[1] ?? '0').replace(/,/g, ''));
        if (!first && n) first = n;
        return first && n > first;
      }, { message: 'the gather did not make a second step' });
      await page.keyboard.press('Escape');
      const msg = await gathered(h);
      const list = /** @type {PageNode} */ (find(msg.msg.snapshot.root, (n) => n.attrs?.id === 'rows'));
      expect((list.kids ?? []).length).toBeLessThan(1240);
      expect(msg.msg.snapshot.stats.truncated).toBe(false);
      const line = await pollUntil(async () => {
        const l = (await h.ui(page, 'toast'))?.toast?.lines?.[0] ?? '';
        return l.startsWith('Stopped') ? l : null;
      }, { message: 'no stopped toast' });
      expect(line).toMatch(/^Stopped at \d+ rows\. Copied [\d,]+ words\. Paste it into your AI\.$/);
      expect(await h.call(page, 'gatherActive')).toBe(false);
    } finally {
      await h.close();
    }
  });

  test('T-05.5 with the row cap lowered to 100 the copy has 100 rows and is marked truncated', async () => {
    const capped = await buildHarnessExtension({ limits: { gatherMaxRows: 100 } });
    const { h, page } = await open(capped);
    try {
      await h.call(page, 'gatherStart', { gatherId: GATHER_ID, sticky: false });
      const msg = await gathered(h);
      const list = /** @type {PageNode} */ (find(msg.msg.snapshot.root, (n) => n.attrs?.id === 'rows'));
      expect(list.kids).toHaveLength(100);
      expect(msg.msg.snapshot.stats.truncated).toBe(true);
    } finally {
      await h.close();
    }
  });
});
