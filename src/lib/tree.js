// @ts-check
// Page tree helpers for the text engine: node kinds, display, text, fonts, parents.
// Every field of a PageNode is untrusted and optional; nothing here throws on odd input.

import { cleanText, squash } from './text.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */

const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'center', 'dd', 'details', 'dialog', 'dir',
  'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'frameset', 'h1', 'h2',
  'h3', 'h4', 'h5', 'h6', 'header', 'hgroup', 'hr', 'html', 'legend', 'li', 'main', 'menu', 'nav',
  'ol', 'p', 'pre', 'search', 'section', 'summary', 'table', 'ul', 'caption', 'thead', 'tbody',
  'tfoot', 'tr', 'td', 'th', 'colgroup', 'col', 'optgroup', 'option', 'video', 'audio', 'canvas',
  'iframe', 'frame', 'object', 'embed', 'math',
]);

/** Elements that never produce text of their own in the copy. */
export const SKIP_TAGS = new Set([
  'script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title', 'base', 'option',
  'optgroup', 'datalist', 'source', 'track', 'param', 'area', 'map', 'slot',
]);

/** Inline tags whose box sits in the line (replaced or form elements). */
const BOLD_TAGS = new Set(['b', 'strong', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'th', 'dt']);
const ATOMIC_TAGS = new Set(['img', 'input', 'button', 'select', 'textarea', 'svg', 'meter', 'progress']);

/** @param {unknown} n @returns {n is PageNode} */
export function isNode(n) {
  return n !== null && typeof n === 'object' && !Array.isArray(n);
}

/** @param {PageNode} n @returns {boolean} */
export function isText(n) {
  return n.tag === '#text';
}

/** @param {PageNode} n @returns {string} */
export function tagOf(n) {
  return typeof n.tag === 'string' ? n.tag.toLowerCase() : '';
}

/** @param {PageNode} n @returns {string} */
export function roleOf(n) {
  return typeof n.role === 'string' ? n.role.toLowerCase().split(/\s+/)[0] : '';
}

/** @param {PageNode} n @param {string} key @returns {string|undefined} */
export function attr(n, key) {
  const a = n.attrs;
  if (!a || typeof a !== 'object') return undefined;
  const v = Object.prototype.hasOwnProperty.call(a, key) ? a[key] : undefined;
  return typeof v === 'string' ? v : undefined;
}

/** @param {PageNode} n @returns {string} accessible name, trimmed */
export function nameOf(n) {
  return typeof n.name === 'string' ? squash(cleanText(n.name)) : '';
}

/** @param {PageNode} n @returns {string[]} class tokens (and the id) */
export function classTokens(n) {
  const c = attr(n, 'class') ?? '';
  const id = attr(n, 'id') ?? '';
  return (c + ' ' + id).split(/\s+/).filter(Boolean);
}

/**
 * Children, with `display: contents` wrappers opened up. Non-object entries are dropped. Only
 * generic wrappers (div, span, slot, custom elements) are opened: a table row, a cell, a list item,
 * a link or a landmark laid out with `display: contents` (CSS grid tables) keeps its meaning.
 * @param {PageNode} n
 * @returns {PageNode[]}
 */
export function kidsOf(n) {
  const k = n.kids;
  if (!Array.isArray(k)) return EMPTY;
  const hit = kidsMemo.get(n);
  if (hit && hit.src === k) return hit.list;
  const list = kidsUncached(k);
  kidsMemo.set(n, { src: k, list });
  return list;
}

/** @type {PageNode[]} */
const EMPTY = [];

/** Roles that give a wrapper a meaning of its own. */
const MEANINGFUL_ROLES = new Set(['row', 'cell', 'gridcell', 'columnheader', 'rowheader', 'rowgroup', 'table', 'grid', 'treegrid', 'list', 'listitem', 'link', 'heading', 'main', 'navigation', 'banner', 'contentinfo', 'complementary', 'search', 'region', 'form', 'article']);

/** @param {PageNode} n @returns {boolean} a div, span, slot or custom element without a meaningful role */
function isGenericWrapper(n) {
  const tag = typeof n.tag === 'string' ? n.tag : '';
  const generic = tag === 'div' || tag === 'span' || tag === 'slot' || tag.includes('-');
  return generic && !MEANINGFUL_ROLES.has(typeof n.role === 'string' ? n.role : '');
}
/** @type {WeakMap<PageNode, { src: unknown[], list: PageNode[] }>} */
const kidsMemo = new WeakMap();

/**
 * @param {unknown[]} k
 * @returns {PageNode[]}
 */
function kidsUncached(k) {
  /** @type {PageNode[]} */
  const out = [];
  for (const c of k) {
    if (!isNode(c)) continue;
    if (c.display === 'contents' && !isText(c) && Array.isArray(c.kids) && isGenericWrapper(c)) out.push(...kidsOf(c));
    else out.push(c);
  }
  return out;
}

/**
 * @param {PageNode} n
 * @returns {import('../shared/types.js').Display}
 */
