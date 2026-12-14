// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fieldHasValue, hasChromeClass, landmarkOf, looksLikeRecords, pruneTree, tokenParts,
} from '../../src/lib/prune.js';
import { TreeIndex } from '../../src/lib/tree.js';
import { h, md, mdPart, p, run } from './_helpers.js';

/** @typedef {import('../../src/shared/types.js').PageNode} PageNode */

/** @param {...(PageNode|string)} kids */
const body = (...kids) => h('body', ...kids);
/** @param {...(PageNode|string)} extra */
const article = (...extra) => h('main', h('h1', 'Article'), p('Body one'), ...extra);
/** @param {string} href @param {string} t */
const A = (href, t) => h('a', { href }, t);
/** @param {string} cls @param {string} text */
const chrome = (cls, text) => h('div', { cls }, p(text));
const BODY_ONE = 'Body one is a plain sentence about the page that has enough words to count as body text.';
const ONLY_BODY = `# Article\n\n${BODY_ONE}\n`;

// ---- §5.1 rule 1: landmarks ------------------------------------------------------------------

test('§5.1 rule 1: banner, navigation, contentinfo and complementary landmarks are removed', () => {
  const out = md(body(
    h('header', { role: 'banner' }, A('https://x.test/', 'Home')),
    h('nav', h('ul', h('li', A('https://x.test/a', 'First menu entry')), h('li', A('https://x.test/b', 'Second entry')))),
    article(),
    h('aside', p('Sidebar words here')),
    h('footer', p('Footer text here'))));
  assert.equal(out, ONLY_BODY);
});

test('§5.1 rule 1: a landmark given by role is removed too', () => {
  const out = md(body(
    h('div', { role: 'navigation' }, p('Menu words one')), h('div', { role: 'contentinfo' }, p('Footer words one')),
    h('div', { role: 'complementary' }, p('Aside words one')), article()));
  assert.equal(out, ONLY_BODY);
});

test('§5.1 rule 1: a header or footer inside an article or section is not a page landmark', () => {
  const out = md(body(h('main', h('h1', 'Article'), h('article', h('header', p('Inner header words')), p('Inner body')))));
  assert.ok(out.includes('Inner header words'), out);
});

test('§5.1 rule 1: the landmark is kept when its subtree holds the h1', () => {
  const out = md(body(h('header', { role: 'banner' }, h('h1', 'Big Title'), p('Intro')), h('main', p('Body one'))));
  assert.ok(out.startsWith('# Big Title\n\nIntro is a plain'), out);
});

test('§5.1 rule 1: the landmark is kept when its subtree holds a table', () => {
  const out = md(body(article(), h('aside', h('table', h('tr', h('th', 'K'), h('td', 'V')), h('tr', h('th', 'K2'), h('td', 'V2'))))));
  assert.ok(out.includes('- **K:** V'), out);
});

test('§5.1 rule 1: the landmark is kept when its subtree holds a price', () => {
  const out = md(body(article(), h('aside', h('p', 'Only $9.99 today'))));
  assert.ok(out.includes('Only $9.99 today'), out);
});

test('§5.1 rule 1: the landmark is kept when its subtree holds a key/value list', () => {
  const out = md(body(article(), h('aside', h('dl', h('dt', 'Origin'), h('dd', 'Guji')))));
  assert.ok(out.includes('- **Origin:** Guji'), out);
});

test('§5.1 rule 1: the landmark is kept when its subtree holds a form with values', () => {
  const out = md(body(article(), h('aside', h('form', { name: 'Filter' },
    h('label', 'Query'), h('input', { type: 'text', name: 'Query', form: { kind: 'text', value: 'blue' } })))));
  assert.ok(out.includes('blue'), out);
});

test('§5.1 rule 1: a landmark with only empty form fields is removed', () => {
  const out = md(body(article(), h('nav', h('form', h('label', 'Query'), h('input', { type: 'text', name: 'Query', form: { kind: 'text', value: '' } })))));
  assert.equal(out, ONLY_BODY);
});

test('§5.1 rule 1: the page\'s own search form with values survives (see §4.7)', () => {
  const out = md(body(
    h('div', { role: 'search', name: 'Search' }, h('input', { type: 'search', name: 'Search', form: { kind: 'text', value: 'blue shoes' } })),
    article()));
  assert.ok(out.includes('blue shoes'), out);
});

// ---- §5.1 rule 2: class and id names ---------------------------------------------------------

