// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  codeSpan, escapeLineStart, escapeText, escapeUrl, leafSeparator, linkTarget, plainText,
  renderInline, stripTracking, tidy,
} from '../../src/lib/inline.js';

/** @typedef {import('../../src/shared/types.js').Inline} Inline */

/**
 * @param {Inline[]} inl
 * @param {Partial<import('../../src/lib/inline.js').InlineRenderOpts>} [o]
 * @returns {string}
 */
const render = (inl, o = {}) => renderInline(inl, { links: true, images: true, str: (s) => s, ...o });

test('§3.4 tracking parameters are removed', () => {
  const url = 'https://x.test/a?utm_source=n&utm_medium=e&fbclid=1&gclid=2&dclid=3&msclkid=4&mc_cid=5&mc_eid=6&_hsenc=7&_hsmi=8&igshid=9&yclid=10&ref_src=11&id=42';
  assert.equal(stripTracking(url), 'https://x.test/a?id=42');
});

test('§3.4 stripTracking keeps other parameters, order, fragment and encoding', () => {
  assert.equal(stripTracking('https://x.test/a?b=1&utm_term=z&c=%20x#frag'), 'https://x.test/a?b=1&c=%20x#frag');
});

test('§3.4 stripTracking drops the "?" when nothing is left', () => {
  assert.equal(stripTracking('https://x.test/a?utm_source=n#top'), 'https://x.test/a#top');
  assert.equal(stripTracking('https://x.test/a'), 'https://x.test/a');
});

test('§3.4 stripTracking is case-insensitive about the name', () => {
  assert.equal(stripTracking('https://x.test/?UTM_Source=a&FBCLID=1&k=v'), 'https://x.test/?k=v');
});

test('§3.4 stripTracking tolerates non-strings', () => {
  assert.equal(stripTracking(/** @type {any} */ (null)), '');
});

test('§3.4 same-page links (#…) become text only', () => {
  assert.equal(linkTarget('#top', 'https://x.test/p'), '');
});

test('§3.4 a link to the page itself with a fragment is a same-page link', () => {
  assert.equal(linkTarget('https://x.test/p#reviews', 'https://x.test/p'), '');
  assert.equal(linkTarget('https://x.test/other#reviews', 'https://x.test/p'), 'https://x.test/other#reviews');
});

test('§3.4 javascript:, vbscript: and data: links become text only', () => {
  assert.equal(linkTarget('javascript:void(0)', 'https://x.test/'), '');
  assert.equal(linkTarget('  JavaScript:alert(1)', 'https://x.test/'), '');
  assert.equal(linkTarget('vbscript:x', 'https://x.test/'), '');
  assert.equal(linkTarget('data:text/html,hi', 'https://x.test/'), '');
});

test('§3.4 linkTarget strips tracking and keeps ordinary links', () => {
  assert.equal(linkTarget('https://x.test/a?utm_source=z', 'https://x.test/'), 'https://x.test/a');
  assert.equal(linkTarget('', 'https://x.test/'), '');
  assert.equal(linkTarget(/** @type {any} */ (undefined), 'https://x.test/'), '');
});

test('§3.4 text equal to the URL becomes <url>', () => {
  assert.equal(render([{ t: 'link', s: 'https://x.test/a', href: 'https://x.test/a' }]), '<https://x.test/a>');
});

test('§3.4 a link renders as [text](url)', () => {
  assert.equal(render([{ t: 'link', s: 'Go', href: 'https://x.test/a' }]), '[Go](https://x.test/a)');
});

test('§3.4 toggle Links off renders the text only', () => {
  assert.equal(render([{ t: 'link', s: 'Go', href: 'https://x.test/a' }], { links: false }), 'Go');
});

test('§3.4 link text brackets and URL parentheses are escaped', () => {
  assert.equal(render([{ t: 'link', s: 'a [b] c', href: 'https://x.test/(x)' }]),
    '[a \\[b\\] c](https://x.test/%28x%29)');
});

test('§3.4 escapeUrl encodes spaces, angle brackets and parentheses', () => {
  assert.equal(escapeUrl('https://x.test/a b'), 'https://x.test/a%20b');
  assert.equal(escapeUrl('https://x.test/<a>'), 'https://x.test/%3Ca%3E');
  assert.equal(escapeUrl('https://x.test/f(1)'), 'https://x.test/f%281%29');
});

