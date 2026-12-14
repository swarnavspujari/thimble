// @ts-check
/**
 * The part picker (screens.md S2, stories T-03 and T-04), driven directly in the page with the
 * harness stub as service worker, on its own product page. The real flow (Alt+Shift+X on
 * test/fixtures/pages/shopify-product.html, the clipboard against expected/shopify-product.md) is
 * T-03.3 in e2e/stories.spec.js.
 */

import { expect, test } from '@playwright/test';
import { ORIGIN_B, PICK_ID, buildHarnessExtension, startHarness, summary } from './page-harness.js';
import { pollUntil } from './util.js';

/** @typedef {import('../src/shared/types.js').PageNode} PageNode */

const SHOP = `<!doctype html><html lang="en"><head><title>Coffee shop</title>
<style>
  body { font: 16px/1.4 sans-serif; margin: 0; padding: 80px 20px 20px; }
  section, table, ul, form, pre, figure { margin: 0 0 24px; }
  #specs, #price, #variants, #notes, #buy, #code, #results { padding: 10px; }
  .card { display: inline-block; width: 120px; border: 1px solid #ccc; margin: 4px; }
</style></head>
<body>
<header><nav><a href="/">Home</a> <a href="/shop">Shop</a></nav></header>
<main id="main">
  <h1 id="title">Hambela Coffee</h1>
  <section id="price"><p>Sale price $21.00</p><p>Regular price $25.00 per bag</p></section>
  <section id="specs"><h2>Specs</h2>
    <p>Origin: Hambela Wamena, Guji</p><p>Process: Natural</p><p>Altitude: 2,100 m</p></section>
  <table id="variants"><thead><tr><th>Size</th><th>Price</th></tr></thead><tbody>
    <tr><td id="cell">250 g</td><td>$21</td></tr><tr><td>500 g</td><td>$38</td></tr>
    <tr><td>1 kg</td><td>$70</td></tr><tr><td>2 kg</td><td>$130</td></tr>
    <tr><td>3 kg</td><td>$190</td></tr><tr><td>4 kg</td><td>$250</td></tr>
    <tr><td>5 kg</td><td>$300</td></tr><tr><td>6 kg</td><td>$350</td></tr>
  </tbody></table>
  <ul id="notes"><li>Berry</li><li>Jasmine</li><li>Honey</li></ul>
  <form id="buy"><label>Qty <input name="qty" value="1"></label><label>Grind <select name="g"><option>Whole</option></select></label><button>Add</button></form>
  <pre id="code">brew --ratio 1:16
wait 4m
pour</pre>
  <img id="pic" alt="Bag" width="120" height="80" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='80'%3E%3Crect width='120' height='80' fill='%23c96'/%3E%3C/svg%3E">
  <div id="results">
    <div class="card"><a href="/p/1"><img alt="" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a><p>One</p></div>
    <div class="card"><a href="/p/2"><img alt="" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a><p>Two</p></div>
    <div class="card"><a href="/p/3"><img alt="" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a><p>Three</p></div>
    <div class="card"><a href="/p/4"><img alt="" width="40" height="40" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a><p>Four</p></div>
  </div>
  <p><a id="link" href="/elsewhere" style="display:inline-block;padding:10px">A link that must not open</a></p>
  <x-widget id="widget" style="display:block"></x-widget>
  <iframe id="cross" src="${ORIGIN_B}/frame.html" style="width:300px;height:80px"></iframe>
  <ol id="many">${Array.from({ length: 24 }, (_, i) => `<li style="padding:6px">Item number ${i + 1}</li>`).join('')}</ol>
  <p id="para">Brew it with <strong id="tok">care</strong> and patience every morning.</p>
  <input id="before" placeholder="focus starts here">
</main>
<script>
  window.__clicks = 0;
  document.addEventListener('click', () => { window.__clicks++; });
  customElements.define('x-widget', class extends HTMLElement {
    constructor() { super(); const r = this.attachShadow({ mode: 'closed' });
      const d = document.createElement('div'); d.id = 'inner'; d.style.padding = '20px';
      d.textContent = 'ONLY_IN_CLOSED_SHADOW widget text'; r.append(d); }
  });
</script>
</body></html>`;

