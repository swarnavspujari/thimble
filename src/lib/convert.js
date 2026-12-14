// @ts-check
// Public entry points of the text engine (contracts.md section 10): convertPage, renderMarkdown.

import { Builder } from './doc.js';
import { stitchFrames } from './frames.js';
import { buildFrontMatter, productInfo } from './meta.js';
import { renderDoc } from './render.js';
import { AI_WARNING, detectAiInstructions } from './instructions.js';
import { plainText } from './inline.js';
import { TreeIndex, attr, classTokens, find, isNode, isText, kidsOf, nameOf, roleOf, tagOf, walk } from './tree.js';
import { squash } from './text.js';
import { WARN } from '../shared/errors.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('../shared/types.js').FrameSnapshot} FrameSnapshot */
/** @typedef {import('../shared/types.js').PartSnapshot} PartSnapshot */
/** @typedef {import('../shared/types.js').ConvertOptions} ConvertOptions */
/** @typedef {import('../shared/types.js').ConvertResult} ConvertResult */
/** @typedef {import('../shared/types.js').RenderResult} RenderResult */
/** @typedef {import('../shared/types.js').RenderOptions} RenderOptions */
/** @typedef {import('../shared/types.js').Doc} Doc */
/** @typedef {import('../shared/types.js').Block} Block */

const DEFAULT_RENDER = Object.freeze({ links: true, images: true, frontMatter: true, hideSecrets: true });

/**
 * Converts page trees to the clean text. Never throws: odd input gives an empty result.
 * @param {FrameSnapshot[]|[PartSnapshot]} input  frames (top first) for 'page'; one PartSnapshot for 'part'
 * @param {ConvertOptions} opts
 * @returns {ConvertResult}
 */
export function convertPage(input, opts) {
  try {
    return convert(input, opts);
  } catch {
    const doc = { meta: {}, blocks: [], notes: [] };
    return {
      doc,
      render: renderDoc(doc, opts?.render ?? DEFAULT_RENDER),
      warnings: [],
      gather: null,
      counts: { tables: 0, rows: 0, images: 0, links: 0, framesUnreadable: 0 },
    };
  }
}

/**
 * Re-renders a stored Doc with other toggles (result page).
 * @param {Doc} doc
 * @param {RenderOptions} render
 * @returns {RenderResult}
 */
export function renderMarkdown(doc, render) {
  try {
    return renderDoc(doc, render ?? DEFAULT_RENDER);
  } catch {
    return renderDoc({ meta: {}, blocks: [], notes: [] }, DEFAULT_RENDER);
  }
}

/**
 * @param {FrameSnapshot[]|[PartSnapshot]} input
 * @param {ConvertOptions} opts
 * @returns {ConvertResult}
 */
