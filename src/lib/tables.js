// @ts-check
// Tables and structured data (output-format.md §4.1–§4.4): real tables, ARIA grids, repeated
// cards turned into tables, and key/value lists.

import {
  attr, classTokens, headingLevel, isBlockBox, isBox, isButton, isField, isText, kidsOf, nameOf,
  roleOf, tagOf, walk,
} from './tree.js';
import { inlineOf, plainText, tidy } from './inline.js';
import {
  KIND_NAME, KIND_RANK, PRICE_QUALIFIER, RATING_WORD, RE, classify, normalizeCount,
  normalizeRating, parseLayover,
} from './classify.js';
import { formatCount, squash } from './text.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('../shared/types.js').Inline} Inline */
/** @typedef {import('../shared/types.js').Block} Block */
/** @typedef {import('./tree.js').TreeIndex} TreeIndex */
/** @typedef {import('./inline.js').InlineCtx} InlineCtx */
/** @typedef {import('./classify.js').Kind} Kind */

/**
 * What the table builders need from the document builder.
 * @typedef {Object} TableCtx
 * @property {TreeIndex} idx
 * @property {InlineCtx} inl
 * @property {(n: PageNode) => boolean} skip
 * @property {(list: PageNode[]) => Block[]} flow     blocks of a list of sibling nodes
 * @property {() => number} sectionLevel             level of the last page heading (1 when none)
 * @property {number} maxRows
 * @property {(code: string) => void} warn
 */

const EMPTY_CELL = /** @type {Inline[]} */ ([{ t: 'text', s: '—' }]);
export const ACTION_TEXT =
  /^(select( flight| room| this)?|choose( this)?|book( now| this)?|buy( now)?|(view|see|show|check)( the)?( deal| details| more| all| offer| offers| prices?| rooms?| dates| options| availability)?|add to (cart|bag|basket|wishlist)|quick (view|add|shop)|learn more|read more|more info|details|compare|save|share|reserve( now)?|apply( now)?|sign up|get started|start( free)? trial|contact( sales| us)?|go to (site|deal|store))(\s?[›»→>])?$/i;
/** Button words that act on a row rather than hold its value. */
const CELL_ACTION = /^(edit|delete|remove|copy|close|open|toggle|expand|collapse|more|menu|cancel|undo|retry|download|upload|follow|unfollow|like|reply|report|hide|show|sort( by)? .*)$/i;
const PUNCT_ONLY = /^[\p{P}\p{S}\s]*$/u;
/**
 * A loading or status placeholder a card shows instead of a value while the page fetches it
 * ("Loading", "Loading…", "Unsupported" where a widget could not render): never a value.
 */
const STATUS_TEXT = /^(loading( results)?|please wait|unsupported)(\s?(\.\.\.|…))?$/i;

// ---------------------------------------------------------------------------------------------
// Cell content (§4.1: cells are inline only)

/**
 * Inline content of a table cell: block parts separated by " / ", lists as "a; b; c", nested tables
 * as "key: value; key: value".
 * @param {PageNode} cell
 * @param {TableCtx} ctx
 * @returns {Inline[]}
 */
export function cellInline(cell, ctx) {
  /** @type {Inline[]} */
  const out = [];
  const add = (/** @type {Inline[]} */ part) => {
    if (!part.length) return;
    if (out.length) out.push({ t: 'br' });
    out.push(...part);
  };
  /** @param {PageNode[]} list */
  const visit = (list) => {
    /** @type {PageNode[]} */
    let run = [];
    const flush = () => { if (run.length) add(inlineOf(run, ctx.inl)); run = []; };
    for (const n of list) {
      if (ctx.skip(n)) continue;
      if (isText(n) || (!isBlockBox(n) && ctx.idx.isInlineContent(n) && !isField(n))) { run.push(n); continue; }
      flush();
      const tag = tagOf(n);
      if (isField(n)) {
        const v = fieldText(n, ctx.idx);
        if (v) add([{ t: 'text', s: v }]);
      } else if (tag === 'ul' || tag === 'ol' || roleOf(n) === 'list') {
        const items = kidsOf(n).map((k) => squash(plainText(inlineOf([k], ctx.inl)))).filter(Boolean);
        if (items.length) add([{ t: 'text', s: items.join('; ') }]);
      } else if (tag === 'table') {
        const s = nestedTableText(n, ctx);
        if (s) add([{ t: 'text', s }]);
      } else if (isButton(n)) {
        // A button that holds the cell's value (a compatibility table's "12" that opens notes) is
        // data; an action ("Edit", "Book now") is not copied.
        const v = inlineOf(kidsOf(n), ctx.inl);
        const s = squash(plainText(v));
        if (s && !ACTION_TEXT.test(s) && !CELL_ACTION.test(s)) add(v);
      } else {
        visit(kidsOf(n));
      }
    }
    flush();
  };
  visit(kidsOf(cell));
  return tidy(out);
}

/**
 * @param {PageNode} n a field
 * @param {TreeIndex} idx
 * @returns {string}
 */
function fieldText(n, idx) {
  const f = n.form;
  if (f && typeof f === 'object') {
    if (f.kind === 'secret') return '(hidden)';
    if (f.kind === 'checkbox' || f.kind === 'radio') return f.checked ? '[x]' : '[ ]';
    if (f.kind === 'select' && Array.isArray(f.options)) {
      return f.options.filter((o) => o && o.selected).map((o) => squash(String(o.text ?? ''))).join(', ');
    }
    return squash(String(f.value ?? ''));
  }
  return idx.visibleText(n);
}

/**
 * @param {PageNode} table
 * @param {TableCtx} ctx
 * @returns {string}
 */
function nestedTableText(table, ctx) {
  const rows = tableRows(table);
  return rows.map((r) => {
    const cells = r.cells.map((c) => squash(plainText(cellInline(c, ctx))));
    if (cells.length === 2) return `${cells[0]}: ${cells[1]}`;
    return cells.filter(Boolean).join(', ');
  }).filter(Boolean).join('; ');
}

// ---------------------------------------------------------------------------------------------
// Real tables (§4.1)

/**
 * @typedef {{ node: PageNode, cells: PageNode[], group: 'head'|'body'|'foot' }} Row
 */

/**
 * Rows of a table in source order (nested tables excluded).
 * @param {PageNode} table
 * @returns {Row[]}
 */
function tableRows(table) {
  /** @type {Row[]} */
  const rows = [];
  /** @param {PageNode} n @param {'head'|'body'|'foot'} group */
  const visit = (n, group) => {
    for (const k of kidsOf(n)) {
      const tag = tagOf(k);
      if (tag === 'tr') {
        rows.push({ node: k, cells: kidsOf(k).filter((c) => tagOf(c) === 'td' || tagOf(c) === 'th'), group });
      } else if (tag === 'thead') visit(k, 'head');
      else if (tag === 'tbody') visit(k, 'body');
      else if (tag === 'tfoot') visit(k, 'foot');
      else if (tag !== 'table' && tag !== 'caption' && !isText(k)) visit(k, group);
    }
  };
  visit(table, 'body');
  return rows;
}

/**
 * @param {PageNode} cell
 * @param {string} key
 * @returns {number}
 */
function span(cell, key) {
  const v = Number.parseInt(attr(cell, key) ?? '1', 10);
  if (!Number.isFinite(v) || v < 0) return 1;
  return Math.min(v, 1000);
}

/**
 * @param {PageNode} cell
 * @param {TreeIndex} idx
 * @returns {boolean} the cell holds block content (more than one block, a list, a table, …)
 */
