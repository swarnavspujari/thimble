// @ts-check
// Second round of fixes from real copies of a store product page and a flight search (2026-12):
// widget chrome under a heading, image viewer hints, a line that a button finishes, and tab lists.
// The trees are small synthetic copies of the markup those pages use; each test failed before its
// fix, and the "kept" tests guard the short real sections next to them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { h, md, p } from './_helpers.js';

/** @typedef {import('../../src/shared/types.js').PageNode} PageNode */

/** @param {...(PageNode|string)} kids */
const B = (...kids) => h('body', h('main', h('h1', 'Kettle'), p('The kettle'), ...kids));
/** A text button that is not a <button> (a link or span with role=button). */
const tb = (/** @type {string} */ t) => h('a', { role: 'button', display: 'inline-block' }, t);
const chip = (/** @type {string} */ t) => h('button', { type: 'button' }, t);

// ---- Widget sections (§5.1 rule 8) ----------------------------------------------------------

test('§5.1 rule 8 a feedback section whose line a button finishes is removed ("Feedback / Would you like to")', () => {
  const out = md(B(
    h('div', h('h3', 'Warranty & Support'),
      h('div', 'Product Warranty: For warranty information about this product, please ', h('a', { href: 'https://shop.test/w.pdf' }, 'click here.'))),
    h('div', h('h3', 'Feedback'),
      h('div', h('div', h('span', ' Would you like to ', h('b', tb(' tell us about a lower price? ')))),
        h('table', { role: 'presentation', box: [30, 700, 590, 0] }))),
    h('h4', 'Item details'), p('Details')));
  assert.ok(!out.includes('Feedback') && !out.includes('Would you like'), out);
  assert.ok(out.includes('### Warranty & Support') && out.includes('[click here.](https://shop.test/w.pdf)'), out);
});

test('§5.1 rule 8 a line that a button finishes is removed without a heading too', () => {
  const out = md(B(p('Kettle body'), h('div', h('span', 'Would you like to ', tb('tell us about a lower price?')))));
  assert.ok(!out.includes('Would you like'), out);
  // A button inside a sentence keeps its words, and so does a sentence that ends before a button.
  const kept = md(B(p('Kettle body'),
    h('p', 'Optional charges and ', tb('bag fees'), ' may apply.'),
    h('p', 'Prices include taxes. ', tb('Learn more'))));
  assert.ok(kept.includes('Optional charges and bag fees may apply.'), kept);
  assert.ok(kept.includes('Prices include taxes.'), kept);
});

test('§5.1 rule 8 a highlights widget that has not loaded is removed ("Top highlights / Summarized from …")', () => {
  const out = md(B(
    h('div', { box: [18, 900, 600, 190] },
      h('h2', { box: [18, 900, 600, 28] }, 'Top highlights'),
      h('span', { box: [18, 930, 600, 20] }, 'Summarized from product information'),
      h('ul', { box: [18, 960, 600, 120] })),
    h('h2', 'About this item'), p('About')));
  assert.ok(!out.includes('Top highlights') && !out.includes('Summarized'), out);
  assert.ok(out.includes('## About this item'), out);
});

test('§5.1 rule 8 question chips and an assistant search box under a heading are removed ("Ask Alexa")', () => {
  const out = md(B(
    h('div', h('h5', 'Ask Alexa'), h('span', 'Get answers instantly'),
      h('div', chip('Is it dishwasher safe?'), chip('How loud is it?'), chip('Does it keep warm?'))),
    h('div',
      h('h3', h('img', { src: 'https://shop.test/logo.svg', alt: 'Alexa AI', box: [18, 1200, 24, 24] }), ' Looking for specific info?'),
      h('input', { type: 'text', name: 'Ask a question', form: { kind: 'text', value: '', placeholder: 'Ask a question' } }),
      chip('Ask')),
    h('h2', 'Reviews'), p('Reviews')));
  assert.ok(!out.includes('Ask Alexa') && !out.includes('Get answers') && !out.includes('Looking for specific info'), out);
  assert.ok(!out.includes('Ask a question'), out);
  assert.ok(out.includes('## Reviews'), out);
});

