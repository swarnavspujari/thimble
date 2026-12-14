// @ts-check
// Page scripts: the page tree. __thimble.snapshot.take() copies what the page shows (closed shadow
// roots and same-origin frames included) into plain, serializable PageNode objects.
//
// Every string read here is untrusted page data. It is copied as data; nothing is ever parsed as
// markup or run. Maps keyed by page strings use null-prototype objects.

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('../shared/types.js').FrameSnapshot} FrameSnapshot */
/** @typedef {import('../shared/types.js').SnapshotStats} SnapshotStats */
/** @typedef {import('../shared/types.js').SnapshotOptions} SnapshotOptions */
/** @typedef {import('../shared/types.js').PageMeta} PageMeta */
/** @typedef {import('../shared/types.js').MicroItem} MicroItem */
/** @typedef {import('../shared/types.js').FormState} FormState */
/** @typedef {import('../shared/types.js').GatherHint} GatherHint */
/** @typedef {import('../shared/types.js').Display} Display */

/**
 * State of one walk. A part walk is shared by every part of one pick so refs stay unique.
 * @typedef {Object} Walk
 * @property {SnapshotStats} stats
 * @property {number} nextRef
 * @property {boolean} boxes
 * @property {'page'|'part'|'kit'} mode
 * @property {Map<number, Element>} refEl
 * @property {Map<Element, number>} elRef
 * @property {Element[]} scrollers   elements with overflow-y auto or scroll
 * @property {boolean} stop
 * @property {number} t0
 * @property {Disclosures | null} disc   disclosure panels and their controls (found once per walk)
 */

/**
 * Disclosure panels of the page: element → its label ('' when the label is already page text),
 * and the controls (accordion buttons, tabs) whose names became panel labels.
 * @typedef {Object} Disclosures
 * @property {Map<Element, string>} panels
 * @property {Set<Element>} controls
 */

/**
 * What a child inherits from its parent during the walk.
 * @typedef {Object} Inherit
 * @property {string | null} bg      nearest opaque background 'rgb(...)', null when an image is behind
 * @property {number} fontSize
 * @property {number} fontWeight
 * @property {boolean} pre
 * @property {boolean} ink           false: the parent's own text is invisible (colour)
 * @property {number} offX           add to a client rect x to get document x
 * @property {number} offY
 * @property {boolean} [collapsed]  inside a collapsed disclosure: only the element's own styles hide it
 */