function holdsBlocks(cell, idx) {
  let blocks = 0;
  let structural = false;
  for (const k of kidsOf(cell)) {
    if (isText(k)) continue;
    const t = tagOf(k);
    if (t === 'table' || t === 'ul' || t === 'ol' || t === 'pre' || t === 'form' || headingLevel(k)) structural = true;
    if (isBlockBox(k) && idx.text(k)) blocks++;
  }
  return structural || blocks >= 2;
}

/**
 * A real table as a Block: a GFM table, a key/value list, or null for a layout table.
 * @param {PageNode} table
 * @param {TableCtx} ctx
 * @returns {Block|null}
 */
export function realTable(table, ctx) {
  const role = roleOf(table);
  if (role === 'presentation' || role === 'none') return null;
  const rows = tableRows(table).filter((r) => r.cells.length);
  if (!rows.length) return null;
  const allCells = rows.flatMap((r) => r.cells);
  if (allCells.filter((c) => holdsBlocks(c, ctx.idx)).length > allCells.length / 2) return null;

  // Grid with colspan and rowspan.
  /** @type {(PageNode|null)[][]} */
  const grid = [];
  /** @type {boolean[][]} */
  const isTh = [];
  rows.forEach((row, r) => {
    grid[r] ??= [];
    isTh[r] ??= [];
    let c = 0;
    for (const cell of row.cells) {
      while (grid[r][c] !== undefined) c++;
      const cs = Math.max(1, span(cell, 'colspan'));
      let rs = span(cell, 'rowspan');
      if (rs === 0) rs = rows.length - r;
      rs = Math.max(1, Math.min(rs, rows.length - r));
      for (let dr = 0; dr < rs; dr++) {
        grid[r + dr] ??= [];
        isTh[r + dr] ??= [];
        for (let dc = 0; dc < cs; dc++) {
          grid[r + dr][c + dc] = cell;
          isTh[r + dr][c + dc] = tagOf(cell) === 'th';
        }
      }
      c += cs;
    }
  });
  const width = Math.min(200, grid.reduce((m, row) => Math.max(m, row.length), 0));
  if (width <= 1) return null;

  // Header rows.
  let headCount = 0;
  while (headCount < rows.length && rows[headCount].group === 'head') headCount++;
  if (headCount === 0 && rows.length > 1) {
    const first = rows[0];
    const allTh = first.cells.every((c) => tagOf(c) === 'th');
    const isBold = (/** @type {PageNode} */ c) => ctx.idx.fontOf(c).weight >= 600 || onlyStrong(c);
    const bold = first.cells.every(isBold) && rows[1].cells.some((c) => !isBold(c));
    // A comparison table: a th per column over an empty corner cell.
    const heads = first.cells.filter((c) => tagOf(c) === 'th');
    const corner = heads.length >= 2 && first.cells.every((c) => tagOf(c) === 'th' || !ctx.idx.text(c));
    if (allTh || bold || corner) headCount = 1;
  }

  /** @type {Map<PageNode, Inline[]>} */
  const memo = new Map();
  /** @param {PageNode|null} cell @returns {Inline[]} */
  const content = (cell) => {
    if (!cell) return [];
    let v = memo.get(cell);
    if (!v) { v = cellInline(cell, ctx); memo.set(cell, v); }
    return v;
  };

  const bodyRows = grid.slice(headCount);
  // Key/value: two columns, no header, first column th or bold (§4.4).
  if (width === 2 && headCount === 0 && bodyRows.length >= 1) {
    const firstIsKey = bodyRows.every((row, i) => {
      const cell = row[0];
      if (!cell) return false;
      return isTh[i][0] || ctx.idx.fontOf(cell).weight >= 600 || onlyStrong(cell);
    });
    if (firstIsKey) {
      const pairs = bodyRows.map((row) => ({
        key: squash(plainText(content(row[0]))).replace(/:$/, ''),
        value: content(row[1]),
      })).filter((p) => p.key);
      if (pairs.length) return { k: 'kv', pairs };
    }
  }

  // One row and no header cell: a layout row (logo, menu, login), not data.
  if (headCount === 0 && rows.length === 1 && !allCells.some((c) => tagOf(c) === 'th')) return null;

  // Without a header, a column that is empty in every row (spacers, vote arrows) says nothing.
  /** @type {number[]} */
  let cols = Array.from({ length: width }, (_, c) => c);
  if (!headCount) {
    cols = cols.filter((c) => bodyRows.some((row) => content(row[c] ?? null).length && squash(plainText(content(row[c] ?? null)))));
    if (cols.length <= 1) return null;
    // No header: column names would be made up, so the rows are a list of records. A row whose
    // first cell is empty continues the record above it (a story's title row, then its meta row).
    /** @type {Inline[][][]} */
    const records = [];
    for (const row of bodyRows.slice(0, ctx.maxRows)) {
      const cells = cols.map((c) => content(row[c] ?? null));
      if (!cells.some((v) => squash(plainText(v)))) continue;
      const prev = records[records.length - 1];
      if (prev && !squash(plainText(cells[0]))) prev.push(...cells.slice(1));
      else records.push(cells);
    }
    if (!records.length) return null;
    // A rank column ("1.", "2.") makes it a numbered list.
    const ranks = records.map((r) => /^(\d{1,6})\.?$/.exec(squash(plainText(r[0])))?.[1]);
    const ranked = records.length >= 2 && ranks.every((n, i) => n !== undefined && Number(n) === Number(ranks[0]) + i);
    const rows = records.map((r) => (ranked ? r.slice(1) : r).map((v) => (v.length ? v : EMPTY_CELL)));
    const head = rows.reduce((m, r) => (r.length > m.length ? r : m)).map((_, i) => `Column ${i + 1}`);
    const list = recordList(head, rows);
    if (ranked && list.k === 'list') { list.ordered = true; list.start = Number(ranks[0]); }
    return list;
  }

  /** @type {string[]} */
  const head = [];
  for (const c of cols) {
    if (!headCount) { head.push(`Column ${head.length + 1}`); continue; }
    /** @type {string[]} */
    const parts = [];
    for (let r = 0; r < headCount; r++) {
      const s = squash(plainText(content(grid[r][c] ?? null)));
      if (s && parts[parts.length - 1] !== s) parts.push(s);
    }
    // The empty corner over the row names has no name; any other empty head would be made up.
    const cornerCell = c === cols[0] && grid[0][c] !== null && grid[0][c] !== undefined && tagOf(/** @type {PageNode} */ (grid[0][c])) !== 'th';
    head.push(parts.join(' / ') || (cornerCell ? '' : `Column ${c + 1}`));
  }
  const total = bodyRows.length;
  const kept = bodyRows.slice(0, ctx.maxRows);
  const outRows = kept.map((row) => {
    /** @type {Inline[][]} */
    const cells = [];
    for (const c of cols) {
      const v = content(row[c] ?? null);
      cells.push(v.length ? v : EMPTY_CELL);
    }
    return cells;
  });
  const caption = kidsOf(table).find((k) => tagOf(k) === 'caption');
  /** @type {Block} */
  const block = { k: 'table', head, rows: outRows };
  const capText = caption ? ctx.idx.text(caption) : '';
  if (capText) block.caption = capText;
  if (total > kept.length) {
    block.note = `Table cut at ${formatCount(kept.length)} rows of ${formatCount(total)}.`;
    ctx.warn('W_TRUNCATED');
  }
  return block;
}

/** @param {PageNode} cell @returns {boolean} the cell's only content is a strong/b element */
function onlyStrong(cell) {
  const kids = kidsOf(cell).filter((k) => !(isText(k) && !String(k.text ?? '').trim()));
  return kids.length === 1 && (tagOf(kids[0]) === 'strong' || tagOf(kids[0]) === 'b');
}

// ---------------------------------------------------------------------------------------------
// ARIA grids (§4.2)

