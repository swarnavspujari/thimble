// @ts-check
// Inline runs: layout-aware joining of text leaves (output-format.md §3.2), links (§3.4), and the
// Markdown escaping the renderer applies (§3.2, §4.1).

import {
  SKIP_TAGS, attr, displayOf, isBox, isButton, isText, kidsOf, nameOf, roleOf, sameLine, tagOf,
} from './tree.js';
import { cleanText, squash } from './text.js';
import { classify, normalizeRating } from './classify.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('../shared/types.js').Inline} Inline */
/** @typedef {import('./tree.js').TreeIndex} TreeIndex */

/**
 * @typedef {Object} InlineCtx
 * @property {TreeIndex} idx
 * @property {string} pageUrl
 * @property {(n: PageNode) => boolean} skip            pruned or consumed nodes
 * @property {(n: PageNode) => { alt: string, src: string }|null} image   null: not copied
 */

const TRACKING = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi', 'igshid', 'yclid',
  'ref_src',
]);

/**
 * Removes tracking parameters (§3.4) without re-encoding the rest of the address.
 * @param {string} url
 * @returns {string}
 */
export function stripTracking(url) {
  const s = String(url ?? '');
  const q = s.indexOf('?');
  if (q < 0) return s;
  const hashAt = s.indexOf('#', q);
  const query = s.slice(q + 1, hashAt < 0 ? undefined : hashAt);
  const hash = hashAt < 0 ? '' : s.slice(hashAt);
  const kept = query.split('&').filter((pair) => {
    if (!pair) return false;
    let name = pair.split('=')[0];
    try { name = decodeURIComponent(name.replace(/\+/g, ' ')); } catch { /* keep raw */ }
    const lower = name.toLowerCase();
    return !(lower.startsWith('utm_') || TRACKING.has(lower));
  });
  return s.slice(0, q) + (kept.length ? '?' + kept.join('&') : '') + hash;
}

/**
 * @param {string} href
 * @param {string} pageUrl
 * @returns {string} '' for same-page and script links (they render as text), else the address
 */
export function linkTarget(href, pageUrl) {
  const h = String(href ?? '').trim();
  if (!h) return '';
  if (/^\s*(javascript|vbscript|data):/i.test(h)) return '';
  if (h.startsWith('#')) return '';
  const hashAt = h.indexOf('#');
  if (hashAt >= 0 && pageUrl) {
    const base = pageUrl.split('#')[0];
    if (h.slice(0, hashAt) === base) return '';
  }
  return stripTracking(h);
}

const PUNCT_END = /[.,;:!?…)\]"'’”]$/;

/**
 * The separator between two text leaves that sit in separate boxes (§3.2).
 * @param {string} a
 * @param {string} b
 * @returns {string}
 */
export function leafSeparator(a, b) {
  const x = a.trim();
  const y = b.trim();
  return x.length <= 40 && y.length <= 40 && !PUNCT_END.test(x) && !PUNCT_END.test(y) ? ' · ' : ' ';
}

/**
 * Whether two adjacent sibling nodes render as separate boxes, so their texts need a separator.
 * @param {PageNode} a
 * @param {PageNode} b
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
export function needsSeparator(a, b, idx) {
  if (isText(a) || isText(b)) return false;
  const ta = tagOf(a);
  const tb = tagOf(b);
  if (ta === 'sup' || ta === 'sub' || tb === 'sup' || tb === 'sub' || tb === 'br' || ta === 'br') return false;
  const da = displayOf(a);
  const db = displayOf(b);
  if (da !== 'inline' || db !== 'inline') return true;
  // Compare where a ends and b starts: an inline element that wraps has a box over all its
  // lines, so its innermost last (first) element box is used when it has one.
  const ea = edgeBox(a, true);
  const eb = edgeBox(b, false);
  if (ea && eb && sameLine(ea, eb)) {
    const em = idx.fontOf(b).size || 16;
    const gap = eb[0] - (ea[0] + ea[2]);
    if (gap >= 0) return gap >= Math.max(2, 0.15 * em);
    // b wraps onto more lines, so its box starts at the left edge and the gap is unknown: after a
    // comma or a colon, a word starts a new phrase ("Allen," + "Senior producer").
    if (eb[3] > ea[3] * 1.5) return /[,;:!?]$/.test(idx.text(a)) && /^\p{L}/u.test(idx.text(b));
  }
  return false;
}

/**
 * The box of the innermost first or last element of an inline subtree (the node's own box when
 * it has no element children with boxes).
 * @param {PageNode} n
 * @param {boolean} last
 * @returns {number[]|null}
 */