test('§3.5 an image renders as ![alt](src)', () => {
  assert.equal(render([{ t: 'img', alt: 'A cat', src: 'https://x.test/c.jpg' }]), '![A cat](https://x.test/c.jpg)');
});

test('§3.5 toggle Images off renders [Image: alt], or nothing without alt', () => {
  assert.equal(render([{ t: 'img', alt: 'A cat', src: 'https://x.test/c.jpg' }], { images: false }), '[Image: A cat]');
  assert.equal(render([{ t: 'img', alt: '', src: 'https://x.test/c.jpg' }], { images: false }), '');
});

test('§3.2 strong and em render with ** and *', () => {
  assert.equal(render([{ t: 'text', s: 'a ' }, { t: 'strong', s: 'b' }, { t: 'text', s: ' ' }, { t: 'em', s: 'c' }]), 'a **b** *c*');
});

test('§3.2 a line break renders as a newline, or " / " inside a table', () => {
  assert.equal(render([{ t: 'text', s: 'a' }, { t: 'br' }, { t: 'text', s: 'b' }]), 'a\nb');
  assert.equal(render([{ t: 'text', s: 'a' }, { t: 'br' }, { t: 'text', s: 'b' }], { inTable: true }), 'a / b');
});

test('§3.2 code uses a fence one longer than the longest backtick run', () => {
  assert.equal(codeSpan('x'), '`x`');
  assert.equal(codeSpan('a`b'), '``a`b``');
  assert.equal(codeSpan('a``b'), '```a``b```');
  assert.equal(codeSpan('a```b`c'), '````a```b`c````');
});

test('§3.2 a code span that starts or ends with a backtick is padded', () => {
  assert.equal(codeSpan('`x'), '`` `x ``');
  assert.equal(codeSpan('x`'), '`` x` ``');
});

test('§3.2 code in a table has its pipes escaped', () => {
  assert.equal(render([{ t: 'code', s: 'a|b' }], { inTable: true }), '`a\\|b`');
  assert.equal(render([{ t: 'code', s: 'a|b' }]), '`a|b`');
});

test('§3.2 "\\|" inside tables', () => {
  assert.equal(escapeText('a|b', true), 'a\\|b');
  assert.equal(escapeText('a|b', false), 'a|b');
});

test('§3.2 "\\[" when [ would start a link', () => {
  assert.equal(escapeText('see [x](y)'), 'see \\[x](y)');
  assert.equal(escapeText('see [x][ref]'), 'see \\[x][ref]');
  assert.equal(escapeText('[x]: http://a'), '\\[x]: http://a');
  assert.equal(escapeText('an [aside] only'), 'an [aside] only');
});

test('§3.2 "\\*" and "\\_" only where they would start emphasis', () => {
  assert.equal(escapeText('a *b* c'), 'a \\*b* c');
  assert.equal(escapeText('5 * 3 = 15'), '5 * 3 = 15');
  assert.equal(escapeText('a _b_ c'), 'a \\_b_ c');
  assert.equal(escapeText('snake_case_name'), 'snake_case_name');
  assert.equal(escapeText('lonely * star'), 'lonely * star');
});

test('§3.2 nothing else is escaped, so prices and code stay readable', () => {
  assert.equal(escapeText('$22.00 (was $26.00) & 5 < 6 > 4 #1 ~x~ `y`'), '$22.00 (was $26.00) & 5 < 6 > 4 #1 ~x~ `y`');
});

test('§3.2 a line that would start a heading is escaped', () => {
  assert.equal(escapeLineStart('# not a heading'), '\\# not a heading');
  assert.equal(escapeLineStart('###### six'), '\\###### six');
});

test('§3.2 "#" is left alone when no space follows', () => {
  assert.equal(escapeLineStart('#hashtag'), '#hashtag');
  assert.equal(escapeLineStart('####### seven'), '####### seven');
});

test('§3.2 a line that would start a quote is escaped', () => {
  assert.equal(escapeLineStart('> quoted'), '\\> quoted');
});