const CROSS = `<!doctype html><html><body><p>Cross-origin chat</p></body></html>`;
const CFG = { pickId: PICK_ID, keys: { page: 'Alt+Shift+C', part: 'Alt+Shift+X' }, sticky: false, showToast: true };

/** @param {PageNode} n @returns {string} */
const allText = (n) => (n.tag === '#text' ? (n.text ?? '') : (n.kids ?? []).map(allText).join(''));

/** @type {string} */
let extDir;
test.beforeAll(async () => {
  extDir = await buildHarnessExtension();
});

/** @type {import('./page-harness.js').Harness} */
let h;
/** @type {import('@playwright/test').Page} */
let page;
test.beforeEach(async () => {
  h = await startHarness(extDir, { '/shop.html': SHOP, 'b:/frame.html': CROSS, '/elsewhere': '<p>Elsewhere</p>' });
  await h.setReplies({ 'page/picked': { ok: true, summary: summary({ kind: 'part', words: 214, tokens: 280 }) } });
  page = await h.open('shop.html');
  await page.setViewportSize({ width: 1280, height: 1400 });
  await page.waitForLoadState('load');
  await page.bringToFront();
  await h.inject(page);
});
test.afterEach(async () => {
  await h.close();
});

/** @param {Partial<typeof CFG>} [cfg] */
async function startPicker(cfg = {}) {
  await h.call(page, 'pickerStart', { ...CFG, ...cfg });
  return pollUntil(() => h.ui(page, 'picker'), { message: 'the picker did not start' });
}

/** @returns {Promise<any>} */
const ui = () => h.ui(page, 'picker');
/** @returns {Promise<any>} */
const state = () => h.call(page, 'pickerState');

/** @param {string} sel */
async function hover(sel) {
  await page.locator(sel).scrollIntoViewIfNeeded();
  const box = await page.locator(sel).boundingBox();
  if (!box) throw new Error(`no box for ${sel}`);
  await page.mouse.move(box.x + 5, box.y + 5);
}

/** @param {RegExp | string} want */
async function chipIs(want) {
  let last = '';
  return pollUntil(
    async () => {
      const u = await ui();
      const chip = u?.chips?.[u.chips.length - 1] ?? '';
      last = chip;
      return typeof want === 'string' ? chip === want && chip : want.test(chip) && chip;
    },
    { message: () => `chip ${want}, last chip "${last}"` },
  );
}

/** @param {string} text */
async function announced(text) {
  return pollUntil(async () => (await ui())?.live === text, { message: `announcement "${text}"` });
}

/** @returns {Promise<any[]>} */
async function picked() {
  return pollUntil(async () => {
    const msgs = (await h.messages()).filter((m) => m.msg.type === 'page/picked');
    return msgs.length ? msgs : null;
  }, { message: 'no page/picked message' });
}

test('T-03.1 the hint bar shows and focus goes to the picker (role application, "Choose a part to copy")', async () => {
  await page.focus('#before');
  const u = await startPicker();
  expect(u.hint).toBe('Click the part you want.');
  expect(u.text).toContain('wider or smaller');
  expect(u.text).toContain('click adds more');
  expect(u.buttons).toEqual(['Cancel']);
  expect(u.active).toMatchObject({ role: 'application', label: 'Choose a part to copy', roledesc: 'part picker' });
  await announced('Choose a part to copy. Arrow keys move, Enter copies, Space adds more, Escape stops.');
  // Starting from the keyboard, the first part is the main region.
  expect((await state()).current).toBe('main');
});

test('T-03.2 hovering shows the chip: a section with its words, the table with its rows', async () => {
  await startPicker();
  await hover('#specs p:nth-of-type(2)');
  await page.keyboard.press('ArrowUp');
  await chipIs(/^Section · \d+ words$/);
  // Pointing at a header cell outlines its row; one ↑ is the table.
  await hover('#variants th:first-child');
  await pollUntil(async () => (await state()).current === 'tr', { message: 'the header row is not outlined' });
  await page.keyboard.press('ArrowUp');
  await chipIs('Table · 8 rows');
});