test('§5.1 rule 2: class tokens naming page chrome are removed', () => {
  for (const cls of [
    'cookie-notice', 'consent-banner', 'gdpr-bar', 'newsletter-signup', 'subscribe-box', 'share-buttons',
    'social-links', 'related-posts', 'recommended-for-you', 'you-may-also-like', 'upsell-row',
    'promo-strip', 'advert-slot', 'sponsor-block', 'outbrain-widget', 'taboola-feed', 'breadcrumb-trail',
  ]) {
    const out = md(body(article(chrome(cls, 'Chrome words here'))));
    assert.equal(out, ONLY_BODY, cls);
  }
});

test('§5.1 rule 2: camelCase and id tokens count too', () => {
  assert.equal(md(body(article(chrome('relatedProducts', 'Chrome words here')))), ONLY_BODY);
  assert.equal(md(body(article(h('div', { id: 'cookieBanner' }, p('Chrome words here'))))), ONLY_BODY);
});

test('§5.1 rule 2: a skip link is removed', () => {
  const out = md(body(h('a', { href: '#main', cls: 'skip-link' }, 'Skip to content'), article()));
  assert.equal(out, ONLY_BODY);
});

test('§5.1 rule 2: similar words are not chrome ("shareholder")', () => {
  const out = md(body(article(chrome('shareholder-info', 'Keep this'))));
  assert.ok(out.includes('Keep this is a plain'), out);
});

test('§5.1 rule 2: the exception — a subtree with the h1 is kept', () => {
  const out = md(body(h('div', { cls: 'related-wrap' }, h('h1', 'Real Title'), p('Intro')), h('main', p('Body one'))));
  assert.ok(out.includes('# Real Title'), out);
});

test('§5.1 rule 2: prices or tables inside a chrome class do not save it', () => {
  const withTable = md(body(article(h('div', { cls: 'related-products' },
    h('table', h('tr', h('th', 'K'), h('td', 'V')), h('tr', h('th', 'K2'), h('td', 'V2')))))));
  assert.equal(withTable, ONLY_BODY);
  assert.equal(md(body(article(h('div', { cls: 'recommended' }, h('p', 'Only $9.99 today'))))), ONLY_BODY);
});

test('§5.1 rule 2: the exception — the product form is kept', () => {
  const out = md(body(h('main', h('h1', 'Beans'),
    h('div', { cls: 'promo-wrapper' }, h('form', { cls: 'product-form' },
      h('label', 'Quantity'), h('input', { type: 'number', name: 'Quantity', form: { kind: 'number', value: '2' } }),
      h('button', { type: 'submit' }, 'Add to cart'))))));
  assert.ok(out.includes('- **Quantity:** 2'), out);
});

// ---- §5.1 rule 3: fixed overlays -------------------------------------------------------------

/** @param {number[]} box @param {string} text */
const fixed = (box, text) => h('div', { fixed: true, box }, h('p', text));

test('§5.1 rule 3: a fixed overlay covering ≥ 30 % of the viewport with consent words is removed', () => {
  assert.equal(md(body(article(fixed([0, 0, 1280, 400], `We use cookies. ${'More words. '.repeat(100)}`)))), ONLY_BODY);
});

test('§5.1 rule 3: a small fixed overlay (≤ 600 characters) with sign-up words is removed too', () => {
  assert.equal(md(body(article(fixed([0, 500, 300, 100], 'Sign up for our newsletter')))), ONLY_BODY);
});

test('§5.1 rule 3: a fixed element without consent or sign-up words is kept', () => {
  const out = md(body(article(fixed([0, 500, 300, 100], 'Chat with us'))));
  assert.ok(out.includes('Chat with us'), out);
});

test('§5.1 rule 3: a long (> 600 characters), small fixed element is kept even with consent words', () => {
  const out = md(body(article(fixed([0, 500, 300, 100], `We use cookies ${'filler words '.repeat(60)}`))));
  assert.ok(out.includes('filler words'), out);
});

test('§5.1 rule 3: sticky overlays are removed like fixed ones', () => {
  const out = md(body(article(h('div', { fixed: true, role: 'dialog', box: [0, 600, 1280, 200] }, h('p', 'Accept all cookies?')))));
  assert.equal(out, ONLY_BODY);
});

// ---- §5.1 rule 4: link density ---------------------------------------------------------------

test('§5.1 rule 4: a block with link density > 0.5, ≤ 400 chars and ≥ 2 links is removed', () => {
  const tags = h('div', A('https://x.test/1', 'Tag one'), ' ', A('https://x.test/2', 'Tag two'), ' ', A('https://x.test/3', 'Tag three'));
  assert.equal(md(body(article(tags))), ONLY_BODY);
});