function edgeBox(n, last) {
  let cur = n;
  for (let depth = 0; depth < 8; depth++) {
    const kids = kidsOf(cur).filter((k) => !isText(k) && isBox(k.box));
    const texts = kidsOf(cur).filter((k) => isText(k) && String(k.text ?? '').trim());
    // Loose text at that edge has no box of its own: stop at this element.
    const edgeKid = last ? kidsOf(cur)[kidsOf(cur).length - 1] : kidsOf(cur)[0];
    if (!kids.length || (texts.length && edgeKid && isText(edgeKid))) break;
    cur = last ? kids[kids.length - 1] : kids[0];
  }
  return isBox(cur.box) ? /** @type {number[]} */ (cur.box) : null;
}

/** @param {Inline} i @returns {string} */
function inlineString(i) {
  if (i.t === 'br') return '\n';
  if (i.t === 'img') return i.alt || 'x';
  return i.s;
}

/**
 * Builds the inline content of a run of inline-level nodes.
 * @param {PageNode[]} nodes
 * @param {InlineCtx} ctx
 * @returns {Inline[]}
 */
export function inlineOf(nodes, ctx) {
  /** @type {Inline[]} */
  const out = [];
  emitList(nodes, out, ctx);
  return tidy(out);
}

/**
 * @param {PageNode[]} list
 * @param {Inline[]} out
 * @param {InlineCtx} ctx
 */
export function emitList(list, out, ctx) {
  /** @type {PageNode|null} */
  let prev = null;
  /** An icon or other box that printed nothing sits between two pieces of text. */
  let gap = false;
  for (let i = 0; i < list.length; i++) {
    const n = list[i];
    if (ctx.skip(n)) continue;
    const before = out.length;
    emit(n, out, ctx);
    if (out.length === before && midSentenceButton(n, list[i + 1], ctx)) {
      // "Optional charges and [bag fees] may apply.": a text button inside a sentence keeps its words.
      const s = squash(ctx.idx.visibleText(n));
      const left = out.map(inlineString).join('');
      if (left && !/\s$/.test(left)) out.push({ t: 'text', s: ' ' });
      out.push({ t: 'text', s });
      prev = n;
      gap = false;
      continue;
    }
    if (out.length === before && isValueButton(n, ctx)) {
      // A star widget that opens a popover ("4.4 out of 5 stars"): the button shows the value.
      const left = out.map(inlineString).join('');
      if (left && !/\s$/.test(left)) out.push({ t: 'text', s: ' ' });
      out.push({ t: 'text', s: normalizeRating(squash(ctx.idx.text(n))) });
      prev = n;
      gap = false;
      continue;
    }
    if (out.length === before) {
      // An empty box (an icon, a dot drawn by CSS, a spacer) between two pieces of text.
      if (!isText(n) && isBox(n.box) && n.box[2] >= 3 && displayOf(n) !== 'block') gap = true;
      // "Pay in 4 with [logo button]": the sentence names the brand through the button's name.
      const brand = isButton(n) && !ctx.idx.visibleText(n) ? brandName(nameOf(n)) : '';
      const left = out.map(inlineString).join('');
      if (brand && DANGLING.test(left)) {
        if (!/\s$/.test(left)) out.push({ t: 'text', s: ' ' });
        out.push({ t: 'text', s: brand });
        prev = n;
      }
      continue;
    }
    if (prev && needsSeparator(prev, n, ctx.idx)) {
      const left = out.slice(0, before).map(inlineString).join('');
      const right = out.slice(before).map(inlineString).join('');
      if (left && !/\s$/.test(left) && right && !/^\s/.test(right)) {
        out.splice(before, 0, { t: 'text', s: leafSeparator(ctx.idx.text(prev), ctx.idx.text(n)) });
      }
    } else if (gap && before > 0) {
      // "Ranked based on price and convenience [i] Prices include taxes": the icon kept them apart.
      const left = out.slice(0, before).map(inlineString).join('');
      const right = out.slice(before).map(inlineString).join('');
      if (/\p{L}$/u.test(left) && /^\p{Lu}/u.test(right)) out.splice(before, 0, { t: 'text', s: ' ' });
    }
    gap = false;
    prev = n;
  }
}

/**
 * A button inside a sentence ("Optional charges and [bag fees] may apply."): not a <button> or
 * a form control, shows a few words, and the text after it carries on the sentence.
 * @param {PageNode} n
 * @param {PageNode|undefined} next
 * @param {InlineCtx} ctx
 * @returns {boolean}
 */