test('T-03.3 clicking a part sends it with its chip label and shows the toast', async () => {
  await startPicker();
  // Point at a line of the specs, make the part wider, then click without moving.
  await hover('#specs p:nth-of-type(2)');
  await page.keyboard.press('ArrowUp');
  await chipIs(/^Section · \d+ words$/);
  await page.mouse.down();
  await page.mouse.up();
  const [msg] = await picked();
  expect(msg.msg.pickId).toBe(PICK_ID);
  const snap = msg.msg.snapshot;
  expect(snap.parts).toHaveLength(1);
  expect(snap.parts[0].attrs.id).toBe('specs');
  expect(allText(snap.parts[0])).toContain('Origin: Hambela Wamena, Guji');
  expect(snap.labels[0]).toMatch(/^Section · \d+ words$/);
  expect(snap.meta.title).toBe('Coffee shop');
  const toast = await pollUntil(async () => {
    const t = await h.ui(page, 'toast');
    return t?.toast?.lines?.length ? t : null;
  }, { message: 'no toast' });
  expect(toast.toast.lines[0]).toBe('Copied 214 words. Paste it into your AI.');
  expect(await h.call(page, 'pickerActive')).toBe(false);
});

test('T-03.4 ↑ from a cell reaches the table in ≤ 3 presses, ↓ goes to its first row group, Enter copies it', async () => {
  await startPicker();
  // A cell is a fragment: pointing at it outlines its row.
  await hover('#cell');
  await pollUntil(async () => (await state()).current === 'tr', { message: 'the row of the cell is not outlined' });
  let presses = 0;
  while ((await state()).current !== 'table' && presses < 3) {
    await page.keyboard.press('ArrowUp');
    presses++;
  }
  expect((await state()).current).toBe('table');
  expect(presses).toBeLessThanOrEqual(3);
  await page.keyboard.press('ArrowDown');
  expect((await state()).current).toBe('thead');
  await page.keyboard.press('Enter');
  const [msg] = await picked();
  expect(msg.msg.snapshot.parts[0].tag).toBe('thead');
});

test('T-03.5 Esc removes the picker, announces it, and sends nothing', async () => {
  await startPicker();
  await page.keyboard.press('Escape');
  await announced('Stopped. Nothing was copied.');
  await pollUntil(async () => (await page.evaluate(() => document.querySelectorAll('thimble-ui').length)) === 0, {
    message: 'the thimble-ui host stayed',
  });
  expect((await h.messages()).filter((m) => m.msg.type === 'page/picked')).toHaveLength(0);
});

test('T-03.6 a click on a link while picking does not open it or reach the page', async () => {
  await startPicker();
  await hover('#link');
  await page.mouse.click(...(await center('#link')));
  await picked();
  expect(page.url()).toBe('https://a.test/shop.html');
  expect(await page.evaluate(() => /** @type {any} */ (window).__clicks)).toBe(0);
});

test('T-03.7 a part inside a closed shadow root is outlined and copied', async () => {
  await startPicker();
  await hover('#widget');
  await chipIs(/^Section · 3 words$/);
  expect((await state()).currentId).toBe('inner');
  await page.mouse.click(...(await center('#widget')));
  const [msg] = await picked();
  expect(allText(msg.msg.snapshot.parts[0])).toContain('ONLY_IN_CLOSED_SHADOW');
});

test('T-03.8 focus returns to where it was after copy and after Esc', async () => {
  await page.focus('#before');
  await startPicker();
  await page.keyboard.press('Escape');
  await pollUntil(async () => !(await h.call(page, 'pickerActive')), { message: 'picker still active' });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('before');
  await startPicker();
  await page.keyboard.press('Enter');
  await picked();
  await pollUntil(async () => !(await h.call(page, 'pickerActive')), { message: 'picker still active' });
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('before');
});