function convert(input, opts) {
  const mode = opts?.mode === 'part' ? 'part' : 'page';
  const list = Array.isArray(input) ? input.filter(isNode) : [];
  /** @type {Set<string>} */
  const warnings = new Set();
  /** @param {string} code */
  const warn = (code) => { warnings.add(code); };

  /** @type {{ node: PageNode, label: string }[]} */
  let roots = [];
  /** @type {any} */
  let meta = {};
  /** @type {any} */
  let stats = {};
  /** @type {{ width: number, height: number }} */
  let viewport = { width: 1280, height: 800 };
  /** @type {import('../shared/types.js').GatherHint|null} */
  let gather = null;
  let framesUnreadable = 0;

  const first = /** @type {any} */ (list[0]);
  if (first && Array.isArray(first.parts)) {
    const part = /** @type {PartSnapshot} */ (first);
    const labels = Array.isArray(part.labels) ? part.labels : opts?.partLabels ?? [];
    roots = part.parts.filter(isNode).map((node, i) => ({ node, label: String(labels[i] ?? opts?.partLabels?.[i] ?? '') }));
    meta = part.meta ?? {};
    stats = part.stats ?? {};
    viewport = part.viewport ?? viewport;
  } else {
    const frames = /** @type {FrameSnapshot[]} */ (list);
    const top = frames.find((f) => f.top) ?? frames[0];
    const stitched = stitchFrames(frames);
    framesUnreadable = stitched.framesUnreadable;
    roots = [{ node: stitched.root, label: String(opts?.partLabels?.[0] ?? '') }];
    meta = top?.meta ?? {};
    stats = top?.stats ?? {};
    viewport = top?.viewport ?? viewport;
    gather = top?.gather ?? null;
  }
  framesUnreadable = Math.max(framesUnreadable, Number(stats?.framesUnreadable) || 0);
  const pageUrl = typeof meta?.url === 'string' ? meta.url : '';
  const product = productInfo(meta);

  /** @type {Block[][]} */
  const partBlocks = [];
  /** @type {TreeIndex|null} */
  let firstIdx = null;
  for (const r of roots) {
    const env = { mode, pageUrl, viewport, product, warn };
    let builder = new Builder(r.node, /** @type {any} */ (env));
    let blocks = builder.build();
    if (mode === 'page' && !hasWords(blocks)) {
      builder = new Builder(r.node, /** @type {any} */ ({ ...env, chromeOnly: true }));
      blocks = builder.build();
    }
    firstIdx ??= builder.idx;
    partBlocks.push(blocks);
  }

  // Front matter facts from the tree.
  const topRoot = roots[0]?.node ?? { tag: 'body', ref: 0 };
  const idx = firstIdx ?? new TreeIndex(topRoot);
  const h1 = idx.h1s[0];
  const partLabel = mode === 'part'
    ? (roots.length > 1 ? `${roots.length} parts` : roots[0]?.label ?? '')
    : '';

  /** @type {Block[]} */
  let blocks;
  if (roots.length > 1) {
    blocks = partBlocks.map((b, i) => /** @type {Block} */ ({ k: 'part', label: roots[i].label, index: i + 1, blocks: finish(b, mode) }));
  } else {
    blocks = finish(partBlocks[0] ?? [], mode);
  }

  if (mode === 'page') blocks = titleFirst(blocks);
  const flagged = wrapInstructions(blocks);
  blocks = flagged.blocks;
  const front = buildFrontMatter({
    meta,
    clippedAt: String(opts?.clippedAt ?? ''),
    h1: h1 ? idx.text(h1) : '',
    navBreadcrumb: navBreadcrumb(topRoot, idx),
    headingTime: headingTime(h1 ?? null, idx),
    part: partLabel,
    warning: flagged.any || detectAiInstructions(String(meta?.title ?? '')) ? AI_WARNING : '',
  });
  if (flagged.any || front.fm.warning) warn(WARN.AI_INSTRUCTIONS);
  if (mode === 'page' && typeof front.fm.site === 'string') blocks = dropTagline(blocks, front.fm.site);
  if (mode === 'page' && front.title && hasWords(blocks) && !blocks.some((b) => b.k === 'heading' && b.level === 1)) {
    blocks.unshift({ k: 'heading', level: 1, inl: [{ t: 'text', s: front.title }] });
  }

  /** @type {string[]} */
  const notes = [];
  if (stats?.truncated === true) {
    notes.push('Thimble stopped reading here: the page is very large.');
    warn(WARN.TRUNCATED);
  }
  if (framesUnreadable > 0) warn(WARN.FRAMES_UNREADABLE);
  const canvasArea = Number(stats?.canvasArea) || 0;
  const viewportArea = Number(stats?.viewportArea) || (viewport.width * viewport.height) || 0;
  if (viewportArea > 0 && canvasArea > 0.5 * viewportArea) warn(WARN.CANVAS);
  if (gather) warn(WARN.ROWS_OFFSCREEN);

  /** @type {Doc} */
  const doc = { meta: front.fm, blocks, notes };
  const render = renderDoc(doc, opts?.render ?? DEFAULT_RENDER);
  for (const w of render.warnings) warnings.add(w);
  return {
    doc,
    render,
    warnings: [...warnings],
    gather,
    counts: { ...countDoc(blocks), framesUnreadable },
  };
}

/**
 * The site's tagline under the title ("From Wikipedia, the free encyclopedia"): a short line near
 * the top that names the site and says nothing else of the page. The site is in the front matter.
 * @param {Block[]} blocks
 * @param {string} site
 * @returns {Block[]}
 */