export function displayOf(n) {
  if (isText(n)) return 'inline';
  if (typeof n.display === 'string') return n.display;
  const tag = tagOf(n);
  if (tag === 'li') return 'list-item';
  if (tag === 'table') return 'table';
  if (tag === 'tr') return 'row';
  if (tag === 'td' || tag === 'th') return 'cell';
  if (BLOCK_TAGS.has(tag)) return 'block';
  if (ATOMIC_TAGS.has(tag)) return 'inline-block';
  return 'inline';
}

/** @param {PageNode} n @returns {boolean} lays out as a block box */
export function isBlockBox(n) {
  const d = displayOf(n);
  return !(d === 'inline' || d === 'inline-block' || d === 'contents');
}

/** @param {PageNode} n @returns {number} 1–6, or 0 when not a heading */
export function headingLevel(n) {
  const tag = tagOf(n);
  const m = /^h([1-6])$/.exec(tag);
  if (m) return Number(m[1]);
  if (roleOf(n) === 'heading') {
    const lvl = Number(attr(n, 'aria-level'));
    return Number.isInteger(lvl) && lvl >= 1 && lvl <= 6 ? lvl : 2;
  }
  return 0;
}

/** @param {PageNode} n @returns {boolean} */
export function isButton(n) {
  const tag = tagOf(n);
  const role = roleOf(n);
  if (role === 'button' || tag === 'button') return true;
  if (tag === 'input') {
    const type = (attr(n, 'type') ?? '').toLowerCase();
    return type === 'submit' || type === 'button' || type === 'reset' || type === 'image';
  }
  return false;
}

/** @param {PageNode} n @returns {boolean} the node has a form value of its own */
export function isField(n) {
  if (n.form && typeof n.form === 'object') return true;
  const role = roleOf(n);
  return role === 'combobox' || role === 'checkbox' || role === 'switch' || role === 'textbox'
    || role === 'spinbutton' || role === 'radiogroup' || role === 'searchbox' || role === 'slider';
}

/**
 * Per-tree memo of derived facts. Built once per root.
 */
export class TreeIndex {
  /** @param {PageNode} root */
  constructor(root) {
    /** @type {Map<PageNode, PageNode|null>} */
    this.parent = new Map();
    /** @type {Map<PageNode, { size: number, weight: number }>} */
    this.font = new Map();
    /** @type {Map<PageNode, string>} */
    this.textMemo = new Map();
    /** @type {Map<PageNode, string>} */
    this.visibleMemo = new Map();
    /** @type {Map<PageNode, number>} */
    this.linkChars = new Map();
    /** @type {Map<PageNode, boolean>} */
    this.inlineOnly = new Map();
    /** @type {PageNode[]} */
    this.h1s = [];
    /** @type {PageNode[]} form elements and role=form, in document order */
    this.forms = [];
    /** @type {PageNode|null} */
    this.main = null;
    this.root = root;
    this.count = 0;
    this.index(root);
  }

  /** @param {PageNode} root */
  index(root) {
    // Recursive walk (depth is capped by the snapshot at LIMITS.maxDepth); no per-node tuples.
    /** @param {PageNode} n @param {PageNode|null} parent @param {{ size: number, weight: number }} pf @param {boolean} sr @param {number} depth */
    const visit = (n, parent, pf, sr, depth) => {
      this.parent.set(n, parent);
      this.count++;
      let f = pf;
      const nf = n.font;
      if (nf && typeof nf === 'object') {
        f = {
          size: Number.isFinite(nf.size) ? nf.size : pf.size,
          weight: Number.isFinite(nf.weight) ? nf.weight : pf.weight,
        };
      }
      if (n.tag === '#text') {
        this.font.set(n, f);
        if (sr) this.srInside.add(n);
        return;
      }
      const t = tagOf(n);
      if (BOLD_TAGS.has(t) && (!nf || !Number.isFinite(nf.weight)) && f.weight < 700) f = { size: f.size, weight: 700 };
      this.font.set(n, f);
      if (t === 'h1') this.h1s.push(n);
      if (t === 'form' || roleOf(n) === 'form') this.forms.push(n);
      if (!this.main && (roleOf(n) === 'main' || (t === 'main' && !roleOf(n)))) this.main = n;
      if (sr) this.srInside.add(n);
      if (depth > 1000) return;
      const childSr = sr || n.srOnly === true;
      for (const k of kidsOf(n)) visit(k, n, f, childSr, depth + 1);
    };
    visit(root, null, { size: 16, weight: 400 }, false, 0);
  }

  /** Nodes inside (or at) a screen-reader-only element. @type {Set<PageNode>} */
  srInside = new Set();

  /** @param {PageNode} n @returns {boolean} */
  isSr(n) {
    return n.srOnly === true || this.srInside.has(n);
  }

  /** @param {PageNode} n @returns {{ size: number, weight: number }} */
  fontOf(n) {
    return this.font.get(n) ?? { size: 16, weight: 400 };
  }

  /** @param {PageNode} n @returns {PageNode|null} */
  parentOf(n) {
    return this.parent.get(n) ?? null;
  }