test('§5.1 rule 4: a block with a single link is kept', () => {
  const out = md(body(article(h('div', A('https://x.test/1', 'Read the full story here')))));
  assert.ok(out.includes('[Read the full story here](https://x.test/1)'), out);
});

test('§5.1 rule 4: a link-dense block with more than 400 characters is kept', () => {
  const links = Array.from({ length: 12 }, (_, i) => h('span', A(`https://x.test/${i}`, `Link number ${i} with some padding words`), ' '));
  const out = md(body(article(h('div', ...links))));
  assert.ok(out.includes('Link number 3'), out);
});

test('§5.1 rule 4: a block with a price is kept', () => {
  const out = md(body(article(h('div', A('https://x.test/1', 'Mug'), ' ', A('https://x.test/2', '$12.00')))));
  assert.ok(out.includes('$12.00'), out);
});

test('§5.1 rule 4: repeated record lists are never removed', () => {
  const li = (/** @type {number} */ i) => h('li', { box: [0, i * 40, 400, 40] },
    h('span', { box: [0, i * 40, 200, 20] }, A(`https://x.test/${i}`, `Story ${i}`)), h('span', { box: [210, i * 40, 100, 20] }, `Jan ${i}, 2026`));
  const out = md(body(article(h('ul', li(1), li(2), li(3)))));
  assert.ok(out.includes('[Story 1](https://x.test/1)') && out.includes('[Story 3](https://x.test/3)'), out);
});

test('§5.1 rule 4: part mode keeps link-dense blocks', () => {
  const tags = h('div', A('https://x.test/1', 'Tag one'), ' ', A('https://x.test/2', 'Tag two'), ' ', A('https://x.test/3', 'Tag three'));
  assert.ok(mdPart([tags]).includes('[Tag one](https://x.test/1)'));
});

// ---- §5.1 rule 5: duplicates -----------------------------------------------------------------

test('§5.1 rule 5: a block whose text equals an earlier block is dropped (mobile and desktop copies)', () => {
  const out = md(body(h('main', h('h1', 'T'), p('Same'), h('div', p('Same')), p('Different'))));
  assert.equal(out.split('Same is a plain').length - 1, 1);
  assert.ok(out.includes('Different is a plain'));
});

test('§5.1 rule 5: short repeated lines are kept (only blocks of 20+ characters count)', () => {
  const out = md(body(h('main', h('h1', 'T'), h('div', 'Add'), h('div', 'Add'), p('x'))));
  assert.equal(out.split('Add').length - 1, 2);
});

test('§5.1 rule 5: duplicates are kept in part mode', () => {
  const out = mdPart([p('Same'), p('Same')]);
  assert.equal(out.split('Same is a plain').length - 1, 2);
});

// ---- §5.1 rule 6: counters, share, empty containers ------------------------------------------

test('§5.1 rule 6: "Share", "Print", "Back to top" and social counters are removed', () => {
  const out = md(body(article(h('div', 'Share'), h('div', 'Back to top'), h('div', 'Print'), h('div', '2.1k shares'), h('div', '12 comments'))));
  assert.equal(out, ONLY_BODY);
});

test('§5.1 rule 6: a count inside a table row is data and stays ("212 comments" under a story)', () => {
  const row = (/** @type {string} */ t, /** @type {string} */ c) => h('tr', h('td', t), h('td', 'by ann'), h('td', h('a', { href: 'https://x.test/item' }, c)));
  const out = md(body(article(h('table', row('First story', '212 comments'), row('Second story', '9 comments'), row('Third story', '1 comment')))));
  assert.ok(out.includes('212 comments') && out.includes('1 comment'), out);
});

test('§5.1 rule 2: a "Jump to content" link without a class is removed like "Skip to content"', () => {
  const out = md(body(h('a', { href: '#bodyContent' }, 'Jump to content'), article()));
  assert.ok(!out.includes('Jump to content'), out);
});

test('§5.1 rule 2: a small block labelled "Ad" is removed even without a telling class', () => {
  const slot = h('section', { cls: 'place top' }, h('a', { href: 'https://x.test/ad' }, h('img', { src: 'https://x.test/logo.png', alt: 'Twilio', box: [0, 0, 128, 128] }), 'Build voice apps'), h('span', 'Learn more'), h('span', { cls: 'label' }, 'Ad'));
  const out = md(body(slot, article()));
  assert.ok(!out.includes('Twilio') && !out.includes('Learn more'), out);
  // The word inside a sentence is not a label.
  assert.ok(md(body(article(p('An ad ran on Monday.')))).includes('An ad ran on Monday.'));
});

test('§5.1 rule 6: empty containers are removed', () => {
  assert.equal(md(body(article(h('div', h('div')), h('section'), h('div', ' ')))), ONLY_BODY);
});

