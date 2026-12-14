// @ts-check
// Fixes from real copies of a store product page and a flight search (2026-12): each test failed
// before its fix. The page-side half (screen-reader text faded to opacity 0) is in
// e2e/snapshot.spec.js; the whole store page is the store-product golden fixture.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { h, md, p, sr } from './_helpers.js';

/** @typedef {import('../../src/shared/types.js').PageNode} PageNode */

/** @param {...(PageNode|string)} kids */
const B = (...kids) => h('body', h('main', ...kids));
/** @param {string} href @param {string} t */
const A = (href, t) => h('a', { href }, t);
const BODY = 'The kettle heats water to the degree and holds it there for an hour while you brew.';

// ---- Site header and account chrome (§5.1 rule 1) -------------------------------------------

test('§5.1 a site header that holds a mini cart price is still page chrome (it carries the reader\'s name)', () => {
  const out = md(h('body',
    h('header',
      A('https://shop.test/', 'Shop'),
      A('https://shop.test/account', 'Hello, Alex'),
      h('h4', 'Account & Lists'),
      h('div', { cls: 'flyout' }, h('h1', { font: { size: 14, weight: 700 } }, 'Subtotal'), h('p', '$143.95'), A('https://shop.test/cart', 'Go to Cart'))),
    h('main', h('h1', 'Kettle'), p(BODY))), { url: 'https://shop.test/p/1' });
  assert.ok(!out.includes('Alex') && !out.includes('Subtotal') && !out.includes('Account'), out);
  assert.ok(out.includes(BODY), out);
});

test('§5.1 a navigation landmark with a price is removed; a sidebar with a price is kept', () => {
  const out = md(h('body',
    h('nav', h('ul', h('li', A('https://shop.test/deals', 'Deals from $9.99')), h('li', A('https://shop.test/new', 'New')))),
    h('main', h('h1', 'Kettle'), p(BODY)),
    h('aside', h('p', 'Only $9.99 today'))));
  assert.ok(!out.includes('Deals from'), out);
  assert.ok(out.includes('Only $9.99 today'), out);
});

test('§5.1 an account greeting link is removed wherever it is ("Hello, Alex")', () => {
  const out = md(B(h('h1', 'Kettle'), h('p', A('https://shop.test/gp/css/homepage.html', 'Hello, Alex')), p(BODY)));
  assert.ok(!out.includes('Alex'), out);
});

test('§5.1 a mini cart outside the main content is removed; the cart on the cart page is kept', () => {
  const cart = () => h('div', { cls: 'sheet' }, h('p', 'Subtotal'), h('p', '$143.95'), A('https://shop.test/cart', 'Go to Cart'),
    h('ul', h('li', 'Kettle, matte white, 1, $143.95')));
  const side = md(h('body', h('div', { role: 'main' }, h('h1', 'Kettle'), p(BODY)), cart()));
  assert.ok(!side.includes('Subtotal') && !side.includes('Go to Cart'), side);
  const page = md(h('body', h('div', { role: 'main' }, h('h1', 'Your cart'), cart())));
  assert.ok(page.includes('Subtotal') && page.includes('$143.95'), page);
});

// ---- Screen-reader values whose visible copy is aria-hidden (§4.5, §5.2) ----------------------

test('§4.5 a screen-reader price before visible text is the value, not a label', () => {
  const card = (/** @type {string} */ name, /** @type {string} */ price) => h('li',
    h('div', name), h('div', h('span', { cls: 'a-price' }, sr(price)), h('span', ' / month')), h('div', 'Free returns'));
  const out = md(B(h('h1', 'Plans'), h('ul', card('Basic', '$5.00'), card('Plus', '$9.00'), card('Pro', '$15.00'))));
  assert.ok(out.includes('$5.00 / month') && out.includes('$15.00 / month'), out);
});

test('§4.5 the price block uses a screen-reader price when the visible digits are aria-hidden', () => {
  const out = md(B(
    h('h1', 'Kettle'),
    h('div', { cls: 'price' }, h('span', { cls: 'a-price' }, sr('$143.95'))),
    h('form', h('button', { type: 'submit' }, 'Add to Cart'))));
  assert.ok(out.includes('**Price:** $143.95'), out);
});

test('§3.2 a star widget that opens a popover keeps its rating ("4.4 out of 5 stars" in a button)', () => {
  const out = md(B(h('h1', 'Kettle'),
    h('div', h('a', { role: 'button', display: 'inline-block' }, h('i', { display: 'inline-block' }, h('span', { srOnly: true, display: 'block' }, '4.4 out of 5 stars'))),
      ' ', A('#reviews', '(125)')),
    p(BODY)));
  assert.ok(out.includes('4.4 of 5'), out);
  assert.ok(out.includes('(125)'), out);
});

