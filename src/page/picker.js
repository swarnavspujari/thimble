// @ts-check
// Page scripts: the part picker (screens.md S2, stories T-03 and T-04). The user points at a part of
// the page (mouse or arrow keys) and copies it, or several parts at once. The overlay lives in a
// closed shadow root; while it is open, clicks on the page do nothing else and the picker owns
// the arrow keys, Enter, Space, Escape and Tab.

/** @typedef {import('../shared/types.js').PickerConfig} PickerConfig */
/** @typedef {import('../shared/types.js').PartSnapshot} PartSnapshot */

/**
 * What the chip says about a part.
 * @typedef {{ kind: string, icon: string, meta: string, label: string }} PartInfo
 */

(() => {
  const G = /** @type {any} */ (globalThis);
  const T = (G.__thimble ??= {});
  if (T.picker) return;
  /** @type {any} */
  const C = T.core;
  const { dom, K } = C;
  const MSG = K.MSG;
  const MAX_PARTS = K.LIMITS.maxParts;
  const HIDDEN_TAB_MS = 60_000;

  const elementFromPoint = Document.prototype.elementFromPoint;
  const rootElementFromPoint = ShadowRoot.prototype.elementFromPoint;
  const compareDocumentPosition = Node.prototype.compareDocumentPosition;
  const contentDocOf = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentDocument')?.get;
  const frameDocOf = Object.getOwnPropertyDescriptor(HTMLFrameElement.prototype, 'contentDocument')?.get;
  const tableRows = Object.getOwnPropertyDescriptor(HTMLTableElement.prototype, 'rows')?.get;
  const naturalW = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalWidth')?.get;
  const naturalH = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'naturalHeight')?.get;
  const viewOf = Object.getOwnPropertyDescriptor(Document.prototype, 'defaultView')?.get;

  const NO_TEXT = new Set(['script', 'style', 'noscript', 'template', 'head', 'title', 'thimble-ui']);
  const MEDIA = 'img, svg, picture, video, canvas, iframe, frame, object, embed';
  const FIELD_SKIP = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

  /** @param {number} n @returns {string} */
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  /** @param {number} n @param {string} one @param {string} many @returns {string} */
  const count = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

  /** @param {Function | undefined} g @param {any} obj @returns {any} */
  const read = (g, obj) => {
    if (!g) return undefined;
    try {
      return g.call(obj);
    } catch {
      return undefined;
    }
  };

  /** @param {Element} el @returns {Document | null} The document of a same-origin frame element. */
  function frameDoc(el) {
    const tag = dom.tag(el);
    if (tag === 'iframe') return read(contentDocOf, el) ?? null;
    if (tag === 'frame') return read(frameDocOf, el) ?? null;
    return null;
  }

  /** @param {Element} el @returns {boolean} A frame Thimble cannot read (cross-origin). */
  function unreadableFrame(el) {
    const tag = dom.tag(el);
    return (tag === 'iframe' || tag === 'frame') && frameDoc(el) === null;
  }

  /**
   * The parent in the composed tree: across shadow roots and same-origin frames.
   * @param {Element} el
   * @returns {Element | null}
   */
  function parentOf(el) {
    const p = dom.parentNode(el);
    if (!p) return null;
    const type = dom.type(p);
    if (type === 1) return /** @type {Element} */ (p);
    if (type === 11) return dom.host(/** @type {ShadowRoot} */ (p));
    if (type === 9) {
      const view = read(viewOf, p);
      try {
        return view && view !== window ? view.frameElement : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  /** @param {Element} el @returns {Element[]} Composed element children (a same-origin frame's body too). */
  function kidsOf(el) {
    const d = frameDoc(el);
    if (d) {
      const b = dom.body(d);
      return b ? [b] : [];
    }
    return C.childrenFlat(el).filter((/** @type {Node} */ n) => dom.type(n) === 1);
  }

  /** @param {Element} el @returns {boolean} */
  function isTopBody(el) {
    return el === dom.body() || el === dom.root();
  }

  /** @param {Element} el @returns {boolean} Shown on screen (cheap checks). */
  function shown(el) {
    const s = dom.style(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0';
  }

  /** @param {Element} el @returns {boolean} Has some text or an image. */
  function hasContent(el) {
    if (dom.textContent(el).trim() !== '') return true;
    if (C.shadowRootOf(el)) return true;
    const tag = dom.tag(el);
    if (['img', 'svg', 'picture', 'video', 'canvas', 'iframe', 'frame', 'object', 'embed'].includes(tag)) return true;
    return dom.query(el, MEDIA) !== null;
  }

  /** @param {Element} el @returns {boolean} At least 16 × 16 px, shown, with text or an image. */
  function meaningful(el) {
    if (NO_TEXT.has(dom.tag(el))) return false;
    const r = dom.rect(el);
    if (r.width < 16 || r.height < 16) return false;
    return shown(el) && hasContent(el);
  }

  // Tags that are words or controls inside a block, whatever their display (a flex row makes its
  // links "block", but a link is still one token of a sentence or a menu).
  const TOKEN_TAGS = new Set(['a', 'button', 'label', 'input', 'select', 'textarea', 'option', 'output', 'meter', 'progress']);
  const MEDIA_TAGS = new Set(['img', 'svg', 'picture', 'video', 'canvas', 'iframe', 'frame', 'object', 'embed']);
  /** Media smaller than this (px, each side) is an icon, not a part of its own. */
  const MEDIA_MIN = 48;

  /** @param {Element} el @param {number} min @returns {boolean} */
  function bigMedia(el, min) {
    if (!MEDIA_TAGS.has(dom.tag(el))) return false;
    const r = dom.rect(el);
    return r.width >= min && r.height >= min;
  }

  /** @param {string} d a computed display @returns {boolean} Laid out inside a line of text. */
  const inlineDisplay = (d) => d.startsWith('inline') || d.startsWith('ruby');

  /** @param {Element} el @returns {boolean} Has a child laid out as a block (or a large picture). */
  function hasBlockChild(el) {
    let i = 0;
    for (const c of kidsOf(el)) {
      if (i++ > 40) break;
      if (NO_TEXT.has(dom.tag(c))) continue;
      if (bigMedia(c, MEDIA_MIN)) return true;
      const d = dom.style(c).display;
      if (d === 'none') continue;
      if (d === 'contents' ? hasBlockChild(c) : !inlineDisplay(d) && !TOKEN_TAGS.has(dom.tag(c))) return true;
    }
    return false;
  }

  /**
   * A block the picker may outline: a paragraph, list, item, table, row, code block, card, section,
   * figure or form; never a word, a link or a tiny inline span. Pictures count when they are large.
   * @param {Element} el
   * @param {boolean} byKeys  the arrow keys may also stop on table cells and on small pictures
   * @returns {boolean}
   */
  function isBlock(el, byKeys) {
    const tag = dom.tag(el);
    if (NO_TEXT.has(tag)) return false;
    if (MEDIA_TAGS.has(tag)) return byKeys || bigMedia(el, MEDIA_MIN);
    const d = dom.style(el).display;
    if (d === 'none' || d === 'contents') return false;
    if (d === 'table-cell') return byKeys;
    if (TOKEN_TAGS.has(tag) || inlineDisplay(d)) return hasBlockChild(el);
    return true;
  }

  /** @param {Element} el @returns {boolean} Fewer than 2 words and no large picture: a token, not a part. */
  function tooFewWords(el) {
    if (bigMedia(el, MEDIA_MIN)) return false;
    const acc = { n: 0, visited: 0, max: 2 };
    countWords(el, acc);
    if (acc.n >= 2) return false;
    return !dom.queryAll(el, MEDIA).some((/** @type {Element} */ m) => bigMedia(m, 32));
  }

  /**
   * The part to outline for the element under the pointer: the element itself when it is a block
   * with some words, else its nearest such ancestor (screens.md S2: hover snaps to blocks).
   * @param {Element} el
   * @returns {Element}
   */
  function snap(el) {
    let i = 0;
    for (let e = /** @type {Element | null} */ (el); e && i < 64; e = parentOf(e), i++) {
      if (isTopBody(e)) break;
      if (isBlock(e, false) && meaningful(e) && !tooFewWords(e)) return e;
    }
    // Nothing qualifies below the body: the nearest ancestor that is at least shown with content.
    for (let e = /** @type {Element | null} */ (el); e; e = parentOf(e)) {
      if (isTopBody(e) || meaningful(e)) return e;
    }
    return el;
  }

  /** @param {Element} el @returns {boolean} A block the arrow keys can stop on. */
  const keyPart = (el) => isBlock(el, true) && meaningful(el);

  /**
   * The first (or last) block inside an element, in reading order, that has a box of its own.
   * @param {Element} el
   * @param {1 | -1} dir  1 first, -1 last
   * @param {DOMRect} [box]  a block with this box adds nothing (looked through)
   * @param {number} [depth]
   * @returns {Element | null}
   */
  function edgeBlock(el, dir, box = dom.rect(el), depth = 0) {
    const kids = kidsOf(el);
    if (dir < 0) kids.reverse();
    for (const c of kids) {
      if (NO_TEXT.has(dom.tag(c)) || dom.style(c).display === 'none') continue;
      if (keyPart(c) && !sameBox(dom.rect(c), box)) return c;
      if (depth < 8) {
        const inner = edgeBlock(c, dir, box, depth + 1);
        if (inner) return inner;
      }
    }
    return null;
  }

  /**
   * The next (or previous) block next to an element, at the same level.
   * @param {Element} el
   * @param {1 | -1} dir
   * @returns {Element | null}
   */
  function siblingBlock(el, dir) {
    const p = parentOf(el);
    if (!p) return null;
    let list = kidsOf(p);
    if (!list.includes(el)) {
      const lp = dom.parentElement(el);
      list = lp ? Array.from(dom.children(lp)) : [el];
    }
    for (let i = list.indexOf(el) + dir; i >= 0 && i < list.length; i += dir) {
      const c = list[i];
      if (NO_TEXT.has(dom.tag(c)) || dom.style(c).display === 'none') continue;
      if (keyPart(c)) return c;
      // A wrapper without a box of its own (display: contents, a small inline span): look inside.
      const inner = edgeBlock(c, dir);
      if (inner) return inner;
    }
    return null;
  }

  /**
   * The next (or previous) block in reading order when the element has no sibling that way: the
   * nearest ancestor's sibling, then down to the element's level again (a table or a list stays
   * whole).
   * @param {Element} el
   * @param {1 | -1} dir
   * @returns {Element | null}
   */
  function nextInReading(el, dir) {
    let a = /** @type {Element | null} */ (el);
    for (let up = 1; up < 64; up++) {
      a = a ? parentOf(a) : null;
      if (!a || isTopBody(a)) return null;
      const s = siblingBlock(a, dir);
      if (!s) continue;
      let t = s;
      for (let down = 0; down < up && !specific(t); down++) {
        const kid = edgeBlock(t, dir);
        if (!kid) break;
        t = kid;
      }
      return t;
    }
    return null;
  }

  /** @param {Node} n @param {{ n: number, visited: number, max?: number }} acc */
  function countWords(n, acc) {
    for (const c of C.childrenFlat(n)) {
      if (acc.visited++ > 20_000 || (acc.max && acc.n >= acc.max)) return;
      const type = dom.type(c);
      if (type === 3) {
        const t = dom.data(/** @type {Text} */ (c)).trim();
        if (t) acc.n += t.split(/\s+/).length;
      } else if (type === 1) {
        const e = /** @type {Element} */ (c);
        const tag = dom.tag(e);
        if (NO_TEXT.has(tag)) continue;
        if (dom.attr(e, 'aria-hidden') === 'true' || dom.has(e, 'hidden')) continue;
        if (!shown(e)) continue;
        const d = frameDoc(e);
        if (d) {
          const b = dom.body(d);
          if (b) countWords(b, acc);
        } else if (tag !== 'select' && tag !== 'textarea') {
          countWords(e, acc);
        }
      }
    }
  }

  /** @param {Element} el @returns {number} */
  function wordsIn(el) {
    const acc = { n: 0, visited: 0 };
    countWords(el, acc);
    return acc.n;
  }

  /** @param {Element} el @returns {number} Data rows of a table or grid (header rows left out). */
  function rowCount(el) {
    const tag = dom.tag(el);
    if (tag === 'table') {
      const rows = read(tableRows, el);
      if (!rows) return 0;
      let n = 0;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const parent = dom.parentElement(row);
        if (parent && dom.tag(parent) === 'thead') continue;
        const cells = Array.from(dom.children(row));
        if (cells.length > 0 && cells.every((c) => dom.tag(c) === 'th')) continue;
        n++;
      }
      return n;
    }
    return dom
      .queryAll(el, '[role="row"]')
      .filter((/** @type {Element} */ r) => dom.query(r, '[role="cell"], [role="gridcell"], [role="rowheader"]') !== null).length;
  }

  /**
   * Describes a part for its chip (screens.md S2 table).
   * @param {Element} el
   * @returns {PartInfo}
   */
  function describe(el) {
    const tag = dom.tag(el);
    const role = (dom.attr(el, 'role') ?? '').trim().toLowerCase();
    /** @param {string} kind @param {string} icon @param {string} meta @returns {PartInfo} */
    const info = (kind, icon, meta) => ({ kind, icon, meta, label: `${kind} · ${meta}` });
    if (unreadableFrame(el)) return info('Embedded part', 'external', "can't be read");
    if (tag === 'table' || role === 'table' || role === 'grid' || role === 'treegrid') {
      return info('Table', 'table', count(rowCount(el), 'row', 'rows'));
    }
    if (tag === 'ul' || tag === 'ol' || tag === 'menu' || tag === 'dl' || role === 'list') {
      const kids = Array.from(dom.children(el));
      const items =
        tag === 'dl'
          ? kids.filter((k) => dom.tag(k) === 'dt').length
          : kids.filter((k) => dom.tag(k) === 'li' || dom.attr(k, 'role') === 'listitem').length;
      return info('List', 'list', count(items, 'item', 'items'));
    }
    if (tag === 'form' || tag === 'fieldset' || role === 'form') {
      const fields = dom.queryAll(el, 'input, select, textarea').filter((/** @type {Element} */ f) => {
        if (dom.tag(f) !== 'input') return true;
        return !FIELD_SKIP.has((dom.attr(f, 'type') ?? 'text').trim().toLowerCase());
      }).length;
      return info('Form', 'page', count(fields, 'field', 'fields'));
    }
    if (tag === 'pre' || (tag === 'code' && /^(block|flex|grid|table)$/.test(dom.style(el).display))) {
      const text = dom.textContent(el).replace(/\n+$/, '');
      return info('Code', 'code', count(text ? text.split('\n').length : 0, 'line', 'lines'));
    }
    if (tag === 'img' || tag === 'picture' || tag === 'svg' || tag === 'canvas' || role === 'img') {
      let w = 0;
      let h = 0;
      const img = tag === 'img' ? el : tag === 'picture' ? dom.query(el, 'img') : null;
      if (img && (read(naturalW, img) ?? 0) > 0) {
        w = read(naturalW, img);
        h = read(naturalH, img);
      } else {
        const r = dom.rect(el);
        w = r.width;
        h = r.height;
      }
      return info('Image', 'image', `${fmt(w)} × ${fmt(h)}`);
    }
    if (/^h[1-6]$/.test(tag) || role === 'heading') return info('Heading', 'page', count(wordsIn(el), 'word', 'words'));
    if (tag !== 'body' && tag !== 'main') {
      const kids = Array.from(dom.children(el));
      const { count: same } = T.snapshot.dominantShape(el);
      if (same >= 3 && same >= 0.6 * kids.length) {
        const cardLike = kids.filter((k) => dom.query(k, 'a[href], img') !== null && dom.children(k).length >= 1).length;
        if (cardLike >= 3) return info('Results', 'list', count(same, 'item', 'items'));
      }
    }
    return info('Section', 'page', count(wordsIn(el), 'word', 'words'));
  }

  /** @param {Element} el @returns {boolean} A chip kind other than "Section". */
  function specific(el) {
    return describe(el).kind !== 'Section';
  }

  /** @param {DOMRect} a @param {DOMRect} b @returns {boolean} */
  const sameBox = (a, b) =>
    Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1 && Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1;

  /** @param {Element} outer @param {Element} inner @returns {boolean} inner is outer or inside it */
  function containsPart(outer, inner) {
    for (let e = /** @type {Element | null} */ (inner); e; e = parentOf(e)) if (e === outer) return true;
    return false;
  }

  /** @param {Element} el @returns {Element[]} Root first. */
  function chain(el) {
    /** @type {Element[]} */
    const out = [];
    for (let e = /** @type {Element | null} */ (el); e; e = parentOf(e)) out.unshift(e);
    return out;
  }

  /** @param {Element} a @param {Element} b @returns {number} Page order. */
  function comparePage(a, b) {
    if (a === b) return 0;
    const pa = chain(a);
    const pb = chain(b);
    let i = 0;
    while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
    if (i > 0 && i < pa.length && i < pb.length) {
      const list = C.childrenFlat(pa[i - 1]);
      const ia = list.indexOf(pa[i]);
      const ib = list.indexOf(pb[i]);
      if (ia >= 0 && ib >= 0) return ia - ib;
      const pos = compareDocumentPosition.call(pa[i], pb[i]);
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING && !(pos & Node.DOCUMENT_POSITION_DISCONNECTED)) return -1;
      if (pos & Node.DOCUMENT_POSITION_PRECEDING && !(pos & Node.DOCUMENT_POSITION_DISCONNECTED)) return 1;
    }
    const ra = dom.rect(a);
    const rb = dom.rect(b);
    return ra.top - rb.top || ra.left - rb.left;
  }

  /**
   * The deepest element at a point, through shadow roots (open or closed) and same-origin frames.
   * @param {number} x
   * @param {number} y
   * @param {HTMLElement} host our own host, never returned
   * @returns {Element | null}
   */
  function deepElementAt(x, y, host) {
    /** @type {Element | null} */
    let el = elementFromPoint.call(dom.doc, x, y);
    let ox = 0;
    let oy = 0;
    for (let i = 0; el && i < 32; i++) {
      if (el === host) return null;
      const sr = C.shadowRootOf(el);
      if (sr) {
        const inner = rootElementFromPoint.call(sr, x - ox, y - oy);
        if (inner && inner !== el) {
          el = inner;
          continue;
        }
      }
      const d = frameDoc(el);
      if (d) {
        const r = dom.rect(el);
        const nx = r.left + el.clientLeft;
        const ny = r.top + el.clientTop;
        const inner = elementFromPoint.call(d, x - ox - nx, y - oy - ny);
        if (inner) {
          ox += nx;
          oy += ny;
          el = inner;
          continue;
        }
      }
      break;
    }
    if (el && (dom.tag(el) === 'html' || el === dom.root())) return dom.body();
    return el;
  }

  /** @param {Element} el @returns {DOMRect} Rect in the top window (adds frame offsets). */
  function topRect(el) {
    const r = dom.rect(el);
    let x = r.left;
    let y = r.top;
    let d = dom.ownerDocument(el);
    for (let i = 0; d && d !== dom.doc && i < 10; i++) {
      const view = read(viewOf, d);
      /** @type {Element | null} */
      let fe = null;
      try {
        fe = view ? view.frameElement : null;
      } catch {
        fe = null;
      }
      if (!fe) break;
      const fr = dom.rect(fe);
      x += fr.left + fe.clientLeft;
      y += fr.top + fe.clientTop;
      d = dom.ownerDocument(fe);
    }
    return new DOMRect(x, y, r.width, r.height);
  }

  /**
   * @typedef {Object} Session
   * @property {PickerConfig} cfg
   * @property {HTMLElement} host
   * @property {ShadowRoot} root
   * @property {HTMLElement} app
   * @property {HTMLElement} hint
   * @property {HTMLElement} hintText
   * @property {HTMLButtonElement} copyBtn
   * @property {HTMLButtonElement} cancelBtn
   * @property {HTMLElement} outline
   * @property {HTMLElement} live
   * @property {HTMLElement} layer   holds the chosen outlines
   * @property {Element} current
   * @property {Element[]} chosen   page order
   * @property {Element | null} before
   * @property {boolean} copying
   * @property {number} raf
   * @property {{ x: number, y: number } | null} pointer   a move not yet applied
   * @property {boolean} byKeys   the current part was set with the keyboard (↑ ↓ ← →)
   * @property {ReturnType<typeof setTimeout> | null} hiddenTimer
   * @property {WeakMap<Element, PartInfo>} infos
   * @property {(() => void)[]} undo
   */

  /** @type {Session | null} */
  let S = null;

  /** @param {Element} el @returns {PartInfo} */
  function infoOf(el) {
    if (!S) return describe(el);
    let i = S.infos.get(el);
    if (!i) {
      i = describe(el);
      S.infos.set(el, i);
    }
    return i;
  }

  /** @param {string} text */
  function announce(text) {
    if (!S) return;
    const live = S.live;
    live.textContent = '';
    setTimeout(() => {
      live.textContent = text;
    }, 30);
  }

  /** @param {string} text @returns {string} The chip text as read aloud ("Table, 12 rows"). */
  const spoken = (text) => text.replace(/ · /g, ', ');

  const CHIP_H = 24;
  const CHIP_GAP = 6;
  const EDGE = 4;

  /**
   * A box the label chips must not cover. `fixed` boxes (the hint bar) make the chip try another
   * side; a chip moves to the right of another chip first.
   * @typedef {{ left: number, top: number, right: number, bottom: number, fixed: boolean }} Keepout
   */

  /** @param {Keepout} a @param {Keepout} b @returns {boolean} */
  const overlaps = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  /**
   * Places a label chip by its part (screens.md S2): above the top-left corner; for a part whose top
   * is out of view, inside it at the visible top edge, so the chip stays on screen; below a short
   * part at the top of the window. It never covers the hint bar or another part's chip.
   * @param {HTMLElement} chip
   * @param {DOMRect} r     the part, in the window
   * @param {number} boxX   the outline's left, in the window
   * @param {number} boxY   the outline's top, in the window
   * @param {Keepout[]} keep
   * @returns {Keepout} where the chip went
   */
  function placeChip(chip, r, boxX, boxY, keep) {
    const vw = dom.root()?.clientWidth || innerWidth;
    const vh = innerHeight;
    const w = Math.min(Math.ceil(chip.getBoundingClientRect().width) || 120, vw - 2 * EDGE);
    const x0 = Math.max(EDGE, Math.min(Math.round(r.left) - 2, vw - w - EDGE));
    const visTop = Math.max(r.top, 0);
    const visBottom = Math.min(r.bottom, vh);
    const hint = keep.find((k) => k.fixed);
    /** @type {[string, number][]} */
    const sides = [];
    if (r.top - CHIP_GAP - CHIP_H >= EDGE) sides.push(['above', r.top - CHIP_GAP - CHIP_H]);
    // A part that starts at or above the window's top edge: on the hint bar's line, not in the corner.
    const lineY = hint ? (hint.top + hint.bottom - CHIP_H) / 2 : CHIP_GAP;
    const inside = /** @type {[string, number]} */ (['inside', Math.max(visTop + CHIP_GAP, r.top < lineY ? lineY : 0)]);
    const below = /** @type {[string, number]} */ (['below', r.bottom + CHIP_GAP]);
    const roomInside = visBottom - visTop >= 2 * (CHIP_H + CHIP_GAP);
    const roomBelow = r.bottom + CHIP_GAP + CHIP_H <= vh - EDGE;
    if (roomInside) sides.push(inside);
    if (roomBelow) sides.push(below);
    if (!roomInside) sides.push(inside);
    // Last, just under the hint bar, for a part that starts behind it.
    if (hint && roomInside) sides.push(['inside', Math.max(visTop, hint.bottom) + CHIP_GAP]);

    /** @type {[string, number, number] | null} */
    let pick = null;
    for (const [side, y] of sides) {
      let x = x0;
      for (let tries = 0; tries < 8; tries++) {
        const at = { left: x, top: y, right: x + w, bottom: y + CHIP_H, fixed: false };
        const hit = keep.find((k) => overlaps(at, k));
        if (!hit) {
          pick = [side, x, y];
          break;
        }
        if (hit.fixed || hit.right + CHIP_GAP + w > vw - EDGE) break;
        x = hit.right + CHIP_GAP;
      }
      if (pick) break;
    }
    const [side, x, y] = pick ?? [sides[0][0], x0, sides[0][1]];
    chip.setAttribute('data-side', side);
    chip.style.left = `${x - boxX}px`;
    chip.style.top = `${Math.round(y) - boxY}px`;
    chip.style.bottom = 'auto';
    return { left: x, top: y, right: x + w, bottom: y + CHIP_H, fixed: false };
  }

  /**
   * @param {HTMLElement} box
   * @param {Element} el
   * @param {string} prefix  "1 · " for chosen parts
   * @param {Keepout[]} keep  boxes the chip must not cover; the chip's own box is added
   * @param {boolean} [showChip]
   */
  function placeOutline(box, el, prefix, keep, showChip = true) {
    const r = topRect(el);
    const x = Math.round(r.left);
    const y = Math.round(r.top);
    box.style.left = `${x}px`;
    box.style.top = `${y}px`;
    box.style.width = `${Math.max(0, Math.round(r.width))}px`;
    box.style.height = `${Math.max(0, Math.round(r.height))}px`;
    const info = infoOf(el);
    const chip = /** @type {HTMLElement} */ (box.firstElementChild);
    chip.replaceChildren();
    const kind = dom.make('span');
    kind.textContent = prefix + info.kind;
    const meta = dom.make('span');
    meta.className = 'n-pick-chip-meta';
    meta.textContent = `· ${info.meta}`;
    chip.append(C.icon(info.icon, 16), kind, meta);
    // The outlined part is a chosen one: its numbered chip already names it.
    chip.style.visibility = showChip ? '' : 'hidden';
    if (showChip) keep.push(placeChip(chip, r, x, y, keep));
  }

  /** @returns {HTMLElement} */
  function makeOutline() {
    const box = dom.make('div');
    box.className = 'n-pick-outline';
    box.setAttribute('aria-hidden', 'true');
    const chip = dom.make('span');
    chip.className = 'n-pick-chip';
    box.append(chip);
    return box;
  }

  function redraw() {
    if (!S) return;
    const s = S;
    // The hint bar first: its size changes with the text, and the chips keep clear of it.
    const n = s.chosen.length;
    if (s.copying) {
      s.hintText.textContent = 'Copying…';
      s.copyBtn.hidden = true;
    } else if (n === 0) {
      s.hintText.textContent = 'Click the part you want.';
      s.copyBtn.hidden = true;
    } else {
      s.hintText.textContent = `${count(n, 'part', 'parts')} chosen.`;
      s.copyBtn.textContent = `Copy ${count(n, 'part', 'parts')}`;
      s.copyBtn.hidden = false;
    }
    const hr = s.hint.getBoundingClientRect();
    /** @type {Keepout[]} */
    const keep = [{ left: hr.left - CHIP_GAP, top: hr.top - CHIP_GAP, right: hr.right + CHIP_GAP, bottom: hr.bottom + CHIP_GAP, fixed: true }];
    // Chosen chips first, so the chip of the outlined part never covers their numbers.
    s.layer.replaceChildren();
    s.chosen.forEach((el, i) => {
      const box = makeOutline();
      box.setAttribute('data-state', 'chosen');
      s.layer.append(box);
      placeOutline(box, el, `${i + 1} · `, keep);
    });
    placeOutline(s.outline, s.current, '', keep, !s.chosen.includes(s.current));
  }

  /** Applies a pointer move that is still waiting for the next frame. */
  function flushPointer() {
    if (!S || !S.pointer || S.copying) return;
    const el = deepElementAt(S.pointer.x, S.pointer.y, S.host);
    S.pointer = null;
    if (el) {
      S.current = snap(el);
      S.byKeys = false;
    }
  }

  function scheduleRedraw() {
    if (!S || S.raf) return;
    S.raf = requestAnimationFrame(() => {
      if (!S) return;
      S.raf = 0;
      flushPointer();
      redraw();
    });
  }

  /** @param {Element} el @param {boolean} speak */
  function setCurrent(el, speak) {
    if (!S) return;
    S.current = el;
    S.byKeys = speak;
    redraw();
    if (speak) announce(spoken(infoOf(el).label));
  }

  function wider() {
    if (!S) return;
    const cur = S.current;
    if (isTopBody(cur)) return setCurrent(cur, true);
    const cr = dom.rect(cur);
    let p = parentOf(cur);
    // A parent with the same box as the current part would not change what is outlined; an inline
    // wrapper is not a part of its own.
    while (p && !isTopBody(p) && (sameBox(dom.rect(p), cr) || !keyPart(p))) p = parentOf(p);
    if (!p) return setCurrent(cur, true);
    // Wrappers with the same box as the parent add nothing: take the first of them with a
    // specific kind (a table, a list...), else the parent itself.
    const pr = dom.rect(p);
    /** @type {Element} */
    let pick = p;
    for (let e = /** @type {Element | null} */ (p); e && !isTopBody(e); e = parentOf(e)) {
      if (!sameBox(dom.rect(e), pr)) break;
      if (specific(e)) {
        pick = e;
        break;
      }
    }
    setCurrent(pick, true);
  }

  /** ↓: the first block inside the current part. */
  function smaller() {
    if (!S) return;
    const kid = edgeBlock(S.current, 1);
    setCurrent(kid ?? S.current, true);
  }

  /** ← / →: the previous / next block at the same level, else in reading order. @param {1 | -1} dir */
  function sibling(dir) {
    if (!S) return;
    const cur = S.current;
    if (isTopBody(cur)) return setCurrent(cur, true);
    setCurrent(siblingBlock(cur, dir) ?? nextInReading(cur, dir) ?? cur, true);
  }

  /** @param {Element} el */
  function toggle(el) {
    if (!S || S.copying) return;
    const at = S.chosen.indexOf(el);
    if (at >= 0) {
      S.chosen.splice(at, 1);
      redraw();
      announce(`Removed. ${count(S.chosen.length, 'part', 'parts')} chosen.`);
      return;
    }
    // Inside a chosen part: the outer part stays.
    if (S.chosen.some((c) => containsPart(c, el))) {
      announce(`Added. ${count(S.chosen.length, 'part', 'parts')} chosen.`);
      return;
    }
    const kept = S.chosen.filter((c) => !containsPart(el, c));
    if (kept.length >= MAX_PARTS) {
      announce(`You can copy up to ${MAX_PARTS} parts at once.`);
      return;
    }
    kept.push(el);
    kept.sort(comparePage);
    S.chosen = kept;
    redraw();
    announce(`Added. ${count(S.chosen.length, 'part', 'parts')} chosen.`);
  }

  /** @param {Element | null} extra a part to add before copying (a plain click) */
  async function copy(extra) {
    if (!S || S.copying) return;
    const s = S;
    let parts = [...s.chosen];
    if (extra && !parts.some((c) => containsPart(c, extra))) {
      parts = parts.filter((c) => !containsPart(extra, c));
      if (parts.length < MAX_PARTS) parts.push(extra);
    }
    if (parts.length === 0) parts = [s.current];
    parts.sort(comparePage);
    s.chosen = parts;
    s.copying = true;
    redraw();
    s.outline.hidden = true;
    const walk = T.snapshot.newPartWalk();
    /** @type {PageNode[]} */
    const nodes = [];
    /** @type {string[]} */
    const labels = [];
    for (const el of parts) {
      const node = T.snapshot.takePart(el, walk);
      if (node) {
        nodes.push(node);
        labels.push(infoOf(el).label);
      }
    }
    /** @type {PartSnapshot} */
    const snapshot = {
      meta: T.snapshot.meta(),
      parts: nodes,
      labels,
      stats: walk.stats,
      viewport: T.snapshot.viewport(),
    };
    const cfg = s.cfg;
    const reply = await C.send(MSG.PAGE_PICKED, { pickId: cfg.pickId, snapshot });
    if (S !== s) return;
    stop(false);
    if (reply && reply.ok === true && reply.summary && typeof reply.summary === 'object') {
      if (cfg.showToast || reply.summary.copied === false) {
        T.toast.show({ state: 'copied', summary: reply.summary, sticky: cfg.sticky, keys: cfg.keys });
      }
    } else {
      T.toast.show({ state: 'error', errorCode: reply?.error?.code ?? K.ERR.INTERNAL, sticky: cfg.sticky, keys: cfg.keys });
    }
  }

  /**
   * Removes the picker and gives focus back. Sends nothing.
   * @param {boolean} cancelled  Esc or Cancel: announce "Stopped. Nothing was copied."
   */
  function stop(cancelled) {
    const s = S;
    if (!s) return;
    S = null;
    if (s.raf) cancelAnimationFrame(s.raf);
    if (s.hiddenTimer) clearTimeout(s.hiddenTimer);
    for (const off of s.undo) off();
    const before = s.before;
    if (before && before !== dom.body() && before.isConnected && typeof (/** @type {any} */ (before).focus) === 'function') {
      try {
        /** @type {HTMLElement} */ (before).focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    } else if (s.root.activeElement) {
      /** @type {HTMLElement} */ (s.root.activeElement).blur();
    }
    if (cancelled) {
      // Keep the live region a moment so the last announcement is heard.
      s.hint.remove();
      s.outline.remove();
      s.layer.remove();
      s.app.remove();
      s.live.textContent = 'Stopped. Nothing was copied.';
      setTimeout(() => s.host.remove(), 1000);
    } else {
      s.host.remove();
    }
  }

  /** @param {Event} e @returns {boolean} The event happened inside our own UI. */
  function ours(e) {
    return !!S && e.composedPath().includes(S.host);
  }

  /** @returns {HTMLElement[]} Focus order inside the picker. */
  function focusables() {
    if (!S) return [];
    return [S.app, S.copyBtn, S.cancelBtn].filter((b) => !b.hidden);
  }

  /** @param {KeyboardEvent} e */
  function onKeyDown(e) {
    if (!S || !e.isTrusted) return;
    const key = e.key;
    /** @param {() => void} fn */
    const own = (fn) => {
      e.preventDefault();
      e.stopImmediatePropagation();
      fn();
    };
    if (key === 'Escape') return own(() => stop(true));
    flushPointer();
    if (S.copying) {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Tab'].includes(key)) own(() => {});
      return;
    }
    const focused = S.root.activeElement;
    const onButton = focused === S.copyBtn || focused === S.cancelBtn;
    if (key === 'Tab') {
      return own(() => {
        const list = focusables();
        const i = list.indexOf(/** @type {HTMLElement} */ (focused));
        const next = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length] ?? list[0];
        next.focus({ preventScroll: true });
      });
    }
    if ((key === 'Enter' || key === ' ') && onButton) {
      // The button acts on its own; the page does not see the key.
      e.stopImmediatePropagation();
      return;
    }
    if (key === 'ArrowUp') return own(wider);
    if (key === 'ArrowDown') return own(smaller);
    if (key === 'ArrowLeft') return own(() => sibling(-1));
    if (key === 'ArrowRight') return own(() => sibling(1));
    if (key === 'Enter') return own(() => void copy(null));
    if (key === ' ' || key === 'Spacebar') return own(() => S && toggle(S.current));
  }

  /** @param {KeyboardEvent} e Keys the picker owns do not reach the page on key up either. */
  function onKeyOther(e) {
    if (!S || !e.isTrusted) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', ' ', 'Escape'].includes(e.key) && !ours(e)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  /** @param {PointerEvent | MouseEvent} e */
  function onMove(e) {
    if (!S || !e.isTrusted || S.copying || ours(e)) return;
    S.pointer = { x: e.clientX, y: e.clientY };
    scheduleRedraw();
  }

  /** @param {MouseEvent} e Swallows page clicks and presses while picking. */
  function onPress(e) {
    if (!S || !e.isTrusted || ours(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  /** @param {MouseEvent} e */
  function onClick(e) {
    if (!S || !e.isTrusted || ours(e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (S.copying || e.button !== 0) return;
    const deep = deepElementAt(e.clientX, e.clientY, S.host);
    const at = deep ? snap(deep) : null;
    // A click inside a part chosen with the keys (made wider with ↑) copies that part.
    const el = !at || (S.byKeys && containsPart(S.current, deep ?? at)) ? S.current : at;
    S.pointer = null;
    S.current = el;
    if (e.shiftKey) {
      toggle(el);
      redraw();
    } else {
      void copy(el);
    }
  }

  function onVisibility() {
    if (!S) return;
    if (dom.hidden()) {
      if (!S.hiddenTimer) S.hiddenTimer = setTimeout(() => stop(false), HIDDEN_TAB_MS);
    } else if (S.hiddenTimer) {
      clearTimeout(S.hiddenTimer);
      S.hiddenTimer = null;
    }
  }

  /** @returns {Element} The page's main region, or the element at the centre of the window. */
  function startPart() {
    const main = dom.query(dom.doc, 'main, [role="main"]');
    if (main && meaningful(main)) return main;
    const host = /** @type {HTMLElement} */ (/** @type {unknown} */ (null));
    const at = deepElementAt(innerWidth / 2, innerHeight / 2, host);
    return (at && snap(at)) ?? dom.body() ?? dom.root();
  }

  /** @param {unknown} raw @returns {PickerConfig | null} */
  function normalizeConfig(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const r = /** @type {Record<string, any>} */ (raw);
    if (typeof r.pickId !== 'string') return null;
    const keys = r.keys && typeof r.keys === 'object' ? r.keys : {};
    return {
      pickId: r.pickId,
      keys: { page: typeof keys.page === 'string' ? keys.page : '', part: typeof keys.part === 'string' ? keys.part : '' },
      sticky: r.sticky === true,
      showToast: r.showToast !== false,
    };
  }

  /**
   * Starts the picker. A second call while it is open moves focus back to it.
   * @param {PickerConfig} rawCfg
   */
  function start(rawCfg) {
    if (S) {
      S.app.focus({ preventScroll: true });
      return;
    }
    const cfg = normalizeConfig(rawCfg);
    if (!cfg) return;
    const before = C.deepActiveElement();
    const { host, root } = C.makeHost('picker');

    const app = dom.make('div');
    app.className = 'n-pick-app';
    app.tabIndex = 0;
    app.setAttribute('role', 'application');
    app.setAttribute('aria-roledescription', 'part picker');
    app.setAttribute('aria-label', 'Choose a part to copy');

    const hint = dom.make('div');
    hint.className = 'n-pick-hint';
    const hintText = dom.make('span');
    hintText.className = 'n-pick-hint-text';
    hintText.textContent = 'Click the part you want.';
    /** @param {string[]} caps @param {string} text */
    const keys = (caps, text) => {
      const wrap = dom.make('span');
      wrap.className = 'n-keys';
      for (const c of caps) {
        const k = dom.make('kbd');
        k.className = 'n-kbd';
        k.textContent = c;
        wrap.append(k);
      }
      const t = dom.make('span');
      t.textContent = text;
      wrap.append(t);
      return wrap;
    };
    const copyBtn = dom.make('button');
    copyBtn.type = 'button';
    copyBtn.className = 'n-btn n-btn-sm n-btn-primary';
    copyBtn.hidden = true;
    const cancelBtn = dom.make('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'n-btn n-btn-sm';
    cancelBtn.textContent = 'Cancel';
    hint.append(C.icon('pointer-pick'), hintText, keys(['↑', '↓'], 'wider or smaller'), keys(['Shift'], 'click adds more'), copyBtn, cancelBtn);

    const outline = makeOutline();
    const layer = dom.make('div');
    const live = dom.make('div');
    live.className = 'n-vh';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    root.append(live, app, layer, outline, hint);

    S = {
      cfg,
      host,
      root,
      app,
      hint,
      hintText,
      copyBtn,
      cancelBtn,
      outline,
      live,
      layer,
      current: dom.body() ?? /** @type {Element} */ (dom.root()),
      chosen: [],
      before,
      copying: false,
      raf: 0,
      pointer: null,
      byKeys: false,
      hiddenTimer: null,
      infos: new WeakMap(),
      undo: [],
    };
    const s = S;
    copyBtn.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (e.isTrusted) void copy(null);
    });
    cancelBtn.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (e.isTrusted) stop(true);
    });
    /**
     * @param {EventTarget} target
     * @param {string} type
     * @param {(e: any) => void} fn
     * @param {AddEventListenerOptions} opts
     */
    const on = (target, type, fn, opts) => {
      s.undo.push(dom.on(target, type, fn, opts));
    };
    const cap = { capture: true };
    on(window, 'keydown', onKeyDown, cap);
    on(window, 'keyup', onKeyOther, cap);
    on(window, 'keypress', onKeyOther, cap);
    on(window, 'pointermove', onMove, { capture: true, passive: true });
    for (const type of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'dblclick', 'auxclick']) on(window, type, onPress, cap);
    on(window, 'click', onClick, cap);
    on(window, 'scroll', scheduleRedraw, { capture: true, passive: true });
    on(window, 'resize', scheduleRedraw, { passive: true });
    on(window, 'pagehide', () => stop(false), {});
    on(dom.doc, 'visibilitychange', onVisibility, {});

    setCurrent(startPart(), false);
    app.focus({ preventScroll: true });
    announce('Choose a part to copy. Arrow keys move, Enter copies, Space adds more, Escape stops.');
  }

  T.picker = Object.freeze({
    start,
    /** @returns {boolean} */
    active: () => S !== null,
    /** Stops the picker as if Esc was pressed. */
    stop: () => stop(true),
  });
})();
