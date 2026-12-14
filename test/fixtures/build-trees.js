// @ts-check
/**
 * Writes `test/fixtures/trees/<name>.json` from the hand-written sources in
 * `test/fixtures/trees/src/<name>.js`. Run it after editing a source:
 *
 *   node test/fixtures/build-trees.js
 *
 * `test/unit/fixtures.test.js` fails when a JSON file differs from its source.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TREES_DIR = path.join(HERE, 'trees');
const SRC_DIR = path.join(TREES_DIR, 'src');

/**
 * @returns {Promise<Map<string, string>>} tree name → JSON text
 */
export async function buildTrees() {
  /** @type {Map<string, string>} */
  const out = new Map();
  const files = (await fs.readdir(SRC_DIR)).filter((f) => f.endsWith('.js')).sort();
  for (const file of files) {
    const mod = await import(pathToFileURL(path.join(SRC_DIR, file)).href);
    out.set(file.replace(/\.js$/, ''), JSON.stringify(mod.default, null, 1) + '\n');
  }
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const trees = await buildTrees();
  for (const [name, json] of trees) {
    await fs.writeFile(path.join(TREES_DIR, `${name}.json`), json);
    console.log(`wrote trees/${name}.json`);
  }
}
