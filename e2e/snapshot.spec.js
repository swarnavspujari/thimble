// @ts-check
/**
 * __thimble.snapshot.take(): what the page tree keeps and what it leaves out (contracts 5.2,
 * section 12 B1 done-check). Uses its own minimal pages until B2's fixtures land; after
 * integration, re-run it against test/fixtures/pages (shadow-components, forms, iframes, huge).
 */

import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { REPO_ROOT } from './build-extension.mjs';
import { ORIGIN_B, buildHarnessExtension, startHarness } from './page-harness.js';

/** @typedef {import('../src/shared/types.js').PageNode} PageNode */

const MAIN = `<!doctype html>
<html lang="en"><head><title>Snapshot test</title>
<meta name="description" content="A test page">
<meta property="og:title" content="OG title">
<meta name="robots" content="noindex">
<link rel="canonical" href="/canonical">
<script type="application/ld+json">{"@type":"Product","name":"Thing","__proto__":{"x":1}}</script>
<script type="application/ld+json">{ not json</script>
</head>
<body style="background:#fff">
  <h1>Visible heading</h1>
  <p>Plain   text
     collapsed.</p>
  <div style="display:none">HIDDEN_DISPLAY</div>
  <div style="background:#fff"><p style="color:#fff">WHITE_ON_WHITE</p></div>
  <span aria-hidden="true">ARIA_HIDDEN</span>
  <span style="visibility:hidden">VISIBILITY_HIDDEN</span>
  <span style="opacity:0">OPACITY_ZERO</span>
  <span class="sr" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">SR_ONLY_TEXT</span>
  <x-card></x-card>
  <form>
    <label for="pw">Password</label><input id="pw" type="password">
    <input name="api_key" id="apikey">
    <input id="plain" type="text" placeholder="Your name">
    <input type="hidden" name="h" value="HIDDEN_INPUT">
    <label for="sel">Grind</label><select id="sel"><option>One</option><option selected>Two</option></select>
    <input type="checkbox" id="cb" checked>
  </form>
  <a id="rel" href="/next?x=1">Next</a>
  <a id="js" href="javascript:alert(1)">Bad</a>
  <pre>  keep   spaces
line two</pre>
  <s>old price</s>
  <iframe id="same" src="/frame.html" title="Same frame" style="width:300px;height:100px"></iframe>
  <iframe id="cross" src="${ORIGIN_B}/frame.html" title="Store chat" style="width:300px;height:100px"></iframe>
  <div itemscope itemtype="https://schema.org/Product"><span itemprop="name">Micro thing</span><meta itemprop="sku" content="SKU1"></div>
  <script>
    customElements.define('x-card', class extends HTMLElement {
      constructor() { super(); const r = this.attachShadow({ mode: 'closed' });
        const p = document.createElement('p'); p.textContent = 'CLOSED_SHADOW_TEXT'; r.append(p);
        const s = document.createElement('slot'); r.append(s); }
    });
    document.getElementById('pw').value = 'hunter2secret';
    document.getElementById('apikey').value = 'k-123-secret';
    document.getElementById('plain').value = 'typed value';
  </script>
</body></html>`;

const FRAME = `<!doctype html><html><head><title>Frame</title></head><body><p>SAME_ORIGIN_FRAME_TEXT</p></body></html>`;
const CROSS = `<!doctype html><html><head><title>Cross</title></head><body><p>CROSS_ORIGIN_FRAME_TEXT</p></body></html>`;

/** @param {number} n elements; each has one text node */
const gen = (n) => `<!doctype html><html><head><title>Big</title></head><body><div id="root"></div><script>
  const root = document.getElementById('root'); const f = document.createDocumentFragment();
  for (let i = 0; i < ${n}; i++) { const s = document.createElement('span'); s.textContent = 'w' + i + ' '; f.append(s); }
  root.append(f);
</script></body></html>`;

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

