// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countDoc, countLabels, dateStamp, downloadName, markRanges } from '../../src/result/helpers.js';

test('structure marks sit on the first run of #, -, | or > on a line', () => {
  const text = '---\ntitle: x\n---\n\n## Heading\n- item\n| a | b |\n> quote\nplain - text';
  const marked = markRanges(text).map(([s, e]) => text.slice(s, e));
  assert.deepEqual(marked, ['---', '---', '##', '-', '|', '>']);
});

test('marks never change the text and stop at the limit', () => {
  const text = '# a\n'.repeat(50);
  assert.equal(markRanges(text, 10).length, 10);
  assert.deepEqual(markRanges(''), []);
  assert.deepEqual(markRanges('no marks here'), []);
});

/** @type {import('../../src/shared/types.js').Doc} */
const doc = {
  meta: {},
  notes: [],
  blocks: [
    { k: 'para', inl: [{ t: 'link', s: 'a', href: 'x' }, { t: 'img', alt: 'i', src: 'y' }] },
    { k: 'table', head: ['h'], rows: [[[{ t: 'link', s: 'b', href: 'z' }]]] },
    { k: 'list', ordered: false, start: 1, items: [{ blocks: [{ k: 'quote', blocks: [{ k: 'image', alt: 'q', src: 'w' }] }] }] },
  ],
};

test('counts follow the switches', () => {
  assert.deepEqual(countDoc(doc, { links: true, images: true }), { tables: 1, links: 2, images: 2 });
  assert.deepEqual(countDoc(doc, { links: false, images: false }), { tables: 1, links: 0, images: 0 });
  assert.deepEqual(countDoc(null, { links: true, images: true }), { tables: 0, links: 0, images: 0 });
});

test('count labels leave out kinds with none', () => {
  assert.deepEqual(countLabels({ tables: 4, links: 12, images: 2 }), ['4 tables', '12 links', '2 images']);
  assert.deepEqual(countLabels({ tables: 1, links: 1, images: 1 }), ['1 table', '1 link', '1 image']);
  assert.deepEqual(countLabels({ tables: 0, links: 0, images: 0 }), []);
});

test('the file goes to thimble/ with a clean name and a local date', () => {
  assert.equal(dateStamp(new Date(2026, 11, 3)), '2026-12-03');
  const { name, filename } = downloadName('../../etc/passwd', 'example.com', new Date(2026, 11, 13));
  assert.match(name, /^[a-z0-9][a-z0-9-]{0,59}-2026-12-13\.md$/);
  assert.equal(filename, `thimble/${name}`);
  assert.ok(!filename.includes('..'));
});