function midSentenceButton(n, next, ctx) {
  if (isText(n) || !isButton(n) || tagOf(n) === 'button' || tagOf(n) === 'input') return false;
  if (displayOf(n) === 'block' || !next || !isText(next)) return false;
  const t = squash(ctx.idx.visibleText(n));
  return t.length > 0 && t.length <= 40 && /^\s*[\p{Ll},.;:)]/u.test(String(next.text ?? ''));
}

/**
 * A button whose whole text is a rating ("4.4 out of 5 stars", often screen-reader text next to an
 * aria-hidden star picture): a control that carries a value, not an action.
 * @param {PageNode} n
 * @param {InlineCtx} ctx
 * @returns {boolean}
 */
export function isValueButton(n, ctx) {
  if (isText(n) || !isButton(n) || tagOf(n) === 'input') return false;
  const t = squash(ctx.idx.text(n));
  return t.length > 0 && t.length <= 40 && classify(t) === 'rating';
}

/** Text that ends waiting for a name ("… payments of $68.75 with"). */
const DANGLING = /\b(with|by|via|using|through|from)\s*$/i;

/**
 * A logo button's name as a brand: "Afterpay logo - Opens a dialog" → "Afterpay".
 * @param {string} name
 * @returns {string}
 */
function brandName(name) {
  const s = squash(name).replace(/\s*[-–—|:]\s*(opens?|learn|more|click)\b.*$/i, '').replace(/\s+(logo|icon|badge)$/i, '').trim();
  return s.length <= 30 ? s : '';
}

/**
 * Flat text of an inline subtree (used inside links, emphasis, code and sup/sub).
 * @param {PageNode} n
 * @param {InlineCtx} ctx
 * @returns {string}
 */
function flatText(n, ctx) {
  /** @type {Inline[]} */
  const tmp = [];
  emitList(kidsOf(n), tmp, ctx);
  return tmp.map((i) => (i.t === 'br' ? ' ' : i.t === 'img' ? '' : i.s)).join('');
}

/**
 * @param {PageNode} n
 * @param {Inline[]} out
 * @param {InlineCtx} ctx
 */
function emit(n, out, ctx) {
  if (isText(n)) {
    const s = cleanText(typeof n.text === 'string' ? n.text : '', false);
    if (s) out.push({ t: 'text', s });
    return;
  }
  const tag = tagOf(n);
  const role = roleOf(n);
  if (SKIP_TAGS.has(tag)) return;
  if (tag === 'br') { out.push({ t: 'br' }); return; }
  if (isButton(n) || tag === 'label' || tag === 'legend') return;
  if (tag === 'input' || tag === 'select' || tag === 'textarea' || n.form) return;
  if (tag === 'img' || tag === 'picture') {
    const img = tag === 'img' ? n : kidsOf(n).find((k) => tagOf(k) === 'img');
    const info = img ? ctx.image(img) : null;
    if (info) out.push({ t: 'img', alt: info.alt, src: info.src });
    return;
  }
  if (tag === 'svg') return;
  if (role === 'img' && !ctx.idx.visibleText(n)) {
    const name = nameOf(n);
    if (name) out.push({ t: 'text', s: name });
    return;
  }
  if (tag === 'a') {
    const href = attr(n, 'href');
    const target = href !== undefined ? linkTarget(href, ctx.pageUrl) : '';
    if (!target) { emitList(kidsOf(n), out, ctx); return; }
    const raw = flatText(n, ctx);
    let text = squash(raw);
    if (!text) {
      const img = kidsOf(n).length ? findImage(n, ctx) : null;
      if (img) { out.push({ t: 'img', alt: img.alt, src: img.src }); return; }
      text = nameOf(n) || squash(attr(n, 'title') ?? '');
    }
    if (!text) return;
    // A generated address of hundreds of characters is noise: the text stays, the address goes.
    if (target.length > 300) {
      out.push({ t: 'text', s: (/^\s/.test(raw) ? ' ' : '') + text + (/\s$/.test(raw) ? ' ' : '') });
      return;
    }
    // A space at the edge of the link text separates it from the words around it.
    if (/^\s/.test(raw)) out.push({ t: 'text', s: ' ' });
    out.push({ t: 'link', s: text, href: target });
    if (/\s$/.test(raw)) out.push({ t: 'text', s: ' ' });
    return;
  }
  if (tag === 'strong' || tag === 'b' || tag === 'em' || tag === 'i') {
    if (hasLink(n)) { emitList(kidsOf(n), out, ctx); return; }
    const s = flatText(n, ctx);
    if (s.trim()) out.push({ t: tag === 'strong' || tag === 'b' ? 'strong' : 'em', s });
    else if (s) out.push({ t: 'text', s });
    return;
  }
  if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'tt') {
    const s = flatText(n, ctx);
    if (!s.trim()) return;
    if (/^\s/.test(s)) out.push({ t: 'text', s: ' ' });
    out.push({ t: 'code', s: s.trim() });
    if (/\s$/.test(s)) out.push({ t: 'text', s: ' ' });
    return;
  }
  if (tag === 'sup' || tag === 'sub') {
    const s = squash(flatText(n, ctx));
    if (s) out.push({ t: 'text', s });
    return;
  }
  if (tag === 'math') {
    const tex = mathTex(n, ctx);
    if (tex) out.push({ t: 'text', s: tex });
    return;
  }
  emitList(kidsOf(n), out, ctx);
}