// ---- Repeated cards (§4.3) ------------------------------------------------------------------

test('§4.3 cards with prose (reviews): fields without a real name are plain lines, never "Details 2"', () => {
  const review = (/** @type {string} */ who, /** @type {string} */ title, /** @type {string} */ body) => h('li',
    h('div', who),
    h('div', h('span', { srOnly: true }, '5.0 out of 5 stars'), ' ', A('https://shop.test/r/1', title)),
    h('div', 'Reviewed in the United States on March 3, 2025'),
    h('div', A('https://shop.test/vp', 'Verified Purchase')),
    h('div', body),
    h('div', '29 people found this helpful'));
  const long = 'I love this kettle. It heats fast, holds the temperature and pours slowly, which is what pour-over coffee needs every single morning.';
  const out = md(B(h('h1', 'Kettle'), h('h2', 'Top reviews'),
    h('ul', review('Ann', 'I love this hot water kettle', long), review('Bo', 'Great kettle', long + ' Two.'),
      review('Cy', 'Pretty, but the lid warps', long + ' Three.'))));
  assert.ok(!/Details( \d+)?:/.test(out), out);
  assert.ok(out.includes('[I love this hot water kettle](https://shop.test/r/1)'), out);
  assert.ok(out.includes('Reviewed in the United States on March 3, 2025'), out);
  assert.ok(out.includes('29 people found this helpful'), out);
});

test('§4.3 a loading placeholder inside a card is not a value ("Loading", "Unsupported")', () => {
  const row = (/** @type {string} */ t, /** @type {string} */ extra) => h('li',
    h('div', t), h('div', '2 hr 5 min'), h('div', 'Nonstop'), h('div', 'FlySafair'), h('div', extra), h('div', '$344'));
  const out = md(B(h('h1', 'Flights'), h('ul', row('11:40 AM', 'Loading'), row('1:00 PM', 'Unsupported'), row('3:00 PM', 'Loading…'))));
  assert.ok(!/Loading|Unsupported/.test(out), out);
  assert.ok(out.includes('FlySafair'), out);
});

test('§4.3 a result the reader expanded keeps its details on one line next to the other results', () => {
  const row = (/** @type {string} */ t, /** @type {string} */ a) => h('li',
    h('div', h('span', t), h('span', '–'), h('span', a)), h('div', 'FlySafair'), h('div', '2 hr 5 min'), h('div', 'Nonstop'), h('div', '$344'));
  const open = h('li',
    h('div', h('span', 'Departure'), h('span', 'Sun, Jan 3'), h('span', '$356')),
    h('div', h('div', '10:00 AM Cape Town International Airport (CPT)'), h('div', 'Travel time: 2 hr'),
      h('div', '12:00 PM O.R. Tambo International Airport (JNB)'), h('div', 'LIFT Airline · Economy · Airbus A320 · GE 122'),
      h('ul', h('li', 'Average legroom (30 in)'), h('li', 'Emissions estimate: 136 kg CO2e'))));
  const out = md(B(h('h1', 'Flights'), h('ul', row('9:20 PM', '11:25 PM'), open, row('5:45 AM', '7:50 AM'), row('6:30 AM', '8:35 AM'))));
  assert.ok(out.includes('| 9:20 PM | 11:25 PM |'), out);
  const line = out.split('\n').find((l) => l.includes('Airbus A320')) ?? '';
  assert.ok(line.startsWith('- ') && line.includes('Average legroom (30 in)') && line.includes('$356'), out);
});

test('§3.7 a closed tab panel is a repeat even when the open one shows a status word in its items', () => {
  const item = (/** @type {string} */ t, /** @type {string[]} */ extra) => h('li',
    h('span', t), h('span', 'FlySafair'), ...extra.map((x) => h('span', x)), h('span', '2 hr 5 min'), h('span', '$344 round trip'));
  const list = (/** @type {string[]} */ extra) => h('ul', ['8:00 AM', '9:33 AM', '8:00 PM'].map((t) => item(t, extra)));
  const out = md(B(h('h1', 'Flights'), p('Results'),
    h('div',
      h('div', { role: 'tabpanel', disclosure: 'Best' }, list(['Loading'])),
      h('div', { role: 'tabpanel', disclosure: 'Cheapest', collapsed: true }, list([])))));
  assert.equal(out.split('9:33 AM').length - 1, 1, out);
});

