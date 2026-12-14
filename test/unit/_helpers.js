// @ts-check
// Shared helpers for the text engine tests (not a test file: `npm test` only runs *.test.js).

import { convertPage } from '../../src/lib/convert.js';
import { h, page } from '../fixtures/trees/dsl.js';

export { h, page };
export { sr } from '../fixtures/trees/dsl.js';

export const CLIPPED = '2026-12-13T21:00:00Z';

/** @typedef {import('../../src/shared/types.js').PageNode} PageNode */
/** @typedef {import('../../src/shared/types.js').RenderOptions} RenderOptions */
/** @typedef {import('../../src/shared/types.js').ConvertResult} ConvertResult */

/** @type {RenderOptions} */
export const BARE = { links: true, images: true, frontMatter: false, hideSecrets: true };

/**
 * Converts a body in page mode.
 * @param {PageNode} body
 * @param {Record<string, any>} [spec]  extra page() fields (title, url, meta, jsonLd, ...)
 * @param {Partial<RenderOptions>} [render]
 * @returns {ConvertResult}
 */
export function run(body, spec = {}, render = {}) {
  const frames = page({ url: 'https://shop.test/p/1', title: '', ...spec, body });
  return convertPage(frames, { mode: 'page', clippedAt: CLIPPED, render: { ...BARE, ...render } });
}

/**
 * Page-mode text without front matter.
 * @param {PageNode} body
 * @param {Record<string, any>} [spec]
 * @param {Partial<RenderOptions>} [render]
 * @returns {string}
 */
export function md(body, spec = {}, render = {}) {
  return run(body, spec, render).render.text;
}

/**
 * Part-mode text without front matter.
 * @param {PageNode[]} parts
 * @param {string[]} [labels]
 * @param {Partial<RenderOptions>} [render]
 * @returns {ConvertResult}
 */
export function runPart(parts, labels = [], render = {}) {
  const [f] = page({ url: 'https://shop.test/p/1', title: '', body: h('body', parts) });
  return convertPage([/** @type {any} */ ({
    meta: f.meta, parts, labels, stats: f.stats, viewport: f.viewport,
  })], { mode: 'part', clippedAt: CLIPPED, render: { ...BARE, ...render } });
}

/**
 * Part-mode text.
 * @param {PageNode[]} parts
 * @param {string[]} [labels]
 * @param {Partial<RenderOptions>} [render]
 * @returns {string}
 */
export function mdPart(parts, labels = [], render = {}) {
  return runPart(parts, labels, render).render.text;
}

/**
 * A paragraph of body text; `seed` keeps paragraphs unique (the engine drops repeated blocks).
 * @param {string} [seed]
 * @returns {PageNode}
 */
export function p(seed = 'This') {
  return h('p', `${seed} is a plain sentence about the page that has enough words to count as body text.`);
}
