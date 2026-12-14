// @ts-check
// Page scripts: the shared core. Namespace, safe DOM access, visibility, shadow roots, URLs, roles,
// accessible names, selectors and the closed shadow host of the in-page UI.
//
// Classic script, isolated world. Every string read from the page is untrusted data. The page can
// clobber named properties of `window`, `document` and `<form>` elements, so this file reads them
// through getters captured from the prototypes once, at the top.

/**
 * @typedef {Object} ThimbleCore
 * @property {any} K
 * @property {(el: Element) => ShadowRoot | null} shadowRootOf
 * @property {(node: Node) => Node[]} childrenFlat
 * @property {(el: Element, style: CSSStyleDeclaration, opts?: { pickRoot?: boolean, bg?: string | null, rect?: DOMRect }) => boolean} isVisible
 * @property {(el: Element, style: CSSStyleDeclaration, box: DOMRect) => boolean} isSrOnly
 * @property {(raw: string | null | undefined) => string} resolveUrl
 * @property {(el: Element) => string} implicitRole
 * @property {(el: Element) => string} accessibleName
 * @property {(name: string) => boolean} sensitiveName
 * @property {(el: Element) => string} selectorFor
 * @property {(name: string) => { host: HTMLElement, root: ShadowRoot }} makeHost
 */