// ---- Tables (§4.1) ----------------------------------------------------------------------------

test('§4.1 a comparison table (th per column over an empty corner cell) is a table with its prices', () => {
  const th = (/** @type {string} */ s) => h('th', h('a', { href: 'https://shop.test/x' }, h('p', s)),
    h('form', h('button', { type: 'submit' }, 'Add to Cart')));
  const out = md(B(h('h1', 'Kettle'), h('h3', 'Product offerings'),
    h('table', h('tbody',
      h('tr', h('td', ''), th('Kettle'), th('Grinder'), th('Scale')),
      h('tr', h('td', 'Customer Reviews'), h('td', sr('4.3 out of 5 stars'), ' 78'), h('td', sr('4.2 out of 5 stars'), ' 109'), h('td', sr('4.6 out of 5 stars'), ' 221')),
      h('tr', h('td', 'Price'), h('td', sr('$159.95')), h('td', sr('$159.95')), h('td', sr('$99.95'))),
      h('tr', h('td', 'Best For'), h('td', 'Perfect pours'), h('td', 'Every brew method'), h('td', 'Measuring'))))));
  assert.ok(out.includes('|   | Kettle | Grinder | Scale |'), out);
  assert.ok(out.includes('| Price | $159.95 | $159.95 | $99.95 |'), out);
});

// ---- Frames and canvases nobody reads (§3.8) -------------------------------------------------

test('§3.8 no note for ad frames and tracking pixels; a large unreadable frame keeps its note', () => {
  const out = md(B(h('h1', 'Kettle'), p(BODY),
    h('iframe', { src: 'https://m.media-cdn.test/ad.html', name: 'Sponsored ad', frame: '', box: [0, 100, 728, 90] }),
    h('iframe', { src: 'https://ads.example.net/x', id: 'ad-slot-2', frame: '', box: [0, 200, 300, 250] }),
    h('iframe', { src: 'https://s.amazon-adsystem.com/iu3', frame: '', box: [0, 300, 300, 250] }),
    h('iframe', { src: 'https://pixel.example.org/p', frame: '', box: [0, 0, 1, 1] }),
    h('iframe', { src: 'https://maps.example.net/embed', name: 'Map', frame: '', box: [0, 600, 800, 400] })));
  assert.equal(out.split('Embedded part').length - 1, 1, out);
  assert.ok(out.includes('[Embedded part from maps.example.net'), out);
});

test('§3.8 a canvas wider than the page (a blurred backdrop behind a video) gets no note', () => {
  const out = md(B(h('h1', 'Kettle'), p(BODY),
    h('div', h('canvas', { box: [-139, 4269, 1644, 798] }), h('video', { src: 'https://shop.test/v.mp4', box: [18, 4395, 1330, 545] }))),
  { viewport: { width: 1366, height: 900 } });
  assert.ok(!out.includes('Picture drawn by the page'), out);
  const chart = md(B(h('h1', 'Sales'), p(BODY), h('canvas', { box: [100, 300, 900, 500] })), { viewport: { width: 1366, height: 900 } });
  assert.ok(chart.includes('[Picture drawn by the page, 900 × 500, no text]'), chart);
});

test('§3.2 an empty box between two pieces of text keeps them apart ("11:40 AM" · "Cape Town")', () => {
  const out = md(B(h('h1', 'Flight'), h('div',
    h('span', { box: [292, 514, 66, 20] }, '11:40 AM'), h('span', { box: [366, 514, 4, 20] }), 'Cape Town International Airport')));
  assert.ok(out.includes('11:40 AM Cape Town International Airport'), out);
});

test('§4.6 a buy box form whose cart button sits outside it is the product form: its price and stock are kept', () => {
  const qty = h('select', { name: 'Quantity:', form: { kind: 'select', value: '1', options: [{ text: '1', selected: true }, { text: '2' }, { text: '3' }] } });
  const out = md(B(h('h1', 'Kettle'), p(BODY),
    h('form', { id: 'addToCart' },
      h('div', h('span', { cls: 'a-price' }, sr('$143.95'))),
      h('div', 'FREE delivery Saturday, December 19'),
      h('div', 'In Stock'),
      h('label', 'Quantity:'), qty),
    h('div', h('button', { type: 'button' }, 'Add to cart'))));
  assert.ok(!out.includes('Form:'), out);
  assert.ok(out.includes('$143.95') && out.includes('In Stock') && out.includes('FREE delivery Saturday'), out);
  assert.ok(out.includes('**Quantity:** 1') && !out.includes('· 2 · 3'), out);
});