test('T-03.9 every chip kind and announcement of screens.md S2', async () => {
  await startPicker();
  /** @type {[string, RegExp | string][]} */
  const cases = [
    ['#variants', 'Table · 8 rows'],
    ['#results', 'Results · 4 items'],
    ['#notes', 'List · 3 items'],
    ['#buy', 'Form · 2 fields'],
    ['#code', 'Code · 3 lines'],
    ['#pic', 'Image · 120 × 80'],
    ['#title', 'Heading · 2 words'],
    ['#price', /^Section · \d+ words$/],
    ['#cross', "Embedded part · can't be read"],
  ];
  for (const [sel, want] of cases) {
    await page.locator(sel).scrollIntoViewIfNeeded();
    const [x, y] = await edge(sel);
    await page.mouse.move(x, y);
    await chipIs(want);
  }
  // Keyboard moves announce the chip with the "·" read as a comma.
  await hover('#notes li:first-child');
  await page.keyboard.press('ArrowDown');
  await announced('Section, 1 word');
  await page.keyboard.press('ArrowUp');
  await announced('List, 3 items');
});

test('T-04.1 Shift+click two parts, then Enter: both are sent in page order', async () => {
  await startPicker();
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await edge('#notes')));
  await page.mouse.click(...(await edge('#price')));
  await page.keyboard.up('Shift');
  await page.keyboard.press('Enter');
  const [msg] = await picked();
  expect(msg.msg.snapshot.parts.map((/** @type {PageNode} */ p) => p.attrs?.id)).toEqual(['price', 'notes']);
  expect(msg.msg.snapshot.labels).toEqual([expect.stringMatching(/^Section · \d+ words$/), 'List · 3 items']);
});

test('T-04.2 hint bar texts and button labels for 1 and 2 parts', async () => {
  await startPicker();
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await edge('#price')));
  let u = await pollUntil(async () => ((await ui()).chosen === 1 ? ui() : null), { message: 'one part' });
  expect(u.hint).toBe('1 part chosen.');
  expect(u.buttons).toEqual(['Copy 1 part', 'Cancel']);
  expect(u.chips[0]).toMatch(/^1 · Section · \d+ words$/);
  await page.mouse.click(...(await edge('#notes')));
  await page.keyboard.up('Shift');
  u = await pollUntil(async () => ((await ui()).chosen === 2 ? ui() : null), { message: 'two parts' });
  expect(u.hint).toBe('2 parts chosen.');
  expect(u.buttons).toEqual(['Copy 2 parts', 'Cancel']);
  // The hint bar stays on one line (44 px) with the Copy button in it.
  const [bar] = await boxes('n-pick-hint');
  expect(Math.round(bar.h)).toBeLessThanOrEqual(44);
  expect(bar.w).toBeLessThan(1280 - 32);
  await h.clickButton(page, 'picker', 'Copy 2 parts');
  const [msg] = await picked();
  expect(msg.msg.snapshot.parts).toHaveLength(2);
});

test('T-04.3 Space adds and removes the outlined part', async () => {
  await startPicker();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await announced('Added. 1 part chosen.');
  expect((await ui()).chosen).toBe(1);
  await page.keyboard.press('Space');
  await announced('Removed. 0 parts chosen.');
  expect((await ui()).chosen).toBe(0);
});

test('T-04.4 choosing the parent of a chosen part keeps one part, the parent', async () => {
  await startPicker();
  // "Berry" is one word, so pointing at it outlines the list; ↓ goes to the item.
  await hover('#notes li:first-child');
  await pollUntil(async () => (await state()).current === 'ul', { message: 'the list is not outlined' });
  await page.keyboard.press('ArrowDown');
  expect((await state()).current).toBe('li');
  await page.keyboard.press('Space');
  await announced('Added. 1 part chosen.');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await pollUntil(async () => (await state()).chosen.join() === 'ul', { message: 'parent not chosen' });
  expect((await ui()).chosen).toBe(1);
});

test('T-04.5 the 21st part is refused', async () => {
  await startPicker();
  await hover('#many li:first-child');
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Space');
    await page.keyboard.press('ArrowRight');
  }
  await page.keyboard.press('Space');
  await announced('You can copy up to 20 parts at once.');
  expect((await state()).chosen).toHaveLength(20);
});