  /** @param {PageNode} n @param {PageNode} anc @returns {boolean} */
  isInside(n, anc) {
    /** @type {PageNode|null} */
    let p = n;
    while (p) {
      if (p === anc) return true;
      p = this.parentOf(p);
    }
    return false;
  }

  /**
   * All text, screen-reader text included, whitespace squashed.
   * @param {PageNode} n
   * @returns {string}
   */
  text(n) {
    const hit = this.textMemo.get(n);
    if (hit !== undefined) return hit;
    const s = squash(this.rawText(n, true));
    this.textMemo.set(n, s);
    return s;
  }

  /**
   * Text a sighted reader sees (screen-reader-only text left out).
   * @param {PageNode} n
   * @returns {string}
   */
  visibleText(n) {
    const hit = this.visibleMemo.get(n);
    if (hit !== undefined) return hit;
    const s = squash(this.rawText(n, false));
    this.visibleMemo.set(n, s);
    return s;
  }

  /**
   * @param {PageNode} n
   * @param {boolean} withSr
   * @returns {string}
   */
  rawText(n, withSr) {
    const memo = withSr ? this.rawAll : this.rawVisible;
    const hit = memo.get(n);
    if (hit !== undefined) return hit;
    const v = this.rawTextUncached(n, withSr);
    memo.set(n, v);
    return v;
  }

  /** @type {Map<PageNode, string>} */
  rawAll = new Map();
  /** @type {Map<PageNode, string>} */
  rawVisible = new Map();

  /**
   * @param {PageNode} n
   * @param {boolean} withSr
   * @returns {string}
   */
  rawTextUncached(n, withSr) {
    if (isText(n)) return typeof n.text === 'string' ? cleanText(n.text, n.pre === true) : '';
    if (!withSr && n.srOnly === true) return '';
    const tag = tagOf(n);
    if (SKIP_TAGS.has(tag) || tag === 'select' || tag === 'textarea') return '';
    const parts = [];
    for (const k of kidsOf(n)) {
      const s = this.rawText(k, withSr);
      if (!s) continue;
      parts.push(isBlockBox(k) ? ` ${s} ` : s);
    }
    if (tag === 'br') return ' ';
    const own = parts.join('');
    if (withSr && !own.trim() && (roleOf(n) === 'img' || tag === 'img')) return nameOf(n) || attr(n, 'alt') || '';
    return own;
  }

  /**
   * Characters of text inside links.
   * @param {PageNode} n
   * @returns {number}
   */
  linkText(n) {
    const hit = this.linkChars.get(n);
    if (hit !== undefined) return hit;
    let v = 0;
    if (!isText(n)) {
      if (tagOf(n) === 'a' && attr(n, 'href') !== undefined) v = this.text(n).length;
      else for (const k of kidsOf(n)) v += this.linkText(k);
    }
    this.linkChars.set(n, v);
    return v;
  }

  /** @param {PageNode} n @returns {number} 0–1 */
  linkDensity(n) {
    const total = this.text(n).length;
    return total ? Math.min(1, this.linkText(n) / total) : 0;
  }

  /**
   * True when the node and all its descendants lay out inline (no block boxes inside).
   * @param {PageNode} n
   * @returns {boolean}
   */
  isInlineContent(n) {
    const hit = this.inlineOnly.get(n);
    if (hit !== undefined) return hit;
    let v = true;
    if (!isText(n)) {
      for (const k of kidsOf(n)) {
        if (isText(k)) continue;
        if (isBlockBox(k) || !this.isInlineContent(k)) { v = false; break; }
      }
    }
    this.inlineOnly.set(n, v);
    return v;
  }
}

/**
 * Pre-order walk. `fn` returns false to skip a subtree.
 * @param {PageNode} n
 * @param {(n: PageNode) => boolean|void} fn
 */
export function walk(n, fn) {
  /** @type {PageNode[]} */
  const stack = [n];
  while (stack.length) {
    const cur = /** @type {PageNode} */ (stack.pop());
    if (fn(cur) === false) continue;
    const k = kidsOf(cur);
    for (let i = k.length - 1; i >= 0; i--) stack.push(k[i]);
  }
}

/**
 * First descendant (or the node) matching `pred`, pre-order.
 * @param {PageNode} n
 * @param {(n: PageNode) => boolean} pred
 * @returns {PageNode|null}
 */
export function find(n, pred) {
  /** @type {PageNode|null} */
  let hit = null;
  walk(n, (c) => {
    if (hit) return false;
    if (pred(c)) { hit = c; return false; }
    return true;
  });
  return hit;
}

/**
 * Two boxes on one line: their vertical ranges overlap by half the smaller height.
 * @param {number[]|undefined} a
 * @param {number[]|undefined} b
 * @returns {boolean}
 */
export function sameLine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  const top = Math.max(a[1], b[1]);
  const bottom = Math.min(a[1] + a[3], b[1] + b[3]);
  const minH = Math.min(a[3], b[3]);
  return minH > 0 && bottom - top >= minH / 2;
}

/** @param {unknown} b @returns {b is [number, number, number, number]} */
export function isBox(b) {
  return Array.isArray(b) && b.length === 4 && b.every((v) => typeof v === 'number' && Number.isFinite(v));
}