/** @type {string} */
let extDir;
/** A long page (so the row search runs) whose main region holds an open shadow root with element children. */
const SHADOW_TOP = `<!doctype html><html lang="en"><head><title>Shadow top</title></head><body>
<main><x-top></x-top><img id="ss" alt="Tower" width="120" height="90" src="/s.jpg" srcset="https://a.test/img/w_240,h_180/s.jpg 240w,https://a.test/img/w_960,h_720/l.jpg 960w,https://a.test/m.jpg 480w"><div style="height: 5000px"></div></main>
<script>
  const root = document.querySelector('x-top').attachShadow({ mode: 'open' });
  const p = document.createElement('p');
  p.textContent = 'INSIDE_OPEN_SHADOW';
  root.append(p, document.createElement('div'));
</script></body></html>`;

/**
 * A store page's screen-reader copies (Amazon's a-offscreen, aok-offscreen, a-icon-alt): faded to
 * opacity 0 or clipped away, with the visible copy aria-hidden. Plus hidden text that must stay out.
 */
const STORE_SR = `<!doctype html><html lang="en"><head><title>Store</title><style>
  .off { position: absolute; opacity: 0; left: 0; }
  .alt { position: absolute; opacity: 0; clip-path: circle(0); width: 60px; height: 12px; overflow: hidden; }
  .price, .stars { position: relative; }
</style></head><body>
  <h1>Kettle</h1>
  <span class="stars"><i><span class="alt">4.4 out of 5 stars</span></i><span aria-hidden="true">★★★★☆</span></span>
  <span class="price"><span class="off" id="p">$143.95</span><span aria-hidden="true">$143<sup>95</sup></span></span>
  <span class="price"><span class="off" id="unfilled">null</span><span aria-hidden="true">$79.99</span></span>
  <div class="price"><span class="off" id="lone">FADED_WITHOUT_COPY</span></div>
  <div class="price"><span class="off" id="block">FADED_BLOCK<b>child</b></span><span aria-hidden="true">x</span></div>
  <div style="opacity:0">FADED_STATIC</div>
</body></html>`;

test.beforeAll(async () => {
  extDir = await buildHarnessExtension();
});