const CELL_ROLES = new Set(['cell', 'gridcell', 'columnheader', 'rowheader']);

/**
 * @param {PageNode} grid role grid | treegrid | table
 * @param {TableCtx} ctx
 * @returns {Block|null}
 */
export function ariaGrid(grid, ctx) {
  /** @type {{ node: PageNode, cells: PageNode[], header: boolean }[]} */
  const rows = [];
  walk(grid, (n) => {
    if (n === grid) return true;
    if (isText(n)) return false;
    const role = roleOf(n);
    if (role === 'grid' || role === 'treegrid' || role === 'table') return false;
    if (role === 'row') {
      /** @type {PageNode[]} */
      const cells = [];
      walk(n, (c) => {
        if (c === n) return true;
        if (isText(c)) return false;
        if (roleOf(c) === 'row') return false;
        if (CELL_ROLES.has(roleOf(c))) { cells.push(c); return false; }
        return true;
      });
      if (cells.length) rows.push({ node: n, cells, header: cells.every((c) => roleOf(c) === 'columnheader') });
      return false;
    }
    return true;
  });
  if (!rows.length) return null;
  const tree = roleOf(grid) === 'treegrid';
  /** @type {Inline[][][]} */
  const matrix = rows.map((row) => {
    /** @type {Inline[][]} */
    const out = [];
    let next = 0;
    for (const cell of row.cells) {
      const ci = Number.parseInt(attr(cell, 'aria-colindex') ?? '', 10);
      const col = Number.isFinite(ci) && ci >= 1 && ci <= 500 ? ci - 1 : next;
      out[col] = cellInline(cell, ctx);
      next = col + 1;
    }
    return out;
  });
  const width = Math.min(200, matrix.reduce((m, r) => Math.max(m, r.length), 0));
  if (width === 0) return null;
  const headIdx = rows.findIndex((r) => r.header);
  const headRow = headIdx >= 0 ? matrix[headIdx] : null;
  /** @type {string[]} */
  const head = [];
  for (let c = 0; c < width; c++) {
    const s = headRow?.[c] ? squash(plainText(headRow[c])) : '';
    head.push(s || `Column ${c + 1}`);
  }
  /** @type {Inline[][][]} */
  const body = [];
  rows.forEach((row, i) => {
    if (row.header) return;
    /** @type {Inline[][]} */
    const cells = [];
    for (let c = 0; c < width; c++) {
      const v = matrix[i][c];
      cells.push(v && v.length ? v : EMPTY_CELL);
    }
    if (tree) {
      const level = Number.parseInt(attr(row.node, 'aria-level') ?? '1', 10);
      if (Number.isFinite(level) && level > 1 && cells[0] !== EMPTY_CELL) {
        cells[0] = [{ t: 'text', s: '› '.repeat(Math.min(level - 1, 10)) }, ...cells[0]];
      }
    }
    body.push(cells);
  });
  const headerRows = rows.filter((r) => r.header).length;
  /** @type {Block} */
  const block = { k: 'table', head, rows: body.slice(0, ctx.maxRows) };
  const label = nameOf(grid);
  if (label) block.caption = label;
  const rowCount = Number.parseInt(attr(grid, 'aria-rowcount') ?? '', 10);
  const expected = Number.isFinite(rowCount) && rowCount > 0 ? rowCount - headerRows : 0;
  if (body.length > ctx.maxRows) {
    block.note = `Table cut at ${formatCount(ctx.maxRows)} rows of ${formatCount(body.length)}.`;
    ctx.warn('W_TRUNCATED');
  } else if (expected > body.length) {
    block.note = `Showing ${formatCount(body.length)} of ${formatCount(expected)} rows. The page only shows rows near where you scroll.`;
    ctx.warn('W_ROWS_OFFSCREEN');
  }
  return block;
}

// ---------------------------------------------------------------------------------------------
// Leaves of a card (§4.3)

/**
 * @typedef {Object} Leaf
 * @property {PageNode} node
 * @property {Inline[]} inl
 * @property {string} text
 * @property {Kind} kind
 * @property {string} label
 * @property {boolean} heading
 * @property {boolean} struck
 * @property {boolean} list
 * @property {{ alt: string, src: string }|null} image
 * @property {number} order
 * @property {number[]} [box]  where the leaf sits, when it is an inline run of a larger node
 */

/**
 * The box of an inline run inside a larger node: the union of its elements' boxes, when the run
 * has no loose text of its own (a box for loose text is unknown). The owner's own box otherwise.
 * @param {PageNode} owner
 * @param {PageNode[]} run
 * @returns {{ box?: number[] }}
 */
function runBox(owner, run) {
  if (run.length === 1 && run[0] === owner) return {};
  if (run.some((k) => isText(k) && String(k.text ?? '').trim())) return {};
  const boxes = run.filter((k) => !isText(k) && isBox(k.box)).map((k) => /** @type {number[]} */ (k.box));
  return boxes.length ? { box: unionBox(boxes) } : {};
}

/**
 * The text leaves, images and labelled values of a card, in source order.
 * @param {PageNode} card
 * @param {TableCtx} ctx
 * @param {boolean} [split]  split time ranges into two leaves
 * @returns {Leaf[]|null} null when the card holds structures a table cell cannot carry
 */
