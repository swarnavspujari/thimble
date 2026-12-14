// @ts-check
/**
 * A small helper for writing page trees by hand. The sources in `test/fixtures/trees/src/` use it;
 * `node test/fixtures/build-trees.js` writes the JSON files next to this one (the committed
 * fixtures), and `test/unit/fixtures.test.js` fails when a JSON file is out of date.
 *
 * The output mimics what `__thimble.snapshot.take` returns (contracts.md 4.4): every element gets
 * the `display` Chrome would compute (flex and grid items are blockified), `ref`s are numbered in
 * document order, and text runs keep the single spaces the DOM has at their edges.
 */

/** @typedef {import('../../../src/shared/types.js').PageNode} PageNode */
/** @typedef {import('../../../src/shared/types.js').FrameSnapshot} FrameSnapshot */
/** @typedef {PageNode|string|null|undefined|false|Kid[]} Kid */

const BLOCK = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'dd', 'details', 'div', 'dl', 'dt',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header',
  'hr', 'legend', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'summary', 'ul', 'search', 'caption',
]);
const INLINE_BLOCK = new Set(['input', 'button', 'select', 'textarea', 'meter', 'progress']);
const SPECIAL = /** @type {Record<string, string>} */ ({
  li: 'list-item', table: 'table', tr: 'row', td: 'cell', th: 'cell', thead: 'other', tbody: 'other',
  tfoot: 'other',
});
const PROP_KEYS = new Set([
  'role', 'name', 'display', 'box', 'font', 'struck', 'srOnly', 'pre', 'fixed', 'form', 'frame',
  'shadow', 'attrs', 'disclosure', 'collapsed',
]);

/**
 * @param {unknown} v
 * @returns {v is Record<string, unknown>}
 */
function isProps(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !('tag' in v);
}

/**
 * h('div', { cls: 'card', box: [0, 0, 100, 20] }, 'text', h('span', 'more'))
 * Props: role, name, display, box, font, struck, srOnly, pre, fixed, form, frame, shadow, and any
 * other key becomes an attribute (`cls` → class).
 * @param {string} tag
 * @param {Record<string, unknown>|Kid} [props]
 * @param {...Kid} kids
 * @returns {PageNode}
 */
export function h(tag, props, ...kids) {
  /** @type {any} */
  const node = { tag, ref: 0 };
  /** @type {Kid[]} */
  let all = kids;
  if (isProps(props)) {
    /** @type {Record<string, string>} */
    const attrs = {};
    for (const [k, v] of Object.entries(props)) {
      if (PROP_KEYS.has(k)) {
        if (k === 'attrs') Object.assign(attrs, v);
        else node[k] = v;
      } else if (v !== undefined && v !== null && v !== false) {
        attrs[k === 'cls' ? 'class' : k] = v === true ? '' : String(v);
      }
    }
    if (Object.keys(attrs).length) node.attrs = attrs;
  } else {
    all = [props, ...kids];
  }
  const flat = flatten(all);
  if (flat.length) node.kids = flat;
  return node;
}

/** @param {Kid[]} kids @returns {PageNode[]} */
function flatten(kids) {
  /** @type {PageNode[]} */
  const out = [];
  for (const k of kids) {
    if (k === null || k === undefined || k === false) continue;
    if (Array.isArray(k)) out.push(...flatten(k));
    else if (typeof k === 'string') out.push({ tag: '#text', ref: 0, text: k });
    else out.push(k);
  }
  return out;
}

/** Text that only screen readers get. @param {string} text @returns {PageNode} */
export function sr(text) {
  return h('span', { cls: 'visually-hidden', srOnly: true }, text);
}

/**
 * Fills `display` like Chrome's computed style, blockifies flex and grid items, numbers refs.
 * @param {PageNode} root
 * @returns {PageNode}
 */
export function finish(root) {
  let ref = 0;
  /** @param {PageNode} n @param {string} parentDisplay */
  const visit = (n, parentDisplay) => {
    n.ref = ref++;
    if (n.tag === '#text') return;
    if (!n.display) {
      const tag = n.tag;
      n.display = /** @type {any} */ (SPECIAL[tag] ?? (BLOCK.has(tag) ? 'block' : INLINE_BLOCK.has(tag) ? 'inline-block' : 'inline'));
    }
    if ((parentDisplay === 'flex' || parentDisplay === 'grid') && (n.display === 'inline' || n.display === 'inline-block')) {
      n.display = 'block';
    }
    for (const k of n.kids ?? []) visit(k, n.display ?? 'block');
  };
  visit(root, 'block');
  return root;
}

/**
 * @typedef {Object} PageSpec
 * @property {string} url
 * @property {string} title
 * @property {string} [canonical]
 * @property {string} [lang]
 * @property {Record<string, string>} [meta]
 * @property {unknown[]} [jsonLd]
 * @property {{ width: number, height: number }} [viewport]
 * @property {Partial<import('../../../src/shared/types.js').SnapshotStats>} [stats]
 * @property {import('../../../src/shared/types.js').GatherHint|null} [gather]
 * @property {PageNode} body
 * @property {FrameSnapshot[]} [frames]  child frames (already built with `frame()`)
 */

/**
 * A page snapshot: the top frame first, then child frames.
 * @param {PageSpec} spec
 * @returns {FrameSnapshot[]}
 */
export function page(spec) {
  return [frame({ ...spec, key: '0', top: true }), ...(spec.frames ?? [])];
}

/**
 * @param {PageSpec & { key: string, top: boolean }} spec
 * @returns {FrameSnapshot}
 */
export function frame(spec) {
  const viewport = spec.viewport ?? { width: 1280, height: 800 };
  const root = finish(spec.body);
  let nodes = 0;
  let textChars = 0;
  /** @param {PageNode} n */
  const count = (n) => { nodes++; textChars += n.text?.length ?? 0; (n.kids ?? []).forEach(count); };
  count(root);
  /** @type {import('../../../src/shared/types.js').PageMeta} */
  const meta = {
    title: spec.title,
    url: spec.url,
    meta: spec.meta ?? {},
    jsonLd: spec.jsonLd ?? [],
    microdata: [],
  };
  if (spec.canonical) meta.canonical = spec.canonical;
  if (spec.lang) meta.lang = spec.lang;
  return {
    key: spec.key,
    url: spec.url,
    top: spec.top,
    meta,
    root,
    stats: {
      nodes, textChars, hiddenSkipped: 0, shadowRoots: 0, framesUnreadable: 0, canvasArea: 0,
      viewportArea: viewport.width * viewport.height, pdf: false, truncated: false, ms: 1,
      ...(spec.stats ?? {}),
    },
    gather: spec.gather ?? null,
    viewport: { width: viewport.width, height: viewport.height, scrollX: 0, scrollY: 0, dpr: 1 },
  };
}