test('§5.1 rule 8 short real sections stay: an answer, a spec, a rating, a carousel title, a picker, document links', () => {
  const out = md(B(
    h('div', h('h3', 'Is the lid dishwasher safe?'), h('p', 'Yes, the lid is dishwasher safe.'), chip('Helpful'), chip('Report')),
    h('div', h('h3', 'Weight'), h('p', '2.4 kg'), chip('Compare')),
    h('div', h('h2', 'Customer reviews'), h('span', '4.7 out of 5'), chip('Write a review')),
    h('div', { box: [18, 2000, 1330, 26] },
      h('div', { box: [18, 2000, 877, 26] }, h('h2', { box: [18, 2000, 310, 24] }, 'Similar brands')),
      h('div', { box: [923, 2000, 425, 24] }, h('button', { name: 'Previous' }), h('button', { name: 'Next' }))),
    h('ol', h('li', 'Slow cooker, 8 quart'), h('li', 'Rice cooker, 3 cup'), h('li', 'Air fryer, 5 quart')),
    h('div', h('h3', 'Size'), h('span', 'Medium'),
      h('div', h('button', { 'aria-pressed': 'false' }, 'Small'), h('button', { 'aria-pressed': 'true' }, 'Medium'))),
    h('div', h('h3', 'Safety documents'),
      h('div', h('a', { role: 'link' }, 'Safety Information (PDF)'), ' | ', h('a', { role: 'link' }, 'User Guide (PDF)')))));
  for (const s of ['Yes, the lid is dishwasher safe.', '2.4 kg', '4.7', '## Similar brands', 'Slow cooker', '### Size', 'Safety Information (PDF)']) {
    assert.ok(out.includes(s), `${s}\n${out}`);
  }
});

// ---- Image viewer hints (§5.1 rule 8) -------------------------------------------------------

test('§5.1 rule 8 image viewer hints are removed ("Click to see full view", "Roll over image to zoom in")', () => {
  const out = md(h('body', h('main',
    h('div', h('img', { src: 'https://shop.test/k.jpg', alt: 'Kettle, front' }),
      h('div', h('span', h('a', { href: 'https://shop.test/p/1#' }, 'Click to see full view')))),
    h('div', 'Roll over image to zoom in'),
    h('h1', 'Kettle'), p('The kettle'),
    h('p', 'Click the photo to see who made the kettle and how it is tested.'))));
  assert.ok(!out.includes('full view') && !out.includes('Roll over'), out);
  assert.ok(out.includes('![Kettle, front](https://shop.test/k.jpg)'), out);
  assert.ok(out.includes('Click the photo to see who made'), out);
});

// ---- Tab lists (§3.7) -----------------------------------------------------------------------

/** @param {boolean} sel @param {...(PageNode|string)} kids */
const tab = (sel, ...kids) => h('div', { role: 'tab', 'aria-selected': sel ? 'true' : 'false', display: 'flex' }, ...kids);

test('§3.7 tabs that carry a value are one line with the open tab marked ("Best (selected) · Cheapest from $294")', () => {
  const out = md(B(
    h('div', { role: 'tablist', display: 'flex' },
      tab(true, h('span', 'Best'), h('button', { name: 'Ranking details' })),
      tab(false, h('div', h('span', 'Cheapest')), h('div', h('span', 'from'), ' ', h('span', '$294')))),
    h('h2', 'Top departing flights'), p('Flights')));
  assert.ok(out.includes('Best (selected) · Cheapest from $294'), out);
  assert.ok(!/^Best$/m.test(out) && !/^Cheapest$/m.test(out), out);
  assert.ok(out.includes('## Top departing flights'), out);
});

test('§3.7 tabs that only switch the view are dropped; the open panel and a tab list with other text stay', () => {
  const out = md(B(
    h('div', { role: 'tablist', name: 'Specification categories', display: 'flex' },
      tab(true, h('span', 'Measurements')), tab(false, h('span', 'Audio')), tab(false, h('span', 'Connectivity'))),
    h('div', { role: 'tabpanel' }, h('h4', 'Size'), h('p', '3.9 in x 3.9 in x 3.5 in')),
    h('div', { role: 'tablist' }, h('p', 'Pick a view:'), tab(true, h('span', 'Grid')), tab(false, h('span', 'List')))));
  assert.ok(!out.includes('Audio') && !out.includes('Connectivity'), out);
  assert.ok(out.includes('#### Size') && out.includes('3.9 in x 3.9 in x 3.5 in'), out);
  assert.ok(out.includes('Pick a view:') && out.includes('Grid'), out);
});
