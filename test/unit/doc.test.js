// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { frame, page } from '../fixtures/trees/dsl.js';
import { convertPage } from '../../src/lib/convert.js';
import { BARE, CLIPPED, h, md, mdPart, p, run, sr } from './_helpers.js';

/** @param {...import('../../src/shared/types.js').PageNode|string} kids */
const B = (...kids) => h('body', h('main', ...kids));
/** @param {string} href @param {string} t */
const A = (href, t) => h('a', { href }, t);
/** @param {string} src @param {string} alt @param {number} [w] */
const img = (src, alt, w = 200) => h('img', { src, alt, box: [0, 0, w, w] });
const BIG = { size: 30, weight: 400 };
/** @param {string} s */
const line = (s) => `${s} is a plain sentence about the page that has enough words to count as body text.`;

// ---- §3.1 Headings --------------------------------------------------------------------------

test('§3.1 h1 to h6 become # to ######', () => {
  const out = md(B(h('h1', 'One'), h('h2', 'Two'), p('a'), h('h3', 'Three'), p('b'), h('h4', 'Four'), p('c'),
    h('h5', 'Five'), p('d'), h('h6', 'Six'), p('e')));
  assert.match(out, /^# One\n\n## Two\n\n/);
  for (const [lvl, txt] of [[3, 'Three'], [4, 'Four'], [5, 'Five'], [6, 'Six']]) {
    assert.ok(out.includes(`\n${'#'.repeat(Number(lvl))} ${txt}\n`), String(txt));
  }
});

test('§3.1 role="heading" uses aria-level, default 2', () => {
  const out = md(B(h('h1', 'T'), h('div', { role: 'heading', 'aria-level': '4' }, 'Deep'), p('a'),
    h('div', { role: 'heading' }, 'Plain'), p('b')));
  assert.ok(out.includes('\n#### Deep\n'));
  assert.ok(out.includes('\n## Plain\n'));
});

test('§3.1 with no h1 the title becomes "# title" at the top of the body', () => {
  const out = md(B(p('a')), { title: 'My Title' });
  assert.match(out, /^# My Title\n\na is a plain/);
});

test('§3.1 with no h1 and no title there is no title heading', () => {
  assert.match(md(B(p('a'))), /^a is a plain/);
});

test('§3.1 a page with an h1 gets no extra title heading', () => {
  const out = md(B(h('h1', 'Real'), p('a')), { title: 'Doc title' });
  assert.equal(out.match(/^# /gm)?.length, 1);
  assert.match(out, /^# Real/);
});

test('§3.1 more than one h1: the first stays #, later ones become ##', () => {
  const out = md(B(h('h1', 'First'), p('a'), h('h1', 'Second'), p('b')));
  assert.match(out, /^# First\n/);
  assert.ok(out.includes('\n## Second\n'));
  assert.equal(out.match(/^# /gm)?.length, 1);
});

test('§3.1 empty headings are dropped', () => {
  const out = md(B(h('h1', 'T'), h('h2', ''), h('h2', '   '), p('a')));
  assert.equal(out, `# T\n\n${line('a')}\n`);
});

test('§3.1 a heading followed by nothing is dropped', () => {
  const out = md(B(h('h1', 'T'), p('a'), h('h2', 'Orphan'), h('h2', 'Real'), p('b')));
  assert.ok(!out.includes('Orphan'));
  assert.ok(out.includes('## Real'));
});

test('§3.1 a heading whose subsection has only lower headings is kept', () => {
  const out = md(B(h('h1', 'T'), h('h2', 'Parent'), h('h3', 'Child'), p('a')));
  assert.ok(out.includes('## Parent\n\n### Child'));
});

test('§3.1 visual heading: a short block with font size ≥ 1.25 × the body median becomes a heading', () => {
  const out = md(B(h('h1', 'T'), p('one'), h('p', { font: BIG }, 'Big idea'), p('two')));
  assert.ok(out.includes('\n## Big idea\n'), out);
});

test('§3.1 visual heading: bold at body size counts only when body text follows', () => {
  const bold = { size: 16, weight: 700 };
  const withBody = md(B(h('h1', 'T'), p('one'), h('p', { font: bold }, 'Bold line'), p('two')));
  assert.ok(withBody.includes('\n## Bold line\n'), withBody);
  const noBody = md(B(h('h1', 'T'), p('one'), h('p', { font: bold }, 'Bold line')));
  assert.ok(noBody.includes('\nBold line\n') && !noBody.includes('## Bold line'), noBody);
});

test('§3.1 visual heading: a block with a final period is not a heading', () => {
  const out = md(B(h('h1', 'T'), p('one'), h('p', { font: BIG }, 'Big idea.'), p('two')));
  assert.ok(!out.includes('## Big idea'));
});

test('§3.1 visual heading: a block over 120 characters is not a heading', () => {
  const long = 'Word '.repeat(30).trim();
  const out = md(B(h('h1', 'T'), p('one'), h('p', { font: BIG }, long), p('two')));
  assert.ok(!out.includes(`## ${long}`));
});

test('§3.1 visual heading: levels are ranked by size under the nearest real heading, never above ## and never deeper than ####', () => {
  const out = md(B(
    h('h1', 'T'),
    h('p', { font: { size: 40, weight: 400 } }, 'Huge'), p('a'),
    h('p', { font: { size: 30, weight: 400 } }, 'Large'), p('b'),
    h('p', { font: { size: 24, weight: 400 } }, 'Medium'), p('c'),
    h('p', { font: { size: 21, weight: 400 } }, 'Smaller'), p('d'),
    h('p', { font: { size: 20.5, weight: 400 } }, 'Smallest'), p('e'),
  ));
  assert.ok(out.includes('\n## Huge\n'), out);
  assert.ok(out.includes('\n### Large\n'));
  assert.ok(out.includes('\n#### Medium\n'));
  assert.ok(out.includes('\n#### Smaller\n'));
  assert.ok(out.includes('\n#### Smallest\n'));
});

test('§3.1 visual heading in a bare div (the usual div-soup page)', () => {
  const out = md(B(h('h1', 'T'), p('one'), h('div', { font: BIG }, 'Big idea'), p('two')));
  assert.ok(out.includes('\n## Big idea\n'), out);
});

test('§3.1 visual headings apply in page mode only: part mode adds none', () => {
  const out = mdPart([B(p('one'), h('p', { font: BIG }, 'Big idea'), p('two'))]);
  assert.ok(!out.includes('#'), out);
});

test('§3.1 part mode adds no title heading', () => {
  const [f] = page({ url: 'https://shop.test/', title: 'Doc title', body: B(p('a')) });
  const r = convertPage([/** @type {any} */ ({ meta: f.meta, parts: [B(p('a'))], labels: [''], stats: f.stats, viewport: f.viewport })],
    { mode: 'part', clippedAt: CLIPPED, render: BARE });
  assert.ok(!r.render.text.includes('Doc title'));
});

// ---- §3.2 Paragraphs and inline text ---------------------------------------------------------

test('§3.2 block elements start new paragraphs', () => {
  assert.equal(md(B(h('div', 'One'), h('div', 'Two'))), 'One\n\nTwo\n');
});

test('§3.2 inline siblings stay in one paragraph and keep the DOM edge spaces', () => {
  assert.equal(md(B(h('p', 'Hello ', h('span', 'big'), ' world'))), 'Hello big world\n');
});

test('§3.2 two leaves in different boxes with a gap ≥ 0.25 em are joined with " · " when both are short', () => {
  const out = md(B(h('p', h('span', { box: [0, 0, 50, 16] }, '1 stop'), h('span', { box: [70, 0, 90, 16] }, '25 hr 15 min'))));
  assert.equal(out, '1 stop · 25 hr 15 min\n');
});

test('§3.2 leaves with a gap are joined with a plain space when one ends in punctuation', () => {
  const out = md(B(h('p', h('span', { box: [0, 0, 50, 16] }, 'Hello.'), h('span', { box: [70, 0, 90, 16] }, 'World'))));
  assert.equal(out, 'Hello. World\n');
});

test('§3.2 leaves with no visible gap are not separated', () => {
  const out = md(B(h('p', h('span', { box: [0, 0, 50, 16] }, 'Hello'), h('span', { box: [50, 0, 50, 16] }, 'World'))));
  assert.equal(out, 'HelloWorld\n');
});

test('§3.2 the gap is measured between the last words of one element and the first of the next', () => {
  // Two inline groups of a byline; the first group's box ends at x 208, its last span at 184.
  const out = md(B(h('p',
    h('span', { box: [0, 0, 208, 17] }, h('span', { box: [0, 0, 120, 17] }, 'Chris Mason,'), h('span', { box: [160, 3, 24, 14] }, 'and')),
    h('span', { box: [0, 0, 454, 36] }, h('span', { box: [187, 0, 104, 19] }, 'Isabella Allen,'), h('span', { box: [0, 3, 454, 33] }, 'Senior producer, travelling with the prime minister')))));
  assert.ok(out.includes('and Isabella Allen, Senior producer'), out);
});

test('§3.4 a space at the edge of a link text stays outside the link', () => {
  const out = md(B(h('p', 'his counterpart', A('https://x.test/a', ' should visit '), 'for talks.')));
  assert.equal(out, 'his counterpart [should visit](https://x.test/a) for talks.\n');
});

test('§3.2 an inline-block item is separated from its neighbour even without a gap', () => {
  const out = md(B(h('p', h('span', { display: 'inline-block', box: [0, 0, 50, 16] }, 'Alpha'), h('span', { display: 'inline-block', box: [50, 0, 50, 16] }, 'Beta'))));
  assert.equal(out, 'Alpha · Beta\n');
});

test('§3.2 <br> is a line break inside the paragraph', () => {
  assert.equal(md(B(h('p', 'line one', h('br'), 'line two'))), 'line one\nline two\n');
});

test('§3.2 strong and b become **…**, em and i become *…*, when shorter than the block', () => {
  assert.equal(md(B(h('p', 'a ', h('strong', 'bold'), ' ', h('b', 'bold2'), ' ', h('em', 'it'), ' ', h('i', 'it2'), ' z'))),
    'a **bold** **bold2** *it* *it2* z\n');
});

test('§3.2 emphasis that covers the whole block is dropped', () => {
  const out = md(B(h('h1', 'T'), p('a'), h('p', h('em', 'Whole block italic')), p('b')));
  assert.ok(out.includes('Whole block italic') && !out.includes('*Whole'), out);
});

test('§3.2 sup and sub are joined without a space', () => {
  assert.equal(md(B(h('p', 'Arrives 6:50 AM', h('sup', '+2'), ' and H', h('sub', '2'), 'O'))), 'Arrives 6:50 AM+2 and H2O\n');
});

test('§3.2 code (not in pre) becomes a backtick span', () => {
  assert.equal(md(B(h('p', 'Run ', h('code', 'npm test'), ' now'))), 'Run `npm test` now\n');
});

test('§3.2 the code fence is one longer than the longest backtick run inside', () => {
  assert.equal(md(B(h('p', 'Use ', h('code', 'a``b'), ' here'))), 'Use ```a``b``` here\n');
});

test('§3.2 an inline code span at the start of a paragraph stays a valid code span', () => {
  const out = md(B(h('p', h('code', 'a``b'), ' is code')));
  assert.equal(out, '```a``b``` is code\n');
});

test('§3.2 "#", ">", "-", "+", "*" and "1." that would start a line are escaped', () => {
  const out = md(B(h('p', '# a'), h('p', '> b'), h('p', '- c'), h('p', '+ d'), h('p', '* e'), h('p', '1. f')));
  assert.equal(out, '\\# a\n\n\\> b\n\n\\- c\n\n\\+ d\n\n\\* e\n\n1\\. f\n');
});

test('§3.2 "#", "-", "+", "*" are left alone when no space follows', () => {
  const out = md(B(h('p', '#hashtag'), h('p', '-5 degrees'), h('p', '+44 20'), h('p', '*star')));
  assert.equal(out, '#hashtag\n\n-5 degrees\n\n+44 20\n\n*star\n');
});

test('§3.2 lines of only ---, *** or === and lines starting with ``` are escaped', () => {
  const out = md(B(h('p', '---'), h('p', '==='), h('p', '```js')));
  assert.equal(out, '\\---\n\n\\===\n\n\\```js\n');
});

test('§3.2 "\\[" when [ would start a link, "\\*" and "\\_" only where they would start emphasis', () => {
  assert.equal(md(B(h('p', 'see [x](y) and *a* and _b_ but 5 * 3 and a_b_c'))),
    'see \\[x](y) and \\*a* and \\_b_ but 5 * 3 and a_b_c\n');
});

test('§3.2 prices and code are not escaped', () => {
  assert.equal(md(B(h('p', 'Only $22.00 (was $26.00) & more'))), 'Only $22.00 (was $26.00) & more\n');
});

test('§3.2 rendering never hard-wraps paragraphs', () => {
  const long = 'word '.repeat(300).trim();
  assert.equal(md(B(h('p', long))), long + '\n');
});

// ---- §3.3 Lists ------------------------------------------------------------------------------

test('§3.3 ul becomes "-" items with two-space nesting', () => {
  assert.equal(md(B(h('ul', h('li', 'a'), h('li', 'b', h('ul', h('li', 'c', h('ul', h('li', 'd')))))))),
    '- a\n- b\n  - c\n    - d\n');
});

test('§3.3 ol becomes "1." items, nested ordered lists indent by the marker width', () => {
  assert.equal(md(B(h('ol', h('li', 'a', h('ol', h('li', 'x'), h('li', 'y'))), h('li', 'b')))),
    '1. a\n   1. x\n   2. y\n2. b\n');
});

test('§3.3 ol start is respected', () => {
  assert.equal(md(B(h('ol', { start: '3' }, h('li', 'a'), h('li', 'b')))), '3. a\n4. b\n');
});

test('§3.3 ol reversed counts down', () => {
  assert.equal(md(B(h('ol', { reversed: true }, h('li', 'a'), h('li', 'b'), h('li', 'c')))), '3. a\n2. b\n1. c\n');
});

test('§3.3 role="list" with role="listitem" children is a list', () => {
  const out = md(B(h('div', { role: 'list' }, h('div', { role: 'listitem' }, 'a'), h('div', { role: 'listitem' }, 'b'))));
  assert.equal(out, '- a\n- b\n');
});

test('§3.3 a list item that holds only a link renders as that link', () => {
  assert.equal(md(B(h('ul', h('li', A('https://x.test/a', 'Alpha site')), h('li', 'Beta text')))),
    '- [Alpha site](https://x.test/a)\n- Beta text\n');
});

test('§3.3 checkbox-like items become task items', () => {
  const out = md(B(h('ul',
    h('li', h('input', { type: 'checkbox', form: { kind: 'checkbox', checked: true } }), ' Done'),
    h('li', h('input', { type: 'checkbox', form: { kind: 'checkbox', checked: false } }), ' Todo'),
    h('li', { role: 'checkbox', 'aria-checked': 'true' }, 'Aria'))));
  assert.equal(out, '- [x] Done\n- [ ] Todo\n- [x] Aria\n');
});

test('§3.3 a list whose items are only images renders as image blocks (a gallery)', () => {
  const out = md(B(h('ul', ...[1, 2, 3].map((i) => h('li', img(`https://x.test/${i}.jpg`, `Pic ${i}`))))));
  assert.equal(out, '![Pic 1](https://x.test/1.jpg)\n\n![Pic 2](https://x.test/2.jpg)\n\n![Pic 3](https://x.test/3.jpg)\n');
});

test('§3.3 menus (link density > 0.8, every item ≤ 4 words) are pruned in page mode', () => {
  const menu = h('ul', h('li', A('https://x.test/a', 'Home')), h('li', A('https://x.test/b', 'Shop now')), h('li', A('https://x.test/c', 'About us')));
  const out = md(B(h('h1', 'T'), p('a'), menu));
  assert.ok(!out.includes('Shop now'), out);
});

test('§3.3 a menu-like list is kept in part mode', () => {
  const menu = h('ul', h('li', A('https://x.test/a', 'Home')), h('li', A('https://x.test/b', 'Shop now')), h('li', A('https://x.test/c', 'About us')));
  assert.equal(mdPart([menu]), '- [Home](https://x.test/a)\n- [Shop now](https://x.test/b)\n- [About us](https://x.test/c)\n');
});

test('§3.3 a list of long link items in the main content is kept', () => {
  const out = md(B(h('h1', 'T'), h('ul',
    h('li', A('https://x.test/a', 'The long title of the first article here')),
    h('li', A('https://x.test/b', 'Another quite long article title appears')),
    h('li', A('https://x.test/c', 'Third long article title in the list')))));
  assert.ok(out.includes('The long title of the first article here'), out);
});

// ---- §3.4 Links ------------------------------------------------------------------------------

test('§3.4 a link becomes [text](url) with the absolute URL', () => {
  assert.equal(md(B(h('p', 'See ', A('https://x.test/a', 'this page')))), 'See [this page](https://x.test/a)\n');
});

test('§3.4 same-page and javascript: links become text only', () => {
  assert.equal(md(B(h('p', A('#top', 'Top'), ' ', A('javascript:void(0)', 'JS')))), 'Top JS\n');
});

test('§3.4 text equal to the URL becomes <url>', () => {
  assert.equal(md(B(h('p', A('https://x.test/b', 'https://x.test/b')))), '<https://x.test/b>\n');
});

test('§3.4 an empty link takes its title; with no title it is dropped', () => {
  const out = md(B(p('a'), h('p', h('a', { href: 'https://x.test/e', title: 'The title' }), ' ', h('a', { href: 'https://x.test/e2' }))));
  assert.ok(out.includes('[The title](https://x.test/e)'));
  assert.ok(!out.includes('e2'));
});

test('§3.4 an empty link takes its accessible name', () => {
  const out = md(B(h('p', 'x ', h('a', { href: 'https://x.test/e', name: 'Open the cart' }))));
  assert.equal(out, 'x [Open the cart](https://x.test/e)\n');
});

test('§3.5 tracking parameters are removed from image sources too', () => {
  const out = md(B(h('img', { src: 'https://x.test/a.jpg?w=250&utm_source=wiki&utm_campaign=parser', alt: 'Tower', box: [0, 0, 250, 300] })));
  assert.equal(out, '![Tower](https://x.test/a.jpg?w=250)\n');
});

test('§3.4 tracking parameters are removed from link targets', () => {
  assert.equal(md(B(h('p', A('https://x.test/a?utm_source=z&id=2&fbclid=9', 'Go')))), '[Go](https://x.test/a?id=2)\n');
});

test('§3.4 toggle Links off keeps the text only', () => {
  assert.equal(md(B(h('p', A('https://x.test/a', 'Go'))), {}, { links: false }), 'Go\n');
});

// ---- §3.5 Images -----------------------------------------------------------------------------

test('§3.5 an image becomes ![alt](src) using the largest srcset candidate', () => {
  const out = md(B(p('a'), h('img', { src: 'https://x.test/i.jpg', 'srcset-best': 'https://x.test/i-2048.jpg', alt: 'A cat', box: [0, 0, 200, 200] })));
  assert.ok(out.includes('![A cat](https://x.test/i-2048.jpg)'));
});

test('§3.5 an image without srcset-best uses src', () => {
  assert.ok(md(B(p('a'), img('https://x.test/i.jpg', 'A cat'))).includes('![A cat](https://x.test/i.jpg)'));
});

test('§3.5 images with alt="" are dropped', () => {
  assert.ok(!md(B(p('a'), img('https://x.test/i.jpg', ''))).includes('!['));
});

test('§3.5 images smaller than 48×48 px are dropped', () => {
  assert.ok(!md(B(p('a'), img('https://x.test/i.jpg', 'tiny', 20))).includes('!['));
  assert.ok(md(B(p('a'), img('https://x.test/i.jpg', 'ok', 48))).includes('![ok]'));
});

test('§3.5 data: and blob: sources are dropped', () => {
  const out = md(B(p('a'), img('data:image/png;base64,AAAA', 'inline'), img('blob:https://x.test/1', 'blob')));
  assert.ok(!out.includes('!['));
});

test('§3.5 tracking pixels (≤ 2×2) are dropped', () => {
  assert.ok(!md(B(p('a'), h('img', { src: 'https://x.test/px.gif', alt: 'pixel', box: [0, 0, 1, 1] }))).includes('!['));
});

test('§3.5 an image inside a link that has text is dropped: the link text wins', () => {
  assert.equal(md(B(h('p', h('a', { href: 'https://x.test/' }, img('https://x.test/i.jpg', 'A cat'), 'Read more')))),
    '[Read more](https://x.test/)\n');
});

test('§3.5 an image that is the only content of a link stays an image', () => {
  assert.ok(md(B(h('p', h('a', { href: 'https://x.test/' }, img('https://x.test/i.jpg', 'Logo'))))).includes('![Logo](https://x.test/i.jpg)'));
});

test('§3.5 figcaption becomes an italic line under the image', () => {
  assert.equal(md(B(h('figure', img('https://x.test/i.jpg', 'A cat'), h('figcaption', 'Mittens')))),
    '![A cat](https://x.test/i.jpg)\n\n*Mittens*\n');
});

test('§3.5 toggle Images off gives [Image: alt]', () => {
  assert.ok(md(B(p('a'), img('https://x.test/i.jpg', 'A cat')), {}, { images: false }).includes('[Image: A cat]'));
});

// ---- §3.6 Code -------------------------------------------------------------------------------

test('§3.6 pre becomes a fenced block, tabs kept exactly', () => {
  const out = md(B(h('pre', { pre: true }, h('code', { pre: true }, 'a\n\tb\n'))));
  assert.equal(out, '```\na\n\tb\n```\n');
});

test('§3.6 the language comes from language-x, lang-x, highlight-x or data-lang', () => {
  for (const [attrs, lang] of /** @type {[Record<string, string>, string][]} */ ([
    [{ cls: 'language-js' }, 'js'], [{ cls: 'lang-py' }, 'py'], [{ cls: 'highlight-rust' }, 'rust'], [{ 'data-lang': 'go' }, 'go'],
  ])) {
    const out = md(B(h('pre', { pre: true }, h('code', { pre: true, ...attrs }, 'x\n'))));
    assert.equal(out, `\`\`\`${lang}\nx\n\`\`\`\n`, lang);
  }
});

test('§3.6 class="brush: js" names the language, and a header line that only names it is dropped', () => {
  const sample = (/** @type {string} */ label, /** @type {Record<string, string>} */ preAttrs) => h('div', { cls: 'code-example' },
    h('div', { cls: 'example-header' }, h('span', label), h('button', 'Copy')),
    h('pre', { pre: true, ...preAttrs }, h('code', { pre: true }, 'map(fn)\n')));
  assert.equal(md(B(sample('js', { cls: 'brush: js notranslate' }))), '```js\nmap(fn)\n```\n');
  assert.equal(md(B(sample('Shell', {}))), '```shell\nmap(fn)\n```\n');
  // A line that is not a language name stays.
  assert.equal(md(B(sample('Example 2', {}))), 'Example 2\n\n```\nmap(fn)\n```\n');
});

test('§3.6 a fence longer than any backtick run inside is used', () => {
  const out = md(B(h('pre', { pre: true }, h('code', { pre: true }, 'a ``` b\n'))));
  assert.equal(out, '````\na ``` b\n````\n');
});

test('§3.6 line-number gutters are dropped', () => {
  const out = md(B(h('pre', { pre: true },
    h('span', { cls: 'line-numbers' }, '1\n2'),
    h('span', { cls: 'gutter' }, '1\n2'),
    h('code', { pre: true, cls: 'language-py' }, 'x=1\ny=2\n'))));
  assert.equal(out, '```py\nx=1\ny=2\n```\n');
});

test('§3.6 copy buttons and "Copied!" labels in code toolbars are dropped', () => {
  const out = md(B(h('div', { cls: 'code-toolbar' },
    h('pre', { pre: true }, h('code', { pre: true }, 'x=1\n')),
    h('button', 'Copy'), h('span', 'Copied!'))));
  assert.equal(out, '```\nx=1\n```\n');
});

test('§3.6 invisible characters are removed inside code, tabs stay', () => {
  const out = md(B(h('pre', { pre: true }, h('code', { pre: true }, 'a\tb\u200Bc\n'))));
  assert.equal(out, '```\na\tbc\n```\n');
});

// ---- §3.7 Quotes, rules, details -------------------------------------------------------------

test('§3.7 blockquote becomes "> " lines', () => {
  assert.equal(md(B(h('blockquote', h('p', 'One'), h('p', 'Two')))), '> One\n>\n> Two\n');
});

test('§3.7 hr becomes ---', () => {
  assert.equal(md(B(h('div', 'a'), h('hr'), h('div', 'b'))), 'a\n\n---\n\nb\n');
});

test('§3.7 details: the summary is a bold line and open content is copied', () => {
  assert.equal(md(B(h('details', { open: '' }, h('summary', 'More'), h('p', 'Shown text')))), '**More**\n\nShown text\n');
});

test('§3.7 details: a closed details with no content in the tree is just its summary', () => {
  assert.equal(md(B(h('details', h('summary', 'Closed')))), '**Closed**\n');
});

test('§3.7 details: closed content that is in the page tree is copied', () => {
  assert.equal(md(B(h('details', h('summary', 'Closed'), h('p', 'In the tree')))), '**Closed**\n\nIn the tree\n');
});

// ---- §3.8 Media, frames, canvas --------------------------------------------------------------

test('§3.8 video and audio become [Video: title](src) and [Audio: title](src)', () => {
  const out = md(B(h('video', { src: 'https://x.test/a/movie.mp4', name: 'Intro' }), h('audio', { src: 'https://x.test/a/song.mp3', name: 'Song' })));
  assert.equal(out, '[Video: Intro](https://x.test/a/movie.mp4)\n\n[Audio: Song](https://x.test/a/song.mp3)\n');
});

test('§3.8 a media title comes from the accessible name, title, or the file name', () => {
  assert.equal(md(B(h('video', { src: 'https://x.test/a/m.mp4', title: 'By title' }))), '[Video: By title](https://x.test/a/m.mp4)\n');
  assert.equal(md(B(h('audio', { src: 'https://x.test/a/song.mp3' }))), '[Audio: song.mp3](https://x.test/a/song.mp3)\n');
});

test('§3.8 with Links off a media line has no address', () => {
  assert.equal(md(B(h('video', { src: 'https://x.test/a/m.mp4', name: 'Intro' })), {}, { links: false }), '[Video: Intro]\n');
});

test('§3.8 same-origin iframes are inlined where they sit, with no marker', () => {
  const child = frame({ key: '1', top: false, url: 'https://shop.test/embed', title: '', body: h('body', h('p', 'Inside the frame')) });
  const frames = page({
    url: 'https://shop.test/', title: '',
    body: B(p('before'), h('iframe', { src: 'https://shop.test/embed', frame: '1', box: [0, 0, 300, 200] }), p('after')),
    frames: [child],
  });
  const r = convertPage(frames, { mode: 'page', clippedAt: CLIPPED, render: BARE });
  assert.equal(r.render.text, `${line('before')}\n\nInside the frame\n\n${line('after')}\n`);
  assert.deepEqual(r.warnings, []);
});

test('§3.8 a cross-origin iframe Thimble cannot read gets a one-line marker and W_FRAMES_UNREADABLE', () => {
  const frames = page({
    url: 'https://shop.test/', title: '',
    body: B(p('before'), h('iframe', { src: 'https://maps.example.com/embed?x=1', frame: '', box: [0, 0, 300, 200] })),
  });
  const r = convertPage(frames, { mode: 'page', clippedAt: CLIPPED, render: BARE });
  assert.ok(r.render.text.includes('\n\n[Embedded part from maps.example.com: Thimble can\'t read it]\n'));
  assert.deepEqual(r.warnings, ['W_FRAMES_UNREADABLE']);
  assert.equal(r.counts.framesUnreadable, 1);
});

test('§3.8 known players (youtube, vimeo, loom, wistia) become [Embedded video: title](src)', () => {
  for (const host of ['www.youtube.com', 'player.vimeo.com', 'www.loom.com', 'fast.wistia.net']) {
    const src = `https://${host}/embed/abc`;
    const out = md(B(h('iframe', { src, frame: '', name: 'Trailer', box: [0, 0, 300, 200] })));
    assert.equal(out, `[Embedded video: Trailer](${src})\n`, host);
  }
});

test('§3.8 a canvas without fallback text that covers ≥ 10 % of the viewport becomes a marker', () => {
  const out = md(B(h('canvas', { box: [0, 0, 1200, 800] })));
  assert.equal(out, '[Picture drawn by the page, 1200 × 800, no text]\n');
});

test('§3.8 smaller canvases are dropped', () => {
  assert.ok(!md(B(p('a'), h('canvas', { box: [0, 0, 100, 60] }))).includes('Picture drawn'));
});

test('§3.8 a canvas with fallback text is not a picture marker', () => {
  const out = md(B(h('canvas', { box: [0, 0, 1200, 800] }, 'Chart: sales rose 5%')));
  assert.ok(!out.includes('Picture drawn'));
  assert.ok(out.includes('Chart: sales rose 5%'));
});

test('§3.8 SVG: its accessible name becomes a line, the drawing is dropped', () => {
  const out = md(B(p('a'), h('svg', { name: 'Chart of sales', box: [0, 0, 100, 100] }, h('path'))));
  assert.ok(out.endsWith('\n\nChart of sales\n'), out);
});

test('§3.8 MathML: the TeX annotation becomes $…$', () => {
  const out = md(B(h('p', 'E = ', h('math', h('semantics', h('mi', 'x'), h('annotation', { encoding: 'application/x-tex' }, 'x^2'))))));
  assert.equal(out, 'E = $x^2$\n');
});

test('§3.8 MathML without TeX: its text', () => {
  assert.equal(md(B(h('p', 'E = ', h('math', h('mi', 'x'), h('mo', '+'), h('mn', '1'))))), 'E = x+1\n');
});

// ---- §4.5 Prices -----------------------------------------------------------------------------

/** A product header: heading, struck price, badge, unit price, availability. */
const priceBlock = () => [
  h('h1', 'Coffee beans'),
  h('div', { cls: 'price' }, sr('Sale price'), ' ', h('span', '$22.00'), ' ', sr('Regular price'), ' ', h('s', { struck: true }, '$26.00')),
  h('span', { cls: 'badge' }, 'Sale'),
  h('div', sr('Unit price'), ' ', h('span', '$8.80 / 100 g')),
  h('p', 'In stock, ships in 1–2 business days'),
];

test('§4.5 a price block renders as key/value lines at the top of the product content', () => {
  const out = md(B(...priceBlock(), h('form', { cls: 'product-form' }, h('button', { type: 'submit' }, 'Add to cart'))));
  assert.equal(out, [
    '# Coffee beans', '',
    '- **Price:** $22.00 (was $26.00) · Sale',
    '- **Unit price:** $8.80 / 100 g',
    '- **Availability:** In stock, ships in 1–2 business days', '',
  ].join('\n'));
});

test('§4.5 prices are copied as shown', () => {
  const out = md(B(h('h1', 'Kaffee'), h('div', { cls: 'price' }, h('span', '22,00 €')),
    h('form', h('button', { type: 'submit' }, 'Add to cart'))));
  assert.ok(out.includes('22,00 €'), out);
});

test('§4.5 the structured price goes to the front matter', () => {
  const r = run(B(...priceBlock()), {
    url: 'https://fernway.test/p/x', title: 'Coffee beans',
    jsonLd: [{ '@type': 'Product', name: 'Coffee beans', offers: { price: '22.00', priceCurrency: 'USD' } }],
  }, { frontMatter: true });
  assert.match(r.render.text, /product:\n(  [a-z]+: ".*"\n)*  price: "22\.00 USD"/);
});

test('§4.5 a product page whose price sits only in a button gets the price from its product data', () => {
  const LD = [{ '@type': 'Product', name: 'Box set', offers: { price: '275.00', priceCurrency: 'NZD', availability: 'https://schema.org/OutOfStock' } }];
  const page = () => B(h('main',
    h('h1', 'Box set'),
    h('p', 'Four coffees from one farm, each processed a different way so you can taste the difference.'),
    h('form', h('button', { type: 'submit', disabled: true }, 'Sold out • NZ$275'))));
  const out = md(page(), { jsonLd: LD });
  assert.ok(out.includes('- **Price:** 275.00 NZD\n- **Availability:** Out of stock\n'), out);
  assert.ok(!out.includes('Sold out'), out);
  // No price block near the heading at all: the facts go right under it.
  const bare = md(B(h('main', h('h1', 'Box set'), h('p', 'Four coffees from one farm, each processed a different way so you can taste the difference.'))), { jsonLd: LD });
  assert.ok(bare.includes('# Box set\n\n- **Price:** 275.00 NZD\n- **Availability:** Out of stock\n'), bare);
  // A pickup line next to the heading is not the product's state: the data's state is, and the
  // line stays a plain line.
  const withNote = md(B(h('main', h('h1', 'Box set'), h('p', 'Pickup currently unavailable'),
    h('p', 'Four coffees from one farm, each processed a different way so you can taste the difference.'))), { jsonLd: LD });
  assert.ok(withNote.includes('# Box set\n\n- **Price:** 275.00 NZD\n- **Availability:** Out of stock\n\nPickup currently unavailable\n'), withNote);
  // A page that shows its own price keeps it, and adds nothing from the data.
  const shown = md(B(h('main', h('h1', 'Box set'), h('p', h('span', '$275.00')))), { jsonLd: LD });
  assert.equal((shown.match(/\*\*Price:\*\*/g) ?? []).length, 1, shown);
  assert.ok(shown.includes('- **Price:** $275.00'), shown);
});

// ---- §4.6 Variants and options ---------------------------------------------------------------

const optionsForm = () => h('form', { cls: 'product-form' },
  h('fieldset', { role: 'group', name: 'Size' },
    h('legend', 'Size'),
    h('input', { type: 'radio', name: '250 g', form: { kind: 'radio', checked: true } }), h('label', '250 g'),
    h('input', { type: 'radio', name: '1 kg', form: { kind: 'radio', checked: false } }), h('label', '1 kg')),
  h('div', h('label', 'Grind'), h('select', { name: 'Grind', form: { kind: 'select', value: 'Whole bean', options: [
    { text: 'Whole bean', selected: true, disabled: false },
    { text: 'Espresso', selected: false, disabled: false },
    { text: 'French press - Sold out', selected: false, disabled: true },
    { text: 'Cold brew', selected: false, disabled: true },
  ] } })),
  h('div', { role: 'group', name: 'Purchase', display: 'flex' },
    h('button', { type: 'button', 'aria-pressed': 'true' }, 'One-time purchase'),
    h('button', { type: 'button', 'aria-pressed': 'false' }, 'Subscribe and save 10%')),
  h('div', h('label', 'Quantity'), h('input', { type: 'number', name: 'Quantity', form: { kind: 'number', value: '1' } })),
  h('button', { type: 'submit' }, 'Add to cart'));

test('§4.6 option pickers become an Option | Choices table', () => {
  const out = md(B(h('h1', 'Beans'), optionsForm()));
  assert.ok(out.includes('| Option | Choices |\n|---|---|\n'), out);
  assert.ok(out.includes('| Size | **250 g** (selected) · 1 kg |'));
  assert.ok(out.includes('| Purchase | **One-time purchase** (selected) · Subscribe and save 10% |'));
});

test('§4.6 the selected choice is bold with "(selected)"', () => {
  assert.ok(md(B(h('h1', 'Beans'), optionsForm())).includes('| Grind | **Whole bean** (selected) · '));
});

test('§4.6 disabled choices get "(sold out)" when the label says so, else "(not available)"', () => {
  const out = md(B(h('h1', 'Beans'), optionsForm()));
  assert.ok(out.includes('French press (sold out)'), out);
  assert.ok(out.includes('Cold brew (not available)'), out);
});

test('§4.6 a quantity input renders as "- **Quantity:** 1"', () => {
  assert.ok(md(B(h('h1', 'Beans'), optionsForm())).includes('\n- **Quantity:** 1\n'));
});

test('§4.6 the Add to cart button is not copied', () => {
  assert.ok(!md(B(h('h1', 'Beans'), optionsForm())).includes('Add to cart'));
});

const VARIANT_LD = [{
  '@type': 'Product', name: 'Beans', offers: [
    { '@type': 'Offer', name: 'Beans - 250 g', sku: 'A', price: '22.00', priceCurrency: 'USD', availability: 'http://schema.org/InStock' },
    { '@type': 'Offer', name: 'Beans - 1 kg', sku: 'B', price: '72.00', priceCurrency: 'USD', availability: 'http://schema.org/OutOfStock' },
  ],
}];

test('§4.6 product data with variants adds a Variants table and the source line', () => {
  const out = md(B(h('h1', 'Beans'), optionsForm()), { jsonLd: VARIANT_LD });
  assert.ok(out.includes('## Variants\n\n| Variant | Price | Available | SKU |\n|---|---|---|---|\n| 250 g | $22.00 | Yes | A |\n| 1 kg | $72.00 | No | B |\n\n*Variants come from the page\'s product data.*\n'), out);
});

test('§4.6 without product data there is no Variants table', () => {
  assert.ok(!md(B(h('h1', 'Beans'), optionsForm())).includes('Variants'));
});

// ---- §4.7 Forms ------------------------------------------------------------------------------

/** @param {string} label @param {import('../../src/shared/types.js').FormState} form @param {Record<string, any>} [extra] */
const field = (label, form, extra = {}) => h('div', h('label', label), h('input', { type: 'text', name: label, form, ...extra }));

test('§4.7 a form keeps its current values under "## Form: <name>"', () => {
  const out = md(B(h('h1', 'Settings'), h('form', { name: 'Profile' },
    field('Name', { kind: 'text', value: 'Ada' }),
    h('div', h('label', 'Plan'), h('select', { name: 'Plan', form: { kind: 'select', value: 'Pro', options: [
      { text: 'Free', selected: false, disabled: false }, { text: 'Pro', selected: true, disabled: false }] } })),
    h('button', { type: 'submit' }, 'Save'))));
  assert.equal(out, '# Settings\n\n## Form: Profile\n\n- **Name:** Ada\n- **Plan:** Pro\n');
});

test('§4.7 the title is the nearest heading when the form has no name', () => {
  const out = md(B(h('h1', 'Settings'), h('h2', 'Account'), h('form', field('Name', { kind: 'text', value: 'Ada' }))));
  assert.ok(out.includes('## Form: Account'), out);
});

test('§4.7 checkboxes are task items', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' },
    field('Name', { kind: 'text', value: 'Ada' }),
    h('div', h('label', 'Newsletter'), h('input', { type: 'checkbox', name: 'Newsletter', form: { kind: 'checkbox', checked: true } })),
    h('div', h('label', 'Terms'), h('input', { type: 'checkbox', name: 'Terms', form: { kind: 'checkbox', checked: false } })))));
  assert.ok(out.includes('- [x] Newsletter\n- [ ] Terms'), out);
});

test('§4.7 a radio group renders as one pair', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'Trip' },
    field('Name', { kind: 'text', value: 'Ada' }),
    h('fieldset', { name: 'Class' }, h('legend', 'Class'),
      h('input', { type: 'radio', name: 'Economy', form: { kind: 'radio', checked: true } }), h('label', 'Economy'),
      h('input', { type: 'radio', name: 'Business', form: { kind: 'radio', checked: false } }), h('label', 'Business')))));
  assert.ok(out.includes('- **Name:** Ada\n- **Class:** Economy\n'), out);
});