test('picker: with "show a message" off, a copy shows no toast unless the copy was blocked', async () => {
  await startPicker({ showToast: false });
  await page.keyboard.press('Enter');
  await picked();
  await pollUntil(async () => !(await h.call(page, 'pickerActive')), { message: 'picker still active' });
  await page.waitForTimeout(300);
  expect(await h.ui(page, 'toast')).toBeNull();
  await h.setReplies({ 'page/picked': { ok: true, summary: summary({ kind: 'part', copied: false }) } });
  await startPicker({ showToast: false });
  await page.keyboard.press('Enter');
  const toast = await pollUntil(async () => {
    const t = await h.ui(page, 'toast');
    return t?.toast?.lines?.length ? t : null;
  }, { message: 'no toast' });
  expect(toast.toast.lines[0]).toBe('Your browser blocked copying.');
});

test('picker: an error reply shows the error toast; a page navigation removes the picker and sends nothing', async () => {
  await h.setReplies({ 'page/picked': { ok: false, error: { code: 'E_FORBIDDEN_SENDER', message: 'x' } } });
  await startPicker();
  await page.keyboard.press('Enter');
  const toast = await pollUntil(async () => {
    const t = await h.ui(page, 'toast');
    return t?.toast?.lines?.length ? t : null;
  }, { message: 'no toast' });
  expect(toast.toast.role).toBe('alert');
  expect(toast.toast.lines[0]).toBe('Something went wrong inside Thimble. Try again.');
  const before = (await h.messages()).length;
  await startPicker();
  await page.goto('https://a.test/elsewhere');
  await page.waitForTimeout(300);
  expect((await h.messages()).length).toBe(before);
});