export function extractLeaves(card, ctx, split = true) {
  /** @type {Leaf[]} */
  const leaves = [];
  let bail = false;
  const idx = ctx.idx;
  /** @param {PageNode} node @param {Inline[]} inl @param {Partial<Leaf>} extra */
  const push = (node, inl, extra = {}) => {
    const text = squash(plainText(inl));
    if (!text && !extra.image) return;
    if (text && (PUNCT_ONLY.test(text) || ACTION_TEXT.test(text) || STATUS_TEXT.test(text))) return;
    leaves.push({
      node, inl, text, kind: 'text', label: '', heading: false, struck: false, list: false,
      image: null, order: leaves.length, ...extra,
    });
  };
  /** @param {PageNode} n */
  const visit = (n) => {
    if (bail || ctx.skip(n) || isText(n)) return;
    const tag = tagOf(n);
    const role = roleOf(n);
    if (tag === 'pre' || tag === 'table' || tag === 'form' || tag === 'blockquote' || tag === 'dl'
      || tag === 'iframe' || tag === 'video' || role === 'grid' || role === 'table'
      || tag === 'h1' || tag === 'h2') { bail = true; return; }
    if (isButton(n) || tag === 'svg' || tag === 'canvas' || tag === 'label') return;
    if (isField(n)) {
      const v = fieldText(n, idx);
      if (v && v !== '[ ]') push(n, [{ t: 'text', s: v }], { label: nameOf(n) });
      return;
    }
    if (tag === 'img' || tag === 'picture') {
      const img = tag === 'img' ? n : kidsOf(n).find((k) => tagOf(k) === 'img');
      const info = img ? ctx.inl.image(img) : null;
      if (info) push(n, [], { image: info });
      return;
    }
    if (role === 'img' && !idx.visibleText(n)) {
      const name = nameOf(n);
      if (name) push(n, [{ t: 'text', s: name }]);
      return;
    }
    if (tag === 'ul' || tag === 'ol' || role === 'list') {
      const items = kidsOf(n).filter((k) => !ctx.skip(k))
        .map((k) => squash(plainText(inlineOf([k], ctx.inl)))).filter(Boolean);
      if (items.length) push(n, [{ t: 'text', s: items.join('; ') }], { list: true });
      return;
    }
    if (headingLevel(n)) {
      push(n, inlineOf(kidsOf(n), ctx.inl), { heading: true });
      return;
    }
    if (idx.isInlineContent(n) && !containsField(n)) {
      // A link laid out as a block (a flex item, a card title) keeps its address.
      leafFromInline(n, isBlockBox(n) && !(tagOf(n) === 'a' && attr(n, 'href') !== undefined) ? kidsOf(n) : [n]);
      return;
    }
    visitKids(n);
  };
  /** @param {PageNode} n */
  const visitKids = (n) => {
    /** @type {PageNode[]} */
    let run = [];
    const flush = () => {
      if (run.some((k) => !isText(k) || String(k.text ?? '').trim())) leafFromInline(n, run);
      run = [];
    };
    for (const k of kidsOf(n)) {
      if (ctx.skip(k) || isActionLink(k, idx)) continue;
      if (isText(k) || (!isBlockBox(k) && idx.isInlineContent(k) && !isField(k) && !containsField(k)
        && tagOf(k) !== 'img' && roleOf(k) !== 'img')) run.push(k);
      else { flush(); visit(k); }
    }
    flush();
  };
  /** @param {PageNode} owner @param {PageNode[]} all */
  const leafFromInline = (owner, all) => {
    const list = all.filter((k) => !isActionLink(k, idx));
    if (!list.length) return;
    // A leading screen-reader-only text is the label of the value after it ("Sale price $22").
    /** @type {string[]} */
    const srLabel = [];
    /** @type {Set<PageNode>} */
    const srNodes = new Set();
    let seenVisible = false;
    let struck = false;
    for (const k of list) {
      walk(k, (c) => {
        if (ctx.skip(c)) return false;
        if (!isText(c)) {
          if (c.struck === true || tagOf(c) === 's' || tagOf(c) === 'del' || tagOf(c) === 'strike') struck = true;
          return true;
        }
        const s = squash(String(c.text ?? ''));
        if (!s) return false;
        // Screen-reader text that is itself a value (a price or a rating whose visible copy is
        // aria-hidden) is content, not the label of what follows.
        if ((idx.isSr(c) || isSrParent(c, idx)) && classify(s) === 'text') {
          if (!seenVisible) { srLabel.push(s); srNodes.add(c); }
        } else seenVisible = true;
        return false;
      });
    }
    /** @type {InlineCtx} */
    const inl = srNodes.size && seenVisible
      ? { ...ctx.inl, skip: (x) => srNodes.has(x) || ctx.inl.skip(x) }
      : ctx.inl;
    const content = inlineOf(list, inl);
    let label = srNodes.size && seenVisible ? squash(srLabel.join(' ')) : '';
    const text = squash(plainText(content));
    let out = content;
    if (!label) {
      const m = /^([\p{L}][^:]{0,39}):\s+(\S.*)$/u.exec(text);
      if (m && m[1].split(/\s+/).length <= 5 && (classify(m[2]) !== 'text' || m[2].length <= 40)) {
        label = m[1].trim();
        out = dropPrefix(content, text.length - m[2].length);
      }
    }
    if (!label) {
      const name = nameOf(owner);
      const m = name ? /^([\p{L}][^:]{0,39}):\s*(.+?)\.?$/u.exec(name) : null;
      if (m && text && m[2].includes(text)) label = m[1].trim();
    }
    if (list.length === 1 && tagOf(list[0]) === 'a' && ACTION_TEXT.test(text)) return;
    push(owner, out, { label, struck: struck && !!text, ...runBox(owner, list) });
  };
  if (idx.isInlineContent(card) && !containsField(card)) leafFromInline(card, kidsOf(card));
  else visitKids(card);
  if (bail) return null;
  // Classify, split time ranges.
  /** @type {Leaf[]} */
  const out = [];
  for (const leaf of leaves) {
    if (leaf.image) { out.push(leaf); continue; }
    leaf.kind = leaf.heading || leaf.list ? 'text' : classify(leaf.text);
    if (leaf.kind === 'time-range' && split) {
      const m = RE.timeRange.exec(leaf.text);
      if (m) {
        out.push({ ...leaf, kind: 'time', text: m[1], inl: [{ t: 'text', s: m[1] }] });
        out.push({ ...leaf, kind: 'time', text: m[2], inl: [{ t: 'text', s: m[2] }] });
        continue;
      }
    }
    out.push(leaf);
  }
  out.forEach((l, i) => { l.order = i; });
  return out;
}

/** @param {PageNode} n @param {TreeIndex} idx @returns {boolean} a link that is an action ("Book now") */
function isActionLink(n, idx) {
  return tagOf(n) === 'a' && ACTION_TEXT.test(idx.text(n));
}

/** @param {PageNode} n @param {TreeIndex} idx @returns {boolean} */
function isSrParent(n, idx) {
  const p = idx.parentOf(n);
  return !!p && idx.isSr(p);
}

/** @param {PageNode} n @returns {boolean} */
function containsField(n) {
  let found = false;
  walk(n, (c) => {
    if (found || isText(c)) return false;
    if (c !== n && isField(c)) found = true;
    return !found;
  });
  return found;
}

/**
 * Removes the first `chars` characters of plain text from inline content.
 * @param {Inline[]} inl
 * @param {number} chars
 * @returns {Inline[]}
 */
export function dropPrefix(inl, chars) {
  /** @type {Inline[]} */
  const out = [];
  let left = chars;
  for (const it of inl) {
    if (left <= 0) { out.push(it); continue; }
    if (it.t === 'br' || it.t === 'img') { out.push(it); continue; }
    const s = it.s;
    if (s.length <= left) { left -= s.length; continue; }
    const rest = s.slice(left);
    left = 0;
    out.push(it.t === 'link' ? { t: 'link', s: rest, href: it.href } : { t: it.t, s: rest });
  }
  return tidy(out);
}

// ---------------------------------------------------------------------------------------------
// Repeated cards (§4.3)

/** @param {PageNode} n @returns {string} class names without digits and hash-like tokens */
function normClasses(n) {
  return classTokens(n)
    .filter((t) => !/^(?=.*\d)[A-Za-z0-9]{5,}$/.test(t) && !/[-_][a-f0-9]{5,}$/i.test(t) && !/^(sc|css|jsx|emotion)-/.test(t))
    .map((t) => t.replace(/\d+/g, ''))
    .filter((t) => !/^(is|has)-|active|selected|current|first|last|odd|even|highlight|featured|sale|sold/.test(t))
    .sort()
    .join('.');
}

/**
 * Tag/role/class paths down to depth 4 (the shape of a card).
 * @param {PageNode} card
 * @returns {Set<string>}
 */
function shapePaths(card) {
  /** @type {Set<string>} */
  const out = new Set();
  /** @param {PageNode} n @param {string} prefix @param {number} depth */
  const visit = (n, prefix, depth) => {
    if (depth > 4 || out.size > 200) return;
    for (const k of kidsOf(n)) {
      if (isText(k)) continue;
      const p = `${prefix}/${tagOf(k)}${roleOf(k) ? '@' + roleOf(k) : ''}.${normClasses(k)}`;
      out.add(p);
      visit(k, p, depth + 1);
    }
  };
  visit(card, '', 1);
  return out;
}