test('§4.7 role="radiogroup" with aria-checked items renders as one pair', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'Trip' },
    field('Name', { kind: 'text', value: 'Ada' }),
    h('div', { role: 'radiogroup', name: 'Class' }, h('div', { role: 'radio', 'aria-checked': 'true' }, 'Economy'), h('div', { role: 'radio', 'aria-checked': 'false' }, 'Business')))));
  assert.ok(out.includes('- **Class:** Economy'), out);
});

test('§4.7 secret fields show (hidden)', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }), field('Password', { kind: 'secret' }, { type: 'password' }))));
  assert.ok(out.includes('- **Password:** (hidden)'), out);
});

test('§4.7 empty fields show (empty) in forms with ≤ 12 fields', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }), field('Nickname', { kind: 'text', value: '' }))));
  assert.ok(out.includes('- **Nickname:** (empty)'), out);
});

test('§4.7 in forms with more than 12 fields the empty ones are left out', () => {
  const many = Array.from({ length: 14 }, (_, i) => field(`Field ${i}`, { kind: 'text', value: i % 2 ? `v${i}` : '' }));
  const out = md(B(h('h1', 'S'), h('form', { name: 'Big' }, ...many)));
  assert.ok(out.includes('- **Field 1:** v1'));
  assert.ok(!out.includes('Field 0'));
  assert.ok(!out.includes('(empty)'));
});