/**
 * MathML: the TeX annotation as `$…$`, else the text (§3.8).
 * @param {PageNode} n
 * @param {InlineCtx} ctx
 * @returns {string}
 */
export function mathTex(n, ctx) {
  /** @type {string} */
  let tex = '';
  const stack = [n];
  while (stack.length && !tex) {
    const c = /** @type {PageNode} */ (stack.pop());
    if (tagOf(c) === 'annotation' && /tex/i.test(attr(c, 'encoding') ?? '')) tex = ctx.idx.text(c);
    else stack.push(...kidsOf(c));
  }
  if (tex) return `$${tex}$`;
  return ctx.idx.text(n);
}

/**
 * @param {PageNode} n
 * @param {InlineCtx} ctx
 * @returns {{ alt: string, src: string }|null}
 */
function findImage(n, ctx) {
  const stack = [...kidsOf(n)];
  while (stack.length) {
    const c = /** @type {PageNode} */ (stack.shift());
    if (tagOf(c) === 'img') return ctx.image(c);
    stack.push(...kidsOf(c));
  }
  return null;
}

/** @param {PageNode} n @returns {boolean} */
function hasLink(n) {
  const stack = [...kidsOf(n)];
  while (stack.length) {
    const c = /** @type {PageNode} */ (stack.pop());
    if (tagOf(c) === 'a' && attr(c, 'href') !== undefined) return true;
    stack.push(...kidsOf(c));
  }
  return false;
}

/**
 * Merges adjacent texts, squashes spaces across items, moves edge spaces out of links and
 * emphasis, trims the run and the spaces around line breaks.
 * @param {Inline[]} items
 * @returns {Inline[]}
 */
export function tidy(items) {
  /** @type {Inline[]} */
  const out = [];
  const pushText = (/** @type {string} */ s) => {
    const last = out[out.length - 1];
    if (last && last.t === 'text') last.s += s;
    else out.push({ t: 'text', s });
  };
  for (const it of items) {
    if (it.t === 'text') { pushText(it.s.replace(/\s+/g, ' ')); continue; }
    if (it.t === 'link' || it.t === 'strong' || it.t === 'em' || it.t === 'code') {
      const raw = it.s.replace(/\s+/g, ' ');
      const lead = /^\s/.test(raw);
      const trail = /\s$/.test(raw);
      const s = raw.trim();
      if (lead) pushText(' ');
      if (s) out.push(it.t === 'link' ? { t: 'link', s, href: it.href } : { t: it.t, s });
      if (trail) pushText(' ');
      continue;
    }
    out.push(it);
  }
  // Squash double spaces across item borders, trim around breaks and at the ends.
  for (let i = 0; i < out.length; i++) {
    const it = out[i];
    if (it.t !== 'text') continue;
    it.s = it.s.replace(/ {2,}/g, ' ');
    const prev = out[i - 1];
    if (!prev || prev.t === 'br') it.s = it.s.replace(/^ /, '');
    else if (prev.t === 'text' && prev.s.endsWith(' ')) it.s = it.s.replace(/^ /, '');
    const next = out[i + 1];
    if (!next || next.t === 'br') it.s = it.s.replace(/ $/, '');
  }
  const cleaned = out.filter((i) => !(i.t === 'text' && i.s === ''));
  while (cleaned.length && cleaned[0].t === 'br') cleaned.shift();
  while (cleaned.length && cleaned[cleaned.length - 1].t === 'br') cleaned.pop();
  // Never two breaks in a row.
  return cleaned.filter((it, i) => !(it.t === 'br' && cleaned[i - 1]?.t === 'br'));
}

/**
 * Plain text of inline content (no markup).
 * @param {Inline[]} inl
 * @returns {string}
 */