// ---- main, fallbacks, part mode --------------------------------------------------------------

test('§5.1 a page with no main still keeps everything not removed by rules 1–3', () => {
  const out = md(body(h('h1', 'T'), p('A'), h('div', { cls: 'cookie-notice' }, p('x'))));
  assert.equal(out, `# T\n\n${'A is a plain sentence about the page that has enough words to count as body text.'}\n`);
});

test('§5.1 when rules 1–6 leave nothing, rules 1–3 alone are applied (a page of links)', () => {
  const out = md(body(h('main', h('div', A('https://x.test/1', 'Alpha'), ' ', A('https://x.test/2', 'Beta'), ' ', A('https://x.test/3', 'Gamma')))));
  assert.ok(out.includes('Alpha') && out.includes('Gamma'), out);
});

test('§5.1 part mode keeps everything visible', () => {
  const out = mdPart([h('div',
    h('div', { cls: 'cookie-notice' }, p('We use cookies')),
    h('nav', h('ul', h('li', A('https://x.test/a', 'A')), h('li', A('https://x.test/b', 'B')))),
    p('Body'))]);
  assert.ok(out.includes('We use cookies is a plain'));
  assert.ok(out.includes('- [A](https://x.test/a)'));
  assert.ok(out.includes('Body is a plain'));
});

test('§5.1 pruning does not touch the copy count of warnings', () => {
  assert.deepEqual(run(body(article(chrome('cookie-notice', 'x')))).warnings, []);
});

// ---- helpers ---------------------------------------------------------------------------------

test('§5.1 tokenParts splits camelCase and separators into lower-case parts', () => {
  assert.deepEqual(tokenParts('relatedProducts'), ['related', 'products']);
  assert.deepEqual(tokenParts('cookie-banner_v2'), ['cookie', 'banner', 'v2']);
  assert.deepEqual(tokenParts('SHARE'), ['share']);
});

test('§5.1 hasChromeClass looks at class and id tokens', () => {
  assert.equal(hasChromeClass(h('div', { cls: 'foo cookie-bar' })), true);
  assert.equal(hasChromeClass(h('div', { id: 'newsletter' })), true);
  assert.equal(hasChromeClass(h('div', { cls: 'also-like-box' })), true);
  assert.equal(hasChromeClass(h('div', { cls: 'skip-to-content-link' })), true);
  assert.equal(hasChromeClass(h('div', { cls: 'shareholders social-media-icons' })), true);
  assert.equal(hasChromeClass(h('div', { cls: 'shareholders content' })), false);
  assert.equal(hasChromeClass(h('div', { id: 'siteNotice' })), true);
  assert.equal(hasChromeClass(h('div', { cls: 'vector-sitenotice-container' })), true);
  assert.equal(hasChromeClass(h('div', { cls: 'site-notes' })), false);
  assert.equal(hasChromeClass(h('div')), false);
});

test('§5.1 landmarkOf: roles first, then nav, aside, search, and page-level header or footer', () => {
  const root = h('body', h('header'), h('footer'), h('nav'), h('aside'), h('search'), h('div', { role: 'navigation' }),
    h('div', { role: 'main' }), h('article', h('header'), h('footer')));
  const idx = new TreeIndex(root);
  const [header, footer, nav, aside, search, roleNav, roleMain, art] = root.kids ?? [];
  assert.equal(landmarkOf(header, idx), 'banner');
  assert.equal(landmarkOf(footer, idx), 'contentinfo');
  assert.equal(landmarkOf(nav, idx), 'navigation');
  assert.equal(landmarkOf(aside, idx), 'complementary');
  assert.equal(landmarkOf(search, idx), 'search');
  assert.equal(landmarkOf(roleNav, idx), 'navigation');
  assert.equal(landmarkOf(roleMain, idx), '');
  assert.equal(landmarkOf(art.kids?.[0] ?? art, idx), '');
  assert.equal(landmarkOf(art.kids?.[1] ?? art, idx), '');
});

test('§4.7 fieldHasValue: text with a value, checked boxes and pressed buttons count', () => {
  assert.equal(fieldHasValue(h('input', { form: { kind: 'text', value: 'x' } })), true);
  assert.equal(fieldHasValue(h('input', { form: { kind: 'text', value: '  ' } })), false);
  assert.equal(fieldHasValue(h('input', { form: { kind: 'checkbox', checked: true } })), true);
  assert.equal(fieldHasValue(h('input', { form: { kind: 'checkbox', checked: false } })), false);
  assert.equal(fieldHasValue(h('input', { form: { kind: 'secret' } })), false);
  assert.equal(fieldHasValue(h('select', { form: { kind: 'select', value: 'a' } })), false);
  assert.equal(fieldHasValue(h('div', { 'aria-checked': 'true' })), true);
  assert.equal(fieldHasValue(h('div', { 'aria-pressed': 'false' })), false);
});

