// @ts-check
// Doc → clean text (GitHub-flavoured Markdown): output-format.md §2–§5.

import { escapeLineStart, escapeText, escapeUrl, renderInline } from './inline.js';
import { frontMatterBlock } from './yaml.js';
import { AI_NOTE } from './instructions.js';
import { estimateTokens, formatCount, wordCount } from './text.js';
import { SECRET_HINT, hideSecretsInText } from '../shared/secrets.js';
import { LIMITS } from '../shared/constants.js';
import { WARN } from '../shared/errors.js';

/** @typedef {import('../shared/types.js').Doc} Doc */
/** @typedef {import('../shared/types.js').Block} Block */
/** @typedef {import('../shared/types.js').Inline} Inline */
/** @typedef {import('../shared/types.js').RenderOptions} RenderOptions */
/** @typedef {import('../shared/types.js').RenderResult} RenderResult */

/**
 * @typedef {Object} Ctx
 * @property {RenderOptions} opts
 * @property {(s: string) => string} str
 */

/** Cheap test before running every SECRET_PATTERNS regex (and the address check): each needs one of these. */
const MAYBE_SECRET = SECRET_HINT;

const KNOWN_PLAYERS = /(youtube|youtu\.be|vimeo|loom|wistia)/i;

/** @param {string} url @returns {string} */
function hostOf(url) {
  try { return new URL(url).host; } catch { return ''; }
}

/**
 * @param {Inline[]} inl
 * @param {Ctx} c
 * @param {{ inTable?: boolean, oneLine?: boolean }} [o]
 * @returns {string}
 */
function inline(inl, c, o = {}) {
  const s = renderInline(inl, {
    links: c.opts.links, images: c.opts.images, inTable: o.inTable === true, str: c.str,
  });
  return o.oneLine ? s.replace(/\n/g, ' / ') : s;
}

/**
 * Paragraph lines with line-start escaping (§3.2).
 * @param {Inline[]} inl
 * @param {Ctx} c
 * @returns {string}
 */
function paragraph(inl, c) {
  return inline(inl, c).split('\n').map((l) => escapeLineStart(l.trim())).join('\n');
}

/**
 * @param {string} text
 * @param {number} width
 * @returns {string} every line but the first indented by `width` spaces
 */
function indentRest(text, width) {
  const pad = ' '.repeat(width);
  return text.split('\n').map((l, i) => (i === 0 || l === '' ? l : pad + l)).join('\n');
}

/**
 * @param {string} text
 * @returns {string} each line quoted
 */
function quote(text) {
  return text.split('\n').map((l) => (l ? `> ${l}` : '>')).join('\n');
}

/**
 * @param {{ key: string, value: Inline[] }} p
 * @param {Ctx} c
 * @returns {string}
 */
function kvLine(p, c) {
  const value = inline(p.value, c, { oneLine: true }).trim();
  const key = escapeText(c.str(p.key)).replace(/\*/g, '\\*');
  return `- **${key}:**${value ? ' ' + value : ''}`;
}

/**
 * @param {Block[]} blocks
 * @param {Ctx} c
 * @returns {string}
 */
function blocksText(blocks, c) {
  /** @type {string[]} */
  const parts = [];
  blocks.forEach((b) => {
    const s = block(b, c);
    if (s) parts.push(s);
  });
  return parts.join('\n\n');
}

/**
 * @param {Block} b
 * @param {Ctx} c
 * @returns {string}
 */
