// @ts-check
// Page scripts: the toast (screens.md S3). One message in the bottom right corner of the page, in
// a closed shadow root, after every copy. It never takes focus. Page data (the title) is never
// shown; every text is set with textContent.

/** @typedef {import('../shared/types.js').ToastModel} ToastModel */
/** @typedef {import('../shared/types.js').CopySummary} CopySummary */

/**
 * The toast model plus what gather.js adds: the row count while gathering, and whether the user
 * stopped the gather early.
 * @typedef {ToastModel & { rows?: number, stopped?: boolean }} ToastInput
 */

(() => {
  const G = /** @type {any} */ (globalThis);
  const T = (G.__thimble ??= {});
  if (T.toast) return;
  /** @type {any} */
  const C = T.core;
  const { K } = C;
  const W = K.WARN;
  const MSG = K.MSG;

  /** @param {number} n @returns {string} en-US grouping, "2,140" */
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  /** @param {number} n @param {string} one @param {string} many @returns {string} */
  const count = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;

  /** @param {number} tokens @returns {string} "About 2,800 tokens" (2 significant figures above 1,000) */
  function tokensLine(tokens) {
    let t = Math.max(0, Math.round(tokens));
    if (t > 1000) {
      const step = 10 ** (Math.floor(Math.log10(t)) - 1);
      t = Math.round(t / step) * step;
    }
    return `About ${count(t, 'token', 'tokens')}`;
  }

  /**
   * Warning lines in the order of screens.md §0, at most `max`.
   * @param {CopySummary} s
   * @param {number} max
   * @returns {{ code: string, text: string }[]}
   */
  function warningLines(s, max) {
    const have = new Set(Array.isArray(s.warnings) ? s.warnings : []);
    /** @type {{ code: string, text: string }[]} */
    const out = [];
    const n = (/** @type {unknown} */ v) => (typeof v === 'number' && v > 0 ? v : 1);
    /** @type {[string, () => string][]} */
    const table = [
      [W.SECRETS_HIDDEN, () => (n(s.secretsHidden) === 1 ? '1 secret was hidden.' : `${fmt(n(s.secretsHidden))} secrets were hidden.`)],
      [W.LONG, () => 'That is long for one message. Copy this part gives you less.'],
      [
        W.FRAMES_UNREADABLE,
        () =>
          n(s.framesUnreadable) === 1
            ? '1 embedded part could not be read.'
            : `${fmt(n(s.framesUnreadable))} embedded parts could not be read.`,
      ],
      [W.ROWS_OFFSCREEN, () => 'Some rows are off screen.'],
      [W.AI_INSTRUCTIONS, () => 'This page has text aimed at AI tools. It is marked in the copy.'],
      [W.TRUNCATED, () => 'This page is very long. Thimble copied the first part.'],
      [W.CANVAS, () => 'Part of this page is a picture, so its text was not copied.'],
      [W.NOT_STORED, () => 'This copy is too large to preview.'],
    ];
    for (const [code, text] of table) {
      if (out.length >= max) break;
      if (have.has(code)) out.push({ code, text: text() });
    }
    return out;
  }

  /**
   * The first line of a copied toast.
   * @param {CopySummary} s
   * @param {ToastInput} m
   * @returns {string}
   */
  function copiedText(s, m) {
    const words = count(s.words, 'word', 'words');
    if (s.kind === 'gather') {
      const rows = count(s.rows, 'row', 'rows');
      return m.stopped
        ? `Stopped at ${rows}. Copied ${words}. Paste it into your AI.`
        : `Copied ${rows} (${words}). Paste it into your AI.`;
    }
    if (s.kind === 'part' && s.parts > 1) return `Copied ${words} from ${fmt(s.parts)} parts. Paste it into your AI.`;
    return `Copied ${words}. Paste it into your AI.`;
  }

  /**
   * @typedef {Object} Current
   * @property {HTMLElement} host
   * @property {HTMLElement} box
   * @property {ShadowRoot} root
   * @property {ToastInput} model
   * @property {ReturnType<typeof setTimeout> | null} timer
   * @property {boolean} timed
   * @property {(() => void)} detach
   */

  /** @type {Current | null} */
  let cur = null;

  /** @param {string} cls @param {string} [text] @returns {HTMLElement} */
  function el(cls, text) {
    const e = C.dom.make('span');
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  /**
   * @param {string} label
   * @param {string} cls
   * @param {() => void} onClick
   * @returns {HTMLButtonElement}
   */
  function button(label, cls, onClick) {
    const b = C.dom.make('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.addEventListener('click', (/** @type {MouseEvent} */ e) => {
      if (!e.isTrusted) return;
      e.stopPropagation();
      onClick();
    });
    return b;
  }

  function clearTimer() {
    if (cur && cur.timer) {
      clearTimeout(cur.timer);
      cur.timer = null;
    }
  }

  /** @param {number} ms */
  function arm(ms) {
    clearTimer();
    if (!cur || !cur.timed) return;
    const mine = cur;
    mine.timer = setTimeout(() => {
      if (cur === mine) hide();
    }, ms);
  }

  /** Removes the toast (120 ms departure, instant with reduced motion). */
  function hide() {
    const c = cur;
    if (!c) return;
    cur = null;
    if (c.timer) clearTimeout(c.timer);
    c.detach();
    c.box.setAttribute('data-leaving', '');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => c.host.remove(), reduce ? 0 : 120);
  }

  /** @param {KeyboardEvent} e */
  function onKey(e) {
    if (!e.isTrusted || e.key !== 'Escape' || !cur) return;
    if (T.picker && T.picker.active()) return;
    if (cur.model.state === 'gathering') return; // gather.js stops on Esc
    const focusInside = cur.root.activeElement !== null;
    if (focusInside || !C.isEditable(C.deepActiveElement())) hide();
  }

  /** @param {CopySummary} summary @returns {Promise<Blob>} */
  async function lastText(summary) {
    const reply = await C.send(MSG.PAGE_GET_LAST_TEXT, { copyId: summary.id });
    if (!reply || reply.ok !== true || typeof reply.text !== 'string') throw new Error('no text');
    return new Blob([reply.text], { type: 'text/plain' });
  }

  /**
   * Writes the last copy from the click itself (the worker's write was blocked).
   * @param {ToastInput} m
   */
  function copyAgain(m) {
    const summary = /** @type {CopySummary} */ (m.summary);
    /** @param {boolean} ok */
    const done = (ok) => {
      if (!cur || cur.model !== m) return;
      if (ok) show({ ...m, summary: { ...summary, copied: true } });
      else render({ ...m, refused: true });
    };
    try {
      // Synchronous in the click: the promise of the text goes into the ClipboardItem.
      const item = new ClipboardItem({ 'text/plain': lastText(summary) });
      navigator.clipboard.write([item]).then(
        () => done(true),
        () => done(false),
      );
    } catch {
      done(false);
    }
  }

  /** @param {CopySummary} s @param {HTMLElement} lines */
  function addSeeLink(s, lines) {
    void s;
    lines.append(button('See what was copied', 'n-btn n-btn-link', () => void C.send(MSG.PAGE_OPEN_RESULT)));
  }

  /** @param {ToastInput} m */
  function startGather(m) {
    void C.send(MSG.PAGE_GATHER_START).then((/** @type {any} */ reply) => {
      if (reply && reply.ok === true && typeof reply.gatherId === 'string') {
        T.gather.start({ gatherId: reply.gatherId, sticky: m.sticky });
      } else {
        show({ state: 'error', errorCode: reply?.error?.code ?? K.ERR.INTERNAL, sticky: m.sticky, keys: m.keys });
      }
    });
  }

  /**
   * Fills the toast box for a model.
   * @param {ToastInput & { refused?: boolean }} m
   */
  function render(m) {
    if (!cur) return;
    const box = cur.box;
    box.replaceChildren();
    box.className = 'n-toast n-toast-page';
    const lines = el('n-toast-lines');
    let lead = /** @type {Element} */ (C.icon('check'));
    let timed = false;
    if (m.state === 'error') {
      box.classList.add('n-toast-danger');
      box.setAttribute('role', 'alert');
      lead = C.icon('error');
      const code = typeof m.errorCode === 'string' && m.errorCode in K.ERROR_TEXT ? m.errorCode : K.ERR.INTERNAL;
      lines.append(el('n-strong', K.ERROR_TEXT[code]));
      if (code === K.ERR.CANVAS_ONLY) lines.append(button('Copy for agent', 'n-btn n-btn-sm', () => void C.send(MSG.PAGE_OPEN_KIT)));
    } else if (m.state === 'gathering') {
      box.setAttribute('role', 'status');
      lead = el('');
      const rows = typeof m.rows === 'number' ? m.rows : 0;
      const bar = el('n-progress-indeterminate');
      bar.setAttribute('aria-hidden', 'true');
      lines.append(el('n-strong', `Gathering rows… ${fmt(rows)} so far.`), el('n-caption', 'Press Esc to stop.'), bar);
      lines.append(button('Stop', 'n-btn n-btn-sm', () => T.gather && T.gather.stop()));
    } else {
      box.setAttribute('role', 'status');
      const s = m.summary;
      if (!s) return;
      if (!s.copied) {
        lead = C.icon('warning');
        if (m.refused) {
          lines.append(el('n-strong', 'Your browser blocked copying on this page. Open the preview to copy it.'));
          addSeeLink(s, lines);
        } else {
          lines.append(el('n-strong', 'Your browser blocked copying.'));
          lines.append(button('Copy', 'n-btn n-btn-primary n-btn-sm', () => copyAgain(m)));
        }
      } else {
        timed = !m.sticky;
        lines.append(el('n-strong', copiedText(s, m)));
        if (!(s.kind === 'gather' && m.stopped)) lines.append(el('n-caption', tokensLine(s.tokens)));
        for (const w of warningLines(s, 2)) {
          lines.append(el('', w.text));
          if (w.code === W.ROWS_OFFSCREEN) lines.append(button('Gather all rows', 'n-btn n-btn-sm', () => startGather(m)));
        }
        addSeeLink(s, lines);
      }
    }
    const close = button('', 'n-iconbtn n-iconbtn-sm', hide);
    close.setAttribute('aria-label', 'Close');
    close.append(C.icon('close', 16));
    box.append(lead, lines, close);
    cur.timed = timed;
    if (timed) arm(K.LIMITS.toastMs);
    else clearTimer();
  }

  /**
   * Shows the toast for a model, replacing the one on the page.
   * @param {ToastInput} model
   */
  function show(model) {
    if (!model || typeof model !== 'object') return;
    // Gathering progress updates the toast in place.
    if (cur && model.state === 'gathering' && cur.model.state === 'gathering') {
      cur.model = model;
      const strong = cur.box.querySelector('.n-strong');
      if (strong) strong.textContent = `Gathering rows… ${fmt(typeof model.rows === 'number' ? model.rows : 0)} so far.`;
      return;
    }
    if (cur) {
      const old = cur;
      cur = null;
      if (old.timer) clearTimeout(old.timer);
      old.detach();
      old.host.remove();
    }
    const { host, root } = C.makeHost('toast');
    const box = C.dom.make('div');
    box.className = 'n-toast n-toast-page';
    box.setAttribute('role', model.state === 'error' ? 'alert' : 'status');
    root.append(box);
    const onEnter = () => clearTimer();
    const onLeave = () => arm(K.LIMITS.toastMs / 2);
    /** @param {FocusEvent} e */
    const onFocusOut = (e) => {
      if (!e.relatedTarget || !box.contains(/** @type {Node} */ (e.relatedTarget))) arm(K.LIMITS.toastMs / 2);
    };
    box.addEventListener('pointerenter', onEnter);
    box.addEventListener('pointerleave', onLeave);
    box.addEventListener('focusin', onEnter);
    box.addEventListener('focusout', onFocusOut);
    const offKey = C.dom.on(window, 'keydown', onKey, true);
    const offHide = C.dom.on(window, 'pagehide', () => hide());
    cur = {
      host,
      box,
      root,
      model,
      timer: null,
      timed: false,
      detach: () => {
        offKey();
        offHide();
      },
    };
    // The live region is in the page first and filled a moment later, so it is announced once.
    const mine = cur;
    requestAnimationFrame(() => {
      if (cur === mine) render(model);
    });
    setTimeout(() => {
      if (cur === mine && mine.box.childElementCount === 0) render(model);
    }, 50);
  }

  T.toast = Object.freeze({
    show,
    hide,
    /** @returns {boolean} */
    visible: () => cur !== null,
  });
})();