test('§5.1 looksLikeRecords: ≥ 3 children of one tag, each with ≥ 2 separate text pieces', () => {
  /** @param {number} i */
  const li = (i) => h('li', h('span', `Title ${i}`), h('span', `Date ${i}`));
  const records = h('ul', li(1), li(2), li(3));
  assert.equal(looksLikeRecords(records, new TreeIndex(records)), true);
  const two = h('ul', li(1), li(2));
  assert.equal(looksLikeRecords(two, new TreeIndex(two)), false);
  const single = h('ul', h('li', 'a'), h('li', 'b'), h('li', 'c'));
  assert.equal(looksLikeRecords(single, new TreeIndex(single)), false);
});

test('§5.1 pruneTree returns the removed subtree roots', () => {
  const cookie = h('div', { cls: 'cookie-notice' }, p('We use cookies'));
  const keep = p('Keep');
  const root = h('body', h('main', h('h1', 'T'), keep, cookie));
  const idx = new TreeIndex(root);
  const removed = pruneTree(root, idx, { viewport: { width: 1280, height: 800 }, protect: new Set() });
  assert.ok(removed.has(cookie));
  assert.ok(!removed.has(keep));
});

test('§5.1 pruneTree: nodes in the protect set are never removed', () => {
  const cookie = h('div', { cls: 'cookie-notice' }, p('We use cookies'));
  const root = h('body', h('main', h('h1', 'T'), cookie));
  const idx = new TreeIndex(root);
  const removed = pruneTree(root, idx, { viewport: { width: 1280, height: 800 }, protect: new Set([cookie]) });
  assert.equal(removed.size, 0);
});

test('§5.1 pruneTree: chromeOnly applies rules 1–3 only', () => {
  const tags = h('div', A('https://x.test/1', 'Tag one'), ' ', A('https://x.test/2', 'Tag two'));
  const cookie = h('div', { cls: 'cookie-notice' }, p('We use cookies'));
  const root = h('body', h('main', h('h1', 'T'), p('Body'), tags, cookie));
  const idx = new TreeIndex(root);
  const removed = pruneTree(root, idx, { viewport: { width: 1280, height: 800 }, protect: new Set(), chromeOnly: true });
  assert.ok(removed.has(cookie));
  assert.ok(!removed.has(tags));
});

test('§5.1 page clutter goes: edit links, back-links, feedback, social rows, account links, empty forms, playgrounds', () => {
  const out = md(body(
    h('div', h('a', { href: 'https://x.test/login' }, 'Log in')),
    h('form', { role: 'search' }, h('input', { type: 'search', name: 'Search', form: { kind: 'text', value: '' } })),
    h('main',
      h('h1', 'Article'),
      h('h2', 'History', h('span', { cls: 'mw-editsection' }, '[', h('a', { href: 'https://x.test/edit' }, 'edit'), ']')),
      p('Body one'),
      h('x-interactive-example', h('div', { cls: 'cm-editor' }, h('div', { role: 'textbox' }, 'const a = 1;'))),
      h('ol', h('li', h('a', { href: '#cite_ref-1', cls: 'cite-backlink' }, '^'), ' Smith 2020.')),
      h('div', h('p', 'Was this page helpful?'), h('button', 'Yes'), h('button', 'No')),
      h('ul', h('li', h('a', { href: 'https://github.com/x' }, 'On GitHub')), h('li', h('a', { href: 'https://x.com/x' }, 'On X'))))));
  for (const gone of ['Log in', '[edit]', 'edit', 'const a = 1', '^', 'helpful', 'On GitHub', 'On X', 'Search']) {
    assert.ok(!out.includes(gone), `${gone} stayed:\n${out}`);
  }
  assert.ok(out.includes('## History') && out.includes('Smith 2020.'), out);
});

test('§5.1 a sidebar headed About stays; the site tagline under the title goes', () => {
  const r = run(body(h('main', h('h1', 'Repo'), h('p', 'From Example Hub, the code host'), p('Body one')),
    h('aside', h('h2', 'About'), h('p', 'A framework for testing web apps.'))), { meta: { 'og:site_name': 'Example Hub' } }, { frontMatter: false });
  assert.ok(r.render.text.includes('A framework for testing web apps.'), r.render.text);
  assert.ok(!r.render.text.includes('From Example Hub'), r.render.text);
});
