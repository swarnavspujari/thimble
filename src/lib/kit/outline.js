// @ts-check
// page-outline.yaml (output-format.md §7.4): a Playwright-style role/name outline with refs, and a
// ref table. Also turns the accessibility tree of a cross-origin frame into outline nodes.

import { yamlQuote } from './format.js';

export const MAX_OUTLINE_LINES = 20_000;
const MAX_TEXT = 120;
const MAX_NAME = 200;

/**
 * One node of the outline, as the kit probe builds it (and axToOutline for frames).
 * @typedef {Object} OutlineNode
 * @property {string} [role]
 * @property {string} [name]
 * @property {string} [text]       a text-only block
 * @property {string} [value]      form value
 * @property {number} [ref]        becomes "e<ref>"
 * @property {string[]} [states]   "checked", "level=1", "rows=8", "struck" ...
 * @property {string} [note]       e.g. "cross-origin, from widget.example.net"
 * @property {OutlineNode[]} [kids]
 */

/** @typedef {{ ref: number, css: string, role: string, box: number[] }} RefInfo */
/** @typedef {import('./redact.js').Redactor} Redactor */

/**
 * @param {OutlineNode[]} roots
 * @param {RefInfo[]} refs
 * @param {Redactor} redactor
 * @param {number} [maxLines]
 * @returns {{ text: string, nodes: number, lines: number, cut: boolean }}
 */
export function renderOutline(roots, refs, redactor, maxLines = MAX_OUTLINE_LINES) {
  /** @type {string[]} */
  const lines = ['outline:'];
  let nodes = 0;
  let cut = false;
  /** @type {{ node: OutlineNode, depth: number }[]} */
  const stack = [];
  for (let i = roots.length - 1; i >= 0; i--) {
    const root = roots[i];
    if (root) stack.push({ node: root, depth: 1 });
  }
  const budget = maxLines - 2 - Math.min(refs.length, Math.floor(maxLines / 2));
  while (stack.length > 0) {
    const item = /** @type {{ node: OutlineNode, depth: number }} */ (stack.pop());
    if (lines.length >= budget) {
      cut = true;
      break;
    }
    const { node, depth } = item;
    lines.push(`${'  '.repeat(depth)}- ${nodeLine(node, redactor)}`);
    nodes++;
    const kids = node.kids ?? [];
    for (let i = kids.length - 1; i >= 0; i--) {
      const kid = kids[i];
      if (kid) stack.push({ node: kid, depth: depth + 1 });
    }
  }
  if (lines.length === 1) lines[0] = 'outline: []';
  const refLines = ['refs:'];
  for (const r of refs) {
    if (lines.length + refLines.length >= maxLines - 1) {
      cut = true;
      break;
    }
    const box = Array.isArray(r.box) ? r.box.map((n) => Math.round(Number(n) || 0)).join(', ') : '';
    refLines.push(`  e${r.ref}: { css: ${yamlQuote(redactor.text(r.css))}, role: ${yamlQuote(redactor.text(r.role), 300)}, box: [${box}] }`);
  }
  if (refLines.length === 1) refLines[0] = 'refs: {}';
  const all = [...lines, ...refLines];
  if (cut) all.push(`# cut at ${maxLines.toLocaleString('en-US')} lines`);
  return { text: `${all.join('\n')}\n`, nodes, lines: all.length, cut };
}

/**
 * @param {OutlineNode} node
 * @param {Redactor} redactor
 * @returns {string}
 */
function nodeLine(node, redactor) {
  const marks = (node.states ?? []).map((s) => ` [${s}]`).join('')
    + (node.note ? ` [${node.note.replace(/[[\]\n]/g, ' ')}]` : '')
    + (typeof node.ref === 'number' ? ` [ref=e${node.ref}]` : '');
  const open = node.kids && node.kids.length > 0 ? ':' : '';
  if (node.text !== undefined && !node.role) {
    return `text: ${yamlQuote(redactor.text(node.text), MAX_TEXT)}${marks}`;
  }
  let line = String(node.role || 'generic').replace(/[^A-Za-z0-9-]/g, '');
  if (node.name) line += ` ${yamlQuote(redactor.text(node.name), MAX_NAME)}`;
  if (node.value !== undefined && node.value !== '') line += `: ${yamlQuote(redactor.text(node.value), MAX_TEXT)}`;
  return `${line}${marks}${open}`;
}