function dropTagline(blocks, site) {
  const name = site.trim().toLowerCase();
  if (name.length < 3) return blocks;
  const h1 = blocks.findIndex((b) => b.k === 'heading' && b.level === 1);
  const from = Math.max(0, h1 + 1);
  return blocks.filter((b, i) => {
    if (i < from || i > from + 2 || b.k !== 'para' || b.inl.some((x) => x.t === 'link')) return true;
    const t = plainText(b.inl).trim();
    return !(t.length <= 80 && t.toLowerCase().includes(name) && t.toLowerCase() !== name);
  });
}

/**
 * A gallery before the title (product pages): the title comes first, then the pictures; a run of
 * pictures with the same alt text becomes one picture with a list of addresses.
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
function titleFirst(blocks) {
  const at = blocks.findIndex((b) => b.k === 'heading' && b.level === 1);
  let out = blocks;
  if (at > 0 && blocks.slice(0, at).every((b) => b.k === 'image' || b.k === 'media')) {
    // The product facts right under the title move with it.
    const end = blocks[at + 1]?.k === 'kv' ? at + 2 : at + 1;
    out = [...blocks.slice(at, end), ...blocks.slice(0, at), ...blocks.slice(end)];
  }
  /** @type {Block[]} */
  const merged = [];
  for (const b of out) {
    const prev = merged[merged.length - 1];
    if (b.k === 'image' && b.alt && !b.caption && prev?.k === 'image' && prev.alt === b.alt && !prev.caption) {
      if (b.src && b.src !== prev.src && !(prev.more ?? []).includes(b.src)) {
        merged[merged.length - 1] = { ...prev, more: [...(prev.more ?? []), b.src] };
      }
      continue;
    }
    merged.push(b);
  }
  return merged;
}

/**
 * Dedupes (page mode) and drops empty headings.
 * @param {Block[]} blocks
 * @param {'page'|'part'} mode
 * @returns {Block[]}
 */
function finish(blocks, mode) {
  let out = blocks;
  if (mode === 'page') out = dedupe(out);
  return cleanHeadings(out);
}

/** @param {Block[]} blocks @returns {boolean} */
function hasWords(blocks) {
  return blocks.some((b) => b.k !== 'heading' && b.k !== 'canvas' && b.k !== 'frame' && blockPlain(b).trim() !== '');
}

/**
 * Plain text of a block (for duplicate and instruction checks).
 * @param {Block} b
 * @returns {string}
 */
export function blockPlain(b) {
  switch (b.k) {
    case 'heading': case 'para': return plainText(b.inl);
    case 'list': return b.items.map((i) => i.blocks.map(blockPlain).join('\n')).join('\n');
    case 'table': return [b.caption ?? '', b.head.join(' '), ...b.rows.map((r) => r.map(plainText).join(' '))].join('\n');
    case 'kv': return b.pairs.map((p) => `${p.key}: ${plainText(p.value)}`).join('\n');
    case 'code': return b.text;
    case 'quote': case 'warn': case 'part': return b.blocks.map(blockPlain).join('\n');
    case 'image': return `${b.alt} ${b.caption ?? ''}`;
    case 'media': case 'frame': return b.title;
    case 'form': return b.fields.map((f) => `${f.label}: ${f.value}`).join('\n');
    default: return '';
  }
}

