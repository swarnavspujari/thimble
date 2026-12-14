// @ts-check
// Golden tests: every hand-written page tree renders byte-for-byte to its expected file, the
// committed JSON trees match their sources, and the huge tree converts in time (contracts.md 12).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildTrees } from '../fixtures/build-trees.js';
import { runTree } from '../fixtures/run-tree.js';
import { hugeFrames } from '../fixtures/trees/huge.js';
import { convertPage, renderMarkdown } from '../../src/lib/convert.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(FIXTURES, rel), 'utf8');
const names = fs.readdirSync(path.join(FIXTURES, 'trees')).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));

test('every tree JSON matches its source (run node test/fixtures/build-trees.js)', async () => {
  const built = await buildTrees();
  assert.deepEqual([...built.keys()].sort(), names.slice().sort());
  for (const [name, json] of built) assert.equal(read(`trees/${name}.json`), json, `trees/${name}.json is stale`);
});

test('every tree has an expected file and every fixture page has a tree', () => {
  const expected = fs.readdirSync(path.join(FIXTURES, 'expected')).map((f) => f.replace(/\.md$/, ''));
  assert.deepEqual(expected.sort(), names.slice().sort());
  const pages = fs.readdirSync(path.join(FIXTURES, 'pages')).filter((f) => f.endsWith('.html') && !f.startsWith('frame-'))
    .map((f) => f.replace(/\.html$/, ''));
  for (const p of pages) if (p !== 'huge') assert.ok(names.includes(p), `pages/${p}.html has no tree`);
});

for (const name of names) {
  test(`golden: trees/${name}.json renders to expected/${name}.md`, () => {
    assert.equal(runTree(name).render.text, read(`expected/${name}.md`));
  });
}

test('§6.1 and §6.2: the Shopify and Google Flights goldens equal the worked examples', () => {
  const spec = fs.readFileSync(path.join(FIXTURES, '..', '..', 'docs', 'product', 'output-format.md'), 'utf8');
  const blocks = [...spec.matchAll(/```markdown\n([\s\S]*?)\n```\n/g)].map((m) => m[1] + '\n');
  // The spec wraps one paragraph at 100 columns for its own line-length rule; the engine never wraps.
  const unwrap = (/** @type {string} */ s) => s.replace(/smallholder\nfarms/, 'smallholder farms').replace(/long,\nsweet/, 'long, sweet');
  assert.ok(blocks.map(unwrap).includes(read('expected/shopify-product.md')));
  assert.ok(blocks.includes(read('expected/google-flights.md')));
});

test('renderMarkdown re-renders a stored Doc with other toggles', () => {
  const r = runTree('shopify-product');
  const stored = JSON.parse(JSON.stringify(r.doc));
  const same = renderMarkdown(stored, { links: true, images: true, frontMatter: true, hideSecrets: true });
  assert.equal(same.text, r.render.text);
  const bare = renderMarkdown(stored, { links: false, images: false, frontMatter: false, hideSecrets: true });
  assert.ok(bare.text.startsWith('# Ethiopia Guji Hambela Natural\n'));
  assert.ok(bare.text.includes('[Image: Bag of Ethiopia Guji Hambela Natural, front]'));
  assert.ok(!bare.text.includes('](http'));
});

test('§5.7 the huge tree (200,000 nodes) converts in under 2 s', () => {
  const frames = hugeFrames(200_000);
  const t0 = performance.now();
  const r = convertPage(frames, {
    mode: 'page', clippedAt: '2026-12-13T21:00:00Z',
    render: { links: true, images: true, frontMatter: true, hideSecrets: true },
  });
  const ms = performance.now() - t0;
  assert.ok(ms < 2000, `took ${ms.toFixed(0)} ms`);
  assert.ok(r.warnings.includes('W_TRUNCATED'));
  assert.ok(r.render.text.endsWith('*Thimble stopped reading here: the page is very large.*\n'));
});