export function block(b, c) {
  switch (b.k) {
    case 'heading': {
      const text = inline(b.inl, c).replace(/\n/g, ' ').trim();
      return text ? `${'#'.repeat(Math.min(6, Math.max(1, b.level)))} ${text}` : '';
    }
    case 'para':
      return paragraph(b.inl, c);
    case 'list':
      return list(b, c);
    case 'table':
      return table(b, c);
    case 'kv': {
      const lines = b.pairs.map((p) => kvLine(p, c));
      if (b.title) lines.unshift(`**${escapeText(c.str(b.title))}**`, '');
      return lines.join('\n');
    }
    case 'code': {
      const text = c.str(b.text);
      const runs = text.match(/`+/g) ?? [];
      const fence = '`'.repeat(Math.max(3, runs.reduce((m, r) => Math.max(m, r.length), 0) + 1));
      const lang = /^[\w+#.-]{1,30}$/.test(b.lang) ? b.lang : '';
      return `${fence}${lang}\n${text}\n${fence}`;
    }
    case 'quote': {
      const inner = blocksText(b.blocks, c);
      return inner ? quote(inner) : '';
    }
    case 'image': {
      const alt = c.str(b.alt);
      let s = '';
      const more = (b.more ?? []).filter(Boolean);
      if (c.opts.images && b.src) {
        // A run of pictures with the same alt text: one picture, then the other addresses.
        /** @type {Inline[]} */
        const run = [{ t: 'img', alt: b.alt, src: b.src }];
        for (const src of more) run.push({ t: 'text', s: ' ' }, { t: 'img', alt: '', src });
        s = renderInline(run, { links: true, images: true, str: c.str });
      } else if (alt) s = `[Image: ${escapeText(alt)}${more.length ? ` (${more.length + 1} pictures)` : ''}]`;
      if (b.caption) s += (s ? '\n' : '') + `*${escapeText(c.str(b.caption))}*`;
      return s;
    }
    case 'media': {
      const label = `${b.kind === 'audio' ? 'Audio' : b.kind === 'embed' ? 'Embedded video' : 'Video'}: ${escapeText(c.str(b.title))}`;
      return c.opts.links && b.src ? `[${label}](${escapeUrl(c.str(b.src))})` : `[${label}]`;
    }
    case 'frame': {
      const host = hostOf(b.src);
      if (host && KNOWN_PLAYERS.test(host)) {
        const label = `Embedded video: ${escapeText(c.str(b.title || host))}`;
        return c.opts.links ? `[${label}](${escapeUrl(c.str(b.src))})` : `[${label}]`;
      }
      return `[Embedded part from ${host || 'another site'}: Thimble can't read it]`;
    }
    case 'canvas':
      return `[Picture drawn by the page, ${b.width} × ${b.height}, no text]`;
    case 'form':
      return form(b, c);
    case 'rule':
      return '---';
    case 'warn': {
      const inner = blocksText(b.blocks, c);
      return quote(`${AI_NOTE}\n\n${inner}`);
    }
    case 'part': {
      // Several parts read as one text with a light break between them (§5.6).
      const inner = blocksText(b.blocks, c);
      return b.index > 1 ? (inner ? `---\n\n${inner}` : '---') : inner;
    }
    default:
      return '';
  }
}

/**
 * @param {Extract<Block, { k: 'list' }>} b
 * @param {Ctx} c
 * @returns {string}
 */
function list(b, c) {
  const reversed = b.reversed === true;
  const start = Number.isFinite(b.start) ? b.start : 1;
  /** @type {string[]} */
  const lines = [];
  b.items.forEach((item, i) => {
    let marker = b.ordered ? `${reversed ? start - i : start + i}.` : '-';
    const width = marker.length + 1;
    if (item.task) marker = `- [${item.checked ? 'x' : ' '}]`;
    /** @type {string[]} */
    const parts = [];
    item.blocks.forEach((ib, j) => {
      const s = block(ib, c);
      if (!s) return;
      if (parts.length) parts.push(ib.k === 'list' && item.blocks[j - 1]?.k === 'para' ? '\n' : '\n\n');
      parts.push(s);
    });
    const body = parts.join('');
    lines.push(indentRest(`${marker}${body ? ' ' + body : ''}`, item.task ? 2 : width));
  });
  return lines.join('\n');
}

/**
 * @param {Extract<Block, { k: 'table' }>} b
 * @param {Ctx} c
 * @returns {string}
 */
function table(b, c) {
  const width = b.head.length;
  if (!width) return '';
  const head = b.head.map((h) => escapeText(c.str(h), true).replace(/\n/g, ' ') || ' ');
  const lines = [`| ${head.join(' | ')} |`, `|${'---|'.repeat(width)}`];
  for (const row of b.rows) {
    /** @type {string[]} */
    const cells = [];
    for (let i = 0; i < width; i++) {
      const s = inline(row[i] ?? [], c, { inTable: true }).replace(/\n/g, ' / ').trim();
      cells.push(s || '—');
    }
    lines.push(`| ${cells.join(' | ')} |`);
  }
  let out = lines.join('\n');
  if (b.caption) out = `**${escapeText(c.str(b.caption))}**\n\n${out}`;
  if (b.note) out += `\n\n*${escapeText(c.str(b.note))}*`;
  return out;
}

/**
 * @param {Extract<Block, { k: 'form' }>} b
 * @param {Ctx} c
 * @returns {string}
 */
function form(b, c) {
  /** @type {string[]} */
  const lines = [];
  /** @type {string[]} */
  const quotes = [];
  for (const f of b.fields) {
    const label = escapeText(c.str(f.label || 'Field')).replace(/\*/g, '\\*');
    if (f.kind === 'checkbox' || f.kind === 'radio') {
      lines.push(`- [${f.checked ? 'x' : ' '}] ${escapeLineStart(label)}`);
      continue;
    }
    const value = c.str(f.value);
    if (f.kind === 'textarea' && value.length > 300) {
      lines.push(`- **${label}:** (below)`);
      quotes.push(quote(value.split('\n').map((l) => escapeLineStart(escapeText(l))).join('\n')));
      continue;
    }
    lines.push(`- **${label}:** ${escapeText(value.replace(/\s*\n\s*/g, ' / '))}`);
  }
  let out = lines.join('\n');
  if (quotes.length) out += '\n\n' + quotes.join('\n\n');
  if (b.title) out = `## ${escapeText(c.str(b.title))}\n\n${out}`;
  return out;
}

/**
 * Renders a Doc with the given toggles.
 * @param {Doc} doc
 * @param {RenderOptions} opts
 * @returns {RenderResult}
 */
export function renderDoc(doc, opts) {
  const o = {
    links: opts?.links !== false, images: opts?.images !== false,
    frontMatter: opts?.frontMatter !== false, hideSecrets: opts?.hideSecrets !== false,
  };
  let secrets = 0;
  /** @param {string} s @returns {string} */
  const str = (s) => {
    const v = typeof s === 'string' ? s : '';
    if (!o.hideSecrets || !v || !MAYBE_SECRET.test(v)) return v;
    const r = hideSecretsInText(v);
    secrets += r.count;
    return r.text;
  };
  /** @type {Ctx} */
  const c = { opts: o, str };
  /** @type {Set<string>} */
  const warnings = new Set();

  const blocks = Array.isArray(doc?.blocks) ? doc.blocks : [];
  const notes = Array.isArray(doc?.notes) ? doc.notes : [];
  /** @type {string[]} */
  const parts = [];
  let words = 0;
  for (const b of blocks) {
    const s = block(b, c);
    if (!s) continue;
    parts.push(s);
    if (b.k !== 'canvas' && b.k !== 'frame') words += wordCount(s);
  }

  let fm = '';
  if (o.frontMatter && doc?.meta && Object.keys(doc.meta).length) {
    /** @type {import('../shared/types.js').FrontMatter} */
    const safe = {};
    for (const [k, v] of Object.entries(doc.meta)) {
      if (typeof v === 'string') safe[k] = str(v);
      else if (v && typeof v === 'object') {
        /** @type {Record<string, string>} */
        const inner = {};
        for (const [ik, iv] of Object.entries(v)) if (typeof iv === 'string') inner[ik] = str(iv);
        safe[k] = inner;
      }
    }
    fm = frontMatterBlock(safe) + '\n';
  }

  const tail = notes.map((n) => `*${escapeText(str(n))}*`);
  const stopNote = `*Thimble stopped here: the page is longer than ${formatCount(LIMITS.maxOutputChars)} characters.*`;
  let body = '';
  let cut = false;
  const budget = LIMITS.maxOutputChars - fm.length - stopNote.length - tail.join('\n\n').length - 8;
  for (const p of parts) {
    const next = body ? `${body}\n\n${p}` : p;
    if (next.length > budget) { cut = true; break; }
    body = next;
  }
  const endParts = [body, ...(cut ? [stopNote] : []), ...tail].filter(Boolean);
  if (cut) warnings.add(WARN.TRUNCATED);
  body = endParts.join('\n\n');
  body = tidyText(body);
  const text = (fm + body).replace(/\n*$/, '') + '\n';
  const tokens = estimateTokens(text);
  if (tokens > LIMITS.longTokens) warnings.add(WARN.LONG);
  if (secrets > 0) warnings.add(WARN.SECRETS_HIDDEN);
  return {
    text,
    words: cut ? wordCount(body) : words,
    tokens,
    secretsHidden: secrets,
    warnings: [...warnings],
  };
}

/**
 * Trailing spaces removed and never more than one blank line, outside code fences (§1.5).
 * @param {string} s
 * @returns {string}
 */
function tidyText(s) {
  const lines = s.split('\n');
  /** @type {string[]} */
  const out = [];
  /** @type {string|null} */
  let fence = null;
  for (const line of lines) {
    const m = /^(?:> )*(`{3,})/.exec(line);
    if (fence === null && m) fence = m[1];
    else if (fence !== null && m && m[1].length >= fence.length && line.replace(/^(?:> )*/, '').trim() === m[1]) {
      out.push(line);
      fence = null;
      continue;
    }
    if (fence !== null) { out.push(line); continue; }
    const t = line.replace(/[ \t]+$/, '');
    if (t === '' && out.length && out[out.length - 1] === '') continue;
    out.push(t);
  }
  return out.join('\n').replace(/^\n+/, '');
}

