// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropPrefix, kvOfLine, splitLines } from '../../src/lib/tables.js';
import { h, md, mdPart, p, run, sr } from './_helpers.js';

/** @typedef {import('../../src/shared/types.js').PageNode} PageNode */
/** @typedef {import('../../src/shared/types.js').Inline} Inline */

/** @param {...(PageNode|string)} kids */
const B = (...kids) => h('body', h('main', ...kids));
/** @param {...PageNode} cells */
const tr = (...cells) => h('tr', ...cells);
/** @param {PageNode|string|(PageNode|string)[]} t @param {Record<string, any>} [a] */
const td = (t, a = {}) => h('td', a, t);
/** @param {PageNode|string|(PageNode|string)[]} t @param {Record<string, any>} [a] */
const th = (t, a = {}) => h('th', a, t);
/** @param {string} href @param {string} t */
const A = (href, t) => h('a', { href }, t);
const BOLD = { size: 16, weight: 700 };

// ---- §4.1 Real tables ------------------------------------------------------------------------

test('§4.1 a data table becomes a GFM table (thead is the header)', () => {
  const out = md(B(h('table', h('thead', tr(th('Name'), th('Qty'))), h('tbody', tr(td('Apple'), td('3')), tr(td('Pear'), td('4'))))));
  assert.equal(out, '| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.1 header: else a first row made only of th', () => {
  const out = md(B(h('table', tr(th('Name'), th('Qty')), tr(td('Apple'), td('3')), tr(td('Pear'), td('4')))));
  assert.equal(out, '| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.1 header: else a first row that is bold', () => {
  const out = md(B(h('table',
    tr(td('Name', { font: BOLD }), td('Qty', { font: BOLD })), tr(td('Apple'), td('3')), tr(td('Pear'), td('4')))));
  assert.equal(out, '| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.1 header: a first row of <strong> cells counts as bold', () => {
  const out = md(B(h('table',
    tr(td(h('strong', 'Name')), td(h('strong', 'Qty'))), tr(td('Apple'), td('3')), tr(td('Pear'), td('4')))));
  assert.equal(out, '| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.1 header: otherwise the rows are a list of records, never invented "Column n" names', () => {
  const out = md(B(h('table', tr(td('Apple'), td('3')), tr(td('Pear'), td('4')), tr(td('Fig'), td('5')))));
  assert.equal(out, '- Apple · 3\n- Pear · 4\n- Fig · 5\n');
  assert.ok(!out.includes('Column'), out);
});

test('§4.1 several header rows are merged per column with " / "', () => {
  const out = md(B(h('table',
    h('thead', tr(th('2026'), th('2026')), tr(th('Jan'), th('Feb'))),
    h('tbody', tr(td('1'), td('2')), tr(td('3'), td('4'))))));
  assert.equal(out, '| 2026 / Jan | 2026 / Feb |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n');
});

test('§4.1 colspan: the value is repeated in every spanned column', () => {
  const out = md(B(h('table', h('thead', tr(th('A'), th('B'), th('C'))),
    h('tbody', tr(td('wide', { colspan: '2' }), td('x')), tr(td('1'), td('2'), td('3'))))));
  assert.equal(out, '| A | B | C |\n|---|---|---|\n| wide | wide | x |\n| 1 | 2 | 3 |\n');
});

test('§4.1 rowspan: the value is repeated down', () => {
  const out = md(B(h('table', h('thead', tr(th('A'), th('B'))),
    h('tbody', tr(td('same', { rowspan: '2' }), td('x')), tr(td('y')), tr(td('z'), td('w'))))));
  assert.equal(out, '| A | B |\n|---|---|\n| same | x |\n| same | y |\n| z | w |\n');
});

test('§4.1 a header colspan repeats the group name: "Q1 / Jan", "Q1 / Feb"', () => {
  const out = md(B(h('table',
    h('thead', tr(th('Q1', { colspan: '2' }), th('Q2')), tr(th('Jan'), th('Feb'), th('Mar'))),
    h('tbody', tr(td('1'), td('2'), td('3')), tr(td('4'), td('5'), td('6'))))));
  assert.equal(out, '| Q1 / Jan | Q1 / Feb | Q2 / Mar |\n|---|---|---|\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n');
});

test('§4.1 cells are inline only: line breaks become " / "', () => {
  const out = md(B(h('table', h('thead', tr(th('A'), th('B'))), h('tbody', tr(td(['one', h('br'), 'two']), td('x')), tr(td('y'), td('z'))))));
  assert.ok(out.includes('| one / two | x |'), out);
});

test('§4.1 cells are inline only: lists become "a; b; c"', () => {
  const out = md(B(h('table', h('thead', tr(th('A'), th('B'))),
    h('tbody', tr(td(h('ul', h('li', 'a'), h('li', 'b'), h('li', 'c'))), td('x')), tr(td('y'), td('z'))))));
  assert.ok(out.includes('| a; b; c | x |'), out);
});

test('§4.1 cells are inline only: nested tables become "key: value; key: value"', () => {
  const nested = h('table', tr(th('k1'), td('v1')), tr(th('k2'), td('v2')));
  const out = md(B(h('table', h('thead', tr(th('A'), th('B'))), h('tbody', tr(td(nested), td('x')), tr(td('y'), td('z'))))));
  assert.ok(out.includes('| k1: v1; k2: v2 | x |'), out);
});

test('§4.1 a pipe in a cell is escaped', () => {
  const out = md(B(h('table', h('thead', tr(th('A|B'), th('C'))), h('tbody', tr(td('x|y'), td('z')), tr(td('p'), td('q'))))));
  assert.ok(out.includes('| A\\|B | C |'));
  assert.ok(out.includes('| x\\|y | z |'));
});

test('§4.1 links and images inside cells are kept inline', () => {
  const out = md(B(h('table', h('thead', tr(th('Name'), th('Pic'))),
    h('tbody', tr(td(A('https://x.test/a', 'Alpha')), td(h('img', { src: 'https://x.test/a.jpg', alt: 'A', box: [0, 0, 60, 60] }))),
      tr(td('Beta'), td('none'))))));
  assert.ok(out.includes('| [Alpha](https://x.test/a) | ![A](https://x.test/a.jpg) |'), out);
});

test('§4.1 caption becomes a bold line above', () => {
  const out = md(B(h('table', h('caption', 'Fruit sales'), tr(th('Name'), th('Qty')), tr(td('Apple'), td('3')), tr(td('Pear'), td('4')))));
  assert.equal(out, '**Fruit sales**\n\n| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.1 footnote rows (tfoot) stay as rows', () => {
  const out = md(B(h('table', h('thead', tr(th('Name'), th('Qty'))), h('tbody', tr(td('Apple'), td('3')), tr(td('Pear'), td('4'))), h('tfoot', tr(td('Total'), td('7'))))));
  assert.ok(out.endsWith('| Pear | 4 |\n| Total | 7 |\n'), out);
});

test('§4.1 rows beyond LIMITS.maxTableRows are cut with a line under the table', () => {
  const rows = Array.from({ length: 5003 }, (_, i) => tr(td(`r${i}`), td(String(i))));
  const out = md(B(h('table', tr(th('A'), th('B')), ...rows)));
  assert.ok(out.endsWith('| r4999 | 4999 |\n\n*Table cut at 5,000 rows of 5,003.*\n'), out.slice(-120));
  assert.ok(!out.includes('r5000'));
});

test('§4.1 a layout table (role="presentation") renders as normal blocks', () => {
  const out = md(B(h('table', { role: 'presentation' }, tr(td(p('left')), td(p('right'))))));
  assert.equal(out, 'left is a plain sentence about the page that has enough words to count as body text.\n\nright is a plain sentence about the page that has enough words to count as body text.\n');
});

test('§4.1 a layout table (role="none") renders as normal blocks', () => {
  const out = md(B(h('table', { role: 'none' }, tr(td('Left text')), tr(td('Right text')))));
  assert.equal(out, 'Left text\n\nRight text\n');
});

test('§4.1 a layout table (one column) renders as normal blocks', () => {
  assert.equal(md(B(h('table', tr(td('Only one')), tr(td('Second'))))), 'Only one\n\nSecond\n');
});

test('§4.1 a layout table (more than half its cells hold block content) renders as normal blocks', () => {
  const cell = (/** @type {string} */ s) => td([h('h3', s), p(s)]);
  const out = md(B(h('table', tr(cell('One'), cell('Two')), tr(cell('Three'), td('plain')))));
  assert.ok(!out.includes('|'), out);
  assert.ok(out.includes('### One') && out.includes('### Three'));
});

// ---- §4.2 ARIA grids -------------------------------------------------------------------------

/** @param {string} t @param {string} [role] @param {Record<string, string>} [extra] */
const cell = (t, role = 'gridcell', extra = {}) => h('div', { role, display: 'cell', ...extra }, t);
/** @param {...PageNode} cells */
const row = (...cells) => h('div', { role: 'row', display: 'row' }, ...cells);

test('§4.2 role="grid" renders exactly like a real table', () => {
  const out = md(B(h('div', { role: 'grid' },
    row(cell('Name', 'columnheader'), cell('Qty', 'columnheader')), row(cell('Apple'), cell('3')), row(cell('Pear'), cell('4')))));
  assert.equal(out, '| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.2 role="table" with cell and columnheader renders as a table', () => {
  const out = md(B(h('div', { role: 'table' },
    row(cell('Name', 'columnheader'), cell('Qty', 'columnheader')), row(cell('Apple', 'cell'), cell('3', 'cell')), row(cell('Pear', 'cell'), cell('4', 'cell')))));
  assert.equal(out, '| Name | Qty |\n|---|---|\n| Apple | 3 |\n| Pear | 4 |\n');
});

test('§4.2 rowheader cells are table cells', () => {
  const out = md(B(h('div', { role: 'grid' },
    row(cell('', 'columnheader'), cell('Qty', 'columnheader')),
    row(cell('Apple', 'rowheader'), cell('3')), row(cell('Pear', 'rowheader'), cell('4')))));
  assert.ok(out.includes('| Apple | 3 |') && out.includes('| Pear | 4 |'), out);
});

test('§4.2 aria-colindex places cells', () => {
  const out = md(B(h('div', { role: 'grid' },
    row(cell('A', 'columnheader'), cell('B', 'columnheader'), cell('C', 'columnheader')),
    row(cell('x', 'gridcell', { 'aria-colindex': '1' }), cell('z', 'gridcell', { 'aria-colindex': '3' })))));
  assert.ok(out.includes('| x | — | z |'), out);
});

test('§4.2 aria-rowcount larger than the rows present adds a "Showing N of M rows" line and W_ROWS_OFFSCREEN', () => {
  const r = run(B(h('div', { role: 'grid', 'aria-rowcount': '1240' },
    row(cell('Name', 'columnheader'), cell('Qty', 'columnheader')), row(cell('Apple'), cell('3')), row(cell('Pear'), cell('4')))));
  assert.match(r.render.text, /\n\n\*Showing 2 of [\d,]+ rows\. The page only shows rows near where you scroll\.\*\n$/);
  assert.ok(r.warnings.includes('W_ROWS_OFFSCREEN'));
});

test('§4.2 no line when aria-rowcount equals the rows present', () => {
  const r = run(B(h('div', { role: 'grid', 'aria-rowcount': '3' },
    row(cell('Name', 'columnheader'), cell('Qty', 'columnheader')), row(cell('Apple'), cell('3')), row(cell('Pear'), cell('4')))));
  assert.ok(!r.render.text.includes('Showing'));
  assert.ok(!r.warnings.includes('W_ROWS_OFFSCREEN'));
});

test('§4.2 treegrid nesting is shown by indenting the first cell with "› " per level', () => {
  const out = md(B(h('div', { role: 'treegrid' },
    row(cell('Name', 'columnheader'), cell('Size', 'columnheader')),
    row(cell('root'), cell('1')),
    h('div', { role: 'row', 'aria-level': '2', display: 'row' }, cell('child'), cell('2')),
    h('div', { role: 'row', 'aria-level': '3', display: 'row' }, cell('leaf'), cell('3')))));
  assert.ok(out.includes('| root | 1 |\n| › child | 2 |\n| › › leaf | 3 |'), out);
});

// ---- §4.3 Repeated cards → table -------------------------------------------------------------

/**
 * A card: a div whose leaves are stacked divs with boxes (reading order top to bottom).
 * @param {number} y
 * @param {...(PageNode|string)} leaves
 */
const card = (y, ...leaves) => h('div', { cls: 'card', box: [0, y, 400, leaves.length * 20] },
  ...leaves.map((l, i) => (typeof l === 'string' ? h('div', { box: [0, y + i * 20, 400, 20] }, l) : l)));
/** @param {...PageNode} cards */
const grid = (...cards) => h('div', { cls: 'grid' }, ...cards);
/** @param {string} s @param {number} y */
const leaf = (s, y) => h('div', { box: [0, y, 400, 20] }, s);

test('§4.1 a table laid out as a CSS grid (rows and cells with display: contents) stays a table; value buttons are data', () => {
  const C = { display: 'contents' };
  const cell = (/** @type {string} */ v) => h('td', C, h('button', { display: 'grid' }, h('span', v)));
  const out = md(B(h('table',
    h('thead', C, h('tr', C, h('td', ''), h('th', 'Chrome'), h('th', 'Firefox'))),
    h('tbody', C,
      h('tr', C, h('th', { role: 'rowheader' }, h('code', 'map')), cell('1'), cell('1.5')),
      h('tr', C, h('th', { role: 'rowheader' }, h('code', 'flat')), cell('69'), h('td', C, h('button', 'Edit')))))));
  // The empty corner over the row names stays empty: a name like 'Column 1' would be made up.
  assert.equal(out, '|   | Chrome | Firefox |\n|---|---|---|\n| `map` | 1 | 1.5 |\n| `flat` | 69 | — |\n');
});

test('§4.1 a table of one row without header cells is layout (logo, menu, login), not data', () => {
  const out = md(B(h('table', h('tr', h('td', h('a', { href: 'https://x.test/' }, 'Site name')), h('td', 'new | past | ask'), h('td', 'login')))));
  assert.ok(!out.includes('|---'), out);
  assert.ok(out.includes('Site name') && out.includes('login'), out);
});

test('§4.1 without a header, a column empty in every row (spacer, vote arrow) is left out; a rank column makes a numbered list', () => {
  const row = (/** @type {string} */ n, /** @type {string} */ t) => h('tr', h('td', n), h('td', h('a', { href: 'https://x.test/vote' }, h('div', { cls: 'votearrow' }))), h('td', t));
  const out = md(B(h('table', row('1.', 'First story'), row('2.', 'Second story'), row('3.', 'Third story'))));
  assert.equal(out, '1. First story\n2. Second story\n3. Third story\n');
});

test('§4.3 a container whose children repeat one shape becomes a list of records (no invented column names)', () => {
  const out = md(B(grid(card(0, 'Alpha', '$100'), card(100, 'Beta', '$200'), card(200, 'Gamma', '$300'))));
  assert.equal(out, '- Alpha · $100\n- Beta · $200\n- Gamma · $300\n');
});

test('§4.3 list items (li) that repeat one shape become a list of records', () => {
  const li = (/** @type {number} */ y, /** @type {string} */ a, /** @type {string} */ b) =>
    h('li', { box: [0, y, 400, 40] }, leaf(a, y), leaf(b, y + 20));
  const out = md(B(h('ul', li(0, 'Alpha', '$100'), li(100, 'Beta', '$200'), li(200, 'Gamma', '$300'))));
  assert.equal(out, '- Alpha · $100\n- Beta · $200\n- Gamma · $300\n');
});

test('§4.3 needs at least 3 sibling cards', () => {
  const out = md(B(grid(card(0, 'Alpha', '$100'), card(100, 'Beta', '$200'))));
  assert.ok(!out.includes('|'), out);
});

test('§4.3 at least 70 % of the siblings must share the shape', () => {
  const odd = (/** @type {string} */ s) => h('div', { cls: 'banner' }, h('p', s), h('img', { src: 'https://x.test/a.jpg', alt: 'Ad', box: [0, 0, 100, 100] }));
  const fourOfFive = md(B(grid(card(0, 'Alpha', '$1'), card(50, 'Beta', '$2'), card(100, 'Gamma', '$3'), card(150, 'Delta', '$4'), odd('Different thing'))));
  assert.ok(fourOfFive.includes('- Alpha · $1\n- Beta · $2\n- Gamma · $3\n- Delta · $4'), fourOfFive);
  const half = md(B(grid(card(0, 'Alpha', '$1'), card(50, 'Beta', '$2'), card(100, 'Gamma', '$3'), odd('One'), odd('Two'), odd('Three'))));
  assert.ok(!half.includes('- Alpha · $1'), half);
});

test('§4.3 each card needs at least 2 text leaves', () => {
  const out = md(B(grid(card(0, 'Alpha'), card(50, 'Beta'), card(100, 'Gamma'))));
  assert.ok(!out.includes('|'), out);
});

test('§4.3 leaves are taken in reading order (top, then left), not DOM order', () => {
  const c = (/** @type {number} */ y, /** @type {string} */ first, /** @type {string} */ second) => h('div', { cls: 'card', box: [0, y, 400, 40] },
    leaf(second, y + 20), leaf(first, y));
  const out = md(B(grid(c(0, 'North', 'South'), c(100, 'East', 'West'), c(200, 'Up', 'Down'))));
  assert.equal(out, '- North · South\n- East · West\n- Up · Down\n');
});

test('§4.3 a card link laid out as a block (a flex item) keeps its address', () => {
  const row = (/** @type {number} */ i) => h('div', { cls: 'row', display: 'flex' },
    h('a', { href: `https://x.test/item/${i}`, display: 'block' }, `Item ${i}`), h('span', { display: 'block' }, `costs ${i} euro`));
  const out = md(B(h('div', { cls: 'rows' }, row(1), row(2), row(3))));
  assert.ok(out.includes('- [Item 1](https://x.test/item/1) · costs 1 euro'), out);
});

test('§4.3 an inline run (a link, a time) between blocks reads where its own box is, not at the card top', () => {
  // A job row: the title link and the posted time are inline children of the li; the meta line
  // is a block between them. Real Chrome gives the li the box of the whole card.
  const row = (/** @type {number} */ y, /** @type {string} */ title, /** @type {string} */ co, /** @type {string} */ pay, /** @type {string} */ age) =>
    h('li', { cls: 'job', box: [0, y, 600, 70] },
      h('a', { href: `https://x.test/${title}`, display: 'inline', box: [0, y, 120 + title.length, 20] }, title),
      h('div', { cls: 'meta', display: 'flex', box: [0, y + 22, 600, 20] },
        h('span', { cls: 'co', display: 'block', box: [0, y + 22, 80, 20] }, co),
        h('span', { cls: 'pay', display: 'block', box: [100, y + 22, 120, 20] }, pay)),
      h('time', { display: 'inline', box: [0, y + 46, 60, 18] }, age));
  const out = md(B(h('ul', row(0, 'Engineer', 'Kelp', '€85,000', '2 days ago'), row(80, 'Designer', 'Atlas', '€65,000', '3 days ago'), row(160, 'Analyst', 'Orchard', '€42,000', '4 days ago'))));
  assert.ok(!out.includes('|') && !out.includes('Details'), out);
  assert.equal(out.split('\n')[0], '- [Engineer](https://x.test/Engineer) · Kelp · €85,000 · 2 days ago');
});

test('§4.3 a side column of the card (the price box on the right) reads after the main column', () => {
  const hotel = (/** @type {number} */ y, /** @type {string} */ name, /** @type {string} */ area, /** @type {string} */ price, /** @type {string|null} */ extra) =>
    h('div', { cls: 'hotel', display: 'flex', box: [0, y, 800, 100] },
      h('div', { cls: 'main', box: [0, y, 500, 100] },
        h('h3', { box: [0, y, 500, 24] }, name),
        h('div', { cls: 'area', box: [0, y + 26, 500, 20] }, area),
        h('div', { cls: 'perks', box: [0, y + 60, 500, 20] }, 'Free WiFi')),
      h('div', { cls: 'side', box: [600, y, 200, 100] },
        h('div', { cls: 'price', box: [600, y, 200, 22] }, price),
        ...(extra ? [h('div', { cls: 'note', box: [600, y + 26, 200, 20] }, extra)] : [])));
  const out = md(B(grid(hotel(0, 'Casa', 'Alfama', '€168', 'Free cancellation'), hotel(120, 'Miradouro', 'Chiado', '€214', null), hotel(240, 'Patio', 'Graca', '€152', 'Free cancellation'))));
  assert.equal(out.split('\n')[0], '- **Casa** · Alfama · Free WiFi · €168 · Free cancellation');
  assert.ok(out.includes('- **Miradouro** · Chiado · Free WiFi · €214\n'), out);
});

test('§4.3 class names are compared after removing digits and hash-like tokens', () => {
  const c = (/** @type {string} */ cls, /** @type {number} */ y, /** @type {string} */ a, /** @type {string} */ b) =>
    h('div', { cls, box: [0, y, 400, 40] }, leaf(a, y), leaf(b, y + 20));
  const out = md(B(grid(c('item item-1 css-1a2b3c', 0, 'Alpha', '$1'), c('item item-2 css-9z8y7x', 50, 'Beta', '$2'), c('item item-3 css-4d5e6f', 100, 'Gamma', '$3'))));
  assert.equal(out, '- Alpha · $1\n- Beta · $2\n- Gamma · $3\n');
});

test('§4.3 a card holds at most 600 characters of text, else the container is not a table', () => {
  const words = Array.from({ length: 40 }, (_, i) => `w${i}`).join(' ');
  const big = (/** @type {number} */ y, /** @type {string} */ t) => card(y, ...[0, 1, 2, 3, 4].map((i) => `${t}${i} ${words}`));
  const out = md(B(grid(big(0, 'a'), big(120, 'b'), big(240, 'c'))));
  assert.ok(!out.includes('|'), out.slice(0, 200));
});

test('§4.3 columns follow the classifier: flights get Departs, Arrives, From, To, Stops, Duration, Airlines, Emissions, Price, Points', () => {
  const out = md(B(grid(
    card(0, '5:30 PM', '10:35 PM', '18 hr 35 min', 'JFK–BOM', '1 stop', '2 hr 30 min DXB', 'Emirates', '948 kg CO2e', '$989'),
    card(100, '8:45 PM', '11:05 PM', '15 hr 50 min', 'JFK–BOM', 'Nonstop', 'Air India', '845 kg CO2e', '$1,312', '89,000 pts'),
    card(200, '10:10 PM', '11:55 PM', '15 hr 15 min', 'EWR–BOM', 'Nonstop', 'United', '820 kg CO2e', '$1,276', '82,500 pts'))));
  assert.equal(out, [
    '| Departs | Arrives | From | To | Stops | Duration | Airlines | Emissions | Price | Points |',
    '|---|---|---|---|---|---|---|---|---|---|',
    '| 5:30 PM | 10:35 PM | JFK | BOM | 1 stop (DXB, 2 hr 30 min) | 18 hr 35 min | Emirates | 948 kg CO2e | $989 | — |',
    '| 8:45 PM | 11:05 PM | JFK | BOM | Nonstop | 15 hr 50 min | Air India | 845 kg CO2e | $1,312 | 89,000 pts |',
    '| 10:10 PM | 11:55 PM | EWR | BOM | Nonstop | 15 hr 15 min | United | 820 kg CO2e | $1,276 | 82,500 pts |', '',
  ].join('\n'));
});

test('§4.3 columns of non-travel cards keep the reading order of the card (§4.3 step 3)', () => {
  const out = md(B(grid(card(0, '$100', 'Alpha stay', '4.5 out of 5'), card(100, '$200', 'Beta stay', '4.1 out of 5'), card(200, '$300', 'Gamma stay', '3.9 out of 5'))));
  assert.equal(out, '- $100 · Alpha stay · 4.5 of 5\n- $200 · Beta stay · 4.1 of 5\n- $300 · Gamma stay · 3.9 of 5\n');
});

test('§4.3 two time leaves and a duration are named Departs and Arrives', () => {
  const out = md(B(grid(card(0, '7:05 PM', '6:50 AM', '25 hr', '$1'), card(100, '8:05 PM', '7:50 AM', '24 hr', '$2'), card(200, '9:05 PM', '8:50 AM', '23 hr', '$3'))));
  assert.ok(out.startsWith('| Departs | Arrives | Duration | Price |'), out);
});

test('§4.3 an airport pair JFK–BOM is split into From and To (both kept in the record)', () => {
  const out = md(B(grid(card(0, 'Alpha', 'JFK–BOM', '$1'), card(100, 'Beta', 'EWR–BOM', '$2'), card(200, 'Gamma', 'JFK–DEL', '$3'))));
  assert.equal(out, '- JFK · BOM · Alpha · $1\n- EWR · BOM · Beta · $2\n- JFK · DEL · Gamma · $3\n');
});

test('§4.3 outside travel records a lone three-letter code is a text column, never dropped', () => {
  const out = md(B(grid(card(0, 'Alpha', 'JFK', '$1'), card(100, 'Beta', 'EWR', '$2'), card(200, 'Gamma', 'LGA', '$3'))));
  assert.equal(out, '- Alpha · JFK · $1\n- Beta · EWR · $2\n- Gamma · LGA · $3\n');
});

test('§4.3 a layover leaf next to stops merges into Stops as "1 stop (DXB, 2 hr 30 min)"', () => {
  const out = md(B(grid(
    card(0, '1 stop', '2 hr 30 min DXB', 'Emirates', '$1'), card(100, '1 stop', '9 hr 20 min LHR', 'Delta', '$2'), card(200, 'Nonstop', 'United', '$3'))));
  assert.ok(out.includes('| 1 stop (DXB, 2 hr 30 min) | Emirates | $1 |'), out);
  assert.ok(out.includes('| 1 stop (LHR, 9 hr 20 min) | Delta | $2 |'), out);
});

test('§4.3 when a card has stops, text leaves are named Airlines', () => {
  const out = md(B(grid(card(0, 'Nonstop', 'Emirates', '$1'), card(100, 'Nonstop', 'Delta', '$2'), card(200, 'Nonstop', 'United', '$3'))));
  assert.ok(out.startsWith('| Stops | Airlines | Price |'), out);
});

test('§4.3 names: a text label inside the card names the column', () => {
  const out = md(B(grid(
    card(0, 'Departure time: 7:05 PM', 'Arrival time: 6:50 AM', 'Price: $500'),
    card(100, 'Departure time: 8:05 PM', 'Arrival time: 7:50 AM', 'Price: $600'),
    card(200, 'Departure time: 9:05 PM', 'Arrival time: 8:50 AM', 'Price: $700'))));
  assert.equal(out, '| Departure time | Arrival time | Price |\n|---|---|---|\n| 7:05 PM | 6:50 AM | $500 |\n| 8:05 PM | 7:50 AM | $600 |\n| 9:05 PM | 8:50 AM | $700 |\n');
});

test('§4.3 names: a header row just before the cards with the same number of columns', () => {
  const header = h('div', { cls: 'hdr', display: 'flex', box: [0, 0, 400, 20] }, h('span', 'Hotel'), h('span', 'Rating'), h('span', 'Cost'));
  const out = md(B(h('h2', 'Results'), grid(header,
    card(30, 'Alpha', '4.5 out of 5', '$100'), card(100, 'Beta', '4.1 out of 5', '$200'), card(170, 'Gamma', '3.9 out of 5', '$300'))));
  assert.equal(out, '## Results\n\n| Hotel | Rating | Cost |\n|---|---|---|\n| Alpha | 4.5 of 5 | $100 |\n| Beta | 4.1 of 5 | $200 |\n| Gamma | 3.9 of 5 | $300 |\n');
});

test('§4.3 names: "Details", "Details 2" … or "Column n" are never produced as a header', () => {
  const out = md(B(grid(card(0, 'Alpha', 'North', '$1'), card(50, 'Beta', 'South', '$2'), card(100, 'Gamma', 'East', '$3'))));
  assert.equal(out, '- Alpha · North · $1\n- Beta · South · $2\n- Gamma · East · $3\n');
  assert.ok(!/Details|Column/.test(out), out);
});

test('§4.3 a rating leaf is the Rating column and star widgets read "4.8 of 5"', () => {
  const out = md(B(grid(card(0, 'Alpha', '4.8 out of 5 stars', '$1'), card(100, 'Beta', '4.2 out of 5 stars', '$2'), card(200, 'Gamma', '3.9 out of 5 stars', '$3'))));
  assert.equal(out, '- Alpha · 4.8 of 5 · $1\n- Beta · 4.2 of 5 · $2\n- Gamma · 3.9 of 5 · $3\n');
});

test('§4.3 count, percent and date leaves are the Reviews, Percent and Date columns', () => {
  const out = md(B(grid(
    card(0, 'Alpha', 'Jan 5, 2026', '-12%', '126 reviews'), card(50, 'Beta', 'Feb 6, 2026', '-15%', '30 reviews'),
    card(100, 'Gamma', 'Mar 7, 2026', '-20%', '77 reviews'))));
  assert.equal(out, '- Alpha · Jan 5, 2026 · -12% · 126 reviews\n- Beta · Feb 6, 2026 · -15% · 30 reviews\n- Gamma · Mar 7, 2026 · -20% · 77 reviews\n');
});

test('§4.3 a heading leaf inside a card becomes the Title column, first', () => {
  const c = (/** @type {number} */ y, /** @type {string} */ title, /** @type {string} */ price, /** @type {string} */ note) =>
    h('div', { cls: 'card', box: [0, y, 400, 60] }, leaf(note, y + 20), h('h3', { box: [0, y, 300, 20] }, title), leaf(price, y + 40));
  const out = md(B(grid(c(0, 'Mug', '$12.00', 'Blue ceramic'), c(100, 'Cup', '$9.00', 'Red enamel'), c(200, 'Bowl', '$15.00', 'Green glass'))));
  assert.equal(out, '- **Mug** · Blue ceramic · $12.00\n- **Cup** · Red enamel · $9.00\n- **Bowl** · Green glass · $15.00\n');
});

test('§4.3 a leaf "by Dana R." is the By column with the value "Dana R."', () => {
  const out = md(B(grid(card(0, 'Great', 'by Dana R.', '5 out of 5 stars'), card(100, 'Fine', 'by Marcus T.', '4 out of 5 stars'), card(200, 'Ok', 'by Priya K.', '3 out of 5 stars'))));
  assert.equal(out, '- Great · Dana R. · 5 of 5\n- Fine · Marcus T. · 4 of 5\n- Ok · Priya K. · 3 of 5\n');
  assert.ok(!out.includes('by Dana') && !out.includes('By'), out);
});

test('§4.3 a price followed by a qualifier ("per night") merges into the Price cell', () => {
  const c = (/** @type {number} */ y, /** @type {string} */ name, /** @type {string} */ price) => h('div', { cls: 'card', box: [0, y, 400, 40] },
    leaf(name, y), h('span', { box: [0, y + 20, 40, 20] }, price), h('span', { box: [45, y + 20, 60, 20] }, 'per night'));
  const out = md(B(grid(c(0, 'Alpha', '$100'), c(100, 'Beta', '$200'), c(200, 'Gamma', '$300'))));
  assert.equal(out, '- Alpha · $100 · per night\n- Beta · $200 · per night\n- Gamma · $300 · per night\n');
});

test('§4.3 a struck price next to a price merges as "$22.00 (was $26.00)"', () => {
  const c = (/** @type {number} */ y, /** @type {string} */ name, /** @type {string} */ was, /** @type {string} */ now) => h('div', { cls: 'card', box: [0, y, 400, 40] },
    leaf(name, y), h('s', { struck: true, box: [0, y + 20, 40, 20] }, was), leaf(now, y + 40));
  const out = md(B(grid(c(0, 'Alpha', '$26.00', '$22.00'), c(100, 'Beta', '$30.00', '$25.00'), c(200, 'Gamma', '$40.00', '$35.00'))));
  assert.ok(out.includes('- Alpha · $22.00 (was $26.00)\n'), out);
  assert.equal(out, '- Alpha · $22.00 (was $26.00)\n- Beta · $25.00 (was $30.00)\n- Gamma · $35.00 (was $40.00)\n');
});

test('§4.3 empty cells are skipped in a record item', () => {
  const out = md(B(grid(card(0, 'Alpha stay', '4.5 out of 5', '$100'), card(100, 'Beta stay', '$200'), card(200, 'Gamma stay', '4.1 out of 5', '$300'))));
  assert.equal(out, '- Alpha stay · 4.5 of 5 · $100\n- Beta stay · $200\n- Gamma stay · 4.1 of 5 · $300\n');
  assert.ok(!out.includes('—'), out);
});

test('§4.3 buttons ("Select", "Add to cart") are not columns', () => {
  const btn = (/** @type {number} */ y) => h('button', { box: [0, y + 40, 50, 20] }, 'Select');
  const out = md(B(grid(
    card(0, 'Alpha stay', '$100', btn(0)), card(100, 'Beta stay', '$200', btn(100)), card(200, 'Gamma stay', '$300', btn(200)))));
  assert.equal(out, '- Alpha stay · $100\n- Beta stay · $200\n- Gamma stay · $300\n');
  assert.ok(!out.includes('Select'));
});

test('§4.3 an image leaf becomes the Image column, last, with ![alt](src)', () => {
  const pic = (/** @type {string} */ n, /** @type {number} */ y) => h('img', { src: `https://x.test/${n}.jpg`, alt: `${n} photo`, box: [0, y + 40, 100, 100] });
  const out = md(B(grid(card(0, 'Mug', '$12', pic('mug', 0)), card(200, 'Cup', '$9', pic('cup', 200)), card(400, 'Bowl', '$15', pic('bowl', 400)))));
  assert.ok(!out.includes('Image |') && !out.includes('|'), out);
  assert.ok(out.startsWith('- Mug · $12 · ![mug photo](https://x.test/mug.jpg)\n'), out);
});

test('§4.3 with Images off an image cell is [Image: alt]', () => {
  const pic = (/** @type {string} */ n, /** @type {number} */ y) => h('img', { src: `https://x.test/${n}.jpg`, alt: `${n} photo`, box: [0, y + 40, 100, 100] });
  const out = md(B(grid(card(0, 'Mug', '$12', pic('mug', 0)), card(200, 'Cup', '$9', pic('cup', 200)), card(400, 'Bowl', '$15', pic('bowl', 400)))), {}, { images: false });
  assert.ok(!out.includes('|'), out);
  assert.ok(out.startsWith('- Mug · $12 · [Image: mug photo]\n'), out);
});

test('§4.3 a long accessible name on a card is never its own column', () => {
  const named = h('div', {
    cls: 'card', box: [0, 0, 400, 60],
    name: 'Flight departing at 5:30 PM arriving at 10:35 PM with Emirates, price 989 US dollars, with one stop in Dubai',
  }, leaf('5:30 PM', 0), leaf('Emirates', 20), leaf('$989', 40));
  const out = md(B(grid(named, card(100, '6:30 PM', 'Delta', '$900'), card(200, '7:30 PM', 'United', '$800'))));
  assert.equal(out.split('\n')[0], '- 5:30 PM · Emirates · $989');
  assert.ok(!out.includes('Flight departing'));
});

test('§4.3 fallback: a card with a text leaf over 200 characters becomes a repeated block', () => {
  const body = 'This hotel was lovely and the staff were kind. We stayed for four nights and enjoyed every morning at breakfast on the terrace overlooking the harbour, which was a real treat for us all. ';
  const c = (/** @type {number} */ y, /** @type {string} */ title, /** @type {string} */ by, /** @type {string} */ date, /** @type {string} */ stars) => h('div', { cls: 'card', box: [0, y, 400, 120] },
    h('h3', { box: [0, y, 300, 20] }, title), leaf(by, y + 20), leaf(date, y + 40), leaf(stars, y + 60), leaf(body, y + 80));
  const out = md(B(h('h2', 'Reviews'),
    grid(c(0, 'Great stay', 'by Dana R.', 'Dec 2, 2026', '5 out of 5 stars'), c(200, 'Fine stay', 'by Marcus T.', 'Nov 28, 2026', '4 out of 5 stars'), c(400, 'Ok stay', 'by Priya K.', 'Nov 19, 2026', '3 out of 5 stars'))));
  assert.ok(!out.includes('|'), out);
  assert.ok(out.includes('\n### Great stay\n\n- **By:** Dana R.\n- **Date:** Dec 2, 2026\n- **Rating:** 5 of 5\n\nThis hotel was lovely'), out);
  assert.ok(out.includes('### Fine stay') && out.includes('### Ok stay'));
});

test('§4.3 fallback: a card with a prose leaf (10 or more words ending in a full stop) becomes a repeated block', () => {
  const out = md(B(h('h2', 'Quotes'), grid(
    card(0, 'Amy', 'He was very kind to us all through the long week of travel and care.'),
    card(100, 'Ben', 'She cooked dinner for the entire family every night of the whole stay.'),
    card(200, 'Cal', 'They gave us a late checkout and a free upgrade without us ever asking.'))));
  assert.ok(!out.includes('|'), out);
  assert.ok(out.includes('### Amy\n\nHe was very kind'), out);
});

test('§4.3 fallback: a card with more than 12 columns becomes a repeated block', () => {
  const wide = (/** @type {string} */ s, /** @type {number} */ y) => card(y, ...Array.from({ length: 13 }, (_, j) => `Cell ${j} of ${s}`));
  const out = md(B(h('h2', 'Rows'), grid(wide('a', 0), wide('b', 300), wide('c', 600))));
  assert.ok(!out.includes('|'), out);
  assert.ok(out.includes('### Cell 0 of a'), out);
});

test('§4.3 counts: tables and rows are counted', () => {
  const r = run(B(grid(card(0, 'Alpha', '$100'), card(100, 'Beta', '$200'), card(200, 'Gamma', '$300'))));
  // Records without real column names are a list, not a table: no table is counted.
  assert.equal(r.counts.tables, 0);
  assert.equal(r.counts.rows, 0);
  const named = run(B(grid(card(0, 'Departure time: 7:05 PM', 'Price: $500'), card(100, 'Departure time: 8:05 PM', 'Price: $600'), card(200, 'Departure time: 9:05 PM', 'Price: $700'))));
  assert.equal(named.counts.tables, 1);
  assert.equal(named.counts.rows, 3);
});

// ---- §4.4 Key/value --------------------------------------------------------------------------

test('§4.4 dl becomes one pair per dt, several dd joined with "; "', () => {
  const out = md(B(h('h1', 'T'), h('dl', h('dt', 'Origin'), h('dd', 'Ethiopia'), h('dt', 'Roast'), h('dd', 'Light'), h('dd', 'Medium'))));
  assert.equal(out, '# T\n\n- **Origin:** Ethiopia\n- **Roast:** Light; Medium\n');
});

test('§4.4 a dl with dt/dd pairs wrapped in divs is still a key/value list', () => {
  const out = md(B(h('h1', 'T'), h('dl', h('div', h('dt', 'A'), h('dd', '1')), h('div', h('dt', 'B'), h('dd', '2')))));
  assert.equal(out, '# T\n\n- **A:** 1\n- **B:** 2\n');
});

test('§4.4 a two-column table whose first column is th becomes key/value', () => {
  const out = md(B(h('table', tr(th('Color'), td('Red')), tr(th('Size'), td('M')))));
  assert.equal(out, '- **Color:** Red\n- **Size:** M\n');
});

test('§4.4 a two-column table whose first column is bold becomes key/value', () => {
  const out = md(B(h('table', tr(td('Color', { font: BOLD }), td('Red')), tr(td('Size', { font: BOLD }), td('M')))));
  assert.equal(out, '- **Color:** Red\n- **Size:** M\n');
});

test('§4.4 two or more consecutive "Key: value", "Key - value", "Key — value", "Key – value" lines become key/value', () => {
  const out = md(B(h('h1', 'T'), h('p', 'Origin: Ethiopia'), h('p', 'Roast - Light'), h('p', 'Altitude — 2,000 m'), h('p', 'Notes – fruity')));
  assert.equal(out, '# T\n\n- **Origin:** Ethiopia\n- **Roast:** Light\n- **Altitude:** 2,000 m\n- **Notes:** fruity\n');
});

test('§4.4 lines separated by <br> inside one paragraph also count', () => {
  const out = md(B(h('h1', 'T'), h('p', 'Origin: Ethiopia', h('br'), 'Roast: Light')));
  assert.equal(out, '# T\n\n- **Origin:** Ethiopia\n- **Roast:** Light\n');
});

test('§4.4 one lone "Key: value" line stays text', () => {
  const out = md(B(h('h1', 'T'), h('p', 'Origin: Ethiopia'), p('x')));
  assert.ok(out.includes('\nOrigin: Ethiopia\n'), out);
  assert.ok(!out.includes('**Origin'));
});

test('§4.4 the key keeps the page\'s wording (source casing) and drops the trailing colon', () => {
  const out = md(B(h('h1', 'T'), h('p', 'ORIGIN - Guji'), h('p', 'ROAST - Light')));
  assert.equal(out, '# T\n\n- **ORIGIN:** Guji\n- **ROAST:** Light\n');
});

test('§4.4 a key longer than 40 characters or over 5 words is not a key', () => {
  const out = md(B(h('h1', 'T'),
    h('p', 'This is a very long sentence that is definitely not a key: but has a colon'),
    h('p', 'Another long sentence like that again here today: value here'),
    h('p', 'One two three four five six: not a key either')));
  assert.ok(!out.includes('**'), out);
});

test('§4.4 a key must start with a letter', () => {
  const out = md(B(h('h1', 'T'), h('p', '12: first'), h('p', '34: second')));
  assert.ok(!out.includes('**12'), out);
});

test('§4.4 three or more sibling pairs whose first leaf is bold or a different size become key/value', () => {
  const pair = (/** @type {string} */ k, /** @type {string} */ v, /** @type {number} */ y) => h('div', { box: [0, y, 400, 40] },
    h('div', { font: { size: 12, weight: 600 }, box: [0, y, 60, 20] }, k), h('div', { box: [0, y + 20, 60, 20] }, v));
  const out = md(B(h('h1', 'T'), h('div', pair('Dose', '20 g', 0), pair('Water', '320 g', 50), pair('Ratio', '1:16', 100))));
  assert.equal(out, '# T\n\n- **Dose:** 20 g\n- **Water:** 320 g\n- **Ratio:** 1:16\n');
});

test('§4.4 key/value also applies in part mode', () => {
  assert.equal(mdPart([h('dl', h('dt', 'A'), h('dd', '1'), h('dt', 'B'), h('dd', '2'))]), '- **A:** 1\n- **B:** 2\n');
});

test('§4.4 a screen-reader-only label becomes part of the pair text', () => {
  const out = md(B(h('h1', 'T'), h('dl', h('dt', sr('Unit price')), h('dd', '$8.80'), h('dt', 'Origin'), h('dd', 'Guji'))));
  assert.ok(out.includes('- **Unit price:** $8.80'), out);
});

// ---- helpers: kvOfLine, splitLines, dropPrefix -----------------------------------------------

/** @param {string} s @returns {Inline[]} */
const text = (s) => [{ t: 'text', s }];

test('§4.4 kvOfLine splits "Key: value", "Key - value", "Key — value", "Key – value"', () => {
  assert.deepEqual(kvOfLine(text('Origin: Ethiopia')), { key: 'Origin', value: [{ t: 'text', s: 'Ethiopia' }] });
  assert.equal(kvOfLine(text('Roast - Light'))?.key, 'Roast');
  assert.equal(kvOfLine(text('Roast — Light'))?.key, 'Roast');
  assert.equal(kvOfLine(text('Roast – Light'))?.key, 'Roast');
});

test('§4.4 kvOfLine rejects non-keys', () => {
  assert.equal(kvOfLine(text('Just a sentence')), null);
  assert.equal(kvOfLine(text('12: numbers')), null);
  assert.equal(kvOfLine(text('Ends with period.: x')), null);
  assert.equal(kvOfLine(text('one two three four five six: x')), null);
  assert.equal(kvOfLine(text('Key:')), null);
  assert.equal(kvOfLine(text('http://x.test/a')), null);
});

test('§4.4 kvOfLine keeps inline markup in the value', () => {
  const r = kvOfLine([{ t: 'text', s: 'Site: ' }, { t: 'link', s: 'Home', href: 'https://x.test/' }]);
  assert.deepEqual(r?.value, [{ t: 'link', s: 'Home', href: 'https://x.test/' }]);
});

test('§4.4 kvOfLine does not treat a link in the key as a key', () => {
  assert.equal(kvOfLine([{ t: 'link', s: 'Home', href: 'https://x.test/' }, { t: 'text', s: ': here' }]), null);
});

test('splitLines splits inline content at line breaks and drops empty lines', () => {
  assert.deepEqual(splitLines([{ t: 'text', s: 'a' }, { t: 'br' }, { t: 'br' }, { t: 'text', s: 'b' }]), [text('a'), text('b')]);
});

test('dropPrefix removes characters from the front of inline content across items', () => {
  assert.deepEqual(dropPrefix([{ t: 'text', s: 'ab' }, { t: 'strong', s: 'cd' }], 3), [{ t: 'strong', s: 'd' }]);
  assert.deepEqual(dropPrefix(text('abc'), 1), text('bc'));
});