export function plainText(inl) {
  return inl.map((i) => (i.t === 'br' ? '\n' : i.t === 'img' ? '' : i.s)).join('');
}

// ---------------------------------------------------------------------------------------------
// Escaping (render side)

/**
 * Escapes Markdown that page text would otherwise start: emphasis, links, table pipes.
 * Line-start escaping is separate (escapeLineStart).
 * @param {string} s
 * @param {boolean} [inTable]
 * @returns {string}
 */
export function escapeText(s, inTable = false) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    const next = s[i + 1] ?? '';
    const prev = s[i - 1] ?? '';
    if (ch === '*' && next && !/\s/.test(next) && s.indexOf('*', i + 1) > i) {
      out += '\\*';
    } else if (ch === '_' && next && !/\s/.test(next) && !/[\p{L}\p{N}]/u.test(prev)
      && s.indexOf('_', i + 1) > i) {
      out += '\\_';
    } else if (ch === '[' && /^\[[^\]]*\](\(|\[|:)/.test(s.slice(i))) {
      out += '\\[';
    } else if (ch === '|' && inTable) {
      out += '\\|';
    } else {
      out += ch;
    }
  }
  return out;
}

/**
 * Escapes the start of a line that Markdown would read as a block marker (§3.2).
 * @param {string} line
 * @returns {string}
 */
export function escapeLineStart(line) {
  if (/^([-*_=])[ \t]*(\1[ \t]*){2,}$/.test(line)) return '\\' + line;
  if (/^#{1,6}(\s|$)/.test(line)) return '\\' + line;
  if (/^>/.test(line)) return '\\' + line;
  if (/^[-+*](\s|$)/.test(line)) return '\\' + line;
  if (/^\d{1,9}[.)](\s|$)/.test(line)) return line.replace(/^(\d{1,9})([.)])/, '$1\\$2');
  if (/^`{3,}[^`]*$/.test(line) || /^~{3,}/.test(line)) return '\\' + line;
  return line;
}

/**
 * A code span with a fence one longer than the longest backtick run inside (§3.2).
 * @param {string} s
 * @returns {string}
 */
export function codeSpan(s) {
  const runs = s.match(/`+/g) ?? [];
  const longest = runs.reduce((m, r) => Math.max(m, r.length), 0);
  const fence = '`'.repeat(longest + 1);
  const pad = s.startsWith('`') || s.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${s}${pad}${fence}`;
}

/**
 * @param {string} url
 * @returns {string} safe inside `(…)`
 */
export function escapeUrl(url) {
  return url.replace(/[\s()<>]/g, (c) => encodeURIComponent(c).replace(/[()]/g, (p) => (p === '(' ? '%28' : '%29')));
}

/**
 * @typedef {Object} InlineRenderOpts
 * @property {boolean} links
 * @property {boolean} images
 * @property {boolean} [inTable]
 * @property {(s: string) => string} str   secret hiding applied to every page string
 */

/**
 * Renders inline content to Markdown (line-start escaping not included).
 * @param {Inline[]} inl
 * @param {InlineRenderOpts} o
 * @returns {string}
 */
export function renderInline(inl, o) {
  let out = '';
  for (const i of inl) {
    switch (i.t) {
      case 'text': out += escapeText(o.str(i.s), o.inTable); break;
      case 'br': out += o.inTable ? ' / ' : '\n'; break;
      case 'code': out += codeSpan(o.str(i.s)).replace(/\|/g, o.inTable ? '\\|' : '|'); break;
      case 'strong': out += `**${escapeText(o.str(i.s), o.inTable)}**`; break;
      case 'em': out += `*${escapeText(o.str(i.s), o.inTable)}*`; break;
      case 'img': {
        const alt = o.str(i.alt);
        if (o.images && i.src) out += `![${escapeLinkText(alt, o.inTable)}](${escapeUrl(o.str(i.src))})`;
        else if (alt) out += `[Image: ${escapeLinkText(alt, o.inTable)}]`;
        break;
      }
      case 'link': {
        const text = o.str(i.s);
        const href = o.str(i.href);
        if (!o.links || !href) { out += escapeText(text, o.inTable); break; }
        if (text === href) out += `<${escapeUrl(href)}>`;
        else out += `[${escapeLinkText(text, o.inTable)}](${escapeUrl(href)})`;
        break;
      }
      default: break;
    }
  }
  return out;
}

/**
 * @param {string} s
 * @param {boolean} [inTable]
 * @returns {string}
 */
function escapeLinkText(s, inTable = false) {
  return escapeText(s, inTable).replace(/\\?\[/g, '\\[').replace(/\]/g, '\\]');
}