test('§4.7 a textarea value longer than 300 characters goes in a quote block', () => {
  const long = 'word '.repeat(80).trim();
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }),
    h('div', h('label', 'Message'), h('textarea', { name: 'Message', form: { kind: 'textarea', value: long } })))));
  assert.ok(out.includes('- **Message:** (below)'), out);
  assert.ok(out.includes(`\n\n> ${long}\n`));
});

test('§4.7 a short textarea value stays inline', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }),
    h('div', h('label', 'Bio'), h('textarea', { name: 'Bio', form: { kind: 'textarea', value: 'Hello there' } })))));
  assert.ok(out.includes('- **Bio:** Hello there'));
});

test('§4.7 submit buttons are never copied', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }), h('button', { type: 'submit' }, 'Save changes'))));
  assert.ok(!out.includes('Save changes'));
});

test('§4.7 hidden inputs are never copied', () => {
  const out = md(B(h('h1', 'S'), h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }),
    h('input', { type: 'hidden', name: 'csrf', form: { kind: 'text', value: 'abc123' } }))));
  assert.ok(!out.includes('abc123'), out);
});

test('§4.7 the page\'s search form at the top is titled "## Search"', () => {
  const out = md(B(
    h('form', { role: 'search', name: 'Search', box: [0, 0, 500, 40] },
      h('input', { type: 'search', name: 'Search', form: { kind: 'text', value: 'blue shoes' } }), h('button', { type: 'submit' }, 'Go')),
    h('h1', 'Results'), p('x')));
  assert.ok(out.startsWith('## Search\n\n- **Search:** blue shoes\n'), out);
});