(() => {
  const G = /** @type {any} */ (globalThis);
  const T = (G.__thimble ??= {});
  if (T.core) return;

  // BEGIN COPIED CONSTANTS (test/unit/page-constants.test.js compares them with src/shared)
  const K = Object.freeze({
    PROTOCOL_VERSION: 1,
    TARGET_SW: 'sw',
    LIMITS: Object.freeze({
      maxNodes: 150000,
      maxTextChars: 5000000,
      maxDepth: 400,
      maxNameChars: 500,
      maxAttrChars: 2000,
      maxClassChars: 200,
      maxJsonLdChars: 1000000,
      maxOptions: 100,
      maxTextareaChars: 5000,
      snapshotTimeoutMs: 10000,
      maxOutputChars: 2000000,
      longTokens: 100000,
      maxTableRows: 5000,
      maxStoredBytes: 8000000,
      maxParts: 20,
      pickTtlMs: 600000,
      gatherMaxRows: 2000,
      gatherMaxMs: 60000,
      gatherStepWaitMs: 400,
      gatherQuietMs: 150,
      gatherNoGrowthSteps: 3,
      gatherTtlMs: 120000,
      toastMs: 8000,
      recentCopyMs: 120000,
      busyTtlMs: 30000,
      badgeMs: 4000,
      kitSessionTtlMs: 600000,
      kitMaxBodyBytes: 1000000,
      kitMaxBodiesBytes: 25000000,
      kitMaxEntries: 3000,
      kitMaxHtmlBytes: 15000000,
      kitScreenshotMaxHeight: 16384,
      kitScreenshotTimeoutMs: 10000,
      kitMaxErrors: 1000,
      kitMaxErrorChars: 2000,
      kitIndexTextChars: 200000,
      kitIndexOutlineLines: 150,
      kitMaxMedia: 5000,
      kitMaxCssVars: 300,
      kitMaxZipBytes: 150000000,
      kitReloadQuietMs: 1000,
      kitReloadMaxMs: 20000,
      kitSettleMs: 1000,
      kitClipIndexChars: 3000,
      kitNetworkTotalBuffer: 100000000,
      kitNetworkResourceBuffer: 10000000
    }),
    MSG: Object.freeze({
      UI_COPY_PAGE: "ui/copy-page",
      UI_COPY_PART: "ui/copy-part",
      UI_GATHER: "ui/gather",
      UI_OPEN_KIT: "ui/open-kit",
      UI_WRITE_CLIPBOARD: "ui/write-clipboard",
      PAGE_PICKED: "page/picked",
      PAGE_GATHER_START: "page/gather-start",
      PAGE_GATHERED: "page/gathered",
      PAGE_OPEN_RESULT: "page/open-result",
      PAGE_OPEN_KIT: "page/open-kit",
      PAGE_GET_LAST_TEXT: "page/get-last-text"
    }),
    ERR: Object.freeze({
      NO_PAGE: "E_NO_PAGE",
      RESTRICTED_PAGE: "E_RESTRICTED_PAGE",
      WEB_STORE: "E_WEB_STORE",
      FILE_ACCESS: "E_FILE_ACCESS",
      PDF: "E_PDF",
      INJECT_FAILED: "E_INJECT_FAILED",
      PAGE_TIMEOUT: "E_PAGE_TIMEOUT",
      PAGE_CHANGED: "E_PAGE_CHANGED",
      EMPTY: "E_EMPTY",
      CANVAS_ONLY: "E_CANVAS_ONLY",
      BUSY: "E_BUSY",
      CLIPBOARD: "E_CLIPBOARD",
      NOTHING_COPIED: "E_NOTHING_COPIED",
      ACCESS_DECLINED: "E_ACCESS_DECLINED",
      BAR_CLOSED: "E_BAR_CLOSED",
      DEBUGGER_BUSY: "E_DEBUGGER_BUSY",
      TAB_CLOSED: "E_TAB_CLOSED",
      PAGE_LEFT: "E_PAGE_LEFT",
      KIT_LINK_OLD: "E_KIT_LINK_OLD",
      DOWNLOAD_FAILED: "E_DOWNLOAD_FAILED",
      STORAGE: "E_STORAGE",
      BAD_MESSAGE: "E_BAD_MESSAGE",
      FORBIDDEN_SENDER: "E_FORBIDDEN_SENDER",
      INTERNAL: "E_INTERNAL"
    }),
    ERROR_TEXT: Object.freeze({
      E_NO_PAGE: "Open a web page, then click Thimble.",
      E_RESTRICTED_PAGE: "Chrome does not let extensions read this page.",
      E_WEB_STORE: "Chrome does not let extensions read the Chrome Web Store.",
      E_FILE_ACCESS: "To copy files on your computer, turn on “Allow access to file URLs” for Thimble.",
      E_PDF: "This is a PDF file. Thimble copies web pages, not PDF files.",
      E_INJECT_FAILED: "Thimble could not read this page. Reload the page and try again.",
      E_PAGE_TIMEOUT: "The page took too long to answer. Try again when it has finished loading.",
      E_PAGE_CHANGED: "The page changed while Thimble was reading it. Try again.",
      E_EMPTY: "Thimble found no text on this page. If it is still loading, wait and try again.",
      E_CANVAS_ONLY: "This page draws its text as a picture, so there is no text to copy. Copy for agent saves a screenshot instead.",
      E_BUSY: "Thimble is already working on this page.",
      E_CLIPBOARD: "Your browser blocked copying. Press Copy to try again.",
      E_NOTHING_COPIED: "Nothing copied yet. Copy a page first.",
      E_ACCESS_DECLINED: "Thimble did not get access, so it can’t make the full kit.",
      E_BAR_CLOSED: "You closed Chrome’s bar, so Thimble stopped. Nothing was saved.",
      E_DEBUGGER_BUSY: "Another tool is already connected to this tab. Close DevTools for this tab, then try again.",
      E_TAB_CLOSED: "The page was closed, so Thimble stopped.",
      E_PAGE_LEFT: "The page went to another site while Thimble was recording, so Thimble stopped. Nothing was saved.",
      E_KIT_LINK_OLD: "This window is out of date. Click the Thimble button and choose Copy for agent again.",
      E_DOWNLOAD_FAILED: "Chrome could not save the kit. Check that Chrome can save to your Downloads folder.",
      E_STORAGE: "The text is on your clipboard, but Thimble could not keep it for the preview.",
      E_BAD_MESSAGE: "Something went wrong inside Thimble. Try again.",
      E_FORBIDDEN_SENDER: "Something went wrong inside Thimble. Try again.",
      E_INTERNAL: "Something went wrong inside Thimble. Try again."
    }),
    WARN: Object.freeze({
      TRUNCATED: "W_TRUNCATED",
      LONG: "W_LONG",
      FRAMES_UNREADABLE: "W_FRAMES_UNREADABLE",
      CANVAS: "W_CANVAS",
      ROWS_OFFSCREEN: "W_ROWS_OFFSCREEN",
      AI_INSTRUCTIONS: "W_AI_INSTRUCTIONS",
      SECRETS_HIDDEN: "W_SECRETS_HIDDEN",
      NOT_STORED: "W_NOT_STORED"
    }),
    SENSITIVE_NAME: /token(?!s\b|i[sz]e| (?:count|limit|usage|type)s?\b)|secret|passw|passcode|passphrase|pwd|csrf|xsrf|api ?key|private ?key|credential|signature|bearer|cookie|jwt|verifier|(?<!pos|ob)sess(?:ion|id)|\bsess\b|auth(?!or(?!i))|\b(?:sid|sig|key|t?otp|pin|mfa)\b/,
  });
  // END COPIED CONSTANTS

  // BEGIN COPIED normalizeName (test/unit/page-constants.test.js compares it with src/shared/secrets.js)
  /**
   * Lower case, camelCase split into words, every run of other characters one space.
   * @param {string} name
   * @returns {string}
   */
  function normalizeName(name) {
    return String(name ?? '')
      .slice(0, 200)
      .replace(/([a-z\d])([A-Z])/g, '$1 $2')
      .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
      .toLowerCase()
      .replace(/[^a-z\d]+/g, ' ')
      .trim();
  }
  // END COPIED normalizeName

  /** @param {string} name @returns {boolean} isSensitiveName of src/shared/secrets.js */
  const sensitiveName = (name) => typeof name === 'string' && name !== '' && K.SENSITIVE_NAME.test(normalizeName(name));

  // Captured once: the page's own scripts live in another world, but named properties of document
  // and of forms still shadow the built-in ones in every world.
  const doc = document;
  /** @param {object} proto @param {string} name @returns {Function} */
  const getter = (proto, name) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    if (!d || !d.get) throw new Error('missing getter');
    return d.get;
  };
  const docBody = getter(Document.prototype, 'body');
  const docElement = getter(Document.prototype, 'documentElement');
  const docBaseURI = getter(Node.prototype, 'baseURI');
  const nodeChildNodes = getter(Node.prototype, 'childNodes');
  const nodeParent = getter(Node.prototype, 'parentNode');
  const nodeType = getter(Node.prototype, 'nodeType');
  const nodeOwnerDoc = getter(Node.prototype, 'ownerDocument');
  const nodeTextContent = getter(Node.prototype, 'textContent');
  const elLocalName = getter(Element.prototype, 'localName');
  const elChildren = getter(Element.prototype, 'children');
  const fragChildren = getter(DocumentFragment.prototype, 'children');
  const elParent = getter(Node.prototype, 'parentElement');
  const elGetAttr = Element.prototype.getAttribute;
  const elHasAttr = Element.prototype.hasAttribute;
  const elRect = Element.prototype.getBoundingClientRect;
  const elQueryAll = Element.prototype.querySelectorAll;
  const elQuery = Element.prototype.querySelector;
  const docQuery = Document.prototype.querySelector;
  const docQueryAll = Document.prototype.querySelectorAll;
  const fragQueryAll = DocumentFragment.prototype.querySelectorAll;
  const rootHost = getter(ShadowRoot.prototype, 'host');
  const slotAssigned = HTMLSlotElement.prototype.assignedNodes;
  const appendChild = Node.prototype.appendChild;
  const createElement = Document.prototype.createElement;
  const addEv = EventTarget.prototype.addEventListener;
  const removeEv = EventTarget.prototype.removeEventListener;
  const docVisibility = getter(Document.prototype, 'visibilityState');
  const attachShadow = Element.prototype.attachShadow;
  const getStyle = getComputedStyle;
  const getRootNode = Node.prototype.getRootNode;
  const checkVis = typeof Element.prototype.checkVisibility === 'function' ? Element.prototype.checkVisibility : null;
  const textData = getter(CharacterData.prototype, 'data');
  // Every labelable element type has its own labels getter; one type's getter throws on another
  // (also for elements of a same-origin frame, which belong to another realm).
  const labelGetters = [HTMLInputElement, HTMLSelectElement, HTMLTextAreaElement, HTMLButtonElement, HTMLMeterElement, HTMLProgressElement, HTMLOutputElement]
    .map((type) => getter(type.prototype, 'labels'));
  const openOrClosed =
    typeof chrome !== 'undefined' && chrome.dom && typeof chrome.dom.openOrClosedShadowRoot === 'function'
      ? chrome.dom.openOrClosedShadowRoot.bind(chrome.dom)
      : null;

  /** Safe DOM helpers, shared by the other page scripts. */
  const dom = Object.freeze({
    doc,
    /** @param {string} tag @returns {any} An element of the top document. */
    make: (tag) => createElement.call(doc, tag),
    /** @returns {boolean} The tab is hidden. */
    hidden: () => docVisibility.call(doc) === 'hidden',
    /**
     * addEventListener that the page cannot shadow (named properties of window and document).
     * @param {EventTarget} target @param {string} type @param {(e: any) => void} fn
     * @param {boolean | AddEventListenerOptions} [opts] @returns {() => void} removes the listener
     */
    on: (target, type, fn, opts) => {
      addEv.call(target, type, fn, opts);
      return () => removeEv.call(target, type, fn, opts);
    },
    /** @param {Document} [d] @returns {HTMLElement | null} */
    body: (d = doc) => docBody.call(d),
    /** @param {Document} [d] @returns {Element | null} */
    root: (d = doc) => docElement.call(d),
    /** @param {Node} n @returns {number} */
    type: (n) => nodeType.call(n),
    /** @param {Node} n @returns {NodeListOf<ChildNode>} */
    childNodes: (n) => nodeChildNodes.call(n),
    /** @param {Element | DocumentFragment} el @returns {HTMLCollection} Element children (of a shadow root too). */
    children: (el) => (nodeType.call(el) === 11 ? fragChildren : elChildren).call(el),
    /** @param {Node} n @returns {Node | null} */
    parentNode: (n) => nodeParent.call(n),
    /** @param {Node} n @returns {Node} */
    rootNode: (n) => getRootNode.call(n),
    /** @param {Node} n @returns {Element | null} */
    parentElement: (n) => elParent.call(n),
    /** @param {Node} n @returns {Document} */
    ownerDocument: (n) => nodeOwnerDoc.call(n),
    /** @param {Node} n @returns {string} */
    textContent: (n) => nodeTextContent.call(n) ?? '',
    /** @param {Text} t @returns {string} */
    data: (t) => textData.call(t),
    /** @param {Element} el @returns {string} lower case */
    tag: (el) => {
      const n = elLocalName.call(el);
      return typeof n === 'string' ? n.toLowerCase() : '';
    },
    /** @param {Element} el @param {string} name @returns {string | null} */
    attr: (el, name) => elGetAttr.call(el, name),
    /** @param {Element} el @param {string} name @returns {boolean} */
    has: (el, name) => elHasAttr.call(el, name),
    /** @param {Element} el @returns {DOMRect} */
    rect: (el) => elRect.call(el),
    /** @param {Element} el @returns {CSSStyleDeclaration} */
    style: (el) => getStyle(el),
    /** @param {Element | Document | DocumentFragment} scope @param {string} sel @returns {Element[]} */
    queryAll: (scope, sel) => {
      const t = nodeType.call(scope);
      const fn = t === 9 ? docQueryAll : t === 11 ? fragQueryAll : elQueryAll;
      return Array.from(fn.call(scope, sel));
    },
    /** @param {Element | Document} scope @param {string} sel @returns {Element | null} */
    query: (scope, sel) => (nodeType.call(scope) === 9 ? docQuery : elQuery).call(scope, sel),
    /** @param {ShadowRoot} r @returns {Element} */
    host: (r) => rootHost.call(r),
    /** @param {Element} el @returns {HTMLLabelElement[]} */
    labels: (el) => {
      for (const labelsOf of labelGetters) {
        try {
          const list = /** @type {NodeListOf<HTMLLabelElement> | null} */ (labelsOf.call(el));
          return list ? Array.from(list) : [];
        } catch {
          // Not this element type.
        }
      }
      return [];
    },
  });

  /** @param {Element} el @returns {ShadowRoot | null} Open or closed shadow root (not the browser's own). */
  function shadowRootOf(el) {
    if (!openOrClosed) {
      try {
        return /** @type {HTMLElement} */ (el).shadowRoot ?? null;
      } catch {
        return null;
      }
    }
    try {
      return openOrClosed(/** @type {HTMLElement} */ (el)) ?? null;
    } catch {
      return null;
    }
  }

  /**
   * Composed children: the shadow root's children when the node has one, else its own; every
   * `<slot>` in the list is replaced by what it shows (assigned nodes, or its fallback content).
   * @param {Node} node
   * @returns {Node[]}
   */
  function childrenFlat(node) {
    /** @type {Node[]} */
    let base;
    if (nodeType.call(node) === 1) {
      const sr = shadowRootOf(/** @type {Element} */ (node));
      base = Array.from(nodeChildNodes.call(sr ?? node));
    } else {
      base = Array.from(nodeChildNodes.call(node));
    }
    /** @type {Node[]} */
    const out = [];
    for (const child of base) {
      if (nodeType.call(child) === 1 && dom.tag(/** @type {Element} */ (child)) === 'slot') {
        /** @type {Node[]} */
        let shown = [];
        try {
          shown = slotAssigned.call(/** @type {HTMLSlotElement} */ (child), { flatten: true });
        } catch {
          shown = [];
        }
        for (const s of shown) out.push(s);
      } else {
        out.push(child);
      }
    }
    return out;
  }

  /** @param {string} c @returns {[number, number, number, number] | null} r, g, b, alpha */
  function parseColor(c) {
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c);
    if (!m) return null;
    let a = 1;
    if (m[4] !== undefined) a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return [Number(m[1]), Number(m[2]), Number(m[3]), a];
  }

  /**
   * Is the element's own text invisible because of its colour? (alpha 0, or exactly the colour of
   * the nearest opaque background behind it, when that background is known).
   * @param {CSSStyleDeclaration} style
   * @param {string | null | undefined} bg  'rgb(r, g, b)' of the nearest opaque ancestor background,
   *   null when unknown (an image is behind the text)
   * @returns {boolean}
   */
  function inkHidden(style, bg) {
    const clip = style.getPropertyValue('-webkit-background-clip') || style.backgroundClip;
    if (clip === 'text') return false;
    const fill = style.getPropertyValue('-webkit-text-fill-color');
    const fc = fill ? parseColor(fill) : null;
    const c = fc ?? parseColor(style.color);
    if (!c) return false;
    if (c[3] === 0) return true;
    if (!bg || c[3] < 1) return false;
    const b = parseColor(bg);
    return !!b && b[0] === c[0] && b[1] === c[1] && b[2] === c[2];
  }

  /**
   * @param {Element} el
   * @param {CSSStyleDeclaration} style
   * @param {DOMRect} box
   * @returns {boolean} Visually hidden, but read by screen readers.
   */
  function isSrOnly(el, style, box) {
    const small = box.width <= 2 && box.height <= 2;
    const clip = style.clip;
    const clipPath = style.clipPath;
    if (small && clip && /^rect\(\s*0/.test(clip)) return true;
    if (small && clipPath && /inset\(\s*(50|100)%/.test(clipPath)) return true;
    if (style.position === 'absolute' && (box.right < -1000 || box.bottom < -1000)) {
      // Entirely left of or above the page by more than 1,000 px (the old "off-left" pattern).
      return true;
    }
    // Store pages (Amazon's a-offscreen, aok-offscreen, a-icon-alt) hide the copy for screen
    // readers with opacity 0 or a clip path that clips to nothing, and mark the visible copy (the
    // price in big digits, the star picture) aria-hidden. Without this the value is lost twice.
    // Only short text-only elements count, so a hidden block of page text never comes back.
    if (style.position === 'absolute' && elChildren.call(el).length === 0) {
      const clipped = clipPath && /^(circle\(\s*0(px|%)?[\s)]|inset\(\s*(50|100)%)/.test(clipPath);
      const faded = style.opacity === '0' && hasVisualCopy(el);
      if (clipped || faded) {
        // A template slot the page left unfilled ("null") is not text.
        const text = squash(nodeTextContent.call(el) ?? '');
        return text.length > 0 && text.length <= 300 && !/^(null|undefined|NaN)$/.test(text);
      }
    }
    return false;
  }

  /**
   * @param {Element} el
   * @returns {boolean} an aria-hidden element sits next to el, inside its parent: the visible copy
   *   of el's screen-reader text
   */
  function hasVisualCopy(el) {
    const p = elParent.call(el);
    if (!p) return false;
    const tag = elLocalName.call(p);
    if (tag === 'body' || tag === 'html') return false;
    try {
      return elQuery.call(p, '[aria-hidden="true"]') !== null;
    } catch {
      return false;
    }
  }

  /**
   * @param {Element} el
   * @param {CSSStyleDeclaration} style
   * @param {{ pickRoot?: boolean, bg?: string | null, rect?: DOMRect }} [opts]
   *   pickRoot: the root of a pick (its aria-hidden is ignored); bg: see inkHidden
   * @returns {boolean}
   */
  function isVisible(el, style, opts = {}) {
    if (style.display === 'none') return false;
    if (style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    if (elHasAttr.call(el, 'hidden')) return false;
    if (!opts.pickRoot && elGetAttr.call(el, 'aria-hidden') === 'true') return false;
    if (style.display !== 'contents' && checkVis) {
      try {
        if (!checkVis.call(el, { contentVisibilityAuto: false })) return false;
      } catch {
        /* older Chrome */
      }
    }
    if (parseFloat(style.fontSize) < 1) return false;
    // Screen-reader text is checked before opacity: some sites hide it with opacity 0.
    if (style.display !== 'contents') {
      const box = opts.rect ?? elRect.call(el);
      if (isSrOnly(el, style, box)) return true;
      if (style.opacity === '0') return false;
      if ((box.width === 0 || box.height === 0) && (style.overflow === 'hidden' || style.overflow === 'clip')) {
        return false;
      }
    } else if (style.opacity === '0') {
      return false;
    }
    // Colour rules only for elements whose content is all their own text (no child elements):
    // a container's children may set their own colour.
    if (elChildren.call(el).length === 0 && inkHidden(style, opts.bg)) return false;
    return true;
  }

  /** @param {string | null | undefined} raw @returns {string} Absolute URL, or '' for script and data URLs. */
  function resolveUrl(raw) {
    if (raw === null || raw === undefined) return '';
    const s = String(raw).trim();
    if (s === '') return '';
    try {
      const u = new URL(s, docBaseURI.call(doc));
      const p = u.protocol;
      if (p === 'javascript:' || p === 'vbscript:' || p === 'data:') return '';
      return u.href;
    } catch {
      return '';
    }
  }

  const ROLE_BY_TAG = Object.freeze({
    article: 'article', aside: 'complementary', button: 'button', dd: 'definition', details: 'group',
    dfn: 'term', dialog: 'dialog', dt: 'term', fieldset: 'group', figure: 'figure', form: 'form',
    h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
    hr: 'separator', li: 'listitem', main: 'main', math: 'math', menu: 'list', meter: 'meter',
    nav: 'navigation', ol: 'list', optgroup: 'group', option: 'option', output: 'status',
    progress: 'progressbar', search: 'search', select: 'combobox', summary: 'button',
    table: 'table', tbody: 'rowgroup', textarea: 'textbox', tfoot: 'rowgroup', thead: 'rowgroup',
    tr: 'row', ul: 'list', caption: 'caption', blockquote: 'blockquote', code: 'code',
    del: 'deletion', ins: 'insertion', em: 'emphasis', strong: 'strong', p: 'paragraph',
    time: 'time', dl: 'list',
  });

  /** @param {Element} el @returns {string} The implicit ARIA role of the element, or ''. */
  function implicitRole(el) {
    const tag = dom.tag(el);
    switch (tag) {
      case 'a':
      case 'area':
        return elHasAttr.call(el, 'href') ? 'link' : '';
      case 'img': {
        const alt = elGetAttr.call(el, 'alt');
        return alt === '' ? 'presentation' : 'img';
      }
      case 'input': {
        const type = (elGetAttr.call(el, 'type') ?? 'text').toLowerCase();
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'range') return 'slider';
        if (type === 'number') return 'spinbutton';
        if (type === 'search') return 'searchbox';
        if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
        if (type === 'hidden') return '';
        return elHasAttr.call(el, 'list') ? 'combobox' : 'textbox';
      }
      case 'select':
        return elHasAttr.call(el, 'multiple') || Number(elGetAttr.call(el, 'size')) > 1 ? 'listbox' : 'combobox';
      case 'th': {
        const scope = (elGetAttr.call(el, 'scope') ?? '').toLowerCase();
        if (scope === 'row' || scope === 'rowgroup') return 'rowheader';
        const tr = dom.parentElement(el);
        if (!scope && tr && dom.tag(tr) === 'tr') {
          const parent = dom.parentElement(tr);
          const cells = Array.from(dom.children(tr));
          // A th that starts a row of td cells in a tbody is a row header.
          if (parent && dom.tag(parent) === 'tbody' && cells[0] === el && cells.slice(1).some((c) => dom.tag(c) === 'td')) {
            return 'rowheader';
          }
        }
        return 'columnheader';
      }
      case 'td':
        return 'cell';
      case 'section':
        return elHasAttr.call(el, 'aria-label') || elHasAttr.call(el, 'aria-labelledby') ? 'region' : '';
      case 'header':
      case 'footer': {
        // banner / contentinfo only when not inside article, aside, main, nav or section.
        for (let p = dom.parentElement(el); p; p = dom.parentElement(p)) {
          if (['article', 'aside', 'main', 'nav', 'section'].includes(dom.tag(p))) return '';
        }
        return tag === 'header' ? 'banner' : 'contentinfo';
      }
      default:
        return /** @type {Record<string, string>} */ (ROLE_BY_TAG)[tag] ?? '';
    }
  }

  /** @param {string} s @returns {string} */
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  /** @param {string} s @returns {string} */
  const cap = (s) => (s.length > K.LIMITS.maxNameChars ? s.slice(0, K.LIMITS.maxNameChars) : s);

  /**
   * Text of a <label> without the text inside any <textarea> in it: a field's own content is
   * never its name (and may be a secret, such as a private key).
   * @param {Element} label
   * @returns {string}
   */
  function labelText(label) {
    let t = dom.textContent(label);
    for (const area of Array.from(elQueryAll.call(label, 'textarea'))) {
      const inner = dom.textContent(area);
      if (inner) t = t.split(inner).join(' ');
    }
    return t;
  }

  /**
   * Accessible name from explicit sources only (not the text content):
   * aria-labelledby, aria-label, <label>, alt, title, caption, legend, figcaption.
   * @param {Element} el
   * @returns {string} Trimmed, at most LIMITS.maxNameChars.
   */
  function accessibleName(el) {
    const by = elGetAttr.call(el, 'aria-labelledby');
    if (by) {
      const ownerDoc = dom.ownerDocument(el);
      const rootNode = /** @type {Document | ShadowRoot} */ (getRootNode.call(el));
      const parts = [];
      for (const id of by.split(/\s+/)) {
        if (!id) continue;
        let ref = null;
        try {
          ref = rootNode.getElementById ? rootNode.getElementById(id) : ownerDoc.getElementById(id);
        } catch {
          ref = null;
        }
        if (ref) parts.push(dom.textContent(ref));
      }
      const s = squash(parts.join(' '));
      if (s) return cap(s);
    }
    const label = elGetAttr.call(el, 'aria-label');
    if (label && squash(label)) return cap(squash(label));
    const tag = dom.tag(el);
    if (tag === 'input' || tag === 'select' || tag === 'textarea' || tag === 'meter' || tag === 'progress' || tag === 'output') {
      const labels = dom.labels(el);
      const s = squash(labels.map(labelText).join(' '));
      if (s) return cap(s);
      const type = (elGetAttr.call(el, 'type') ?? '').toLowerCase();
      if (tag === 'input' && (type === 'submit' || type === 'button' || type === 'reset')) {
        const v = elGetAttr.call(el, 'value');
        if (v && squash(v)) return cap(squash(v));
      }
    }
    if (tag === 'img' || tag === 'area' || (tag === 'input' && (elGetAttr.call(el, 'type') ?? '').toLowerCase() === 'image')) {
      const alt = elGetAttr.call(el, 'alt');
      if (alt && squash(alt)) return cap(squash(alt));
    }
    if (tag === 'svg') {
      for (const c of Array.from(dom.children(el))) {
        if (dom.tag(c) === 'title') {
          const s = squash(dom.textContent(c));
          if (s) return cap(s);
        }
      }
    }
    const title = elGetAttr.call(el, 'title');
    if (title && squash(title)) return cap(squash(title));
    /** @type {Record<string, string>} */
    const childNameTag = { table: 'caption', fieldset: 'legend', figure: 'figcaption' };
    const want = childNameTag[tag];
    if (want) {
      for (const c of Array.from(dom.children(el))) {
        if (dom.tag(c) === want) {
          const s = squash(dom.textContent(c));
          if (s) return cap(s);
        }
      }
    }
    return '';
  }

  /** @param {string} s @returns {boolean} An id that looks generated (a run of 6+ digits or hex). */
  const randomLooking = (s) => /\d{6,}|[0-9a-f]{6,}/i.test(s) && /\d/.test(s);

  /** @param {string} s @returns {string} */
  const cssEscape = (s) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : s.replace(/[^\w-]/g, '\\$&'));

  /**
   * Shortest unique selector of the element within its tree; shadow boundaries are joined with
   * ' >>> '. Prefers #id (when it does not look generated), then [data-testid], then a
   * tag:nth-of-type path from the nearest such anchor.
   * @param {Element} el
   * @returns {string}
   */
  function selectorFor(el) {
    /** @type {string[]} */
    const segments = [];
    /** @type {Element | null} */
    let cur = el;
    while (cur) {
      /** @type {Node} */
      const rootNode = getRootNode.call(cur);
      const scope = /** @type {Document | ShadowRoot} */ (rootNode);
      /** @param {string} sel */
      const unique = (sel) => {
        try {
          return dom.queryAll(/** @type {any} */ (scope), sel).length === 1;
        } catch {
          return false;
        }
      };
      /** @type {string[]} */
      const path = [];
      /** @type {Element | null} */
      let node = cur;
      while (node) {
        const id = elGetAttr.call(node, 'id');
        if (id && !randomLooking(id) && unique('#' + cssEscape(id))) {
          path.unshift('#' + cssEscape(id));
          break;
        }
        const testid = elGetAttr.call(node, 'data-testid');
        if (testid) {
          const sel = `[data-testid="${testid.replace(/["\\]/g, '\\$&')}"]`;
          if (unique(sel)) {
            path.unshift(sel);
            break;
          }
        }
        const tag = dom.tag(node);
        const parent = dom.parentElement(node);
        if (!parent) {
          path.unshift(tag);
          break;
        }
        let index = 1;
        for (const sib of Array.from(dom.children(parent))) {
          if (sib === node) break;
          if (dom.tag(sib) === tag) index++;
        }
        path.unshift(`${tag}:nth-of-type(${index})`);
        node = parent;
      }
      segments.unshift(path.join(' > '));
      cur = nodeType.call(rootNode) === 11 ? dom.host(/** @type {ShadowRoot} */ (rootNode)) : null;
    }
    return segments.join(' >>> ');
  }

  /**
   * Makes the host of an in-page UI: a <thimble-ui> element with a closed shadow root, appended
   * to the root element. The page's styles do not reach inside; the host itself is reset.
   * @param {string} name 'picker' or 'toast'
   * @returns {{ host: HTMLElement, root: ShadowRoot }}
   */
  function makeHost(name) {
    /** @type {HTMLElement} */
    let host;
    /** @type {ShadowRoot} */
    let root;
    try {
      host = createElement.call(doc, 'thimble-ui');
      root = attachShadow.call(host, { mode: 'closed' });
    } catch {
      // The page defined its own <thimble-ui>: fall back to a plain element.
      host = createElement.call(doc, 'div');
      root = attachShadow.call(host, { mode: 'closed' });
    }
    host.setAttribute('data-thimble', name);
    // Inline !important beats the page's stylesheets (even their !important rules).
    host.style.setProperty('all', 'initial', 'important');
    host.style.setProperty('display', 'block', 'important');
    host.style.setProperty('position', 'static', 'important');
    root.adoptedStyleSheets = [T.styles.sheet()];
    const parent = docElement.call(doc) ?? docBody.call(doc);
    appendChild.call(parent, host);
    return { host, root };
  }

  /**
   * Same envelope as makeMessage in src/shared/protocol.js.
   * @param {string} type
   * @param {Record<string, unknown>} [fields]
   * @returns {Record<string, unknown>}
   */
  function makeMessage(type, fields = {}) {
    return { v: K.PROTOCOL_VERSION, target: K.TARGET_SW, type, ...fields };
  }

  /**
   * Sends one message to the service worker. Never throws: a failure becomes an E_INTERNAL reply.
   * @param {string} type
   * @param {Record<string, unknown>} [fields]
   * @returns {Promise<any>}
   */
  async function send(type, fields = {}) {
    try {
      const reply = await chrome.runtime.sendMessage(makeMessage(type, fields));
      if (reply && typeof reply === 'object') return reply;
    } catch {
      /* the extension was reloaded, or no listener */
    }
    return { ok: false, error: { code: K.ERR.INTERNAL, message: K.ERROR_TEXT.E_INTERNAL } };
  }

  /** @returns {Element | null} The focused element, inside shadow roots (open or closed) too. */
  function deepActiveElement() {
    /** @type {Element | null} */
    let el = doc.activeElement;
    for (let i = 0; el && i < 50; i++) {
      const sr = shadowRootOf(el);
      const inner = sr ? sr.activeElement : null;
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  /** @param {Element | null} el @returns {boolean} The element takes typed text. */
  function isEditable(el) {
    if (!el) return false;
    const tag = dom.tag(el);
    if (tag === 'textarea' || tag === 'select') return true;
    if (tag === 'input') {
      const type = (elGetAttr.call(el, 'type') ?? 'text').toLowerCase();
      return !['button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'file', 'color', 'range', 'hidden'].includes(type);
    }
    return /** @type {HTMLElement} */ (el).isContentEditable === true;
  }

  // The SVG namespace is an XML name, not an address Thimble ever contacts (the one URL-shaped
  // literal the policy check allows).
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const createElementNS = Document.prototype.createElementNS;

  /**
   * An inline icon from the shapes copied into styles.js (icons/<name>.svg). Decorative: hidden
   * from screen readers.
   * @param {string} name
   * @param {number} [size] 16, 20 or 24
   * @returns {SVGSVGElement}
   */
  function icon(name, size = 20) {
    const svg = /** @type {SVGSVGElement} */ (createElementNS.call(doc, SVG_NS, 'svg'));
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.setAttribute('class', size === 20 ? 'n-icon' : `n-icon n-icon-${size}`);
    const shapes = T.styles.ICONS[name] ?? [];
    for (const [tag, attrs] of shapes) {
      const child = createElementNS.call(doc, SVG_NS, tag);
      for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, v);
      svg.append(child);
    }
    return svg;
  }

  /** @type {ThimbleCore & { dom: typeof dom, inkHidden: typeof inkHidden, parseColor: typeof parseColor, makeMessage: typeof makeMessage, send: typeof send, deepActiveElement: typeof deepActiveElement, isEditable: typeof isEditable, icon: typeof icon }} */
  const core = {
    K,
    dom,
    shadowRootOf,
    childrenFlat,
    isVisible,
    isSrOnly,
    inkHidden,
    parseColor,
    resolveUrl,
    implicitRole,
    accessibleName,
    sensitiveName,
    selectorFor,
    makeHost,
    /** Same envelope as makeMessage in src/shared/protocol.js. */
    makeMessage,
    icon,
    send,
    deepActiveElement,
    isEditable,
  };
  T.core = Object.freeze(core);
})();