test('§3.2 "-", "+", "*" are escaped only when followed by whitespace', () => {
  assert.equal(escapeLineStart('- item'), '\\- item');
  assert.equal(escapeLineStart('+ item'), '\\+ item');
  assert.equal(escapeLineStart('* item'), '\\* item');
  assert.equal(escapeLineStart('-5 degrees'), '-5 degrees');
  assert.equal(escapeLineStart('+44 20 7946 0000'), '+44 20 7946 0000');
  assert.equal(escapeLineStart('*emphasis*'), '*emphasis*');
});

test('§3.2 a line that would start an ordered list is escaped', () => {
  assert.equal(escapeLineStart('1. first'), '1\\. first');
  assert.equal(escapeLineStart('12) twelve'), '12\\) twelve');
  assert.equal(escapeLineStart('1.5 liters'), '1.5 liters');
  assert.equal(escapeLineStart('2026 was a year'), '2026 was a year');
});

test('§3.2 lines of only ---, *** or === are escaped', () => {
  assert.equal(escapeLineStart('---'), '\\---');
  assert.equal(escapeLineStart('***'), '\\***');
  assert.equal(escapeLineStart('___'), '\\___');
  assert.equal(escapeLineStart('===='), '\\====');
  assert.equal(escapeLineStart('- - -'), '\\- - -');
  assert.equal(escapeLineStart('--'), '--');
});

test('§3.2 a line that starts a fence is escaped', () => {
  assert.equal(escapeLineStart('```js'), '\\```js');
  assert.equal(escapeLineStart('~~~'), '\\~~~');
  assert.equal(escapeLineStart('`inline` code'), '`inline` code');
});

test('§3.2 tidy merges adjacent text and squashes spaces', () => {
  assert.deepEqual(tidy([{ t: 'text', s: 'a  ' }, { t: 'text', s: ' b' }]), [{ t: 'text', s: 'a b' }]);
});

test('§3.2 tidy moves edge spaces out of links and emphasis', () => {
  assert.deepEqual(
    tidy([{ t: 'text', s: 'a' }, { t: 'strong', s: ' b ' }, { t: 'text', s: 'c' }]),
    [{ t: 'text', s: 'a ' }, { t: 'strong', s: 'b' }, { t: 'text', s: ' c' }],
  );
});

test('§3.2 tidy trims the run and the spaces around line breaks', () => {
  assert.deepEqual(
    tidy([{ t: 'text', s: ' a ' }, { t: 'br' }, { t: 'text', s: ' b ' }]),
    [{ t: 'text', s: 'a' }, { t: 'br' }, { t: 'text', s: 'b' }],
  );
});

test('§3.2 tidy drops leading, trailing and doubled line breaks', () => {
  assert.deepEqual(
    tidy([{ t: 'br' }, { t: 'text', s: 'a' }, { t: 'br' }, { t: 'br' }, { t: 'text', s: 'b' }, { t: 'br' }]),
    [{ t: 'text', s: 'a' }, { t: 'br' }, { t: 'text', s: 'b' }],
  );
});

test('§3.2 two short leaves without end punctuation are joined with " · "', () => {
  assert.equal(leafSeparator('1 stop', '25 hr 15 min'), ' · ');
  assert.equal(leafSeparator('Dose', '20 g'), ' · ');
});

test('§3.2 leaves with end punctuation or over 40 characters are joined with a space', () => {
  assert.equal(leafSeparator('Hello.', 'World'), ' ');
  assert.equal(leafSeparator('Hello', 'World!'), ' ');
  assert.equal(leafSeparator('x'.repeat(41), 'World'), ' ');
  assert.equal(leafSeparator('Hello', 'y'.repeat(41)), ' ');
});

test('plainText has no markup and turns breaks into newlines', () => {
  assert.equal(plainText([
    { t: 'text', s: 'a ' }, { t: 'strong', s: 'b' }, { t: 'br' }, { t: 'link', s: 'c', href: 'https://x.test/' },
    { t: 'img', alt: 'ignored', src: 'https://x.test/i.png' }, { t: 'code', s: 'd' },
  ]), 'a b\ncd');
});

test('§5.5 renderInline applies the string filter to every page string', () => {
  const out = renderInline(
    [{ t: 'text', s: 'secret' }, { t: 'link', s: 'secret', href: 'https://x.test/secret' }],
    { links: true, images: true, str: (s) => s.replace(/secret/g, 'XX') },
  );
  assert.equal(out, 'XX[XX](https://x.test/XX)');
});