/**
 * The first lines of the outline, for INDEX.md.
 * @param {string} outlineText
 * @param {number} n
 * @returns {string}
 */
export function outlineExcerpt(outlineText, n) {
  return outlineText.split('\n').slice(0, n).join('\n').trimEnd();
}

const HOISTED_ROLES = new Set(['generic', 'none', 'presentation', 'RootWebArea', 'WebArea', 'GenericContainer', 'Ignored', 'InlineTextBox', 'LineBreak', 'paragraph', 'Section', 'group']);
const STATE_PROPS = new Set(['checked', 'selected', 'expanded', 'disabled', 'pressed']);

/** @param {unknown} v @returns {Record<string, any>} */
const obj = (v) => (v !== null && typeof v === 'object' ? /** @type {Record<string, any>} */ (v) : {});

/**
 * Accessibility.getFullAXTree nodes of one frame → outline nodes (no refs).
 * @param {unknown[]} axNodes
 * @param {number} [maxNodes]
 * @returns {OutlineNode[]}
 */
export function axToOutline(axNodes, maxNodes = 5_000) {
  if (!Array.isArray(axNodes) || axNodes.length === 0) return [];
  /** @type {Map<string, Record<string, any>>} */
  const byId = new Map();
  for (const n of axNodes) {
    const o = obj(n);
    if (typeof o['nodeId'] === 'string') byId.set(o['nodeId'], o);
  }
  const rootNode = obj(axNodes[0]);
  /** @type {OutlineNode[]} */
  const out = [];
  let made = 0;
  /** @type {{ id: string, into: OutlineNode[], depth: number }[]} */
  const stack = [{ id: String(rootNode['nodeId'] ?? ''), into: out, depth: 0 }];
  const visited = new Set();
  /** @type {{ id: string, into: OutlineNode[], depth: number }[]} */
  const queue = [];
  while (stack.length > 0 && made < maxNodes) {
    const { id, into, depth } = /** @type {{ id: string, into: OutlineNode[], depth: number }} */ (stack.shift());
    if (visited.has(id) || depth > 60) continue;
    visited.add(id);
    const n = byId.get(id);
    if (!n) continue;
    const role = String(obj(n['role'])['value'] ?? '');
    const name = String(obj(n['name'])['value'] ?? '').replace(/\s+/g, ' ').trim();
    const childIds = Array.isArray(n['childIds']) ? n['childIds'].map(String) : [];
    let target = into;
    if (role === 'StaticText') {
      if (name !== '') {
        into.push({ text: name });
        made++;
      }
    } else if (n['ignored'] === true || (HOISTED_ROLES.has(role) && name === '')) {
      // keep the children at this level
    } else {
      /** @type {OutlineNode} */
      const node = { role };
      if (name !== '') node.name = name;
      const value = obj(n['value'])['value'];
      if (typeof value === 'string' && value !== '') node.value = value;
      /** @type {string[]} */
      const states = [];
      const props = Array.isArray(n['properties']) ? n['properties'] : [];
      for (const p of props) {
        const po = obj(p);
        const pname = String(po['name'] ?? '');
        const pval = obj(po['value'])['value'];
        if (pname === 'level' && typeof pval === 'number') states.push(`level=${pval}`);
        else if (STATE_PROPS.has(pname) && (pval === true || pval === 'true')) states.push(pname);
      }
      if (states.length > 0) node.states = states;
      node.kids = [];
      into.push(node);
      made++;
      target = node.kids;
    }
    // children in order: breadth-first per level keeps the order inside each parent
    queue.length = 0;
    for (const childId of childIds) queue.push({ id: childId, into: target, depth: depth + 1 });
    stack.unshift(...queue);
  }
  prune(out);
  return out;
}

/** Removes empty kids arrays. @param {OutlineNode[]} nodes */
function prune(nodes) {
  /** @type {OutlineNode[][]} */
  const lists = [nodes];
  while (lists.length > 0) {
    const list = /** @type {OutlineNode[]} */ (lists.pop());
    for (const n of list) {
      if (n.kids && n.kids.length === 0) delete n.kids;
      else if (n.kids) lists.push(n.kids);
    }
  }
}