test('picker: pointing snaps to a block, never a word, a link or a one-word item', async () => {
  await startPicker();
  /** @type {[string, string, string?][]} pointer target, outlined tag, outlined id */
  const cases = [
    ['#tok', 'p', 'para'], // a bold word inside a paragraph
    ['#link', 'p', ''], // a link that fills its line
    ['#notes li:first-child', 'ul', 'notes'], // "Berry": one word
    ['#results .card:first-child p', 'div', ''], // "One" under a picture: the card
    ['#cell', 'tr', ''], // a table cell: its row
    ['#specs p:nth-of-type(1)', 'p', ''], // a paragraph stays a paragraph
  ];
  for (const [sel, tag, id] of cases) {
    await hover(sel);
    const s = await pollUntil(async () => {
      const st = await state();
      return st.current === tag && (id === undefined || st.currentId === id) ? st : null;
    }, { message: `${sel} should outline <${tag}${id ? `#${id}` : ''}>` });
    expect(s.current).toBe(tag);
  }
  expect((await ui()).chips.at(-1)).toMatch(/^Section · \d+ words$/);
});

test('picker: ← and → move between blocks at the same level, then on in reading order', async () => {
  await startPicker();
  await hover('#specs p:nth-of-type(3)'); // Altitude, the last line of the specs
  await pollUntil(async () => (await state()).current === 'p', { message: 'the line is not outlined' });
  await page.keyboard.press('ArrowLeft');
  await announced('Section, 2 words'); // "Process: Natural"
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight'); // no next line: the next block after the specs
  expect((await state()).currentId).toBe('variants');
  await announced('Table, 8 rows');
  await page.keyboard.press('ArrowLeft'); // the table's own sibling: the whole specs section
  expect((await state()).currentId).toBe('specs');
  // ↓ narrows to the first block inside; ← and → stay among its siblings.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  expect((await state()).current).toBe('thead');
  await page.keyboard.press('ArrowRight');
  expect((await state()).current).toBe('tbody');
  await page.keyboard.press('ArrowUp');
  expect((await state()).currentId).toBe('variants');
});

test('picker: the chip of a tall part stays in view and never covers a chosen part\'s number', async () => {
  await page.setViewportSize({ width: 1000, height: 500 });
  await startPicker();
  // Scroll so the long list starts above the window and fills it.
  await page.evaluate(() => {
    document.getElementById('many')?.scrollIntoView({ block: 'start' });
    window.scrollBy(0, 200);
  });
  await page.mouse.move(200, 300);
  await pollUntil(async () => (await state()).current === 'li', { message: 'no item outlined' });
  await page.keyboard.press('ArrowUp');
  expect((await state()).currentId).toBe('many');
  let chips = await boxes('n-pick-chip');
  const chip = /** @type {Box} */ (chips.at(-1));
  expect(chip.text).toBe('List · 24 items');
  expect(chip.y).toBeGreaterThanOrEqual(0);
  expect(chip.y + chip.h).toBeLessThanOrEqual(500);
  const [bar] = await boxes('n-pick-hint');
  expect(overlap(chip, bar)).toBe(false);

  // Choose the list: its numbered chip shows, the plain chip of the same part does not.
  await page.keyboard.press('Space');
  await announced('Added. 1 part chosen.');
  chips = await boxes('n-pick-chip');
  expect(chips[0].text).toBe('1 · List · 24 items');
  expect(chips[0].y).toBeGreaterThanOrEqual(0);
  expect(chips.at(-1)?.hidden).toBe(true);

  // Point at items near the numbered chip: their chips go beside it, not over it.
  for (const y of [40, 70, 100, 300]) {
    await page.mouse.move(90, y);
    await page.waitForTimeout(80);
    chips = await boxes('n-pick-chip');
    const [num, cur] = [chips[0], /** @type {Box} */ (chips.at(-1))];
    if (!cur.hidden) expect(overlap(num, cur), `pointer at y=${y}`).toBe(false);
  }
});

/** @typedef {{ text: string, x: number, y: number, w: number, h: number, hidden: boolean }} Box */

/** @param {Box} a @param {Box} b */
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * The boxes of the picker's elements with a class, read through the DevTools protocol (the
 * picker's shadow root is closed), in document order.
 * @param {string} cls
 * @returns {Promise<Box[]>}
 */
async function boxes(cls) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    const { root } = /** @type {{ root: any }} */ (await cdp.send('DOM.getDocument', { depth: -1, pierce: true }));
    /** @type {any[]} */
    const found = [];
    /** @param {any} n @returns {string} */
    const text = (n) => (n.nodeType === 3 ? String(n.nodeValue) : (n.children ?? []).map(text).join(''));
    /** @param {any} n */
    const walk = (n) => {
      const attrs = /** @type {string[]} */ (n.attributes ?? []);
      const i = attrs.indexOf('class');
      if (i >= 0 && attrs[i + 1].split(' ').includes(cls)) found.push(n);
      for (const c of n.children ?? []) walk(c);
      for (const s of n.shadowRoots ?? []) walk(s);
    };
    walk(root);
    /** @type {Box[]} */
    const out = [];
    for (const n of found) {
      const { model } = /** @type {{ model: { border: number[] } }} */ (await cdp.send('DOM.getBoxModel', { nodeId: n.nodeId }));
      const [x1, y1, x2, , , y3] = model.border;
      const attrs = /** @type {string[]} */ (n.attributes ?? []);
      const si = attrs.indexOf('style');
      const spans = (n.children ?? []).filter((/** @type {any} */ c) => c.localName === 'span').map(text);
      out.push({
        text: spans.length ? spans.join(' ') : text(n),
        x: x1,
        y: y1,
        w: x2 - x1,
        h: y3 - y1,
        hidden: si >= 0 && /visibility:\s*hidden/.test(attrs[si + 1]),
      });
    }
    return out;
  } finally {
    await cdp.detach();
  }
}

/** @param {string} sel @returns {Promise<[number, number]>} a point just inside the top-left corner */
async function edge(sel) {
  await page.locator(sel).scrollIntoViewIfNeeded();
  const box = await page.locator(sel).boundingBox();
  if (!box) throw new Error(`no box for ${sel}`);
  return [box.x + 2, box.y + 2];
}

/** @param {string} sel @returns {Promise<[number, number]>} */
async function center(sel) {
  await page.locator(sel).scrollIntoViewIfNeeded();
  const box = await page.locator(sel).boundingBox();
  if (!box) throw new Error(`no box for ${sel}`);
  return [box.x + box.width / 2, box.y + box.height / 2];
}