/**
 * §5.1 rule 5: a block whose text equals an earlier block's text is a duplicate.
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
function dedupe(blocks) {
  /** @type {Set<string>} */
  const seen = new Set();
  return blocks.filter((b) => {
    if (b.k === 'heading' || b.k === 'rule') return true;
    if (b.k === 'image') {
      const key = 'img:' + b.src;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }
    const key = squash(blockPlain(b));
    if (key.length < 20) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Empty headings and headings followed by nothing (until a heading of the same or a higher
 * level) are dropped (§3.1).
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
function cleanHeadings(blocks) {
  /** @type {Block[]} */
  const rev = [];
  for (let i = blocks.length - 1; i >= 0; i--) {
    const b = blocks[i];
    if (b.k === 'heading') {
      if (!plainText(b.inl).trim()) continue;
      const next = rev[rev.length - 1];
      if (!next || (next.k === 'heading' && next.level <= b.level)) continue;
    }
    rev.push(b);
  }
  return rev.reverse();
}

/**
 * Wraps blocks with text aimed at AI tools in a ⚠ note quote (§5.4). Consecutive ones merge.
 * @param {Block[]} blocks
 * @returns {{ blocks: Block[], any: boolean }}
 */
function wrapInstructions(blocks) {
  let any = false;
  /** @type {Block[]} */
  const out = [];
  for (const b of blocks) {
    if (b.k === 'part') {
      const inner = wrapInstructions(b.blocks);
      any = any || inner.any;
      out.push({ ...b, blocks: inner.blocks });
      continue;
    }
    if (detectAiInstructions(blockPlain(b))) {
      any = true;
      const last = out[out.length - 1];
      if (last && last.k === 'warn') last.blocks.push(b);
      else out.push({ k: 'warn', blocks: [b] });
      continue;
    }
    out.push(b);
  }
  return { blocks: out, any };
}

/**
 * @param {Block[]} blocks
 * @returns {{ tables: number, rows: number, images: number, links: number }}
 */
function countDoc(blocks) {
  const c = { tables: 0, rows: 0, images: 0, links: 0 };
  /** @param {import('../shared/types.js').Inline[]} inl */
  const inl = (inl) => {
    for (const i of inl) {
      if (i.t === 'link') c.links++;
      if (i.t === 'img') c.images++;
    }
  };
  /** @param {Block} b */
  const visit = (b) => {
    switch (b.k) {
      case 'heading': case 'para': inl(b.inl); break;
      case 'table': c.tables++; c.rows += b.rows.length; b.rows.forEach((r) => r.forEach(inl)); break;
      case 'kv': b.pairs.forEach((p) => inl(p.value)); break;
      case 'image': c.images += 1 + (b.more?.length ?? 0); break;
      case 'list': b.items.forEach((i) => i.blocks.forEach(visit)); break;
      case 'quote': case 'warn': case 'part': b.blocks.forEach(visit); break;
      default: break;
    }
  };
  blocks.forEach(visit);
  return c;
}

/**
 * Breadcrumb from a nav named "breadcrumb", current page excluded (§2).
 * @param {PageNode} root
 * @param {TreeIndex} idx
 * @returns {string}
 */
function navBreadcrumb(root, idx) {
  const nav = find(root, (n) => !isText(n) && (roleOf(n) === 'navigation' || tagOf(n) === 'nav')
    && (/breadcrumb/i.test(nameOf(n)) || classTokens(n).some((t) => /breadcrumb/i.test(t))));
  if (!nav) return '';
  /** @type {{ text: string, link: boolean, current: boolean }[]} */
  const items = [];
  /** @type {PageNode[]} */
  const li = [];
  walk(nav, (n) => {
    if (isText(n)) return false;
    if (tagOf(n) === 'li') { li.push(n); return false; }
    return true;
  });
  const units = li.length ? li : kidsOf(nav).filter((k) => !isText(k));
  for (const u of units) {
    const text = idx.text(u);
    if (!text) continue;
    const link = find(u, (c) => !isText(c) && tagOf(c) === 'a' && attr(c, 'href') !== undefined) !== null;
    const current = find(u, (c) => !isText(c) && attr(c, 'aria-current') !== undefined) !== null;
    items.push({ text, link, current });
  }
  const kept = items.filter((it, i) => !it.current && !(i === items.length - 1 && !it.link));
  return kept.map((i) => i.text).join(' / ');
}

/**
 * First `<time datetime>` in the main heading's section.
 * @param {PageNode|null} h1
 * @param {TreeIndex} idx
 * @returns {string}
 */
function headingTime(h1, idx) {
  if (!h1) return '';
  /** @type {PageNode|null} */
  let section = idx.parentOf(h1);
  while (section && !['article', 'section', 'main', 'header', 'body'].includes(tagOf(section))) section = idx.parentOf(section);
  if (!section) return '';
  const t = find(section, (c) => !isText(c) && tagOf(c) === 'time' && !!attr(c, 'datetime'));
  return t ? squash(attr(t, 'datetime') ?? '') : '';
}
