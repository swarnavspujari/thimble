// @ts-check
// Stitches child frame snapshots into the top page tree (contracts.md section 4.4).

import { attr, isNode, walk } from './tree.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('../shared/types.js').FrameSnapshot} FrameSnapshot */

/** @param {string} u @returns {string} */
function noFragment(u) {
  const s = String(u ?? '');
  const i = s.indexOf('#');
  return i < 0 ? s : s.slice(0, i);
}

/**
 * Returns one tree: every `frame` node filled with the first unused child snapshot whose URL
 * matches its `src` (fragment ignored); unmatched snapshots are appended at the end of the top
 * root as a section titled by their page title. Inputs are not changed.
 * @param {FrameSnapshot[]} frames  top first
 * @returns {{ root: PageNode, framesUnreadable: number }}
 */
export function stitchFrames(frames) {
  const list = Array.isArray(frames) ? frames.filter((f) => isNode(f) && isNode(f.root)) : [];
  if (!list.length) return { root: { tag: 'body', ref: 0, kids: [] }, framesUnreadable: 0 };
  const top = list.find((f) => f.top) ?? list[0];
  const children = list.filter((f) => f !== top);
  /** @type {Set<FrameSnapshot>} */
  const used = new Set();
  let unreadable = 0;

  /** @param {PageNode} n @param {number} depth @returns {PageNode} */
  const copy = (n, depth) => {
    if (n.frame !== undefined && depth < 20) {
      const src = noFragment(attr(n, 'src') ?? '');
      const match = src ? children.find((f) => !used.has(f) && noFragment(f.url) === src) : undefined;
      if (match) {
        used.add(match);
        return { tag: n.tag, ref: n.ref, attrs: n.attrs, name: n.name, box: n.box, display: 'block',
          frame: String(match.key ?? ''), kids: [copy(match.root, depth + 1)] };
      }
      unreadable++;
      return { tag: n.tag, ref: n.ref, attrs: n.attrs, name: n.name, box: n.box, display: n.display, frame: '' };
    }
    if (!Array.isArray(n.kids)) return n;
    /** @type {PageNode} */
    const out = { tag: n.tag, ref: n.ref };
    for (const key of /** @type {(keyof PageNode)[]} */ (Object.keys(n))) {
      if (key !== 'kids') /** @type {any} */ (out)[key] = n[key];
    }
    out.kids = n.kids.filter(isNode).map((k) => copy(k, depth));
    return out;
  };

  if (!children.length) {
    walk(top.root, (n) => { if (n.frame !== undefined) unreadable++; });
    return { root: top.root, framesUnreadable: unreadable };
  }
  const root = copy(top.root, 0);
  const rest = children.filter((f) => !used.has(f));
  if (rest.length) {
    const extra = rest.map((f) => {
      const title = typeof f.meta?.title === 'string' ? f.meta.title : '';
      /** @type {PageNode[]} */
      const kids = [];
      if (title) kids.push({ tag: 'h2', ref: -1, display: 'block', kids: [{ tag: '#text', ref: -1, text: title }] });
      kids.push(copy(f.root, 1));
      return /** @type {PageNode} */ ({ tag: 'section', ref: -1, display: 'block', kids });
    });
    root.kids = (root.kids ?? []).concat(extra);
  }
  return { root, framesUnreadable: unreadable };
}
