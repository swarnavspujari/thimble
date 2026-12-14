// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stitchFrames } from '../../src/lib/frames.js';
import { frame, h } from '../fixtures/trees/dsl.js';

/**
 * @param {string} key
 * @param {string} url
 * @param {string} text
 * @param {string} [title]
 */
const child = (key, url, text, title = '') => frame({ key, top: false, url, title, body: h('body', h('p', text)) });

/**
 * @param {...import('../../src/shared/types.js').PageNode} kids
 */
const top = (...kids) => frame({ key: '0', top: true, url: 'https://shop.test/', title: 'Top', body: h('body', ...kids) });

/** @param {import('../../src/shared/types.js').PageNode} n @returns {string} */
function textOf(n) {
  return (n.text ?? '') + (n.kids ?? []).map(textOf).join('|');
}

test('§3.8 a same-origin iframe is filled with the child frame whose url equals its src', () => {
  const t = top(h('iframe', { src: 'https://shop.test/embed', frame: '1' }));
  const { root, framesUnreadable } = stitchFrames([t, child('1', 'https://shop.test/embed', 'Inside')]);
  const iframe = /** @type {import('../../src/shared/types.js').PageNode} */ (root.kids?.[0]);
  assert.equal(iframe.frame, '1');
  assert.match(textOf(iframe), /Inside/);
  assert.equal(framesUnreadable, 0);
});

test('§3.8 the fragment of the src is ignored when matching', () => {
  const t = top(h('iframe', { src: 'https://shop.test/embed#a', frame: '1' }));
  const { root } = stitchFrames([t, child('1', 'https://shop.test/embed#b', 'Inside')]);
  assert.match(textOf(root), /Inside/);
});

test('§3.8 an iframe with no matching snapshot is unreadable (frame is "")', () => {
  const t = top(h('iframe', { src: 'https://other.test/x', frame: '' }));
  const { root, framesUnreadable } = stitchFrames([t, child('1', 'https://shop.test/embed', 'Inside')]);
  const iframe = /** @type {import('../../src/shared/types.js').PageNode} */ (root.kids?.[0]);
  assert.equal(iframe.frame, '');
  assert.equal(iframe.kids, undefined);
  assert.equal(framesUnreadable, 1);
});

test('§3.8 with no child snapshots every iframe counts as unreadable and the top root is returned as is', () => {
  const t = top(h('iframe', { src: 'https://a.test/', frame: '' }), h('iframe', { src: 'https://b.test/', frame: '' }));
  const r = stitchFrames([t]);
  assert.equal(r.root, t.root);
  assert.equal(r.framesUnreadable, 2);
});

test('§3.8 each child snapshot is used once: two iframes with one url take one child each, in order', () => {
  const t = top(h('iframe', { src: 'https://shop.test/e', frame: '' }), h('iframe', { src: 'https://shop.test/e', frame: '' }));
  const { root, framesUnreadable } = stitchFrames([
    t, child('1', 'https://shop.test/e', 'First'), child('2', 'https://shop.test/e', 'Second'),
  ]);
  const [a, b] = /** @type {import('../../src/shared/types.js').PageNode[]} */ (root.kids);
  assert.match(textOf(a), /First/);
  assert.match(textOf(b), /Second/);
  assert.equal(framesUnreadable, 0);
});

test('§3.8 a second iframe with the same url as an already used child is unreadable', () => {
  const t = top(h('iframe', { src: 'https://shop.test/e', frame: '' }), h('iframe', { src: 'https://shop.test/e', frame: '' }));
  const { framesUnreadable } = stitchFrames([t, child('1', 'https://shop.test/e', 'Only')]);
  assert.equal(framesUnreadable, 1);
});

test('contracts 4.4 unmatched snapshots are appended at the end as a section titled by their title', () => {
  const t = top(h('p', 'Top text'));
  const { root } = stitchFrames([t, child('1', 'https://ads.test/', 'Orphan text', 'Orphan Title')]);
  const last = /** @type {import('../../src/shared/types.js').PageNode} */ (root.kids?.[root.kids.length - 1]);
  assert.equal(last.tag, 'section');
  assert.equal(last.kids?.[0].tag, 'h2');
  assert.equal(textOf(last.kids?.[0] ?? { tag: '', ref: 0 }), 'Orphan Title');
  assert.match(textOf(last), /Orphan text/);
});

test('contracts 4.4 an unmatched snapshot without a title has no heading', () => {
  const { root } = stitchFrames([top(h('p', 'x')), child('1', 'https://ads.test/', 'Orphan text')]);
  const last = /** @type {import('../../src/shared/types.js').PageNode} */ (root.kids?.[root.kids.length - 1]);
  assert.equal(last.tag, 'section');
  assert.equal(last.kids?.[0].tag, 'body');
});

test('contracts 4.4 stitching does not change its input', () => {
  const t = top(h('div', h('iframe', { src: 'https://shop.test/embed', frame: '' })));
  const before = JSON.stringify(t);
  stitchFrames([t, child('1', 'https://shop.test/embed', 'Inside')]);
  assert.equal(JSON.stringify(t), before);
});

test('contracts 4.4 frames inside frames are stitched too', () => {
  const mid = frame({
    key: '1', top: false, url: 'https://shop.test/mid', title: '',
    body: h('body', h('iframe', { src: 'https://shop.test/leaf', frame: '' })),
  });
  const t = top(h('iframe', { src: 'https://shop.test/mid', frame: '' }));
  const { root, framesUnreadable } = stitchFrames([t, mid, child('2', 'https://shop.test/leaf', 'Leaf text')]);
  assert.match(textOf(root), /Leaf text/);
  assert.equal(framesUnreadable, 0);
});

test('contracts 4.4 the top frame is the one flagged top, wherever it sits in the list', () => {
  const t = top(h('p', 'Top text'));
  const { root } = stitchFrames([child('1', 'https://x.test/', 'Other'), t]);
  assert.match(textOf(root), /Top text/);
});

test('contracts 4.4 stitchFrames accepts odd input', () => {
  assert.deepEqual(stitchFrames(/** @type {any} */ (null)).root, { tag: 'body', ref: 0, kids: [] });
  assert.deepEqual(stitchFrames([]).root, { tag: 'body', ref: 0, kids: [] });
  assert.deepEqual(stitchFrames(/** @type {any} */ ([null, 5, {}])).root, { tag: 'body', ref: 0, kids: [] });
  assert.equal(stitchFrames(/** @type {any} */ ([{ top: true, root: { tag: 'body', ref: 0 } }])).framesUnreadable, 0);
});