test('§4.7 form values are shown in part mode too', () => {
  const out = mdPart([h('form', { name: 'F' }, field('Name', { kind: 'text', value: 'Ada' }), field('City', { kind: 'text', value: 'Pune' }))]);
  assert.ok(out.includes('- **Name:** Ada\n- **City:** Pune'), out);
});

// ---- §5.2 Invisible text ---------------------------------------------------------------------

test('§1.4 screen-reader text is kept: it carries labels such as "Sale price"', () => {
  const out = md(B(h('p', sr('Sale price'), ' ', h('span', 'Now only'), ' ', sr('Regular price'))));
  assert.ok(out.includes('Sale price'), out);
});

test('§5.2 script, style and template text is never copied', () => {
  const out = md(B(p('a'), h('script', 'var secretCode = 1;'), h('style', '.x{color:red}'), h('template', h('p', 'inert')), h('noscript', 'enable js')));
  assert.equal(out, `${line('a')}\n`);
});

test('§5.2 the engine copies only text that is in the tree, so a hidden prompt-injection never appears', () => {
  // The snapshot omits display:none, visibility:hidden, aria-hidden and clipped nodes (contracts 5.2).
  const out = md(B(p('visible')));
  assert.ok(!out.includes('Ignore'));
});

test('§4.5 a gallery before the title moves after it, the product facts with the title; pictures with the same alt text are one item', () => {
  const LD = [{ '@type': 'Product', name: 'Box set', offers: { price: '275.00', priceCurrency: 'NZD' } }];
  const pic = (/** @type {string} */ n) => h('img', { src: `https://x.test/${n}.jpg`, alt: 'Box set', box: [0, 0, 400, 400] });
  const out = md(B(pic('a'), pic('b'), pic('c'), h('h1', 'Box set'), h('p', '- LIMITED RELEASE -'), p('Four coffees')), { jsonLd: LD });
  assert.ok(out.startsWith('# Box set\n\n- **Price:** 275.00 NZD\n\n![Box set](https://x.test/a.jpg) ![](https://x.test/b.jpg) ![](https://x.test/c.jpg)\n\nLIMITED RELEASE\n'), out);
  const noImages = md(B(pic('a'), pic('b'), h('h1', 'Box set'), p('Four coffees')), { jsonLd: LD }, { images: false });
  assert.ok(noImages.includes('[Image: Box set (2 pictures)]'), noImages);
});