test.describe('snapshot.take', () => {
  /** @type {import('./page-harness.js').Harness} */
  let h;
  test.beforeEach(async () => {
    h = await startHarness(extDir, {
      '/main.html': MAIN,
      '/frame.html': FRAME,
      'b:/frame.html': CROSS,
      '/huge.html': gen(100_000),
      '/medium.html': gen(2_500),
      '/shadow-top.html': SHADOW_TOP,
      '/static-list.html': `<!doctype html><html lang="en"><head><title>References</title></head><body><main><h1>References</h1><ol>${Array.from({ length: 220 }, (_, i) => `<li>Author ${i}. A long reference title number ${i}. Journal of Things, 2020.</li>`).join('')}</ol></main></body></html>`,
      '/store-sr.html': STORE_SR,
      '/disclosures.html': fs.readFileSync(path.join(REPO_ROOT, 'test', 'fixtures', 'pages', 'disclosures.html'), 'utf8'),
    });
  });
  test.afterEach(async () => {
    await h.close();
  });

  test('store screen-reader copies faded to opacity 0 or clipped away are kept once; other faded text stays out', async () => {
    const page = await h.open('store-sr.html');
    await page.waitForLoadState('load');
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    const text = allText(snap.root);
    expect(text).toContain('4.4 out of 5 stars');
    expect(text.split('$143').length - 1).toBe(1);
    expect(find(snap.root, (n) => n.attrs?.id === 'p')?.srOnly).toBe(true);
    for (const gone of ['null', '$79.99', '★', 'FADED_WITHOUT_COPY', 'FADED_BLOCK', 'FADED_STATIC']) {
      expect(text, gone).not.toContain(gone);
    }
  });

  test('keeps visible text, closed shadow roots and same-origin frames; drops hidden text and secrets', async () => {
    const page = await h.open('main.html');
    await page.waitForLoadState('load');
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    const text = allText(snap.root);
    expect(text).toContain('Visible heading');
    expect(text).toContain('Plain text collapsed.');
    expect(text).toContain('CLOSED_SHADOW_TEXT');
    expect(text).toContain('SAME_ORIGIN_FRAME_TEXT');
    expect(text).toContain('SR_ONLY_TEXT');
    for (const gone of ['HIDDEN_DISPLAY', 'WHITE_ON_WHITE', 'ARIA_HIDDEN', 'VISIBILITY_HIDDEN', 'OPACITY_ZERO', 'CROSS_ORIGIN_FRAME_TEXT']) {
      expect(text, gone).not.toContain(gone);
    }
    expect(JSON.stringify(snap)).not.toContain('hunter2secret');
    expect(JSON.stringify(snap)).not.toContain('k-123-secret');
    expect(JSON.stringify(snap)).not.toContain('HIDDEN_INPUT');
    expect(snap.stats.hiddenSkipped).toBeGreaterThan(0);
    expect(snap.stats.shadowRoots).toBeGreaterThanOrEqual(1);
    expect(snap.key).toBe('');
    expect(snap.top).toBe(true);

    const pw = find(snap.root, (n) => n.attrs?.id === 'pw');
    expect(pw?.form).toEqual({ kind: 'secret' });
    expect(pw?.name).toBe('Password');
    expect(find(snap.root, (n) => n.attrs?.id === 'apikey')?.form).toEqual({ kind: 'secret' });
    expect(find(snap.root, (n) => n.attrs?.id === 'plain')?.form).toEqual({ kind: 'text', value: 'typed value', placeholder: 'Your name' });
    const sel = find(snap.root, (n) => n.attrs?.id === 'sel');
    expect(sel?.form?.kind).toBe('select');
    expect(sel?.form?.value).toBe('Two');
    // A select is named by its <label for> (each field type has its own labels getter).
    expect(sel?.name).toBe('Grind');
    expect(find(snap.root, (n) => n.attrs?.id === 'cb')?.form).toEqual({ kind: 'checkbox', checked: true });

    const sr = find(snap.root, (n) => n.attrs?.class === 'sr');
    expect(sr?.srOnly).toBe(true);
    expect(find(snap.root, (n) => n.tag === 'pre')?.pre).toBe(true);
    expect(allText(/** @type {PageNode} */ (find(snap.root, (n) => n.tag === 'pre')))).toContain('  keep   spaces\nline two');
    expect(find(snap.root, (n) => n.tag === 's')?.struck).toBe(true);
    expect(find(snap.root, (n) => n.tag === 'x-card')?.shadow).toBe(true);
    expect(find(snap.root, (n) => n.attrs?.id === 'rel')?.attrs?.href).toBe('https://a.test/next?x=1');
    expect(find(snap.root, (n) => n.attrs?.id === 'js')?.attrs?.href).toBeUndefined();

    const cross = find(snap.root, (n) => n.attrs?.id === 'cross');
    expect(cross?.frame).toBe('');
    expect(cross?.attrs?.src).toBe(`${ORIGIN_B}/frame.html`);
    expect(cross?.name).toBe('Store chat');
    const same = find(snap.root, (n) => n.attrs?.id === 'same');
    expect(same?.frame).toBeUndefined();
    expect(allText(/** @type {PageNode} */ (same))).toContain('SAME_ORIGIN_FRAME_TEXT');

    const h1 = find(snap.root, (n) => n.tag === 'h1');
    expect(h1?.role).toBe('heading');
    expect(h1?.box?.length).toBe(4);
    expect(h1?.display).toBe('block');

    expect(snap.meta.title).toBe('Snapshot test');
    expect(snap.meta.url).toBe('https://a.test/main.html');
    expect(snap.meta.lang).toBe('en');
    expect(snap.meta.canonical).toBe('https://a.test/canonical');
    expect(snap.meta.meta).toEqual({ description: 'A test page', 'og:title': 'OG title' });
    expect(snap.meta.jsonLd).toHaveLength(1);
    expect(snap.meta.jsonLd[0].name).toBe('Thing');
    expect(snap.meta.microdata[0]).toEqual({ type: 'https://schema.org/Product', props: { name: ['Micro thing'], sku: ['SKU1'] } });
    expect(snap.viewport.width).toBeGreaterThan(0);
  });

  test('a shadow root near the top of the page does not break the take; srcset is parsed like Chrome does', async () => {
    const page = await h.open('shadow-top.html');
    await page.waitForLoadState('load');
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    expect(allText(snap.root)).toContain('INSIDE_OPEN_SHADOW');
    // srcset without spaces after its commas, and commas inside a URL: the largest candidate.
    expect(find(snap.root, (n) => n.attrs?.id === 'ss')?.attrs?.['srcset-best']).toBe('https://a.test/img/w_960,h_720/l.jpg');
  });

  test('collapsed disclosures are read in place with their labels; hidden non-disclosures and the header menu stay out', async () => {
    const page = await h.open('disclosures.html');
    await page.waitForLoadState('load');
    const before = await page.evaluate(() => document.body.innerHTML);
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    const text = allText(snap.root);
    for (const shown of ['100 g coarse ground coffee', 'Strain it through the filter.', 'Pour it over ice', 'Grind them coarse']) expect(text).toContain(shown);
    for (const hidden of ['Shop the beans', 'COLDBREW50', 'Tooltip text', '✦', 'White text', 'newsletter', 'Template text']) expect(text).not.toContain(hidden);
    const steps = find(snap.root, (n) => n.attrs?.id === 'panel-steps');
    expect(steps).toMatchObject({ disclosure: 'Steps', collapsed: true });
    expect(find(snap.root, (n) => n.attrs?.id === 'tab-ice')).toMatchObject({ disclosure: 'Over ice', collapsed: true });
    expect(find(snap.root, (n) => n.attrs?.id === 'tab-milk')?.disclosure).toBe('With milk');
    // The controls whose names became labels are not content.
    expect(find(snap.root, (n) => n.role === 'tab')).toBeNull();
    // Reading the panels changed nothing on the page.
    expect(await page.evaluate(() => document.body.innerHTML)).toBe(before);
  });

  test('a long static list on a long page gets no gather hint (nothing loads on scroll)', async () => {
    const page = await h.open('static-list.html');
    await page.waitForLoadState('load');
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    expect(snap.gather).toBeNull();
  });

  test('a same-origin child frame returns null (its parent inlines it); a cross-origin frame snapshots itself', async () => {
    const page = await h.open('main.html');
    await page.waitForLoadState('load');
    await h.inject(page, { allFrames: true });
    const id = await h.tabId(page);
    const results = await h.sw.evaluate(([t]) => /** @type {any} */ (globalThis).takeAll(t, { mode: 'page' }), [id]);
    const top = results.find((/** @type {any} */ r) => r.frameId === 0);
    expect(top.result.top).toBe(true);
    const others = results.filter((/** @type {any} */ r) => r.frameId !== 0);
    const crossFrame = others.find((/** @type {any} */ r) => r.result && r.result.url === `${ORIGIN_B}/frame.html`);
    expect(crossFrame.result.top).toBe(false);
    expect(allText(crossFrame.result.root)).toContain('CROSS_ORIGIN_FRAME_TEXT');
    const sameFrame = others.filter((/** @type {any} */ r) => r.result === null);
    expect(sameFrame).toHaveLength(1);
  });

  test('stops at LIMITS.maxNodes on a 200,000-node page and marks it truncated', async () => {
    const page = await h.open('huge.html');
    await page.waitForLoadState('load');
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    expect(snap.stats.truncated).toBe(true);
    expect(snap.stats.nodes).toBeLessThanOrEqual(150_000);
    expect(snap.stats.nodes).toBeGreaterThan(140_000);
  });

  test('takes a 5,000-node page in under 1.5 s', async () => {
    const page = await h.open('medium.html');
    await page.waitForLoadState('load');
    await h.inject(page);
    const snap = await h.call(page, 'take', { mode: 'page' });
    expect(snap.stats.nodes).toBeGreaterThanOrEqual(5_000);
    expect(snap.stats.truncated).toBe(false);
    expect(snap.stats.ms).toBeLessThan(1_500);
  });
});
