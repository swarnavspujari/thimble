// @ts-check
// Kit probe (contracts 5.7): reads what the kit needs from the page itself: the rendered page as
// markup, an outline with refs, media, storage names, styles and resource timing. Values of
// cookies and storage are never read into the result; secret form values are never written.
(() => {
  const G = /** @type {any} */ (globalThis);
  const T = (G.__thimble ??= {});
  if (T.kitProbe) return;

  // The page can clobber named properties of document and of <form> elements (an
  // <input name="attributes"> inside a form, an <img name="body">), so the DOM is read through
  // getters and methods captured from the prototypes once, here (as src/page/core.js does).
  /** @param {object} proto @param {string} name @returns {Function} */
  const getter = (proto, name) => {
    const d = Object.getOwnPropertyDescriptor(proto, name);
    if (!d || !d.get) throw new Error('missing getter');
    return d.get;
  };
  const P = Object.freeze({
    body: getter(Document.prototype, 'body'),
    docElement: getter(Document.prototype, 'documentElement'),
    title: getter(Document.prototype, 'title'),
    doctype: getter(Document.prototype, 'doctype'),
    childNodes: getter(Node.prototype, 'childNodes'),
    nodeType: getter(Node.prototype, 'nodeType'),
    nodeValue: getter(Node.prototype, 'nodeValue'),
    parentNode: getter(Node.prototype, 'parentNode'),
    textContent: getter(Node.prototype, 'textContent'),
    localName: getter(Element.prototype, 'localName'),
    tagName: getter(Element.prototype, 'tagName'),
    attributes: getter(Element.prototype, 'attributes'),
    attrName: getter(Attr.prototype, 'name'),
    attrValue: getter(Attr.prototype, 'value'),
    inputValue: getter(HTMLInputElement.prototype, 'value'),
    inputType: getter(HTMLInputElement.prototype, 'type'),
    areaValue: getter(HTMLTextAreaElement.prototype, 'value'),
    templateContent: getter(HTMLTemplateElement.prototype, 'content'),
    getAttribute: Element.prototype.getAttribute,
    rect: Element.prototype.getBoundingClientRect,
    queryAll: Document.prototype.querySelectorAll,
  });
  /** @param {Element} el @param {string} name @returns {string|null} */
  const attrOf = (el, name) => P.getAttribute.call(el, name);

  const doc = document;
  const docEl = /** @type {Element} */ (P.docElement.call(doc));
  const getStyle = window.getComputedStyle.bind(window);
  /** @type {(el: Element) => ShadowRoot | null} */
  const shadowOf = (el) => {
    try {
      const dom = /** @type {any} */ (globalThis).chrome?.dom;
      return (dom && typeof dom.openOrClosedShadowRoot === 'function' ? dom.openOrClosedShadowRoot(el) : el.shadowRoot) ?? null;
    } catch {
      return null;
    }
  };

  const HTML_MAX = 15_000_000;      // LIMITS.kitMaxHtmlBytes
  const MEDIA_MAX = 5_000;          // LIMITS.kitMaxMedia
  const CSS_VARS_MAX = 300;         // LIMITS.kitMaxCssVars
  const OUTLINE_MAX = 40_000;       // outline nodes
  const WALK_MAX = 150_000;         // LIMITS.maxNodes
  const NAME_MAX = 500;             // LIMITS.maxNameChars
  const TEXT_MAX = 2_000_000;
  const HIDDEN = '[hidden]';
  // BEGIN COPIED SECRETS (test/unit/page-constants.test.js compares them with src/shared/secrets.js)
  const SENSITIVE_NAME = /token(?!s\b|i[sz]e| (?:count|limit|usage|type)s?\b)|secret|passw|passcode|passphrase|pwd|csrf|xsrf|api ?key|private ?key|credential|signature|bearer|cookie|jwt|verifier|(?<!pos|ob)sess(?:ion|id)|\bsess\b|auth(?!or(?!i))|\b(?:sid|sig|key|t?otp|pin|mfa)\b/;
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
  // END COPIED SECRETS
  const SECRET_AUTOCOMPLETE = /\b(cc-number|cc-csc|cc-exp|one-time-code|current-password|new-password)\b/i;
  const DOWNLOAD_EXT = /\.(pdf|zip|csv|xlsx|xls|docx|doc|pptx|mp3|mp4|mov|epub|dmg|exe|msi)(?:$|[?#])/i;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'TITLE', 'BASE']);
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const RAW_TEXT = new Set(['script', 'style', 'xmp', 'noembed', 'noframes', 'plaintext', 'noscript']);
  const NAMED_FROM_CONTENT = new Set(['link', 'button', 'heading', 'tab', 'menuitem', 'option', 'cell', 'columnheader', 'rowheader', 'listitem', 'switch', 'checkbox', 'radio', 'treeitem', 'summary']);
  const REF_ROLES = new Set(['link', 'button', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'listbox', 'slider', 'spinbutton', 'switch', 'tab', 'menuitem', 'option', 'heading', 'img', 'table', 'grid', 'form', 'treeitem']);
  const STYLED_ROLES = new Set(['heading', 'button', 'link', 'img']);
  const SUMMARIZED = new Set(['table', 'grid', 'list', 'listbox', 'tree']);

  /** @param {string} s @returns {string} */
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  /** @param {string} s @param {number} [max] */
  const cap = (s, max = NAME_MAX) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);
  /** @param {string} name @returns {boolean} */
  const isSensitive = (name) => typeof name === 'string' && name !== '' && SENSITIVE_NAME.test(normalizeName(name));

  /** @param {string} raw @returns {string} absolute URL, '' for script URLs, a summary for data: */
  function absUrl(raw) {
    if (typeof raw !== 'string' || raw.trim() === '') return '';
    if (/^\s*data:/i.test(raw)) {
      const m = /^\s*data:([^;,]*)/i.exec(raw);
      return `data: ${(m?.[1] || 'application/octet-stream').toLowerCase()}, ${raw.length} bytes`;
    }
    try {
      const u = new URL(raw, doc.baseURI);
      if (u.protocol === 'javascript:' || u.protocol === 'vbscript:') return '';
      return u.href;
    } catch {
      return '';
    }
  }

  /** @param {Element} el @returns {boolean} the value of this field is a secret */
  function isSecretField(el) {
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return false;
    if (el instanceof HTMLInputElement && String(P.inputType.call(el)) === 'password') return true;
    const ac = attrOf(el, 'autocomplete') ?? '';
    if (SECRET_AUTOCOMPLETE.test(ac)) return true;
    return isSensitive(attrOf(el, 'name') ?? '') || isSensitive(attrOf(el, 'id') ?? '');
  }

  /** @param {Element} el @returns {string} the current value of an input or textarea */
  function fieldValue(el) {
    try {
      if (el instanceof HTMLInputElement) return String(P.inputValue.call(el) ?? '');
      if (el instanceof HTMLTextAreaElement) return String(P.areaValue.call(el) ?? '');
    } catch {
      return '';
    }
    return '';
  }

  /** @param {Element} el @returns {string} */
  function implicitRole(el) {
    const core = T.core;
    if (core && typeof core.implicitRole === 'function') {
      try {
        const r = core.implicitRole(el);
        if (typeof r === 'string' && r !== '') return r;
      } catch {
        // fall through to the local map
      }
    }
    const tag = el.tagName;
    switch (tag) {
      case 'A': case 'AREA': return el.hasAttribute('href') ? 'link' : '';
      case 'BUTTON': return 'button';
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6': return 'heading';
      case 'IMG': return el.getAttribute('alt') === '' ? 'presentation' : 'img';
      case 'SVG': return el.getAttribute('aria-label') || el.querySelector('title') ? 'img' : '';
      case 'INPUT': {
        const type = (el.getAttribute('type') ?? 'text').toLowerCase();
        if (type === 'checkbox') return 'checkbox';
        if (type === 'radio') return 'radio';
        if (type === 'range') return 'slider';
        if (type === 'number') return 'spinbutton';
        if (type === 'search') return 'searchbox';
        if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
        if (type === 'hidden') return '';
        return el.hasAttribute('list') ? 'combobox' : 'textbox';
      }
      case 'SELECT': return /** @type {HTMLSelectElement} */ (el).multiple || /** @type {HTMLSelectElement} */ (el).size > 1 ? 'listbox' : 'combobox';
      case 'OPTION': return 'option';
      case 'TEXTAREA': return 'textbox';
      case 'TABLE': return 'table';
      case 'TR': return 'row';
      case 'TD': return 'cell';
      case 'TH': return el.closest('thead') ? 'columnheader' : 'rowheader';
      case 'UL': case 'OL': case 'MENU': return 'list';
      case 'LI': return 'listitem';
      case 'NAV': return 'navigation';
      case 'MAIN': return 'main';
      case 'HEADER': return el.closest('article, aside, main, nav, section') ? '' : 'banner';
      case 'FOOTER': return el.closest('article, aside, main, nav, section') ? '' : 'contentinfo';
      case 'ASIDE': return 'complementary';
      case 'FORM': return 'form';
      case 'DIALOG': return 'dialog';
      case 'ARTICLE': return 'article';
      case 'SECTION': return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') ? 'region' : '';
      case 'FIGURE': return 'figure';
      case 'HR': return 'separator';
      case 'PROGRESS': return 'progressbar';
      case 'METER': return 'meter';
      case 'FIELDSET': return 'group';
      case 'DETAILS': return 'group';
      case 'SUMMARY': return 'button';
      case 'IFRAME': case 'FRAME': return 'iframe';
      case 'VIDEO': return 'video';
      case 'AUDIO': return 'audio';
      default: return '';
    }
  }

  /** @param {Element} el @returns {string} */
  function textOf(el) {
    return squash(el.textContent ?? '');
  }

  /** @param {Element} el @param {string} role @returns {string} */
  function accessibleName(el, role) {
    const core = T.core;
    if (core && typeof core.accessibleName === 'function') {
      try {
        const n = core.accessibleName(el);
        if (typeof n === 'string' && n !== '') return cap(squash(n));
      } catch {
        // fall through
      }
    }
    const label = el.getAttribute('aria-label');
    if (label && label.trim()) return cap(squash(label));
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const text = by.split(/\s+/).map((id) => {
        const target = id ? (el.getRootNode() instanceof ShadowRoot ? /** @type {ShadowRoot} */ (el.getRootNode()).getElementById(id) : doc.getElementById(id)) : null;
        return target ? textOf(target) : '';
      }).join(' ');
      if (text.trim()) return cap(squash(text));
    }
    if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) {
      const labels = el.labels ? [...el.labels].map(textOf).join(' ') : '';
      if (labels.trim()) return cap(squash(labels));
      if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type)) return cap(el.value || el.type);
    }
    const alt = el.getAttribute('alt');
    if (alt && alt.trim()) return cap(squash(alt));
    if (el.tagName === 'TABLE') {
      const caption = /** @type {HTMLTableElement} */ (el).caption;
      if (caption) return cap(textOf(caption));
    }
    if (el.tagName === 'FIELDSET') {
      const legend = el.querySelector(':scope > legend');
      if (legend) return cap(textOf(legend));
    }
    if (el.tagName === 'FIGURE') {
      const fc = el.querySelector(':scope > figcaption');
      if (fc) return cap(textOf(fc));
    }
    if (NAMED_FROM_CONTENT.has(role)) {
      const t = textOf(el);
      if (t) return cap(t, 200);
    }
    const title = el.getAttribute('title');
    if (title && title.trim()) return cap(squash(title));
    const ph = el.getAttribute('placeholder');
    if (ph && ph.trim() && (role === 'textbox' || role === 'searchbox' || role === 'combobox')) return cap(squash(ph));
    return '';
  }

  /** @param {string} id @returns {boolean} */
  const randomLooking = (id) => /\d{6,}|[0-9a-f]{8,}|^[0-9]/i.test(id) || /[:]/.test(id);

  /**
   * #id or [data-testid] when it is unique in its tree.
   * @param {Element} node
   * @param {ParentNode} scope
   * @returns {string}
   */
  function uniqueAnchor(node, scope) {
    /** @param {string} sel */
    const unique = (sel) => {
      try {
        return scope.querySelectorAll(sel).length === 1;
      } catch {
        return false;
      }
    };
    if (node.id && !randomLooking(node.id)) {
      const sel = `#${CSS.escape(node.id)}`;
      if (unique(sel)) return sel;
    }
    const testId = node.getAttribute('data-testid');
    if (testId) {
      const sel = `[data-testid="${testId.replace(/["\\]/g, '\\$&')}"]`;
      if (unique(sel)) return sel;
    }
    return '';
  }

  /** @param {Element} el @returns {string} */
  function selectorFor(el) {
    const core = T.core;
    if (core && typeof core.selectorFor === 'function') {
      try {
        const s = core.selectorFor(el);
        if (typeof s === 'string' && s !== '') return s;
      } catch {
        // fall through
      }
    }
    /** @type {string[]} */
    const segments = [];
    /** @type {Element|null} */
    let node = el;
    /** @type {string[]} */
    let path = [];
    while (node) {
      const root = node.getRootNode();
      const scope = root instanceof ShadowRoot ? root : doc;
      const anchor = uniqueAnchor(node, scope);
      if (anchor) {
        path.unshift(anchor);
      } else {
        const tag = node.localName;
        /** @type {Element|null} */
        const parent = node.parentElement;
        if (parent) {
          const same = [...parent.children].filter((c) => c.localName === tag);
          path.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
          node = parent;
          continue;
        }
        path.unshift(tag);
      }
      segments.unshift(path.join(' > '));
      path = [];
      node = root instanceof ShadowRoot ? root.host : null;
    }
    return segments.join(' >>> ');
  }

  /** @param {Element} el @returns {[number, number, number, number]} */
  function boxOf(el) {
    const r = el.getBoundingClientRect();
    return [Math.round(r.x + window.scrollX), Math.round(r.y + window.scrollY), Math.round(r.width), Math.round(r.height)];
  }

  /** @param {Element} el @param {CSSStyleDeclaration} st @returns {boolean} */
  function isVisible(el, st) {
    const core = T.core;
    if (core && typeof core.isVisible === 'function') {
      try {
        return Boolean(core.isVisible(el, st));
      } catch {
        // fall through
      }
    }
    if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse') return false;
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
    if (Number(st.opacity) === 0) return false;
    return true;
  }

  /** @param {Element} el @returns {Element[]|Node[]} composed children */
  function kidsOf(el) {
    const root = shadowOf(el);
    if (!root) return [...P.childNodes.call(el)];
    /** @type {Node[]} */
    const out = [];
    for (const n of root.childNodes) {
      if (n instanceof HTMLSlotElement) {
        const assigned = n.assignedNodes({ flatten: true });
        out.push(...(assigned.length > 0 ? assigned : [...n.childNodes]));
      } else out.push(n);
    }
    return out;
  }

  // ---------------------------------------------------------------- outline, media and styles

  /**
   * @typedef {{ role?: string, name?: string, text?: string, value?: string, ref?: number,
   *   states?: string[], note?: string, kids?: OutlineNode[] }} OutlineNode
   */

  /**
   * One walk of the composed tree.
   * @param {{ withStyles: boolean, countOnly: boolean }} opts
   */
  function walkPage(opts) {
    /** @type {OutlineNode[]} */
    const roots = [];
    /** @type {{ ref: number, css: string, role: string, box: number[] }[]} */
    const refs = [];
    /** @type {any[]} */
    const media = [];
    /** @type {Map<string, any>} */
    const mediaSeen = new Map();
    /** @type {{ url: string, title: string, crossOrigin: boolean }[]} */
    const frames = [];
    /** @type {Record<string, Record<string, string>>} */
    const elements = {};
    /** @type {Map<string, { family: string, weights: Set<number>, sizes: Set<number>, uses: number }>} */
    const fonts = new Map();
    /** @type {Map<string, number>} */
    const textColors = new Map();
    /** @type {Map<string, number>} */
    const bgColors = new Map();
    let nextRef = 1;
    let nodes = 0;
    let walked = 0;
    let section = '';
    const counts = { images: 0, videos: 0, audio: 0, downloads: 0 };
    /** @type {[number, number, number, number][]} boxes of secret fields (page CSS px), for the screenshot */
    const secretBoxes = [];

    /** @param {any} item */
    const addMedia = (item) => {
      if (!item.url) return;
      if (item.kind === 'image' || item.kind === 'icon' || item.kind === 'background' || item.kind === 'poster') counts.images++;
      if (item.kind === 'video') counts.videos++;
      if (item.kind === 'audio') counts.audio++;
      if (item.kind === 'download') counts.downloads++;
      if (opts.countOnly || media.length >= MEDIA_MAX) return;
      media.push(item);
      mediaSeen.set(item.url, item);
    };

    /**
     * @param {Element} el
     * @param {string} role
     * @param {string} name
     * @returns {number}
     */
    const giveRef = (el, role, name) => {
      const ref = nextRef++;
      if (!opts.countOnly) {
        const roleLocator = name ? `${role}[name="${name.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]` : role;
        refs.push({ ref, css: selectorFor(el), role: roleLocator, box: boxOf(el) });
      }
      return ref;
    };

    /**
     * @param {Element} el
     * @param {CSSStyleDeclaration} st
     * @param {number|undefined} ref
     */
    const collectMedia = (el, st, ref) => {
      const where = () => {
        /** @type {Record<string, string>} */
        const w = {};
        if (ref !== undefined) w['ref'] = `e${ref}`;
        if (!opts.countOnly) w['css'] = selectorFor(el);
        if (section) w['section'] = section;
        return w;
      };
      const tag = el.tagName;
      if (tag === 'IMG') {
        const img = /** @type {HTMLImageElement} */ (el);
        const url = absUrl(img.currentSrc || img.src);
        const r = img.getBoundingClientRect();
        const small = (img.naturalWidth > 0 && img.naturalWidth <= 48 && img.naturalHeight <= 48) || (r.width <= 48 && r.height <= 48 && r.width > 0);
        /** @type {string[]} */
        const candidates = [];
        const srcset = img.getAttribute('srcset') ?? '';
        for (const part of srcset.split(/,\s+/)) {
          const u = absUrl(part.trim().split(/\s+/)[0] ?? '');
          if (u && !candidates.includes(u)) candidates.push(u);
        }
        for (const source of img.parentElement?.tagName === 'PICTURE' ? img.parentElement.querySelectorAll('source[srcset]') : []) {
          for (const part of (source.getAttribute('srcset') ?? '').split(/,\s+/)) {
            const u = absUrl(part.trim().split(/\s+/)[0] ?? '');
            if (u && !candidates.includes(u)) candidates.push(u);
          }
        }
        addMedia({
          url, kind: small ? 'icon' : 'image', natural: img.naturalWidth ? [img.naturalWidth, img.naturalHeight] : null,
          shown: [Math.round(r.width), Math.round(r.height)], alt: img.getAttribute('alt') ?? '', candidates, where: where(),
        });
      } else if (tag === 'VIDEO' || tag === 'AUDIO') {
        const m = /** @type {HTMLMediaElement} */ (el);
        const kind = tag === 'VIDEO' ? 'video' : 'audio';
        const r = el.getBoundingClientRect();
        /** @type {string[]} */
        const urls = [];
        const own = absUrl(m.currentSrc || m.getAttribute('src') || '');
        if (own) urls.push(own);
        for (const s of el.querySelectorAll('source[src]')) {
          const u = absUrl(s.getAttribute('src') ?? '');
          if (u && !urls.includes(u)) urls.push(u);
        }
        const natural = tag === 'VIDEO' && /** @type {HTMLVideoElement} */ (el).videoWidth
          ? [/** @type {HTMLVideoElement} */ (el).videoWidth, /** @type {HTMLVideoElement} */ (el).videoHeight] : null;
        for (const u of urls) addMedia({ url: u, kind, natural, shown: [Math.round(r.width), Math.round(r.height)], alt: el.getAttribute('aria-label') ?? '', where: where() });
        const poster = tag === 'VIDEO' ? absUrl(el.getAttribute('poster') ?? '') : '';
        if (poster) addMedia({ url: poster, kind: 'poster', where: where() });
      } else if (tag === 'A') {
        const href = el.getAttribute('href') ?? '';
        if (href && (el.hasAttribute('download') || DOWNLOAD_EXT.test(href))) {
          addMedia({ url: absUrl(href), kind: 'download', alt: textOf(el).slice(0, 200), where: where() });
        }
      }
      const bg = st.backgroundImage;
      if (bg && bg !== 'none') {
        for (const m of bg.matchAll(/url\((['"]?)(.*?)\1\)/g)) {
          const u = absUrl(m[2] ?? '');
          if (u) {
            const r = el.getBoundingClientRect();
            addMedia({ url: u, kind: 'background', shown: [Math.round(r.width), Math.round(r.height)], where: where() });
          }
        }
      }
    };

    /**
     * @param {CSSStyleDeclaration} st
     * @param {boolean} hasText
     */
    const collectStyle = (st, hasText) => {
      if (!opts.withStyles || !hasText) return;
      const family = (st.fontFamily.split(',')[0] ?? '').replace(/["']/g, '').trim();
      const weight = Number(st.fontWeight) || 400;
      const size = Math.round(parseFloat(st.fontSize) || 0);
      const f = fonts.get(family) ?? { family, weights: new Set(), sizes: new Set(), uses: 0 };
      f.weights.add(weight);
      f.sizes.add(size);
      f.uses++;
      fonts.set(family, f);
      textColors.set(st.color, (textColors.get(st.color) ?? 0) + 1);
    };

    /**
     * @param {Node} node
     * @param {OutlineNode[]} into
     * @param {number} depth
     */
    const visit = (node, into, depth) => {
      if (walked++ > WALK_MAX || nodes > OUTLINE_MAX || depth > 400) return;
      if (P.nodeType.call(node) === Node.TEXT_NODE) {
        const t = squash(String(P.nodeValue.call(node) ?? ''));
        if (t) {
          const last = into[into.length - 1];
          if (last && last.text !== undefined && !last.role && !last.states) {
            last.text = cap(`${last.text} ${t}`, 400);
          } else {
            into.push({ text: t });
            nodes++;
          }
        }
        return;
      }
      if (!(node instanceof Element)) return;
      const el = node;
      if (SKIP.has(String(P.tagName.call(el)))) return;
      const st = getStyle(el);
      if (!isVisible(el, st)) return;
      if (!opts.countOnly && secretBoxes.length < 500 && isSecretField(el)) {
        const [x, y, w, h] = boxOf(el);
        if (w > 0 && h > 0) secretBoxes.push([x - 2, y - 2, w + 4, h + 4]);
      }
      if (st.backgroundColor && st.backgroundColor !== 'rgba(0, 0, 0, 0)' && st.backgroundColor !== 'transparent') {
        bgColors.set(st.backgroundColor, (bgColors.get(st.backgroundColor) ?? 0) + 1);
      }
      const explicit = (el.getAttribute('role') ?? '').trim().split(/\s+/)[0] ?? '';
      let role = explicit || implicitRole(el);
      if (role === 'presentation' || role === 'none') role = '';
      const name = role ? accessibleName(el, role) : '';
      const hasOwnText = [...el.childNodes].some((c) => c.nodeType === Node.TEXT_NODE && (c.nodeValue ?? '').trim() !== '');
      collectStyle(st, hasOwnText);

      if (role === 'heading') section = name || textOf(el).slice(0, 200);

      // Frames.
      if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
        const frame = /** @type {HTMLIFrameElement} */ (el);
        const src = absUrl(frame.getAttribute('src') ?? '') || 'about:blank';
        /** @type {Document|null} */
        let inner = null;
        try {
          inner = frame.contentDocument;
        } catch {
          inner = null;
        }
        const title = frame.getAttribute('title') ?? frame.getAttribute('name') ?? '';
        if (inner && inner.body) {
          /** @type {OutlineNode} */
          const fnode = { role: 'iframe', kids: [] };
          if (title) fnode.name = cap(title);
          into.push(fnode);
          nodes++;
          frames.push({ url: src, title, crossOrigin: false });
          visit(inner.body, /** @type {OutlineNode[]} */ (fnode.kids), depth + 1);
        } else {
          let host = '';
          try {
            host = new URL(src).host;
          } catch {
            host = '';
          }
          /** @type {OutlineNode} */
          const fnode = { role: 'iframe', note: `cross-origin, from ${host || 'another site'}` };
          if (title) fnode.name = cap(title);
          into.push(fnode);
          nodes++;
          frames.push({ url: src, title, crossOrigin: true });
        }
        return;
      }

      /** @type {OutlineNode|null} */
      let me = null;
      let ref;
      if (role) {
        me = { role };
        if (name) me.name = name;
        /** @type {string[]} */
        const states = [];
        if (role === 'heading') {
          const level = Number(el.getAttribute('aria-level')) || Number(el.tagName.slice(1)) || 2;
          states.push(`level=${level}`);
        }
        if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio') && el.checked) states.push('checked');
        if (el.getAttribute('aria-checked') === 'true' && !states.includes('checked')) states.push('checked');
        if (el instanceof HTMLOptionElement && el.selected) states.push('selected');
        if (el.getAttribute('aria-selected') === 'true' && !states.includes('selected')) states.push('selected');
        if (el.getAttribute('aria-expanded') === 'true' || (el.tagName === 'DETAILS' && /** @type {HTMLDetailsElement} */ (el).open)) states.push('expanded');
        if (el.getAttribute('aria-pressed') === 'true') states.push('pressed');
        if (/** @type {any} */ (el).disabled === true || el.getAttribute('aria-disabled') === 'true') states.push('disabled');
        if (st.textDecorationLine.includes('line-through') || ['S', 'DEL', 'STRIKE'].includes(el.tagName)) states.push('struck');
        if (states.length > 0) me.states = states;
        // Values of form fields, never of secret ones.
        if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && !isSecretField(el)
          && !(el instanceof HTMLInputElement && ['checkbox', 'radio', 'button', 'submit', 'reset', 'image', 'file', 'hidden'].includes(String(P.inputType.call(el))))) {
          const v = fieldValue(el);
          if (v) me.value = cap(v, 200);
        } else if (el instanceof HTMLSelectElement) {
          const sel = [...el.selectedOptions].map((o) => squash(o.text)).join(', ');
          if (sel) me.value = cap(sel, 200);
        }
        if (REF_ROLES.has(role)) {
          ref = giveRef(el, role, name);
          me.ref = ref;
          if (opts.withStyles && STYLED_ROLES.has(role)) {
            elements[`e${ref}`] = {
              display: st.display,
              fontFamily: (st.fontFamily.split(',')[0] ?? '').replace(/["']/g, '').trim(),
              fontSize: st.fontSize,
              fontWeight: st.fontWeight,
              color: st.color,
              background: st.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'transparent' : st.backgroundColor,
              margin: st.margin,
              padding: st.padding,
            };
          }
        }
        into.push(me);
        nodes++;
      }
      collectMedia(el, st, ref);

      // Named from content: the name already holds the text.
      if (me && NAMED_FROM_CONTENT.has(role) && role !== 'listitem' && role !== 'cell') return;
      if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return;

      const target = me ? (me.kids = []) : into;
      if (me && SUMMARIZED.has(role)) {
        // Tables, lists and grids: a count and the first 3 rows or items.
        const rowRole = role === 'list' ? 'listitem' : role === 'listbox' ? 'option' : role === 'tree' ? 'treeitem' : 'row';
        const rows = role === 'table' || role === 'grid'
          ? [...el.querySelectorAll('tr, [role="row"]')].filter((r) => r.closest('table, [role="table"], [role="grid"]') === el)
          : [...el.children].filter((c) => c.tagName === 'LI' || c.getAttribute('role') === rowRole || c.tagName === 'OPTION');
        me.states = [...(me.states ?? []), `${role === 'list' || role === 'listbox' || role === 'tree' ? 'items' : 'rows'}=${rows.length}`];
        for (const row of rows.slice(0, 3)) {
          if (role === 'table' || role === 'grid') {
            const cells = [...row.children].map((c) => cap(textOf(c), 60)).filter(Boolean);
            target.push({ role: 'row', name: cap(cells.join(' | '), 200) });
            nodes++;
          } else {
            visit(row, target, depth + 1);
          }
        }
        // Media inside a summarized block still counts.
        if (!opts.countOnly) {
          for (const m of el.querySelectorAll('img, video, audio, a[href]')) collectMedia(m, getStyle(m), undefined);
        }
        if (target.length === 0) delete me.kids;
        return;
      }
      for (const kid of kidsOf(el)) visit(kid, target, depth + 1);
      if (me && me.kids && me.kids.length === 0) delete me.kids;
    };

    const body = /** @type {HTMLElement|null} */ (P.body.call(doc));
    if (body) visit(body, roots, 0);
    // Favicons and touch icons.
    for (const link of doc.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="shortcut icon"]')) {
      const u = absUrl(link.getAttribute('href') ?? '');
      if (u) addMedia({ url: u, kind: 'icon', where: { css: 'head' } });
    }

    /** @param {Map<string, number>} m */
    const top12 = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([value, uses]) => ({ value, uses }));
    /** @type {Record<string, string>} */
    const cssVariables = {};
    if (opts.withStyles) {
      const rootStyle = getStyle(docEl);
      let n = 0;
      for (let i = 0; i < rootStyle.length && n < CSS_VARS_MAX; i++) {
        const prop = rootStyle.item(i);
        if (prop.startsWith('--')) {
          cssVariables[prop] = rootStyle.getPropertyValue(prop).trim().slice(0, 500);
          n++;
        }
      }
    }
    // Loaded font faces (document.fonts) that no text uses yet still show up by family.
    if (opts.withStyles && doc.fonts) {
      for (const face of doc.fonts) {
        if (face.status !== 'loaded') continue;
        const family = face.family.replace(/["']/g, '').trim();
        if (!fonts.has(family)) fonts.set(family, { family, weights: new Set([Number(face.weight) || 400]), sizes: new Set(), uses: 0 });
      }
    }
    return {
      outline: roots,
      refs,
      media,
      frames,
      parts: nodes,
      counts,
      secretBoxes,
      styles: {
        fonts: [...fonts.values()].sort((a, b) => b.uses - a.uses).slice(0, 50).map((f) => ({
          family: f.family, weights: [...f.weights].sort((a, b) => a - b), sizes: [...f.sizes].sort((a, b) => a - b), uses: f.uses,
        })),
        colors: { text: top12(textColors), background: top12(bgColors) },
        cssVariables,
        elements,
      },
    };
  }

  // ---------------------------------------------------------------- page.html

  /** @param {string} s */
  const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
  /** @param {string} s */
  const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/ /g, '&nbsp;');

  /**
   * Serializes the rendered page: shadow roots as <template shadowrootmode="open">, inline script
   * text kept, secret values replaced. Never uses outerHTML (policy).
   * @param {boolean} redact
   * @returns {{ html: string, cut: boolean, hidden: number, bytes: number }}
   */
  function serialize(redact) {
    /** @type {string[]} */
    const out = [];
    let size = 0;
    let cut = false;
    let hidden = 0;
    /** @param {string} s */
    const write = (s) => {
      if (cut) return;
      if (size + s.length > HTML_MAX - 64) {
        cut = true;
        return;
      }
      out.push(s);
      size += s.length;
    };
    const doctype = /** @type {DocumentType|null} */ (P.doctype.call(doc));
    if (doctype) write(`<!DOCTYPE ${doctype.name || 'html'}>\n`);

    /** @param {Element} el @returns {string} */
    const openTag = (el) => {
      const tag = String(P.localName.call(el));
      const secretField = isSecretField(el);
      const hiddenInput = el instanceof HTMLInputElement && String(P.inputType.call(el)) === 'hidden';
      const metaName = tag === 'meta' ? (attrOf(el, 'name') ?? '').toLowerCase() : '';
      const secretMeta = /csrf|token/.test(metaName) || isSensitive(metaName);
      let s = `<${tag}`;
      for (const attr of /** @type {NamedNodeMap} */ (P.attributes.call(el))) {
        let value = String(P.attrValue.call(attr));
        const name = String(P.attrName.call(attr));
        const n = name.toLowerCase();
        if (n === 'value' && (secretField || hiddenInput)) {
          // Values of secret fields and hidden inputs are never written, even with hiding off.
          value = value === '' ? '' : HIDDEN;
          if (redact && value !== '') hidden++;
        } else if (redact && n === 'content' && secretMeta) {
          value = HIDDEN;
          hidden++;
        } else if (redact && n === 'nonce') {
          value = HIDDEN;
          hidden++;
        }
        s += value === '' ? ` ${name}` : ` ${name}="${escAttr(value)}"`;
      }
      return `${s}>`;
    };

    /** @type {{ node: Node, close?: string }[]} */
    const stack = [{ node: docEl }];
    while (stack.length > 0 && !cut) {
      const item = /** @type {{ node: Node, close?: string }} */ (stack.pop());
      if (item.close !== undefined) {
        write(item.close);
        continue;
      }
      const node = item.node;
      const type = P.nodeType.call(node);
      if (type === Node.TEXT_NODE) {
        const parent = P.parentNode.call(node);
        const pname = parent instanceof Element ? String(P.localName.call(parent)) : '';
        const value = String(P.nodeValue.call(node) ?? '');
        write(RAW_TEXT.has(pname) ? value : escText(value));
        continue;
      }
      if (type === Node.COMMENT_NODE) {
        write(`<!--${String(P.nodeValue.call(node) ?? '').replace(/--/g, '- -')}-->`);
        continue;
      }
      if (!(node instanceof Element)) continue;
      const tag = String(P.localName.call(node));
      write(openTag(node));
      if (VOID.has(tag)) continue;
      stack.push({ node, close: `</${tag}>` });
      /** @type {{ node: Node, close?: string }[]} */
      const kids = [];
      const root = shadowOf(node);
      if (root) {
        kids.push({ node, close: `<template shadowrootmode="open">` });
        for (const k of P.childNodes.call(root)) kids.push({ node: k });
        kids.push({ node, close: '</template>' });
      }
      const content = node instanceof HTMLTemplateElement
        ? P.childNodes.call(P.templateContent.call(node))
        : P.childNodes.call(node);
      if (node instanceof HTMLTextAreaElement && isSecretField(node)) {
        // The text of a secret field is never written, even with hiding off.
        if (fieldValue(node) !== '' || content.length > 0) {
          kids.push({ node, close: HIDDEN });
          if (redact) hidden++;
        }
      } else {
        for (const k of content) kids.push({ node: k });
        if (node instanceof HTMLTextAreaElement && content.length === 0 && fieldValue(node)) {
          kids.push({ node, close: escText(fieldValue(node)) });
        }
      }
      for (let i = kids.length - 1; i >= 0; i--) stack.push(/** @type {{ node: Node, close?: string }} */ (kids[i]));
    }
    if (cut) out.push('\n<!-- Thimble cut the page here -->\n');
    return { html: out.join(''), cut, hidden, bytes: size };
  }

  // ---------------------------------------------------------------- storage names and timing

  /** @returns {Promise<{ local: { key: string, bytes: number }[], session: { key: string, bytes: number }[], indexedDb: { name: string, version: number }[] }>} */
  async function storageNames() {
    /** @param {Storage|null} store */
    const keysOf = (store) => {
      /** @type {{ key: string, bytes: number }[]} */
      const out = [];
      if (!store) return out;
      for (let i = 0; i < store.length && i < 2_000; i++) {
        const key = store.key(i);
        if (key === null) continue;
        // Only the length of the value is used; the value itself is never kept.
        out.push({ key: cap(key, 300), bytes: (store.getItem(key)?.length ?? 0) + key.length });
      }
      return out;
    };
    /** @type {{ key: string, bytes: number }[]} */
    let local = [];
    /** @type {{ key: string, bytes: number }[]} */
    let session = [];
    /** @type {{ name: string, version: number }[]} */
    let indexedDb = [];
    try {
      local = keysOf(window.localStorage);
    } catch {
      local = [];
    }
    try {
      session = keysOf(window.sessionStorage);
    } catch {
      session = [];
    }
    try {
      const dbs = await window.indexedDB.databases();
      indexedDb = dbs.slice(0, 200).map((d) => ({ name: String(d.name ?? ''), version: Number(d.version ?? 0) }));
    } catch {
      indexedDb = [];
    }
    return { local, session, indexedDb };
  }

  function timing() {
    /** @type {{ name: string, type: string, start: number, duration: number, transferSize: number, encodedBodySize: number, initiatorType: string }[]} */
    const out = [];
    for (const e of performance.getEntriesByType('navigation')) {
      const n = /** @type {PerformanceNavigationTiming} */ (e);
      out.push({ name: n.name, type: 'navigation', start: n.startTime, duration: n.duration, transferSize: n.transferSize, encodedBodySize: n.encodedBodySize, initiatorType: 'navigation' });
    }
    for (const e of performance.getEntriesByType('resource')) {
      const r = /** @type {PerformanceResourceTiming} */ (e);
      if (out.length >= 6_000) break;
      out.push({ name: r.name, type: 'resource', start: Math.round(r.startTime * 1000) / 1000, duration: Math.round(r.duration * 1000) / 1000, transferSize: r.transferSize, encodedBodySize: r.encodedBodySize, initiatorType: r.initiatorType });
    }
    return out;
  }

  function viewport() {
    return { width: window.innerWidth, height: window.innerHeight, scrollX: Math.round(window.scrollX), scrollY: Math.round(window.scrollY), dpr: window.devicePixelRatio || 1 };
  }

  // ---------------------------------------------------------------- public

  /** Cheap counts for the checklist (contracts 7.1 step 4). */
  async function count() {
    const walk = walkPage({ withStyles: false, countOnly: true });
    const html = serialize(true);
    const storage = await storageNames();
    let fonts = 0;
    try {
      for (const f of doc.fonts) if (f.status === 'loaded') fonts++;
    } catch {
      fonts = 0;
    }
    return {
      parts: walk.parts,
      htmlBytes: html.bytes,
      requests: performance.getEntriesByType('resource').length + 1,
      images: walk.counts.images,
      videos: walk.counts.videos,
      audio: walk.counts.audio,
      fonts,
      downloads: walk.counts.downloads,
      storageNames: storage.local.length + storage.session.length + storage.indexedDb.length,
    };
  }

  /** @param {{ redact: boolean }} cfg */
  async function run(cfg) {
    const redact = cfg?.redact !== false;
    /** @type {any} */
    let snapshot = null;
    try {
      if (T.snapshot && typeof T.snapshot.take === 'function') snapshot = T.snapshot.take({ mode: 'kit' });
    } catch {
      snapshot = null;
    }
    const walk = walkPage({ withStyles: true, countOnly: false });
    const html = serialize(redact);
    const body = /** @type {HTMLElement|null} */ (P.body.call(doc));
    const text = body ? String(body.innerText ?? '').slice(0, TEXT_MAX) : '';
    return {
      title: String(P.title.call(doc) ?? ''),
      url: location.href,
      lang: docEl.getAttribute('lang') ?? '',
      snapshot,
      text,
      html: html.html,
      htmlCut: html.cut,
      htmlHidden: html.hidden,
      outline: walk.outline,
      refs: walk.refs,
      media: walk.media,
      storage: await storageNames(),
      styles: walk.styles,
      timing: timing(),
      timeOrigin: performance.timeOrigin,
      env: { userAgent: navigator.userAgent, viewport: viewport() },
      frames: walk.frames,
      parts: walk.parts,
      secretBoxes: walk.secretBoxes,
    };
  }

  T.kitProbe = Object.freeze({ count, run });
})();