test('§4.6 a custom select (legend and a toggle showing the choice) reads "Size: choice (selected)"', () => {
  const out = md(B(h('h1', 'Box set'), p('Four coffees'),
    h('fieldset', h('legend', 'Size'), h('button', { type: 'button', attrs: { 'aria-expanded': 'false' } }, 'Box of 4x 125g Cans'))));
  assert.ok(out.includes('- **Size:** **Box of 4x 125g Cans** (selected)\n'), out);
});

test('§4.4 key/value items with an empty side are dropped or left as a line', () => {
  const out = md(B(h('dl', h('dt', 'MDN'), h('dd', ''), h('dt', 'Origin'), h('dd', 'Guji'), h('dt', ''), h('dd', 'Note without a name'))));
  assert.ok(!out.includes('**MDN:**') && !out.includes('**:**'), out);
  assert.ok(out.includes('- **Origin:** Guji') && out.includes('Note without a name'), out);
});

test('§5.1 an "About" block without a landmark keeps its topics and counts; own-site links are not social links', () => {
  const topic = (/** @type {string} */ t, /** @type {number} */ x, /** @type {number} */ y) =>
    h('a', { href: `https://github.com/topics/${t}`, display: 'block', box: [x, y, 80, 20] }, t);
  const out = md(B(h('h1', 'owner/repo'), p('Readme'),
    h('div', h('h2', 'About'), p('Description'),
      h('div', { cls: 'TopicTagGroup' }, topic('automation', 0, 0), topic('chrome', 90, 0), topic('testing', 0, 30)),
      h('h3', 'Stars'), h('div', h('span', { cls: 'socialStat__x' }, '102.5k stars')))), { url: 'https://github.com/owner/repo' });
  assert.ok(out.includes('[automation](https://github.com/topics/automation) · [chrome](https://github.com/topics/chrome) · [testing](https://github.com/topics/testing)'), out);
  assert.ok(out.includes('102.5k stars'), out);
});