/** @param {Set<string>} a @param {Set<string>} b @returns {number} */
function jaccard(a, b) {
  if (!a.size && !b.size) return 1;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * @typedef {Object} CardGroup
 * @property {PageNode[]} cards
 * @property {PageNode[]} others   children that are not cards
 * @property {Leaf[][]} leaves
 */

/**
 * Finds a run of repeated cards among a container's children.
 * @param {PageNode} container
 * @param {TableCtx} ctx
 * @returns {CardGroup|null}
 */
export function findCards(container, ctx) {
  const kids = kidsOf(container).filter((k) => !isText(k) && !ctx.skip(k)
    && (ctx.idx.text(k) || hasImage(k)));
  if (kids.length < 3) return null;
  /** @type {Map<string, PageNode[]>} */
  const groups = new Map();
  for (const k of kids) {
    const t = tagOf(k);
    if (t === 'p' || headingLevel(k) || t === 'br' || t === 'pre' || t === 'table' || t === 'hr') continue;
    const key = t + '|' + roleOf(k);
    const list = groups.get(key) ?? [];
    list.push(k);
    groups.set(key, list);
  }
  const group = [...groups.values()].sort((a, b) => b.length - a.length)[0];
  if (!group || group.length < 3 || group.length / kids.length < 0.7) return null;
  // Cheap check first: a card that holds a table, code or a section heading is not a record.
  const probe = extractLeaves(group[0], ctx);
  if (!probe || probe.filter((l) => !l.image).length < 2) return null;
  const paths = group.map(shapePaths);
  // The medoid among the first cards (enough to find the common shape; keeps this linear).
  const sample = Math.min(paths.length, 12);
  let medoid = 0;
  let best = -1;
  for (let i = 0; i < sample; i++) {
    let sum = 0;
    for (let j = 0; j < sample; j++) sum += jaccard(paths[i], paths[j]);
    if (sum > best) { best = sum; medoid = i; }
  }
  const cards = group.filter((_, i) => jaccard(paths[i], paths[medoid]) >= 0.5);
  if (cards.length < 3 || cards.length / kids.length < 0.7) return null;
  /** @type {Leaf[][]} */
  const leaves = [];
  for (const card of cards) {
    const l = extractLeaves(card, ctx);
    if (!l) return null;
    const textLeaves = l.filter((x) => !x.image);
    const chars = textLeaves.reduce((s, x) => s + x.text.length, 0);
    const prose = textLeaves.some(isProse);
    // Up to 24 leaves are read: over 12 columns the cards fall back to repeated blocks.
    if (textLeaves.length < 2 || textLeaves.length > 24 || chars > (prose ? 2000 : 600)) return null;
    leaves.push(l);
  }
  return { cards, others: kids.filter((k) => !cards.includes(k)), leaves };
}

/** @param {PageNode} n @returns {boolean} */
function hasImage(n) {
  let f = false;
  walk(n, (c) => { if (f || isText(c)) return false; if (tagOf(c) === 'img') f = true; return !f; });
  return f;
}

/**
 * Long text that reads as a sentence (reviews, descriptions): such cards become blocks, not rows.
 * @param {Leaf} l
 * @returns {boolean}
 */
function isProse(l) {
  if (l.heading || l.list || l.kind !== 'text') return l.text.length > 200;
  if (l.text.length > 200) return true;
  const words = l.text.split(/\s+/).length;
  return words >= 10 && /[.!?…]["'”’)]?$/.test(l.text);
}

/**
 * @typedef {Object} Cell
 * @property {string} key
 * @property {number} rank
 * @property {Inline[]} inl
 * @property {number} pos   reading position in the card
 */

/**
 * Named cells of one card (§4.3 "Columns").
 * @param {Leaf[]} leaves
 * @param {TableCtx} ctx
 * @param {PageNode} card
 * @returns {Cell[]}
 */
function cardCells(leaves, ctx, card) {
  const reading = readingOrder(leaves, card, ctx.idx);
  const posOf = (/** @type {Leaf} */ l) => reading.indexOf(l);
  // Merges in source order: price qualifiers, struck prices, rating words and counts.
  /** @type {Leaf[]} */
  const ls = [];
  for (const l of leaves) {
    const prev = ls[ls.length - 1];
    if (prev && prev.kind === 'price' && !l.label && l.kind === 'text' && PRICE_QUALIFIER.test(l.text)) {
      prev.inl = [...prev.inl, { t: 'text', s: ' ' + l.text }];
      prev.text += ' ' + l.text;
      continue;
    }
    if (prev && prev.kind === 'price' && l.kind === 'price' && (l.struck || prev.struck) && !l.label) {
      const [now, was] = l.struck ? [prev, l] : [l, prev];
      const wasText = was.text;
      now.inl = [...now.inl, { t: 'text', s: ` (was ${wasText})` }];
      now.text = `${now.text} (was ${wasText})`;
      ls[ls.length - 1] = now;
      continue;
    }
    if (prev && prev.kind === 'rating' && l.kind === 'text' && RATING_WORD.test(l.text)) {
      prev.text += ' ' + l.text;
      prev.inl = [{ t: 'text', s: prev.text }];
      continue;
    }
    if (prev && prev.kind === 'rating' && l.kind === 'text' && /^\(\d[\d,.]*\)$/.test(l.text)) {
      l.kind = 'count';
      l.inl = [{ t: 'text', s: normalizeCount(l.text) ?? l.text }];
      ls.push(l);
      continue;
    }
    if (l.kind === 'rating') {
      l.text = normalizeRating(l.text);
      l.inl = [{ t: 'text', s: l.text }];
      ls.push(l);
      continue;
    }
    ls.push(l);
  }
  const times = ls.filter((l) => l.kind === 'time' && !l.label);
  const flight = times.length === 2 && ls.some((l) => l.kind === 'duration');
  const hasStops = ls.some((l) => l.kind === 'stops');
  const travel = flight || hasStops;
  /** @type {Cell[]} */
  const cells = [];
  /** @param {string} key @param {number} rank @param {Inline[]} inl @param {Leaf} l */
  const add = (key, rank, inl, l) => cells.push({ key, rank, inl, pos: posOf(l) });
  /** @type {Leaf[]} */
  const airlines = [];
  /** @type {Leaf[]} */
  const layovers = [];
  for (const l of ls) {
    if (l.image) {
      add('Image', 99, [{ t: 'img', alt: l.image.alt, src: l.image.src }], l);
      continue;
    }
    if (l.label) { add(l.label, KIND_RANK[l.kind] ?? 6, l.inl, l); continue; }
    const itemprop = attr(l.node, 'itemprop');
    switch (l.kind) {
      case 'time':
        add(flight ? (times[0] === l ? 'Departs' : 'Arrives') : 'Time', KIND_RANK.time, l.inl, l);
        break;
      case 'airport-pair': {
        const m = RE.airportPair.exec(l.text);
        if (m) {
          add('From', KIND_RANK['airport-pair'], [{ t: 'text', s: m[1] }], l);
          add('To', KIND_RANK['airport-pair'] + 0.01, [{ t: 'text', s: m[2] }], l);
        }
        break;
      }
      case 'airport':
        if (travel) add('Airport', KIND_RANK.airport, l.inl, l);
        else add(DETAILS + leafPath(l.node, card, ctx.idx), KIND_RANK.text, l.inl, l);
        break;
      case 'layover':
        layovers.push(l);
        break;
      case 'byline': {
        const m = RE.byline.exec(l.text);
        add('By', KIND_RANK.byline, [{ t: 'text', s: m ? m[1] : l.text }], l);
        break;
      }
      case 'text':
        if (l.heading) add('Title', KIND_RANK.text - 0.5, l.inl, l);
        else if (travel && hasStops) airlines.push(l);
        else if (itemprop && /^[a-z][a-zA-Z]{1,30}$/.test(itemprop)) add(propName(itemprop), KIND_RANK.text, l.inl, l);
        else add(DETAILS + leafPath(l.node, card, ctx.idx), KIND_RANK.text, l.inl, l);
        break;
      default:
        add(KIND_NAME[l.kind], KIND_RANK[l.kind] ?? 6, l.inl, l);
    }
  }
  if (airlines.length) {
    add('Airlines', KIND_RANK.text, [{ t: 'text', s: airlines.map((a) => a.text).join(', ') }], airlines[0]);
  }
  if (layovers.length) {
    const stop = cells.find((c) => c.key === 'Stops');
    const parts = layovers.map((l) => parseLayover(l.text)).filter((x) => x !== null);
    if (stop && parts.length) {
      const detail = parts.map((p) => `${p.airports}, ${p.duration}`).join('; ');
      stop.inl = [{ t: 'text', s: `${plainText(stop.inl)} (${detail})` }];
    } else {
      for (const l of layovers) add('Stops', KIND_RANK.stops, l.inl, l);
    }
  }
  // Repeated keys get numbers: Details, Details 2.
  /** @type {Map<string, number>} */
  const seen = new Map();
  for (const c of cells) {
    const n = (seen.get(c.key) ?? 0) + 1;
    seen.set(c.key, n);
    if (n > 1) c.key = `${c.key} ${n}`;
  }
  return cells;
}

/** Prefix of unnamed text columns; the path after it aligns them across cards. */
const DETAILS = 'Details\u0000';

/**
 * Tag and class path from the card down to a leaf: unnamed text leaves with the same path in
 * different cards share a column, so an optional leaf does not shift the others.
 * @param {PageNode} node
 * @param {PageNode} card
 * @param {TreeIndex} idx
 * @returns {string}
 */
function leafPath(node, card, idx) {
  /** @type {string[]} */
  const parts = [];
  for (let n = /** @type {PageNode|null} */ (node); n && n !== card && parts.length < 8; n = idx.parentOf(n)) {
    parts.push(`${tagOf(n)}.${normClasses(n)}`);
  }
  return parts.reverse().join('/');
}

/**
 * Names the aligned text columns "Details", "Details 2", … in reading order.
 * @param {Cell[][]} perCard
 */
function nameDetails(perCard) {
  /** @type {Map<string, { pos: number, n: number }>} */
  const stats = new Map();
  for (const cells of perCard) {
    for (const c of cells) {
      if (!c.key.startsWith(DETAILS)) continue;
      const st = stats.get(c.key) ?? { pos: 0, n: 0 };
      st.pos += c.pos;
      st.n++;
      stats.set(c.key, st);
    }
  }
  const order = [...stats.entries()].sort((a, b) => a[1].pos / a[1].n - b[1].pos / b[1].n).map(([k]) => k);
  /** @type {Map<string, string>} */
  const names = new Map(order.map((k, i) => [k, i === 0 ? 'Details' : `Details ${i + 1}`]));
  for (const cells of perCard) for (const c of cells) c.key = names.get(c.key) ?? c.key;
}

/** @param {string} prop itemprop like "priceRange" @returns {string} "Price range" */
function propName(prop) {
  const s = prop.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Leaves in reading order when every leaf has a box; else source order. The order follows the
 * card's structure: at each element its children (or the leaves it owns itself) are ordered by
 * their boxes (xyCut), then each child is ordered the same way inside. So a price that sits in a
 * side column of the card comes after the main column, and three spans on one line read left to
 * right, wherever CSS (flex order, grid areas, absolute positions) put them.
 * @param {Leaf[]} leaves
 * @param {PageNode} card
 * @param {TreeIndex} idx
 * @returns {Leaf[]}
 */
function readingOrder(leaves, card, idx) {
  if (!leaves.every((l) => isBox(leafBox(l)))) return leaves.slice();
  return orderUnder(card, leaves, idx, 0);
}

/** @param {Leaf} l @returns {number[]} */
const leafBox = (l) => /** @type {number[]} */ (l.box ?? l.node.box);

/**
 * @typedef {{ box: number[], leaves: Leaf[], child: PageNode|null }} ReadItem
 */

/**
 * @param {PageNode} node
 * @param {Leaf[]} leaves  leaves inside node
 * @param {TreeIndex} idx
 * @param {number} depth
 * @returns {Leaf[]}
 */
function orderUnder(node, leaves, idx, depth) {
  /** @type {Map<PageNode, ReadItem>} */
  const byChild = new Map();
  /** @type {ReadItem[]} */
  const items = [];
  for (const l of leaves) {
    let child = l.node;
    for (let p = idx.parentOf(child); p && p !== node; p = idx.parentOf(child)) child = p;
    if (child === node || depth > 30 || idx.parentOf(child) !== node) {
      items.push({ box: leafBox(l), leaves: [l], child: null });
      continue;
    }
    let item = byChild.get(child);
    if (!item) {
      item = { box: [], leaves: [], child };
      byChild.set(child, item);
      items.push(item);
    }
    item.leaves.push(l);
  }
  for (const item of byChild.values()) {
    item.box = isBox(item.child?.box) ? /** @type {number[]} */ (item.child?.box) : unionBox(item.leaves.map(leafBox));
  }
  return xyCut(items, (it) => it.box, 0).flatMap((it) => (it.child && it.leaves.length > 1
    ? orderUnder(it.child, it.leaves, idx, depth + 1)
    : it.leaves));
}

/** @param {number[][]} boxes @returns {number[]} */
function unionBox(boxes) {
  const left = Math.min(...boxes.map((b) => b[0]));
  const top = Math.min(...boxes.map((b) => b[1]));
  const right = Math.max(...boxes.map((b) => b[0] + b[2]));
  const bottom = Math.max(...boxes.map((b) => b[1] + b[3]));
  return [left, top, right - left, bottom - top];
}

/**
 * The widest gap along one axis: the items sorted by start, split where the next one starts at or
 * after the end of every earlier one.
 * @template T
 * @param {T[]} items
 * @param {(t: T) => number[]} boxOf
 * @param {0|1} axis 0: columns (x), 1: bands (y)
 * @returns {{ gap: number, before: T[], after: T[] }|null}
 */
function widestGap(items, boxOf, axis) {
  const sorted = items.slice().sort((a, b) => boxOf(a)[axis] - boxOf(b)[axis]);
  let end = -Infinity;
  /** @type {{ gap: number, at: number }|null} */
  let best = null;
  for (let i = 0; i < sorted.length; i++) {
    const b = boxOf(sorted[i]);
    if (i > 0 && b[axis] - end >= 0 && (!best || b[axis] - end > best.gap)) best = { gap: b[axis] - end, at: i };
    end = Math.max(end, b[axis] + b[axis + 2]);
  }
  return best ? { gap: best.gap, before: sorted.slice(0, best.at), after: sorted.slice(best.at) } : null;
}

/**
 * Reading order of boxes (XY-cut): cut at the widest gap between two bands (top before bottom), or
 * between two columns (left before right) when that gap is wider and both sides hold more than one
 * line. One line reads left to right.
 * @template T
 * @param {T[]} items
 * @param {(t: T) => number[]} boxOf
 * @param {number} depth
 * @returns {T[]}
 */
function xyCut(items, boxOf, depth) {
  if (items.length < 2 || depth > 12) return items.slice();
  const band = widestGap(items, boxOf, 1);
  const column = widestGap(items, boxOf, 0);
  const multiLine = (/** @type {T[]} */ side) => widestGap(side, boxOf, 1) !== null;
  const columns = column && (!band || (column.gap > band.gap && multiLine(column.before) && multiLine(column.after)));
  const cut = columns ? column : band ?? column;
  if (!cut) return items.slice().sort((a, b) => boxOf(a)[0] - boxOf(b)[0]);
  return [...xyCut(cut.before, boxOf, depth + 1), ...xyCut(cut.after, boxOf, depth + 1)];
}

/**
 * Turns repeated cards into a table, or into repeated blocks when they hold prose (§4.3).
 * @param {CardGroup} group
 * @param {TableCtx} ctx
 * @param {PageNode|null} headerRow   a row of column names just before the cards
 * @returns {Block[]}
 */
export function cardsToBlocks(group, ctx, headerRow) {
  const perCard = group.leaves.map((l, i) => cardCells(l, ctx, group.cards[i]));
  nameDetails(perCard);
  const keys = new Set(perCard.flatMap((cells) => cells.map((c) => c.key)));
  const prose = group.leaves.some((ls) => ls.some(isProse));
  if (prose || keys.size > 12) return cardsAsBlocks(group, perCard, ctx);

  // Header row with the same number of columns: names by position.
  const names = headerRow ? headerNames(headerRow, ctx) : [];
  const counts = perCard.map((c) => c.length);
  if (names.length >= 2 && counts.filter((c) => c === names.length).length / counts.length >= 0.7) {
    const rows = perCard.map((cells) => {
      const sorted = cells.slice().sort((a, b) => a.pos - b.pos);
      return names.map((_, i) => (sorted[i]?.inl.length ? sorted[i].inl : EMPTY_CELL));
    });
    return [{ k: 'table', head: names, rows: rows.slice(0, ctx.maxRows) }];
  }

  /** @type {Map<string, { rank: number, pos: number, n: number, first: number }>} */
  const cols = new Map();
  perCard.forEach((cells, ci) => {
    for (const c of cells) {
      const col = cols.get(c.key);
      if (col) { col.pos += c.pos; col.n++; }
      else cols.set(c.key, { rank: c.rank, pos: c.pos, n: 1, first: ci * 100 + c.pos });
    }
  });
  // Travel records read when, where, how, who, then cost (the §6.2 order); other records keep the
  // reading order of the card, with images last.
  const travel = cols.has('Departs') || cols.has('Stops') || cols.has('From');
  const order = [...cols.entries()]
    .sort((a, b) => (travel ? a[1].rank - b[1].rank : (a[1].rank === 99 ? 1 : 0) - (b[1].rank === 99 ? 1 : 0))
      || a[1].pos / a[1].n - b[1].pos / b[1].n || a[1].first - b[1].first)
    .map(([k]) => k);
  const rows = perCard.map((cells) => order.map((k) => {
    const c = cells.find((x) => x.key === k);
    return c && c.inl.length ? c.inl : EMPTY_CELL;
  }));
  /** @type {string} */
  let note = '';
  if (rows.length > ctx.maxRows) {
    note = `Table cut at ${formatCount(ctx.maxRows)} rows of ${formatCount(rows.length)}.`;
    ctx.warn('W_TRUNCATED');
  } else {
    // A virtualised list says how many items exist (aria-setsize): the rest are off screen.
    const setSize = Math.max(0, ...group.cards.map((c) => Number.parseInt(attr(c, 'aria-setsize') ?? '', 10) || 0));
    if (setSize > rows.length) {
      note = `Showing ${formatCount(rows.length)} of ${formatCount(setSize)} rows. The page only shows rows near where you scroll.`;
      ctx.warn('W_ROWS_OFFSCREEN');
    }
  }
  // Column names are never invented: records with an unnamed column are a list (§4.3).
  if (order.some((k) => INVENTED.test(k))) {
    /** @type {Block[]} */
    const out = [recordList(order, rows.slice(0, ctx.maxRows))];
    if (note) out.push({ k: 'para', inl: [{ t: 'em', s: note }] });
    return out;
  }
  /** @type {Block} */
  const table = { k: 'table', head: order, rows: rows.slice(0, ctx.maxRows) };
  if (note) table.note = note;
  return [table];
}

/** Column names that only say what a value looks like; in a list the value says it itself. */
const CLASSIFIER_NAMES = new Set([...Object.values(KIND_NAME), 'Title', 'Image', 'Departs', 'Arrives', 'Airlines', 'From', 'To']);

/** Names Thimble would have to make up: "Details 2", "Column 3". */
const INVENTED = /^(Details|Column)( \d+)?$/;

/**
 * Siblings of a run of cards that have the cards' tag but not their shape (a result the reader
 * expanded to show its details, next to results that are not expanded): each one is a record of
 * its own, read the same way, so its fields stay on one line instead of falling apart.
 * @param {PageNode[]} nodes
 * @param {TableCtx} ctx
 * @returns {Block|null} a list with one item per node, or null when a node is not a record
 */
export function looseRecords(nodes, ctx) {
  /** @type {{ blocks: Block[] }[]} */
  const items = [];
  for (const node of nodes) {
    const leaves = extractLeaves(node, ctx);
    if (!leaves || leaves.filter((l) => !l.image).length < 2) return null;
    const perCard = [cardCells(leaves, ctx, node)];
    nameDetails(perCard);
    const cells = perCard[0].filter((c) => c.key !== 'Image').sort((a, b) => a.pos - b.pos);
    const list = recordList(cells.map((c) => c.key), [cells.map((c) => (c.inl.length ? c.inl : EMPTY_CELL))]);
    if (list.k === 'list') items.push(...list.items);
  }
  return items.length ? { k: 'list', ordered: false, start: 1, items } : null;
}

/**
 * Records without real column names as a list: one item per record, the title first, then the
 * other fields in reading order joined by " · ", a named field as "Name: value" (§4.3).
 * @param {string[]} head
 * @param {Inline[][][]} rows
 * @returns {Block}
 */
export function recordList(head, rows) {
  const titleAt = head.indexOf('Title');
  /** @type {{ blocks: Block[] }[]} */
  const items = [];
  for (const row of rows) {
    const order = titleAt >= 0 ? [titleAt, ...head.map((_, i) => i).filter((i) => i !== titleAt)] : head.map((_, i) => i);
    /** @type {Inline[]} */
    const inl = [];
    let first = true;
    for (const i of order) {
      const cell = row[i];
      if (!cell || cell === EMPTY_CELL || !(squash(plainText(cell)) || cell.some((x) => x.t === 'img'))) continue;
      if (!first) inl.push({ t: 'text', s: ' · ' });
      const key = head[i];
      if (first) {
        const lead = cell.length === 1 && cell[0].t === 'text' && i === titleAt ? [{ t: /** @type {const} */ ('strong'), s: cell[0].s }] : cell;
        inl.push(...lead);
      } else if (!INVENTED.test(key) && !CLASSIFIER_NAMES.has(key)) {
        inl.push({ t: 'text', s: `${key}: ` }, ...cell);
      } else {
        inl.push(...cell);
      }
      first = false;
    }
    if (inl.length) items.push({ blocks: [{ k: 'para', inl }] });
  }
  return { k: 'list', ordered: false, start: 1, items };
}

/**
 * @param {PageNode} row
 * @param {TableCtx} ctx
 * @returns {string[]}
 */
function headerNames(row, ctx) {
  const leaves = extractLeaves(row, ctx);
  if (!leaves || leaves.some((l) => l.image || l.kind !== 'text' || l.text.length > 30)) return [];
  return leaves.map((l) => l.text);
}

/**
 * Fallback: each card becomes a heading, a key/value list and its long text (§4.3).
 * @param {CardGroup} group
 * @param {Cell[][]} perCard
 * @param {TableCtx} ctx
 * @returns {Block[]}
 */
function cardsAsBlocks(group, perCard, ctx) {
  /** @type {Block[]} */
  const out = [];
  const level = Math.min(6, ctx.sectionLevel() + 1);
  group.leaves.forEach((leaves, i) => {
    const cells = perCard[i];
    const titleLeaf = leaves.find((l) => l.heading) ?? leaves.find((l) => !l.image && l.kind === 'text' && l.text.length <= 80 && !isProse(l));
    const proseLeaves = leaves.filter((l) => !l.image && isProse(l) && l !== titleLeaf);
    if (titleLeaf) out.push({ k: 'heading', level, inl: titleLeaf.inl });
    const skipPos = new Set([titleLeaf, ...proseLeaves].filter(Boolean).map((l) => readingOrder(leaves, group.cards[i], ctx.idx).indexOf(/** @type {Leaf} */ (l))));
    const rest = cells
      .filter((c) => !skipPos.has(c.pos) && c.key !== 'Image')
      .sort((a, b) => a.pos - b.pos);
    // Named fields are key/value lines; a field without a real name is a plain line (names are
    // never invented, §4.3).
    /** @type {{ key: string, value: Inline[] }[]} */
    let pairs = [];
    for (const c of rest) {
      if (!INVENTED.test(c.key)) { pairs.push({ key: c.key, value: c.inl }); continue; }
      if (pairs.length) out.push({ k: 'kv', pairs });
      pairs = [];
      out.push({ k: 'para', inl: c.inl });
    }
    if (pairs.length) out.push({ k: 'kv', pairs });
    for (const p of proseLeaves) out.push({ k: 'para', inl: p.inl });
    for (const l of leaves) if (l.image) out.push({ k: 'image', alt: l.image.alt, src: l.image.src });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Key/value (§4.4)

/**
 * `dl` → one pair per `dt`; several `dd` joined with "; ".
 * @param {PageNode} dl
 * @param {TableCtx} ctx
 * @returns {Block|null}
 */
export function dlToKv(dl, ctx) {
  /** @type {{ key: string, value: Inline[] }[]} */
  const pairs = [];
  /** @param {PageNode} n */
  const visit = (n) => {
    for (const k of kidsOf(n)) {
      if (ctx.skip(k) || isText(k)) continue;
      const tag = tagOf(k);
      if (tag === 'dt') {
        pairs.push({ key: squash(plainText(cellInline(k, ctx))).replace(/:$/, ''), value: [] });
      } else if (tag === 'dd') {
        const v = cellInline(k, ctx);
        if (!pairs.length) pairs.push({ key: '', value: [] });
        const last = pairs[pairs.length - 1];
        if (last.value.length && v.length) last.value.push({ t: 'text', s: '; ' });
        last.value.push(...v);
      } else if (tag === 'div') visit(k);
    }
  };
  visit(dl);
  const good = pairs.filter((p) => p.key || p.value.length).map((p) => ({ key: p.key, value: tidy(p.value) }));
  return good.length ? { k: 'kv', pairs: good } : null;
}

/**
 * ≥ 3 sibling pairs where the first leaf is bold or a different size than the second (§4.4).
 * @param {PageNode} container
 * @param {TableCtx} ctx
 * @returns {Block|null}
 */
export function siblingPairs(container, ctx) {
  const kids = kidsOf(container).filter((k) => !isText(k) && !ctx.skip(k) && ctx.idx.text(k));
  if (kids.length < 3) return null;
  /** @type {{ key: string, value: Inline[] }[]} */
  const pairs = [];
  for (const k of kids) {
    const leaves = extractLeaves(k, ctx, false);
    if (!leaves || leaves.length !== 2 || leaves.some((l) => l.image || l.list)) return null;
    const [a, b] = leaves;
    if (a.text.length > 40 || a.text.split(/\s+/).length > 5 || !/^\p{L}/u.test(a.text)) return null;
    const fa = ctx.idx.fontOf(firstText(a.node));
    const fb = ctx.idx.fontOf(firstText(b.node));
    const differs = (fa.weight >= 600) !== (fb.weight >= 600) || fa.size !== fb.size;
    if (!differs) return null;
    pairs.push({ key: a.text.replace(/:$/, ''), value: b.inl });
  }
  return { k: 'kv', pairs };
}

/** @param {PageNode} n @returns {PageNode} the first text node inside, or n */
function firstText(n) {
  let hit = n;
  walk(n, (c) => {
    if (hit !== n) return false;
    if (isText(c) && String(c.text ?? '').trim()) { hit = c; return false; }
    return true;
  });
  return hit;
}

const KV_LINE = /^(\p{L}[^:\n]{0,39}?)(:\s+| - | – | — )(\S.*)$/su;

/**
 * Splits one line of inline content into a key/value pair, or null.
 * @param {Inline[]} line
 * @returns {{ key: string, value: Inline[] }|null}
 */
export function kvOfLine(line) {
  const text = plainText(line);
  const m = KV_LINE.exec(text);
  if (!m) return null;
  const key = m[1].trim();
  if (key.split(/\s+/).length > 5 || /[.!?]$/.test(key) || key.length > 40) return null;
  if (line.some((i) => i.t === 'link' && text.indexOf(i.s) < m[1].length)) return null;
  const value = dropPrefix(line, text.length - m[3].length);
  if (!plainText(value).trim()) return null;
  return { key: key.replace(/:$/, ''), value };
}

/**
 * Splits inline content at line breaks.
 * @param {Inline[]} inl
 * @returns {Inline[][]}
 */
export function splitLines(inl) {
  /** @type {Inline[][]} */
  const lines = [[]];
  for (const i of inl) {
    if (i.t === 'br') lines.push([]);
    else lines[lines.length - 1].push(i);
  }
  return lines.filter((l) => l.length);
}

/**
 * Post-pass over sibling blocks: ≥ 2 consecutive "Key: value" lines become a key/value list.
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
export function kvFromLines(blocks) {
  /** @type {Block[]} */
  const out = [];
  /** @type {{ line: Inline[], kv: { key: string, value: Inline[] }|null, para: number, block: Block, lines: number }[]} */
  let items = [];
  let paraId = 0;
  const flush = () => {
    // Runs shorter than two lines stay text.
    for (let i = 0; i < items.length;) {
      if (!items[i].kv) { i++; continue; }
      let j = i;
      while (j < items.length && items[j].kv) j++;
      if (j - i < 2) for (let x = i; x < j; x++) items[x].kv = null;
      i = j;
    }
    for (let k = 0; k < items.length;) {
      if (items[k].kv) {
        /** @type {{ key: string, value: Inline[] }[]} */
        const pairs = [];
        while (k < items.length && items[k].kv) pairs.push(/** @type {{ key: string, value: Inline[] }} */ (items[k++].kv));
        out.push({ k: 'kv', pairs });
      } else {
        const para = items[k].para;
        const original = items[k].block;
        const total = items[k].lines;
        /** @type {Inline[][]} */
        const lines = [];
        while (k < items.length && !items[k].kv && items[k].para === para) lines.push(items[k++].line);
        out.push(lines.length === total ? original : { k: 'para', inl: joinLines(lines) });
      }
    }
    items = [];
  };
  for (const b of blocks) {
    if (b.k === 'list' && !b.ordered && b.items.length >= 2) {
      const pairs = b.items.map((it) => (it.blocks.length === 1 && it.blocks[0].k === 'para' && !it.task
        ? kvOfLine(it.blocks[0].inl) : null));
      if (pairs.every((p) => p !== null)) {
        flush();
        out.push({ k: 'kv', pairs: /** @type {{ key: string, value: Inline[] }[]} */ (pairs) });
        continue;
      }
    }
    if (b.k !== 'para') { flush(); out.push(b); continue; }
    paraId++;
    const lines = splitLines(b.inl);
    if (!lines.length) { flush(); out.push(b); continue; }
    for (const line of lines) items.push({ line, kv: kvOfLine(line), para: paraId, block: b, lines: lines.length });
  }
  flush();
  return out;
}

/**
 * @param {Inline[][]} lines
 * @returns {Inline[]}
 */
function joinLines(lines) {
  /** @type {Inline[]} */
  const out = [];
  lines.forEach((l, i) => { if (i) out.push({ t: 'br' }); out.push(...l); });
  return out;
}

export { EMPTY_CELL };
