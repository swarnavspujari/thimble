// @ts-check
// Page scripts: scroll and gather (story T-05). Scrolls a long list that only renders the rows near
// the screen, keeps every row it sees once, in order, then puts the scroll position back and sends
// one page tree whose list holds all the rows. It only scrolls: it never clicks anything.

/** @typedef {import('../shared/types.js').GatherConfig} GatherConfig */
// PageNode and FrameSnapshot: typedefs in snapshot.js (classic scripts share one scope).

(() => {
  const G = /** @type {any} */ (globalThis);
  const T = (G.__thimble ??= {});
  if (T.gather) return;
  /** @type {any} */
  const C = T.core;
  const { dom, K } = C;
  const L = K.LIMITS;

  const scrollTopOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
  const scrollHeightOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')?.get;
  const clientHeightOf = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')?.get;
  const scrollingElementOf = Object.getOwnPropertyDescriptor(Document.prototype, 'scrollingElement')?.get;
  const observe = MutationObserver.prototype.observe;

  /**
   * @typedef {Object} Run
   * @property {GatherConfig} cfg
   * @property {boolean} stopped    Esc or Stop
   * @property {boolean} capped     row or time cap
   * @property {(() => void)[]} undo
   * @property {boolean} gone       the page went away
   */

  /** @type {Run | null} */
  let run = null;

  /** @returns {Promise<void>} Two animation frames (or 100 ms when the tab does not paint). */
  const twoFrames = () =>
    new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (!done) {
          done = true;
          resolve();
        }
      };
      requestAnimationFrame(() => requestAnimationFrame(finish));
      setTimeout(finish, 100);
    });

  /**
   * Waits until nothing changes in `target` for LIMITS.gatherQuietMs, at most gatherStepWaitMs.
   * @param {Node} target
   * @returns {Promise<void>}
   */
  function quiet(target) {
    return new Promise((resolve) => {
      const start = performance.now();
      let last = performance.now();
      const mo = new MutationObserver(() => {
        last = performance.now();
      });
      try {
        observe.call(mo, target, { childList: true, subtree: true, characterData: true });
      } catch {
        /* ignore */
      }
      const tick = () => {
        const now = performance.now();
        if (now - last >= L.gatherQuietMs || now - start >= L.gatherStepWaitMs) {
          mo.disconnect();
          resolve();
        } else {
          setTimeout(tick, 25);
        }
      };
      setTimeout(tick, 25);
    });
  }

  /** @param {PageNode} node @returns {string} A row's key: its text, plus its first link. */
  function rowKey(node) {
    /** @type {string[]} */
    const text = [];
    let href = '';
    /** @param {PageNode} n */
    const visit = (n) => {
      if (n.tag === '#text') {
        if (n.text) text.push(n.text);
        return;
      }
      if (!href && n.attrs && n.attrs.href) href = n.attrs.href;
      if (n.kids) for (const k of n.kids) visit(k);
    };
    visit(node);
    return `${text.join(' ').replace(/\s+/g, ' ').trim()}\u0000${href}`;
  }

  /**
   * @param {PageNode} node
   * @param {{ next: number }} counter
   * @returns {PageNode} A copy with fresh refs.
   */
  function renumber(node, counter) {
    /** @type {PageNode} */
    const copy = { ...node, ref: counter.next++ };
    if (node.kids) copy.kids = node.kids.map((k) => renumber(k, counter));
    return copy;
  }

  /** @param {PageNode} node @param {number} ref @returns {PageNode | null} */
  function findRef(node, ref) {
    if (node.ref === ref) return node;
    if (node.kids) {
      for (const k of node.kids) {
        const f = findRef(k, ref);
        if (f) return f;
      }
    }
    return null;
  }

  /** @param {PageNode} node @returns {number} */
  function maxRef(node) {
    let m = node.ref;
    if (node.kids) for (const k of node.kids) m = Math.max(m, maxRef(k));
    return m;
  }

  /**
   * The element that scrolls the rows: the container itself or its nearest scrolling ancestor,
   * else the page.
   * @param {Element} el
   * @returns {Element | null} null: the window scrolls
   */
  function scrollerOf(el) {
    for (let e = /** @type {Element | null} */ (el); e; e = dom.parentElement(e)) {
      const s = dom.style(e);
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && scrollHeightOf?.call(e) > (clientHeightOf?.call(e) ?? 0) + 1) {
        return e;
      }
    }
    return null;
  }

  /**
   * Merges the rows of one step into the list: unseen rows go after their nearest already-seen
   * previous sibling (or before the next seen one), so the source order holds.
   * @param {string[]} order
   * @param {Map<string, PageNode>} rows
   * @param {PageNode[]} step
   * @returns {number} rows added
   */
  function merge(order, rows, step) {
    /** @type {Map<string, number>} */
    const seenInStep = new Map();
    const keyed = step.map((node) => {
      const base = rowKey(node);
      const n = seenInStep.get(base) ?? 0;
      seenInStep.set(base, n + 1);
      return { key: `${base}\u0000${n}`, node };
    });
    let added = 0;
    let lastIndex = -1;
    for (let i = 0; i < keyed.length; i++) {
      const { key, node } = keyed[i];
      const at = order.indexOf(key);
      if (at >= 0) {
        lastIndex = at;
        continue;
      }
      let insertAt;
      if (lastIndex >= 0) {
        insertAt = lastIndex + 1;
      } else {
        const nextSeen = keyed.slice(i + 1).find((k) => order.includes(k.key));
        insertAt = nextSeen ? order.indexOf(nextSeen.key) : order.length;
      }
      order.splice(insertAt, 0, key);
      rows.set(key, node);
      lastIndex = insertAt;
      added++;
    }
    return added;
  }

  /** @param {Element} el @returns {PageNode[]} The rows the container shows now. */
  function rowsNow(el) {
    const node = T.snapshot.takePart(el);
    return rowsOf(node);
  }

  /** @param {PageNode | null} node @returns {PageNode[]} Element children with some text or a link. */
  function rowsOf(node) {
    if (!node || !node.kids) return [];
    return node.kids.filter((k) => k.tag !== '#text' && rowKey(k) !== '\u0000');
  }

  /**
   * Scrolls, gathers and sends `page/gathered`.
   * @param {GatherConfig} cfg
   */
  async function start(cfg) {
    if (run) return;
    if (!cfg || typeof cfg.gatherId !== 'string') return;
    /** @type {Run} */
    const r = { cfg: { gatherId: cfg.gatherId, sticky: cfg.sticky === true }, stopped: false, capped: false, undo: [], gone: false };
    run = r;
    r.undo.push(
      dom.on(
        window,
        'keydown',
        (/** @type {KeyboardEvent} */ e) => {
          if (!e.isTrusted || e.key !== 'Escape') return;
          e.preventDefault();
          e.stopImmediatePropagation();
          r.stopped = true;
        },
        true,
      ),
      dom.on(window, 'pagehide', () => {
        r.gone = true;
        r.stopped = true;
      }),
    );
    const t0 = performance.now();
    T.toast.show({ state: 'gathering', rows: 0, sticky: r.cfg.sticky, keys: { page: '', part: '' } });

    const snap = /** @type {FrameSnapshot | null} */ (T.snapshot.take({ mode: 'page' }));
    const hint = snap ? snap.gather : null;
    const container = hint ? T.snapshot.elementForRef(hint.ref) : null;
    T.snapshot.release();

    /** @type {string[]} */
    const order = [];
    /** @type {Map<string, PageNode>} */
    const rows = new Map();
    let containerEl = /** @type {Element | null} */ (container);
    const selector = containerEl ? C.selectorFor(containerEl) : '';

    if (snap && hint && containerEl) {
      const scroller = scrollerOf(containerEl);
      const scrolling = scroller ?? read(scrollingElementOf, dom.doc) ?? dom.root();
      const startX = scrollX;
      const startY = scrollY;
      const startTop = scroller ? scrollTopOf?.get?.call(scroller) ?? 0 : 0;
      const containerNode = findRef(snap.root, hint.ref);
      merge(order, rows, rowsOf(containerNode));
      T.toast.show({ state: 'gathering', rows: order.length, sticky: r.cfg.sticky, keys: { page: '', part: '' } });
      let noGrowth = 0;
      while (!r.stopped) {
        if (order.length >= L.gatherMaxRows || performance.now() - t0 >= L.gatherMaxMs) {
          r.capped = true;
          break;
        }
        const before = scroller ? scrollTopOf?.get?.call(scroller) ?? 0 : scrollY;
        const page = scroller ? clientHeightOf?.call(scroller) ?? innerHeight : innerHeight;
        if (scroller) scrollTopOf?.set?.call(scroller, before + 0.8 * page);
        else window.scrollTo({ left: scrollX, top: scrollY + 0.8 * innerHeight, behavior: 'instant' });
        await twoFrames();
        await quiet(scroller ?? dom.body() ?? dom.doc);
        if (r.stopped) break;
        if (containerEl && !containerEl.isConnected) {
          containerEl = selector ? dom.query(dom.doc, selector.split(' >>> ')[0]) : null;
          if (!containerEl) break;
        }
        const added = merge(order, rows, rowsNow(/** @type {Element} */ (containerEl)));
        if (order.length > L.gatherMaxRows) {
          order.length = L.gatherMaxRows;
          r.capped = true;
        }
        T.toast.show({ state: 'gathering', rows: order.length, sticky: r.cfg.sticky, keys: { page: '', part: '' } });
        const after = scroller ? scrollTopOf?.get?.call(scroller) ?? 0 : scrollY;
        const atEnd = Math.abs(after - before) < 1 || after + page >= (scrollHeightOf?.call(scrolling) ?? 0) - 2;
        noGrowth = added > 0 ? 0 : noGrowth + 1;
        if (atEnd && noGrowth >= L.gatherNoGrowthSteps) break;
      }
      // Back to where the user was.
      if (scroller) scrollTopOf?.set?.call(scroller, startTop);
      window.scrollTo({ left: startX, top: startY, behavior: 'instant' });
      if (containerNode) {
        const counter = { next: maxRef(snap.root) + 1 };
        containerNode.kids = order.map((k) => renumber(/** @type {PageNode} */ (rows.get(k)), counter));
      }
      // The worker reads the gathered row count from here (summary.rows; the copy of a gather
      // drops the rows-off-screen warning itself).
      snap.gather = { ...hint, rows: order.length };
      if (r.capped) snap.stats.truncated = true;
    }
    for (const off of r.undo) off();
    run = null;
    if (r.gone || !snap) {
      T.toast.hide();
      return;
    }
    const reply = await C.send(K.MSG.PAGE_GATHERED, { gatherId: r.cfg.gatherId, snapshot: snap });
    if (reply && reply.ok === true && reply.summary && typeof reply.summary === 'object') {
      T.toast.show({
        state: 'copied',
        summary: reply.summary,
        sticky: r.cfg.sticky,
        keys: { page: '', part: '' },
        stopped: r.stopped && !r.capped,
      });
    } else {
      T.toast.show({ state: 'error', errorCode: reply?.error?.code ?? K.ERR.INTERNAL, sticky: r.cfg.sticky, keys: { page: '', part: '' } });
    }
  }

  /** @param {Function | undefined} g @param {any} obj @returns {any} */
  function read(g, obj) {
    if (!g) return undefined;
    try {
      return g.call(obj);
    } catch {
      return undefined;
    }
  }

  T.gather = Object.freeze({
    start,
    /** Stops gathering (the Stop button); the rows so far are copied. */
    stop: () => {
      if (run) run.stopped = true;
    },
    /** @returns {boolean} */
    active: () => run !== null,
  });
})();