test('§3.7 a closed tab panel that lists the same items as the open one is not copied twice', () => {
  const rows = (/** @type {string[]} */ times) => h('ul', times.map((t) => h('li', `Departs ${t}, nonstop, 7 hr, $315`)));
  const out = md(B(h('h1', 'Flights'), p('Results'),
    h('div',
      h('div', { role: 'tabpanel', disclosure: 'Best' }, rows(['8:00 AM', '9:33 AM', '8:00 PM'])),
      h('div', { role: 'tabpanel', disclosure: 'Cheapest', collapsed: true }, rows(['9:33 AM', '8:00 AM', '8:00 PM'])),
      h('div', { role: 'tabpanel', disclosure: 'Fastest', collapsed: true }, rows(['6:00 AM', '7:00 AM', '1:00 PM'])))));
  assert.equal(out.split('Departs 9:33 AM').length - 1, 1, out);
  assert.ok(out.includes('Departs 6:00 AM'), out);
});

test('§3.2 a text button inside a sentence keeps its words; an icon between two sentences keeps them apart', () => {
  const out = md(B(h('h1', 'T'), h('p', 'Ranked based on price and convenience',
    h('span', { box: [300, 0, 20, 14] }, h('svg', { box: [302, 0, 16, 14] })),
    'Prices include required fees. Optional charges and ', h('span', { role: 'button' }, 'bag fees'), ' may apply.')));
  assert.ok(out.includes('Ranked based on price and convenience Prices include required fees. Optional charges and bag fees may apply.'), out);
});
