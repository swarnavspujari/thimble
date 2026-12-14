// @ts-check
/**
 * Prints the clean text of a tree, or a diff against its expected file:
 *   node test/fixtures/run-tree.js shopify-product [--diff]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertPage } from '../../src/lib/convert.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** Clipped time of every golden file. */
export const CLIPPED = {
  'shopify-product': '2026-12-13T21:58:04Z',
  'google-flights': '2026-12-13T22:14:31Z',
};
export const DEFAULT_CLIPPED = '2026-12-13T21:00:00Z';

/**
 * @param {string} name
 * @param {Partial<import('../../src/shared/types.js').RenderOptions>} [render]
 */
export function runTree(name, render = {}) {
  const frames = JSON.parse(fs.readFileSync(path.join(HERE, 'trees', `${name}.json`), 'utf8'));
  return convertPage(frames, {
    mode: 'page',
    clippedAt: /** @type {Record<string, string>} */ (CLIPPED)[name] ?? DEFAULT_CLIPPED,
    render: { links: true, images: true, frontMatter: true, hideSecrets: true, ...render },
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const name = process.argv[2];
  const t0 = performance.now();
  const r = runTree(name);
  const ms = performance.now() - t0;
  if (process.argv.includes('--diff')) {
    const exp = fs.readFileSync(path.join(HERE, 'expected', `${name}.md`), 'utf8').split('\n');
    const got = r.render.text.split('\n');
    let diffs = 0;
    for (let i = 0; i < Math.max(exp.length, got.length); i++) {
      if (exp[i] !== got[i]) {
        console.log(`${i + 1}\n  exp: ${JSON.stringify(exp[i])}\n  got: ${JSON.stringify(got[i])}`);
        if (++diffs > 15) break;
      }
    }
    console.log(diffs ? `${diffs}+ differing lines` : 'IDENTICAL', `(${ms.toFixed(0)} ms)`, r.warnings);
  } else {
    process.stdout.write(r.render.text);
    console.error(r.warnings, `${ms.toFixed(0)} ms`);
  }
}