(() => {
  const G = /** @type {any} */ (globalThis);
  const T = (G.__thimble ??= {});
  if (T.snapshot) return;
  /** @type {any} */
  const C = T.core;
  const { dom, K } = C;
  const L = K.LIMITS;

  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'head', 'meta', 'link', 'title', 'base', 'thimble-ui']);
  /** Elements whose children are not walked (their content is described by attributes or state). */
  const LEAF = new Set(['svg', 'img', 'canvas', 'video', 'audio', 'select', 'textarea', 'input', 'iframe', 'frame', 'object', 'embed', 'picture', 'math', 'br', 'hr', 'wbr', 'area', 'map']);
  const ATTR_ALLOW = new Set([
    'href', 'src', 'alt', 'title', 'lang', 'dir', 'colspan', 'rowspan', 'scope', 'headers', 'datetime',
    'type', 'start', 'reversed', 'min', 'max', 'download', 'itemprop', 'itemtype', 'itemscope', 'class',
    'id', 'data-testid', 'data-lang', 'data-language', 'aria-level', 'aria-rowcount', 'aria-colcount', 'aria-rowindex', 'aria-colindex',
    'aria-setsize', 'aria-posinset', 'aria-sort', 'aria-selected', 'aria-checked', 'aria-pressed',
    'aria-current', 'aria-expanded', 'aria-disabled', 'disabled', 'poster',
  ]);
  const URL_ATTRS = new Set(['href', 'src', 'poster']);
  const SIZE_TAGS = new Set(['img', 'video', 'canvas']);
  const NAME_TAGS = new Set(['input', 'select', 'textarea', 'img', 'svg', 'table', 'fieldset', 'figure', 'iframe', 'frame', 'area', 'meter', 'progress', 'output', 'object', 'embed']);
  const SECRET_AUTOCOMPLETE = ['cc-number', 'cc-csc', 'cc-exp', 'one-time-code', 'current-password', 'new-password'];
  const TEXT_TYPES = new Set(['', 'text', 'search', 'email', 'url', 'tel']);
  const DATE_TYPES = new Set(['date', 'datetime-local', 'month', 'week', 'time']);
  const BUTTON_TYPES = new Set(['submit', 'button', 'reset', 'image']);
  const META_PREFIX = /^(og|twitter|article|product):/;
  const META_NAMES = new Set(['description', 'author', 'keywords']);

  const attrsOf = Object.getOwnPropertyDescriptor(Element.prototype, 'attributes')?.get;
  const scrollHeightOf = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollHeight')?.get;
  const clientHeightOf = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight')?.get;
  const clientLeftOf = Object.getOwnPropertyDescriptor(Element.prototype, 'clientLeft')?.get;
  const clientTopOf = Object.getOwnPropertyDescriptor(Element.prototype, 'clientTop')?.get;
  const contentDocOf = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentDocument')?.get;
  const frameContentDocOf = Object.getOwnPropertyDescriptor(HTMLFrameElement.prototype, 'contentDocument')?.get;
  const docTitle = Object.getOwnPropertyDescriptor(Document.prototype, 'title')?.get;
  const docContentType = Object.getOwnPropertyDescriptor(Document.prototype, 'contentType')?.get;
  const docScrolling = Object.getOwnPropertyDescriptor(Document.prototype, 'scrollingElement')?.get;
  const inputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.get;
  const inputChecked = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')?.get;
  const textareaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.get;
  const selectOptions = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'options')?.get;
  const optionText = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'text')?.get;
  const optionSelected = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'selected')?.get;
  const optionDisabled = Object.getOwnPropertyDescriptor(HTMLOptionElement.prototype, 'disabled')?.get;
  const matches = Element.prototype.matches;

  /** @param {Function | undefined} g @param {any} obj @param {any} [fallback] */
  const read = (g, obj, fallback = undefined) => {
    if (!g) return fallback;
    try {
      return g.call(obj);
    } catch {
      return fallback;
    }
  };

  /** @param {string} s @returns {string} */
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  /** @param {string} s @param {number} n @returns {string} */
  const cut = (s, n) => (s.length > n ? s.slice(0, n) : s);

  /** @returns {SnapshotStats} */
  function newStats() {
    return {
      nodes: 0,
      textChars: 0,
      hiddenSkipped: 0,
      shadowRoots: 0,
      framesUnreadable: 0,
      canvasArea: 0,
      viewportArea: Math.round(innerWidth * innerHeight),
      pdf: false,
      truncated: false,
      ms: 0,
    };
  }

  /** @param {'page'|'part'|'kit'} mode @param {boolean} boxes @returns {Walk} */
  function newWalk(mode, boxes) {
    return {
      stats: newStats(),
      nextRef: 0,
      boxes,
      mode,
      refEl: new Map(),
      elRef: new Map(),
      scrollers: [],
      stop: false,
      t0: performance.now(),
      disc: null,
    };
  }

  /** @param {string} d @returns {Display} */
  function mapDisplay(d) {
    switch (d) {
      case 'block':
      case 'flow-root':
      case 'flow':
        return 'block';
      case 'inline':
      case 'ruby':
        return 'inline';
      case 'inline-block':
      case 'inline-flow-root':
        return 'inline-block';
      case 'flex':
      case 'inline-flex':
        return 'flex';
      case 'grid':
      case 'inline-grid':
        return 'grid';
      case 'table':
      case 'inline-table':
        return 'table';
      case 'table-row':
        return 'row';
      case 'table-cell':
        return 'cell';
      case 'list-item':
        return 'list-item';
      case 'contents':
        return 'contents';
      default:
        return 'other';
    }
  }

  /**
   * The candidates of a srcset, parsed as the HTML standard does: a URL runs to the next white space
   * (a URL may hold commas), and its descriptor runs to the next comma. "a.jpg 240w,b.jpg 480w"
   * (no space after the comma) is two candidates.
   * @param {string} srcset
   * @returns {[string, string][]} [url, descriptor]
   */
  function srcsetCandidates(srcset) {
    /** @type {[string, string][]} */
    const out = [];
    let i = 0;
    const n = srcset.length;
    while (i < n) {
      while (i < n && /[\s,]/.test(srcset[i])) i++;
      if (i >= n) break;
      let j = i;
      while (j < n && !/\s/.test(srcset[j])) j++;
      let url = srcset.slice(i, j);
      let descriptor = '';
      if (url.endsWith(',')) {
        url = url.replace(/,+$/, '');
      } else {
        let k = j;
        while (k < n && srcset[k] !== ',') k++;
        descriptor = srcset.slice(j, k).trim();
        j = k;
      }
      if (url) out.push([url, descriptor]);
      i = j;
    }
    return out;
  }

  /** @param {string} srcset @returns {string} The URL of the largest candidate, resolved. */
  function bestSrcset(srcset) {
    let best = '';
    let bestScore = -1;
    for (const [url, descriptor] of srcsetCandidates(srcset)) {
      const d = descriptor || '1x';
      const n = parseFloat(d);
      const score = d.endsWith('w') ? n : d.endsWith('x') ? n * 10_000 : 0;
      if (Number.isFinite(score) && score > bestScore) {
        bestScore = score;
        best = url;
      }
    }
    return best ? C.resolveUrl(best) : '';
  }

  /**
   * @param {Element} el
   * @param {string} tag
   * @returns {Record<string, string> | undefined}
   */
  function attrsFor(el, tag) {
    /** @type {Record<string, string>} */
    const out = Object.create(null);
    let any = false;
    const list = read(attrsOf, el);
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        const name = String(a.name).toLowerCase();
        let value = String(a.value);
        if (!ATTR_ALLOW.has(name)) {
          if (name === 'value' && (tag === 'li' || tag === 'meter' || tag === 'progress')) {
            /* allowed */
          } else if ((name === 'width' || name === 'height') && SIZE_TAGS.has(tag)) {
            /* allowed */
          } else {
            continue;
          }
        }
        if (URL_ATTRS.has(name)) {
          value = C.resolveUrl(value);
          if (!value) continue;
        }
        value = cut(value, name === 'class' ? L.maxClassChars : L.maxAttrChars);
        out[name] = value;
        any = true;
      }
    }
    if (tag === 'img' || tag === 'source') {
      let srcset = dom.attr(el, 'srcset');
      if (!srcset && tag === 'img') {
        const parent = dom.parentElement(el);
        if (parent && dom.tag(parent) === 'picture') {
          srcset = dom
            .queryAll(parent, 'source[srcset]')
            .map((/** @type {Element} */ s) => dom.attr(s, 'srcset') ?? '')
            .join(', ');
        }
      }
      if (srcset) {
        const best = bestSrcset(srcset);
        if (best) {
          out['srcset-best'] = cut(best, L.maxAttrChars);
          any = true;
        }
      }
      if (tag === 'img') {
        const img = /** @type {HTMLImageElement} */ (el);
        if (img.naturalWidth > 0) {
          out.natural = `${img.naturalWidth}x${img.naturalHeight}`;
          any = true;
        }
      }
    }
    return any ? out : undefined;
  }

  /**
   * @param {Element} el
   * @param {string} tag
   * @returns {FormState | null}
   */
  function formStateOf(el, tag) {
    const nameOrId = `${dom.attr(el, 'name') ?? ''} ${dom.attr(el, 'id') ?? ''}`;
    const auto = (dom.attr(el, 'autocomplete') ?? '').toLowerCase();
    const secretByName = nameOrId.split(' ').some((s) => C.sensitiveName(s));
    const secretByAuto = SECRET_AUTOCOMPLETE.some((t) => auto.includes(t));
    const disabled = !!read(() => matches.call(el, ':disabled'), null, false);
    /** @type {FormState} */
    let state;
    if (tag === 'input') {
      const type = (dom.attr(el, 'type') ?? '').trim().toLowerCase();
      if (BUTTON_TYPES.has(type)) return null;
      if (type === 'password' || secretByName || secretByAuto) {
        state = { kind: 'secret' };
      } else if (type === 'checkbox' || type === 'radio') {
        state = { kind: type, checked: !!read(inputChecked, el, false) };
      } else if (type === 'file') {
        state = { kind: 'file' };
      } else {
        /** @type {FormState['kind']} */
        const kind = TEXT_TYPES.has(type)
          ? 'text'
          : type === 'number'
            ? 'number'
            : DATE_TYPES.has(type)
              ? 'date'
              : type === 'range'
                ? 'range'
                : type === 'color'
                  ? 'color'
                  : 'text';
        state = { kind, value: cut(String(read(inputValue, el, '') ?? ''), L.maxAttrChars) };
      }
    } else if (tag === 'textarea') {
      state =
        secretByName || secretByAuto
          ? { kind: 'secret' }
          : { kind: 'textarea', value: cut(String(read(textareaValue, el, '') ?? ''), L.maxTextareaChars) };
    } else if (tag === 'select') {
      const opts = read(selectOptions, el);
      /** @type {{ text: string, selected: boolean, disabled: boolean }[]} */
      const options = [];
      /** @type {string[]} */
      const chosen = [];
      if (opts) {
        for (let i = 0; i < opts.length; i++) {
          const o = opts[i];
          const text = cut(squash(String(read(optionText, o, '') ?? '')), L.maxNameChars);
          const selected = !!read(optionSelected, o, false);
          if (selected) chosen.push(text);
          if (options.length < L.maxOptions) options.push({ text, selected, disabled: !!read(optionDisabled, o, false) });
        }
      }
      state = secretByAuto ? { kind: 'secret' } : { kind: 'select', value: chosen.join(', '), options };
    } else {
      return null;
    }
    if (state.kind !== 'secret') {
      const ph = dom.attr(el, 'placeholder');
      if (ph && squash(ph)) state.placeholder = cut(squash(ph), L.maxNameChars);
    }
    if (disabled) state.disabled = true;
    return state;
  }

  /** @param {string} c @returns {{ rgb: string | null, opaque: boolean }} */
  function bgOf(c) {
    const p = C.parseColor(c);
    if (!p || p[3] < 1) return { rgb: null, opaque: false };
    return { rgb: `rgb(${p[0]}, ${p[1]}, ${p[2]})`, opaque: true };
  }

  /**
   * @param {Element} el
   * @param {string} tag
   * @param {string} text  squashed text content, for comparison
   * @returns {string}
   */
  function nameFor(el, tag, text) {
    const explicit =
      NAME_TAGS.has(tag) ||
      dom.has(el, 'aria-label') ||
      dom.has(el, 'aria-labelledby') ||
      dom.has(el, 'title') ||
      dom.has(el, 'alt');
    if (!explicit) return '';
    const name = C.accessibleName(el);
    if (!name || name === text) return '';
    return name;
  }

  /** @param {Element} el @param {string} tag @returns {Document | null} The document of a same-origin frame. */
  function frameDocOf(el, tag) {
    const d = read(tag === 'frame' ? frameContentDocOf : contentDocOf, el, null);
    return d ?? null;
  }

  /** @param {Element} el @returns {boolean} */
  function hasCanvasFallback(el) {
    return squash(dom.textContent(el)) !== '';
  }

  /**
   * @param {DOMRect} r
   * @returns {number} Area of the rect inside the viewport, CSS px².
   */
  function visibleArea(r) {
    const w = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    return w * h;
  }

  /**
   * @param {Text} t
   * @param {Walk} w
   * @param {Inherit} inh
   * @returns {PageNode | null}
   */
  function walkText(t, w, inh) {
    let s = dom.data(t);
    if (!s) return null;
    if (!inh.ink) {
      if (s.trim()) w.stats.hiddenSkipped++;
      return null;
    }
    if (!inh.pre) s = s.replace(/[ \t\n\r\f]+/g, ' ');
    if (s === '') return null;
    const room = L.maxTextChars - w.stats.textChars;
    if (s.length > room) {
      s = s.slice(0, Math.max(0, room));
      w.stats.truncated = true;
      w.stop = true;
      if (!s) return null;
    }
    w.stats.textChars += s.length;
    w.stats.nodes++;
    if (w.stats.nodes >= L.maxNodes) {
      w.stats.truncated = true;
      w.stop = true;
    }
    return { tag: '#text', ref: w.nextRef++, text: s };
  }

  /** @param {PageNode} n @returns {boolean} */
  const isInlineNode = (n) => n.tag === '#text' || n.display === 'inline' || n.display === 'inline-block';

  /**
   * Keeps a whitespace-only text node only between two siblings where one of them is inline.
   * @param {(PageNode | null)[]} raw
   * @returns {PageNode[]}
   */
  function tidyKids(raw) {
    /** @type {PageNode[]} */
    const kids = raw.filter(/** @returns {n is PageNode} */ (n) => n !== null);
    /** @type {PageNode[]} */
    const out = [];
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (k.tag === '#text' && k.text === ' ') {
        const prev = out[out.length - 1];
        const next = kids[i + 1];
        if (!prev || !next || (prev.tag === '#text' && prev.text === ' ')) continue;
        if (!isInlineNode(prev) && !isInlineNode(next)) continue;
      }
      out.push(k);
    }
    return out;
  }

  // ---------------------------------------------------------------------------------------------
  // Collapsed disclosures (output-format.md §3.7): a closed <details>, a panel an expand button or a
  // tab controls (aria-controls), an inactive tab panel, an accordion panel right after its heading
  // or button. Their content is read in place, without changing the page. Hidden content that is
  // not a disclosure stays out, and so does anything in navigation, header, footer, aside or a
  // dialog.

  /** Roles of popups and pickers: never disclosure panels. */
  const NOT_PANEL_ROLES = new Set(['menu', 'menubar', 'listbox', 'dialog', 'alertdialog', 'tooltip', 'combobox', 'tree', 'grid']);
  const CHROME_AREAS = 'nav, header, footer, aside, dialog, [role="navigation"], [role="banner"], [role="contentinfo"], '
    + '[role="complementary"], [role="dialog"], [role="alertdialog"], [aria-modal="true"], [role="menu"], [role="tooltip"]';
  /** Class words of accordion widgets. */
  const ACCORDION_CLASS = /accordion|collaps|expand|disclosure|toggle|drawer|faq|tab-?(panel|content|pane)/i;
  const closestOf = Element.prototype.closest;

  /** @param {Element} el @returns {boolean} inside navigation, header, footer, aside or a dialog */
  function inChromeArea(el) {
    try {
      return closestOf.call(el, CHROME_AREAS) !== null;
    } catch {
      return true;
    }
  }

  /** @param {Element} el @returns {boolean} inside a table's thead */
  function inTableHead(el) {
    try {
      return closestOf.call(el, 'thead') !== null;
    } catch {
      return false;
    }
  }

  /** @param {Element} el @returns {boolean} inside a form field group (a picker's toggle) */
  function inPicker(el) {
    try {
      return closestOf.call(el, 'fieldset, [role="group"], [role="radiogroup"], select') !== null;
    } catch {
      return false;
    }
  }

  /** @param {Element} el @returns {string} */
  function labelOf(el) {
    return cut(squash(C.accessibleName(el) || dom.textContent(el)), 120);
  }

  /** @param {Element} from @param {string} id @returns {Element | null} by id, in from's document or shadow root */
  function byId(from, id) {
    try {
      const root = /** @type {any} */ (dom.rootNode(from));
      return root && typeof root.getElementById === 'function' ? root.getElementById(id) : null;
    } catch {
      return null;
    }
  }

  /** @param {Walk} w @returns {Disclosures} */
  function disclosuresOf(w) {
    if (w.disc) return w.disc;
    /** @type {Disclosures} */
    const disc = { panels: new Map(), controls: new Set() };
    w.disc = disc;
    const d = dom.doc;
    for (const c of dom.queryAll(d, '[aria-controls]')) {
      const tag = dom.tag(c);
      const role = squash(dom.attr(c, 'role') ?? '').toLowerCase();
      const expanded = dom.attr(c, 'aria-expanded');
      if (tag === 'input' || tag === 'select' || tag === 'textarea' || role === 'combobox') continue;
      if (role !== 'tab' && expanded !== 'true' && expanded !== 'false') continue;
      // A popup (menu, custom select, filter dropdown) is not a disclosure.
      if (role !== 'tab' && (dom.has(c, 'aria-haspopup') || inPicker(c))) continue;
      let used = false;
      for (const id of (dom.attr(c, 'aria-controls') ?? '').split(/\s+/).filter(Boolean)) {
        const panel = byId(c, id);
        if (!panel || disc.panels.has(panel) || panel === c || dom.tag(panel) === 'template') continue;
        const prole = squash(dom.attr(panel, 'role') ?? '').toLowerCase();
        const ptag = dom.tag(panel);
        if (NOT_PANEL_ROLES.has(prole) || prole === 'list' || ptag === 'ul' || ptag === 'ol' || ptag === 'select' || inChromeArea(panel)) continue;
        disc.panels.set(panel, labelOf(c));
        used = true;
      }
      if (used) disc.controls.add(c);
    }
    for (const p of dom.queryAll(d, '[role="tabpanel"]')) {
      if (disc.panels.has(p) || inChromeArea(p)) continue;
      let label = '';
      for (const id of (dom.attr(p, 'aria-labelledby') ?? '').split(/\s+/).filter(Boolean)) {
        const t = byId(p, id);
        if (t) label = labelOf(t);
        if (label) break;
      }
      disc.panels.set(p, label || cut(squash(dom.attr(p, 'aria-label') ?? ''), 120));
    }
    return disc;
  }

  /**
   * An accordion panel without ARIA: hidden right after its heading or button, with accordion
   * class words on the panel, its trigger or their parent.
   * @param {Element} el
   * @param {CSSStyleDeclaration} style
   * @param {DOMRect} rect
   * @returns {string | null} the label ('' when the heading before it is page text), or null
   */
  function accordionLabel(el, style, rect) {
    const shut = style.display === 'none' || dom.has(el, 'hidden')
      || ((rect.height === 0 || rect.width === 0) && (style.overflow === 'hidden' || style.overflow === 'clip' || style.overflowY === 'hidden'));
    if (!shut || dom.attr(el, 'aria-hidden') === 'true' || style.visibility === 'hidden') return null;
    let prev = null;
    try {
      prev = el.previousElementSibling;
    } catch {
      prev = null;
    }
    if (!prev) return null;
    const ptag = dom.tag(prev);
    const prole = squash(dom.attr(prev, 'role') ?? '').toLowerCase();
    const heading = /^h[1-6]$/.test(ptag) || prole === 'heading';
    const button = ptag === 'button' || prole === 'button' || dom.has(prev, 'aria-expanded');
    const inner = dom.query(prev, 'button, [role="button"], [aria-expanded]');
    if (!heading && !button && !inner) return null;
    const parent = dom.parentElement(el);
    const words = [el, prev, parent].map((e) => (e ? dom.attr(e, 'class') ?? '' : '')).join(' ');
    if (!ACCORDION_CLASS.test(words)) return null;
    if (inChromeArea(el)) return null;
    return heading ? '' : labelOf(prev);
  }

  /**
   * Visibility inside a collapsed disclosure: the panel's own hiding is ignored (its rects are
   * empty), the element's own styles still count.
   * @param {Element} el
   * @param {CSSStyleDeclaration} style
   * @param {string | null} bg
   * @returns {boolean}
   */
  function collapsedVisible(el, style, bg) {
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    if (style.opacity === '0' || dom.has(el, 'hidden') || dom.attr(el, 'aria-hidden') === 'true') return false;
    if (parseFloat(style.fontSize) < 1) return false;
    if (dom.children(el).length === 0 && C.inkHidden(style, bg)) return false;
    return true;
  }

  /**
   * @param {Element} el
   * @param {Walk} w
   * @param {number} depth
   * @param {Inherit} inh
   * @param {{ force?: boolean, pickRoot?: boolean }} [flags]
   * @returns {PageNode | null}
   */
  function walkElement(el, w, depth, inh, flags = {}) {
    if (w.stop) return null;
    const tag = dom.tag(el);
    if (SKIP.has(tag)) return null;
    if (tag === 'input' && (dom.attr(el, 'type') ?? '').trim().toLowerCase() === 'hidden') return null;
    const style = dom.style(el);
    const rect = dom.rect(el);
    const own = bgOf(style.backgroundColor);
    /** @type {string | null} */
    let bg = inh.bg;
    if (own.opaque) bg = own.rgb;
    else if (style.backgroundImage && style.backgroundImage !== 'none') bg = null;
    const disc = disclosuresOf(w);
    // Its name labels the panel it opens; the control itself is not content.
    if (!flags.force && disc.controls.has(el)) return null;
    const known = disc.panels.get(el);
    let collapsed = inh.collapsed === true;
    /** @type {string | null} */
    let panelLabel = known ?? null;
    // A table header row shrunk to nothing (font-size 0) but still there for screen readers names
    // the columns: it is kept as screen-reader text.
    const srHeader = !collapsed && parseFloat(style.fontSize) < 1 && style.display !== 'none' && style.visibility === 'visible'
      && (tag === 'thead' || tag === 'th' || (tag !== 'td' && inTableHead(el)));
    const visible = flags.force || srHeader || (collapsed ? collapsedVisible(el, style, bg) : C.isVisible(el, style, { pickRoot: flags.pickRoot, bg, rect }));
    if (!visible) {
      const label = known ?? (dom.attr(el, 'aria-hidden') === 'true' ? null : accordionLabel(el, style, rect));
      if (label === null || label === undefined) {
        w.stats.hiddenSkipped++;
        return null;
      }
      panelLabel = label;
      collapsed = true;
    }
    const ref = w.nextRef++;
    w.stats.nodes++;
    w.refEl.set(ref, el);
    w.elRef.set(el, ref);
    if (w.stats.nodes >= L.maxNodes) {
      w.stats.truncated = true;
      w.stop = true;
    }
    /** @type {PageNode} */
    const node = { tag, ref };
    const roleAttr = squash(dom.attr(el, 'role') ?? '').split(' ')[0];
    const role = roleAttr || C.implicitRole(el);
    if (role) node.role = role;
    const attrs = attrsFor(el, tag);
    if (attrs) node.attrs = attrs;
    const display = collapsed && style.display === 'none' ? 'block' : mapDisplay(style.display);
    node.display = display;
    if (panelLabel !== null) node.disclosure = panelLabel;
    if (collapsed && !inh.collapsed) node.collapsed = true;
    // A collapsed panel has no boxes: its content is read in source order.
    if (w.boxes && display !== 'contents' && !collapsed) {
      node.box = [
        Math.round(rect.left + inh.offX),
        Math.round(rect.top + inh.offY),
        Math.round(rect.width),
        Math.round(rect.height),
      ];
    }
    const fontSize = parseFloat(style.fontSize) || inh.fontSize;
    const fontWeight = Number(style.fontWeight) || 400;
    if (fontSize !== inh.fontSize || fontWeight !== inh.fontWeight) node.font = { size: fontSize, weight: fontWeight };
    if (/line-through/.test(style.textDecorationLine) || tag === 's' || tag === 'del' || tag === 'strike') node.struck = true;
    if (srHeader || (!collapsed && C.isSrOnly(el, style, rect))) node.srOnly = true;
    const ws = style.whiteSpace;
    const pre = ws === 'pre' || ws === 'pre-wrap' || ws === 'break-spaces' || tag === 'pre' || tag === 'textarea';
    if (pre) node.pre = true;
    if (style.position === 'fixed' || style.position === 'sticky') node.fixed = true;
    if (NAME_TAGS.has(tag) || dom.has(el, 'aria-label') || dom.has(el, 'aria-labelledby') || dom.has(el, 'title') || dom.has(el, 'alt')) {
      const text = tag === 'table' || tag === 'figure' || tag === 'fieldset' ? '' : squash(dom.textContent(el)).slice(0, L.maxNameChars + 1);
      const name = nameFor(el, tag, text);
      if (name) node.name = name;
    }
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const form = formStateOf(el, tag);
      if (form) node.form = form;
    }
    if (!collapsed && tag === 'canvas' && !hasCanvasFallback(el)) w.stats.canvasArea += Math.round(visibleArea(rect));
    if (!collapsed && (style.overflowY === 'auto' || style.overflowY === 'scroll')) w.scrollers.push(el);

    if (tag === 'iframe' || tag === 'frame') {
      const fd = frameDocOf(el, tag);
      const fbody = fd ? dom.body(fd) ?? dom.root(fd) : null;
      if (fbody && depth < L.maxDepth) {
        const inner = {
          ...inh,
          bg: 'rgb(255, 255, 255)',
          ink: true,
          offX: inh.offX + rect.left + read(clientLeftOf, el, 0) + (parseFloat(style.paddingLeft) || 0),
          offY: inh.offY + rect.top + read(clientTopOf, el, 0) + (parseFloat(style.paddingTop) || 0),
        };
        const kid = walkElement(fbody, w, depth + 1, inner, { force: true });
        if (kid) node.kids = [kid];
      } else {
        node.frame = '';
        if (w.mode === 'part') w.stats.framesUnreadable++;
      }
      return node;
    }
    if (LEAF.has(tag)) return node;

    const sr = C.shadowRootOf(el);
    if (sr) {
      node.shadow = true;
      w.stats.shadowRoots++;
    }
    if (depth >= L.maxDepth) {
      w.stats.truncated = true;
      return node;
    }
    /** @type {Inherit} */
    const next = {
      bg,
      fontSize,
      fontWeight,
      pre,
      ink: !C.inkHidden(style, bg),
      offX: inh.offX,
      offY: inh.offY,
      // A closed <details> shows only its summary: the rest is a collapsed disclosure.
      collapsed: collapsed || (tag === 'details' && !dom.has(el, 'open')),
    };
    /** @type {(PageNode | null)[]} */
    const raw = [];
    for (const child of C.childrenFlat(el)) {
      if (w.stop) break;
      const type = dom.type(child);
      if (type === 1) raw.push(walkElement(/** @type {Element} */ (child), w, depth + 1, next));
      else if (type === 3) raw.push(walkText(/** @type {Text} */ (child), w, next));
    }
    const kids = tidyKids(raw);
    if (kids.length) node.kids = kids;
    return node;
  }

  /** @param {Element} el @returns {Inherit} Inherited state for a walk that starts at el. */
  function inheritFor(el) {
    /** @type {string | null} */
    let bg = 'rgb(255, 255, 255)';
    // Nearest opaque ancestor background (or an image behind it).
    for (let p = dom.parentElement(el); p; p = dom.parentElement(p)) {
      const s = dom.style(p);
      const b = bgOf(s.backgroundColor);
      if (b.opaque) {
        bg = b.rgb;
        break;
      }
      if (s.backgroundImage && s.backgroundImage !== 'none') {
        bg = null;
        break;
      }
    }
    const parent = dom.parentElement(el);
    const ps = parent ? dom.style(parent) : null;
    return {
      bg,
      fontSize: ps ? parseFloat(ps.fontSize) || 16 : 16,
      fontWeight: ps ? Number(ps.fontWeight) || 400 : 400,
      pre: ps ? /^(pre|pre-wrap|break-spaces)$/.test(ps.whiteSpace) : false,
      ink: true,
      offX: scrollX,
      offY: scrollY,
    };
  }

  /** @returns {PageMeta} */
  function pageMeta() {
    const d = dom.doc;
    const root = dom.root(d);
    /** @type {Record<string, string>} */
    const meta = Object.create(null);
    let count = 0;
    for (const m of dom.queryAll(d, 'meta[name], meta[property]')) {
      if (count >= 200) break;
      const key = (dom.attr(m, 'property') ?? dom.attr(m, 'name') ?? '').trim().toLowerCase();
      if (!key || !(META_NAMES.has(key) || META_PREFIX.test(key))) continue;
      if (key in meta) continue;
      const content = dom.attr(m, 'content');
      if (content === null) continue;
      meta[key] = cut(squash(content), L.maxAttrChars);
      count++;
    }
    /** @type {unknown[]} */
    const jsonLd = [];
    let budget = L.maxJsonLdChars;
    for (const s of dom.queryAll(d, 'script[type]')) {
      const type = (dom.attr(s, 'type') ?? '').trim().toLowerCase();
      if (type !== 'application/ld+json') continue;
      const text = dom.textContent(s);
      if (text.length > budget) break;
      budget -= text.length;
      try {
        jsonLd.push(JSON.parse(text));
      } catch {
        /* skipped */
      }
    }
    const canonicalEl = dom.queryAll(d, 'link[rel]').find((/** @type {Element} */ l) => /(^|\s)canonical(\s|$)/i.test(dom.attr(l, 'rel') ?? ''));
    /** @type {PageMeta} */
    const out = {
      title: cut(squash(String(read(docTitle, d, '') ?? '')), L.maxAttrChars),
      url: location.href,
      meta,
      jsonLd,
      microdata: microdata(d),
    };
    const canonical = canonicalEl ? C.resolveUrl(dom.attr(canonicalEl, 'href')) : '';
    if (canonical) out.canonical = canonical;
    const lang = root ? (dom.attr(root, 'lang') ?? '').trim() : '';
    if (lang) out.lang = cut(lang, 50);
    return out;
  }

  /** @param {Element} el @returns {string} */
  function microValue(el) {
    const tag = dom.tag(el);
    if (tag === 'meta') return dom.attr(el, 'content') ?? '';
    if (tag === 'a' || tag === 'link' || tag === 'area') return C.resolveUrl(dom.attr(el, 'href'));
    if (['img', 'audio', 'video', 'source', 'iframe', 'embed', 'track'].includes(tag)) return C.resolveUrl(dom.attr(el, 'src'));
    if (tag === 'object') return C.resolveUrl(dom.attr(el, 'data'));
    if (tag === 'time') return dom.attr(el, 'datetime') ?? squash(dom.textContent(el));
    if (tag === 'data' || tag === 'meter') return dom.attr(el, 'value') ?? '';
    return squash(dom.textContent(el));
  }

  /**
   * @param {Element} el an itemscope element
   * @param {number} depth
   * @returns {MicroItem}
   */
  function microItem(el, depth) {
    /** @type {Record<string, (string | MicroItem)[]>} */
    const props = Object.create(null);
    /** @param {Element} parent */
    const visit = (parent) => {
      for (const c of Array.from(dom.children(parent))) {
        const names = squash(dom.attr(c, 'itemprop') ?? '');
        const scoped = dom.has(c, 'itemscope');
        if (names) {
          const value = scoped && depth < 4 ? microItem(c, depth + 1) : cut(microValue(c), L.maxAttrChars);
          for (const name of names.split(' ')) {
            const list = (props[name] ??= []);
            if (list.length < 50) list.push(value);
          }
        }
        if (!scoped) visit(c);
      }
    };
    visit(el);
    return { type: cut((dom.attr(el, 'itemtype') ?? '').trim(), L.maxAttrChars), props };
  }

  /** @param {Document} d @returns {MicroItem[]} */
  function microdata(d) {
    /** @type {MicroItem[]} */
    const items = [];
    for (const el of dom.queryAll(d, '[itemscope]')) {
      if (items.length >= 50) break;
      if (dom.has(el, 'itemprop')) continue;
      items.push(microItem(el, 1));
    }
    return items;
  }

  /** @returns {FrameSnapshot['viewport']} */
  function viewport() {
    return { width: innerWidth, height: innerHeight, scrollX: Math.round(scrollX), scrollY: Math.round(scrollY), dpr: devicePixelRatio };
  }

  /** @returns {boolean} */
  function isPdf() {
    const d = dom.doc;
    if (read(docContentType, d, '') === 'application/pdf') return true;
    const vp = innerWidth * innerHeight;
    for (const e of dom.queryAll(d, 'embed[type], object[type]')) {
      if ((dom.attr(e, 'type') ?? '').toLowerCase() !== 'application/pdf') continue;
      const r = dom.rect(e);
      if (vp > 0 && r.width * r.height >= 0.8 * vp) return true;
    }
    return false;
  }

  /** @param {Element} el @returns {string} The shape of a row: tag, role and class names without digits. */
  function shapeOf(el) {
    const cls = (dom.attr(el, 'class') ?? '')
      .split(/\s+/)
      .filter((/** @type {string} */ c) => c && !/\d/.test(c))
      .sort()
      .join('.');
    return `${dom.tag(el)}|${dom.attr(el, 'role') ?? ''}|${cls}`;
  }

  /**
   * @param {Element} el
   * @returns {{ shape: string, count: number }} The most common shape among the children.
   */
  function dominantShape(el) {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (const c of Array.from(dom.children(el))) {
      const tag = dom.tag(c);
      if (SKIP.has(tag)) continue;
      const s = shapeOf(c);
      counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    let shape = '';
    let count = 0;
    for (const [s, n] of counts) {
      if (n > count) {
        shape = s;
        count = n;
      }
    }
    return { shape, count };
  }

  /**
   * Breadth-first search below `start` for the element with the most same-shape children (≥ 10).
   * @param {Element} start
   * @param {Walk} w
   * @param {number} maxDepth
   * @returns {{ el: Element, count: number } | null}
   */
  function findRowContainer(start, w, maxDepth) {
    /** @type {{ el: Element, count: number } | null} */
    let best = null;
    /** @type {[Element, number][]} */
    const queue = [[start, 0]];
    let visited = 0;
    while (queue.length && visited < 3000) {
      const item = queue.shift();
      if (!item) break;
      const [el, depth] = item;
      visited++;
      if (w.elRef.has(el)) {
        const { count } = dominantShape(el);
        if (count >= 10 && (!best || count > best.count)) best = { el, count };
      }
      if (depth < maxDepth) {
        const sr = C.shadowRootOf(el);
        for (const c of Array.from(dom.children(el))) queue.push([c, depth + 1]);
        if (sr) for (const c of Array.from(dom.children(/** @type {any} */ (sr)))) queue.push([c, depth + 1]);
      }
    }
    return best;
  }

  /**
   * Whether a run of rows is virtualised (only the rows near the scroll position exist), seen
   * without scrolling: the rows are placed by position or transform, or the list (or a wrapper up
   * to `stop`) is much taller than the rows it holds (a spacer). A long static list (references,
   * a code listing) is neither, so it gets no Gather prompt.
   * @param {Element} el the row container
   * @param {Element} stop
   * @returns {boolean}
   */
  function virtualized(el, stop) {
    const rows = Array.from(dom.children(el));
    if (!rows.length) return false;
    for (const r of rows.slice(0, 3)) {
      const st = dom.style(r);
      if (st.position === 'absolute' || (st.transform && st.transform !== 'none')) return true;
    }
    const rowsHeight = rows.reduce((sum, r) => sum + dom.rect(r).height, 0);
    // The list's own scroll height counts when it is the scroller (a ::after spacer).
    let height = Math.max(dom.rect(el).height, read(scrollHeightOf, el, 0));
    if (height > 1.5 * rowsHeight + 100) return true;
    const own = dom.style(el);
    const placed = own.position === 'absolute' || (own.transform && own.transform !== 'none');
    for (let p = dom.parentElement(el), i = 0; p && i < 4; p = dom.parentElement(p), i++) {
      const h = dom.rect(p).height;
      if (placed && h > 1.5 * height + 100) return true;
      if (p === stop) break;
      height = Math.max(height, h);
    }
    return false;
  }

  /** @param {Walk} w @returns {GatherHint | null} */
  function gatherHint(w) {
    const d = dom.doc;
    // (a) An ARIA count larger than the rows on the page.
    for (const grid of dom.queryAll(d, '[aria-rowcount]')) {
      const ref = w.elRef.get(grid);
      if (ref === undefined) continue;
      const expected = parseInt(dom.attr(grid, 'aria-rowcount') ?? '', 10);
      const rows = dom.queryAll(grid, '[role="row"], tr');
      if (!Number.isFinite(expected) || expected <= rows.length || rows.length === 0) continue;
      const container = dom.parentElement(rows[rows.length - 1]);
      const cref = container ? w.elRef.get(container) : undefined;
      const count = container ? Array.from(dom.children(container)).length : rows.length;
      return { ref: cref ?? ref, rows: count, expected, reason: 'aria-count' };
    }
    for (const item of dom.queryAll(d, '[aria-setsize]')) {
      const parent = dom.parentElement(item);
      if (!parent) continue;
      const ref = w.elRef.get(parent);
      if (ref === undefined) continue;
      const expected = parseInt(dom.attr(item, 'aria-setsize') ?? '', 10);
      const count = Array.from(dom.children(parent)).length;
      if (Number.isFinite(expected) && expected > count) return { ref, rows: count, expected, reason: 'aria-count' };
    }
    // (b) A scroll container whose content is much taller than its window.
    for (const s of w.scrollers) {
      const sh = read(scrollHeightOf, s, 0);
      const ch = read(clientHeightOf, s, 0);
      if (!(ch > 0 && sh > 1.5 * ch)) continue;
      const found = findRowContainer(s, w, 5);
      const ref = found ? w.elRef.get(found.el) : undefined;
      if (found && ref !== undefined && virtualized(found.el, s)) return { ref, rows: found.count, expected: null, reason: 'scroll-container' };
    }
    // (c) The page itself scrolls a long way and its main region holds a long run of rows.
    const scroller = read(docScrolling, d, null) ?? dom.root(d);
    if (scroller && read(scrollHeightOf, scroller, 0) > 3 * innerHeight) {
      const main = dom.query(d, 'main, [role="main"]') ?? dom.body(d);
      if (main) {
        const found = findRowContainer(main, w, 8);
        const ref = found ? w.elRef.get(found.el) : undefined;
        if (found && ref !== undefined && virtualized(found.el, main)) return { ref, rows: found.count, expected: null, reason: 'window' };
      }
    }
    return null;
  }

  /** The element map of the last take(), for gather (refs are only valid for that snapshot). */
  /** @type {Walk | null} */
  let lastWalk = null;

  /**
   * @param {SnapshotOptions} [opts]
   * @returns {FrameSnapshot | null} null in a frame whose parent is same-origin (the parent's
   *   snapshot already holds it)
   */
  function take(opts = { mode: 'page' }) {
    const mode = opts && (opts.mode === 'kit' || opts.mode === 'part') ? opts.mode : 'page';
    const isTop = window === window.top;
    if (!isTop) {
      let inlined = false;
      try {
        inlined = window.frameElement !== null;
      } catch {
        inlined = false;
      }
      if (inlined) return null;
    }
    const w = newWalk(mode, !(opts && opts.boxes === false));
    const d = dom.doc;
    const start = dom.body(d) ?? dom.root(d);
    /** @type {PageNode | null} */
    const walked = start ? walkElement(start, w, 0, inheritFor(start), { force: true }) : null;
    /** @type {PageNode} */
    const root = walked ?? { tag: 'body', ref: w.nextRef++ };
    w.stats.pdf = isPdf();
    /** @type {GatherHint | null} */
    let gather = null;
    try {
      gather = mode === 'part' ? null : gatherHint(w);
    } catch {
      // The hint is optional: a page that breaks it still gets copied.
    }
    w.stats.ms = Math.round(performance.now() - w.t0);
    lastWalk = w;
    return {
      key: '',
      url: location.href,
      top: isTop,
      meta: pageMeta(),
      root,
      stats: w.stats,
      gather,
      viewport: viewport(),
    };
  }

  /**
   * The same walk as take(), rooted at el (its own aria-hidden is ignored).
   * @param {Element} el
   * @param {Walk} [shared] from newPartWalk(), to keep refs unique across parts
   * @returns {PageNode | null}
   */
  function takePart(el, shared) {
    const w = shared ?? newWalk('part', true);
    w.stop = false;
    const node = walkElement(el, w, 0, inheritFor(el), { pickRoot: true });
    w.stats.ms = Math.round(performance.now() - w.t0);
    return node;
  }

  T.snapshot = Object.freeze({
    take,
    takePart,
    /** @returns {Walk} */
    newPartWalk: () => newWalk('part', true),
    meta: pageMeta,
    viewport,
    /** @param {Element} el @returns {{ shape: string, count: number }} */
    dominantShape,
    /** @param {number} ref @returns {Element | null} The element of a ref of the last take(). */
    elementForRef: (ref) => lastWalk?.refEl.get(ref) ?? null,
    /** Forget the element map of the last take() (it holds page elements). */
    release: () => {
      lastWalk = null;
    },
  });
})();
