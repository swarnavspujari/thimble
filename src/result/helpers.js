// @ts-check
// Pure helpers of the result page: structure marks, counts for the stats line, file names.

import { fileSlug } from '../lib/names.js';
import { DOWNLOAD_FOLDER } from '../shared/constants.js';
import { count } from '../popup/view.js';

/** @typedef {import('../shared/types.js').Doc} Doc */
/** @typedef {import('../shared/types.js').Block} Block */
/** @typedef {import('../shared/types.js').Inline} Inline */

/** More marks than this make no visible difference and cost time on a huge copy. */
const MAX_MARKS = 4000;

/**
 * Where the structure marks go: the first run of `#`, `-`, `|` or `>` at the start of a line.
 * The text is never changed; the page paints these ranges with a highlight.
 * @param {string} text
 * @param {number} [limit]
 * @returns {Array<[number, number]>} [start, end) offsets into `text`
 */
export function markRanges(text, limit = MAX_MARKS) {
  /** @type {Array<[number, number]>} */
  const ranges = [];
  let start = 0;
  while (start <= text.length && ranges.length < limit) {
    const first = text.charAt(start);
    if (first === '#' || first === '-' || first === '|' || first === '>') {
      let end = start + 1;
      while (text.charAt(end) === first) end += 1;
      ranges.push([start, end]);
    }
    const next = text.indexOf('\n', start);
    if (next === -1) break;
    start = next + 1;
  }
  return ranges;
}

/**
 * The page facts at the top of the copy: a block that starts with a `---` line and ends at the
 * next `---` line. The preview folds it; the copied text is not changed.
 * @param {string} text
 * @returns {{ end: number, keys: string[] } | null} `end` is the offset just after the closing
 *   line and the blank lines after it; `keys` are the names of the facts, in order
 */
export function frontMatterOf(text) {
  if (!text.startsWith('---\n')) return null;
  const close = text.indexOf('\n---', 3);
  if (close === -1) return null;
  const lineEnd = text.indexOf('\n', close + 4);
  if (lineEnd === -1 ? text.slice(close + 4).trim() !== '' : text.slice(close + 4, lineEnd).trim() !== '') {
    return null;
  }
  let end = lineEnd === -1 ? text.length : lineEnd + 1;
  while (text.charAt(end) === '\n') end += 1; // the blank line that follows folds with it
  const keys = [];
  for (const line of text.slice(4, close + 1).split('\n')) {
    const match = /^([A-Za-z][\w-]*):/.exec(line);
    if (match) keys.push(match[1]);
  }
  return { end, keys };
}

/**
 * @typedef {Object} DocCounts
 * @property {number} tables
 * @property {number} links
 * @property {number} images
 */

/**
 * What the stats line shows: tables, links and images in the document. Links and images count
 * only while the copy keeps them.
 * @param {Doc | null} doc
 * @param {{ links: boolean, images: boolean }} options
 * @returns {DocCounts}
 */
export function countDoc(doc, options) {
  /** @type {DocCounts} */
  const total = { tables: 0, links: 0, images: 0 };
  if (!doc) return total;

  /** @param {Inline[]} inl */
  const inlines = (inl) => {
    for (const item of inl) {
      if (item.t === 'link' && options.links) total.links += 1;
      else if (item.t === 'img' && options.images) total.images += 1;
    }
  };

  /** @param {Block[]} blocks */
  const walk = (blocks) => {
    for (const block of blocks) {
      switch (block.k) {
        case 'heading':
        case 'para':
          inlines(block.inl);
          break;
        case 'list':
          for (const item of block.items) walk(item.blocks);
          break;
        case 'table':
          total.tables += 1;
          for (const row of block.rows) for (const cell of row) inlines(cell);
          break;
        case 'kv':
          for (const pair of block.pairs) inlines(pair.value);
          break;
        case 'quote':
        case 'warn':
        case 'part':
          walk(block.blocks);
          break;
        case 'image':
          if (options.images) total.images += 1;
          break;
        default:
          break;
      }
    }
  };
  walk(doc.blocks);
  return total;
}

/**
 * @param {DocCounts} counts
 * @returns {string[]} "4 tables", "12 links", "2 images"; kinds with none are left out
 */
export function countLabels(counts) {
  /** @type {string[]} */
  const out = [];
  if (counts.tables > 0) out.push(count(counts.tables, 'table', 'tables'));
  if (counts.links > 0) out.push(count(counts.links, 'link', 'links'));
  if (counts.images > 0) out.push(count(counts.images, 'image', 'images'));
  return out;
}

/**
 * @param {Date} date
 * @returns {string} yyyy-mm-dd in local time
 */
export function dateStamp(date) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * @param {string} title
 * @param {string} host
 * @param {Date} date
 * @returns {{ name: string, filename: string }} the file name, and the path Chrome gets (relative
 *   to the Downloads folder)
 */
export function downloadName(title, host, date) {
  const name = `${fileSlug(title, host)}-${dateStamp(date)}.md`;
  return { name, filename: `${DOWNLOAD_FOLDER}/${name}` };
}
