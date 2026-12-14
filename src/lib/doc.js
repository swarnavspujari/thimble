// @ts-check
// Page tree → Doc: blocks, headings, lists, code, media, forms, prices and options
// (output-format.md §3–§5). Every field of the tree is untrusted and optional.

import {
  TreeIndex, attr, classTokens, find, headingLevel, isBlockBox, isBox, isButton, isField,
  isText, kidsOf, nameOf, roleOf, sameLine, tagOf, walk, SKIP_TAGS,
} from './tree.js';
import { emitList, inlineOf, isValueButton, linkTarget, mathTex, plainText, stripTracking, tidy } from './inline.js';
import {
  ariaGrid, cardsToBlocks, dlToKv, findCards, kvFromLines, looseRecords, realTable, siblingPairs,
} from './tables.js';
import { pruneTree } from './prune.js';
import {
  AVAILABILITY, RE, SALE_BADGE, SOLD_OUT, classify, isPrice, normalizeCount, normalizeRating,
} from './classify.js';
import { availableCell, offerPrice } from './meta.js';
import { squash } from './text.js';
import { LIMITS } from '../shared/constants.js';

/** @typedef {import('../shared/types.js').PageNode} PageNode */
/** @typedef {import('../shared/types.js').Inline} Inline */
/** @typedef {import('../shared/types.js').Block} Block */
/** @typedef {import('./meta.js').ProductInfo} ProductInfo */
/** @typedef {import('./tables.js').TableCtx} TableCtx */
/** @typedef {import('./inline.js').InlineCtx} InlineCtx */
/** @typedef {{ label: string, value: string, kind: NonNullable<PageNode['form']>['kind'], checked?: boolean }} Field */

/**
 * @typedef {Object} BuildEnv
 * @property {'page'|'part'} mode
 * @property {string} pageUrl
 * @property {{ width: number, height: number }} viewport
 * @property {ProductInfo|null} product
 * @property {(code: string) => void} warn
 * @property {boolean} [chromeOnly]
 */

/** The quantity field of a product form. */
const QUANTITY = /^(quantity|qty)\b/i;
const ADD_TO_CART = /\b(add to (cart|bag|basket|trolley|order)|buy (it )?now|pre-?order( now)?)\b/i;
const COPY_LABEL = /^(copy|copy code|copied!?|copy to clipboard)$/i;
const UNIT_PRICE = /\/\s?\d*\s?(g|kg|ml|cl|l|oz|fl oz|lb|ct|count|each|item|unit|m|ft|sq ft)\b|\bper\s/i;
const WAS_LABEL = /regular|was|compare|original|list price|before|msrp|rrp|old price/i;
/** Names of ad frames: "Sponsored ad", "Advertisement", "3rd party ad content", ids like "ad-slot-2". */
const AD_FRAME_NAME = /(^|[\s_-])(ads?|advert\w*|sponsored)($|[\s_-])/i;
/** Ad networks that serve frames. */
const AD_HOST = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|amazon-adsystem\.com|adnxs\.com|adsrvr\.org|criteo\.(com|net)|taboola\.com|outbrain\.com)$/i;
/** @param {string} u @returns {string} */
function hostOf(u) {
  try { return new URL(u).host; } catch { return ''; }
}
const MEDIA_TAGS = new Set(['video', 'audio', 'iframe', 'frame', 'object', 'embed', 'canvas']);

export class Builder {
  /**
   * @param {PageNode} root
   * @param {BuildEnv} env
   */
  constructor(root, env) {
    this.root = root;
    this.env = env;
    this.idx = new TreeIndex(root);
    /** @type {Set<PageNode>} */
    this.pruned = new Set();
    /** @type {Set<PageNode>} */
    this.consumed = new Set();
    this.realLevel = 0;
    this.h1Count = 0;
    this.lastHeadingText = '';
    this.listDepth = 0;
    /** @type {Map<Block, { size: number, needsBody: boolean }>} */
    this.visual = new Map();
    /** @type {PageNode|null} */
    this.productForm = null;
    /** @type {PageNode[]} */
    this.priceRegion = [];
    /** @type {Set<PageNode>} disclosure panels whose label was already handled */
    this.labelled = new Set();
    this.variantsDone = false;
    this.medianSize = 16;
    /** @type {InlineCtx} */
    this.inl = {
      idx: this.idx,
      pageUrl: env.pageUrl,
      skip: (n) => this.skip(n),
      image: (n) => this.image(n),
    };
    /** @type {TableCtx} */
    this.tctx = {
      idx: this.idx,
      inl: this.inl,
      skip: (n) => this.skip(n),
      flow: (list) => this.flow(list),
      sectionLevel: () => this.realLevel || 1,
      maxRows: LIMITS.maxTableRows,
      warn: env.warn,
    };
    this.setupProduct();
    if (env.mode === 'page') {
      /** @type {Set<PageNode>} */
      const protect = new Set(this.priceRegion);
      if (this.productForm) protect.add(this.productForm);
      this.pruned = pruneTree(root, this.idx, {
        viewport: env.viewport, protect, chromeOnly: env.chromeOnly === true, pageUrl: env.pageUrl,
      });
    }
    this.medianSize = this.bodyMedian();
  }

  /** @param {PageNode} n @returns {boolean} */
  skip(n) {
    return this.pruned.has(n) || this.consumed.has(n);
  }

  /** @returns {Block[]} */
  build() {
    let blocks = this.blocksOf(this.root);
    blocks = this.resolveVisualHeadings(blocks);
    return blocks;
  }

  // -------------------------------------------------------------------------------------------
  // Facts

  /** @returns {number} median font size of the text, weighted by length */
  bodyMedian() {
    /** @type {[number, number][]} */
    const sizes = [];
    walk(this.root, (n) => {
      if (this.skip(n)) return false;
      if (isText(n)) {
        const len = String(n.text ?? '').trim().length;
        if (len) sizes.push([this.idx.fontOf(n).size, len]);
        return false;
      }
      return true;
    });
    if (!sizes.length) return 16;
    sizes.sort((a, b) => a[0] - b[0]);
    const total = sizes.reduce((s, x) => s + x[1], 0);
    let acc = 0;
    for (const [size, len] of sizes) {
      acc += len;
      if (acc >= total / 2) return size;
    }
    return sizes[sizes.length - 1][0];
  }

  /**
   * @param {PageNode} n an img
   * @returns {{ alt: string, src: string }|null}
   */
  image(n) {
    const src = stripTracking(attr(n, 'srcset-best') || attr(n, 'src') || '');
    if (!src || /^\s*(data|blob|javascript):/i.test(src)) return null;
    const alt = attr(n, 'alt');
    if (alt !== undefined && alt.trim() === '') return null;
    const box = n.box;
    if (isBox(box)) {
      if (box[2] < 48 || box[3] < 48) return null;
    } else {
      const w = Number(attr(n, 'width'));
      const h = Number(attr(n, 'height'));
      if ((w && w < 48) || (h && h < 48)) return null;
    }
    return { alt: squash(alt ?? nameOf(n) ?? ''), src };
  }

  // -------------------------------------------------------------------------------------------
  // Product page: the form with options, and the price block next to the main heading (§4.5, §4.6)

  setupProduct() {
    const idx = this.idx;
    const forms = idx.forms;
    let form = forms.find((f) => hasButton(f, ADD_TO_CART, idx)) ?? null;
    // A buy box whose cart button sits outside the form (Amazon): a quantity field and a price.
    if (!form && idx.h1s.length) {
      form = forms.find((f) => roleOf(f) !== 'search' && find(f, (c) => !isText(c) && isField(c) && QUANTITY.test(nameOf(c))) !== null
        && find(f, (c) => isText(c) && isPrice(squash(String(c.text ?? '')))) !== null) ?? null;
    }
    if (!form && this.env.product) form = forms.find((f) => find(f, (c) => this.pickerOf(c) !== null) !== null) ?? null;
    this.productForm = form;
    const h1 = idx.h1s[0];
    if (!(this.env.product || form) || !h1) return;
    let anchor = h1;
    for (;;) {
      const p = idx.parentOf(anchor);
      if (!p || p === idx.main || p === this.root) break;
      const els = kidsOf(p).filter((k) => !isText(k) && idx.text(k));
      if (els.length === 1 && els[0] === anchor) anchor = p;
      else break;
    }
    const parent = idx.parentOf(anchor);
    if (!parent) return;
    const sibs = kidsOf(parent).filter((k) => !isText(k));
    let skipped = 0;
    for (let i = sibs.indexOf(anchor) + 1; i < sibs.length; i++) {
      const s = sibs[i];
      if (form && (s === form || idx.isInside(form, s))) break;
      if (find(s, (c) => !isText(c) && headingLevel(c) > 0)) break;
      if (this.isPriceish(s)) this.priceRegion.push(s);
      else if (this.priceRegion.length) break;
      else if (++skipped > 2) break;
    }
  }

  /** @param {PageNode} r @returns {boolean} a price is shown as text, not only inside a button */
  showsPrice(r) {
    let shown = false;
    walk(r, (c) => {
      if (shown || isButton(c)) return false;
      if (isText(c)) {
        if (isPrice(squash(String(c.text ?? '')))) shown = true;
        return false;
      }
      return true;
    });
    return shown;
  }

  /** @param {PageNode} s @returns {boolean} */
  isPriceish(s) {
    const text = this.idx.text(s);
    if (!text || text.length > 200) return false;
    if (AVAILABILITY.test(text) || SALE_BADGE.test(text)) return true;
    return find(s, (c) => {
      if (isText(c)) return false;
      if (roleOf(c) === 'img' && RE.rating.test(nameOf(c))) return true;
      if (!this.idx.isInlineContent(c)) return false;
      // Screen-reader text counts when it is all there is (the visible digits are aria-hidden).
      const t = this.idx.visibleText(c) || this.idx.text(c);
      return isPrice(t) || RE.rating.test(t);
    }) !== null;
  }

  /**
   * The key/value lines of the price block (§4.5).
   * @returns {Block[]}
   */
  priceBlocks(regions = this.priceRegion) {
    /** @type {{ text: string, sr: boolean, struck: boolean, img: boolean }[][]} */
    const units = [];
    for (const r of regions) {
      walk(r, (n) => {
        if (isText(n) || this.pruned.has(n)) return false;
        if (isButton(n)) return false;
        if (roleOf(n) === 'img' && !this.idx.visibleText(n) && nameOf(n)) {
          units.push([{ text: nameOf(n), sr: false, struck: false, img: true }]);
          return false;
        }
        if (!this.idx.isInlineContent(n) || !this.idx.text(n)) return true;
        /** @type {{ text: string, sr: boolean, struck: boolean, img: boolean }[]} */
        const segs = [];
        /** @param {PageNode} c @param {boolean} struck */
        const visit = (c, struck) => {
          if (isText(c)) {
            const s = squash(String(c.text ?? ''));
            if (s) segs.push({ text: s, sr: this.idx.isSr(c), struck, img: false });
            return;
          }
          if (isButton(c)) return;
          const st = struck || c.struck === true || ['s', 'del', 'strike'].includes(tagOf(c));
          if (roleOf(c) === 'img' && !this.idx.visibleText(c) && nameOf(c)) {
            segs.push({ text: nameOf(c), sr: false, struck: st, img: true });
            return;
          }
          for (const k of kidsOf(c)) visit(k, st);
        };
        visit(n, n.struck === true);
        // Adjacent visible text nodes of one unit read as one text ("$8.80 / 100 g").
        /** @type {typeof segs} */
        const merged = [];
        for (const s of segs) {
          const last = merged[merged.length - 1];
          if (last && !last.sr && !s.sr && !last.img && !s.img && last.struck === s.struck) last.text += ' ' + s.text;
          else merged.push(s);
        }
        units.push(merged);
        return false;
      });
    }
    let main = '';
    let was = '';
    let unit = '';
    let badge = '';
    let availability = '';
    let rating = '';
    let count = '';
    /** @type {string[]} */
    const rest = [];
    for (const segs of units) {
      let label = '';
      for (const seg of segs) {
        if (seg.img) {
          if (RE.rating.test(seg.text)) rating = normalizeRating(seg.text);
          continue;
        }
        // Screen-reader text labels the value after it ("Sale price"), unless it is the value.
        if (seg.sr && !isPrice(seg.text.trim()) && !RE.rating.test(seg.text.trim())) { label = seg.text; continue; }
        const t = seg.text.trim();
        if (isPrice(t)) {
          if (seg.struck || WAS_LABEL.test(label)) was = was || t;
          else if (/unit/i.test(label) || UNIT_PRICE.test(t)) unit = unit || t;
          else if (!main) main = t;
          else rest.push(t);
        } else if (rating && !count && normalizeCount(t)) {
          count = /** @type {string} */ (normalizeCount(t));
        } else if (RE.rating.test(t) && !rating) {
          rating = normalizeRating(t);
        } else if (SALE_BADGE.test(t)) {
          badge = badge || t;
        } else if (AVAILABILITY.test(t)) {
          availability = availability || t;
        } else {
          rest.push(t);
        }
        label = '';
      }
    }
    /** @type {{ key: string, value: Inline[] }[]} */
    const pairs = [];
    /** @param {string} key @param {string} v */
    const add = (key, v) => { if (v) pairs.push({ key, value: [{ t: 'text', s: v }] }); };
    if (main || was) add('Price', `${main || was}${main && was ? ` (was ${was})` : ''}${badge ? ` · ${badge}` : ''}`);
    // No price shown next to the heading (it sits in a button): the page's product data has it.
    add('Unit price', unit);
    // A page line about pickup or delivery is not the product's state when the product data says
    // otherwise ("Pickup currently unavailable" on a sold-out product): it stays a plain line.
    const state = this.env.product?.availability ?? '';
    if (availability && state && !availability.toLowerCase().startsWith(state.toLowerCase().split(/[ ,]/)[0])) rest.push(availability);
    else add('Availability', availability);
    add('Rating', rating ? `${rating}${count ? ` (${count})` : ''}` : '');
    /** @type {Block[]} */
    const out = [];
    if (pairs.length) out.push({ k: 'kv', pairs });
    for (const r of rest) out.push({ k: 'para', inl: [{ t: 'text', s: r }] });
    if (!this.productForm && regions === this.priceRegion) out.push(...this.variantBlocks());
    return out;
  }

  /** @returns {Block[]} the Variants table from the page's product data (§4.6) */
  variantBlocks() {
    const offers = this.env.product?.offers ?? [];
    if (this.variantsDone || offers.length < 2) return [];
    this.variantsDone = true;
    const dash = /** @type {Inline[]} */ ([{ t: 'text', s: '—' }]);
    /** @param {string} s @returns {Inline[]} */
    const cell = (s) => (s ? [{ t: 'text', s }] : dash);
    return [
      this.genHeading('Variants'),
      {
        k: 'table',
        head: ['Variant', 'Price', 'Available', 'SKU'],
        rows: offers.slice(0, LIMITS.maxTableRows).map((o) => [
          cell(o.name || o.sku), cell(offerPrice(o)), cell(availableCell(o.availability)), cell(o.sku),
        ]),
        note: "Variants come from the page's product data.",
      },
    ];
  }

  /**
   * An option picker: radio group, select, pressed-button group or listbox (§4.6).
   * @param {PageNode} n
   * @returns {{ name: string, choices: Inline[] }|null}
   */
  pickerOf(n) {
    if (isText(n)) return null;
    const idx = this.idx;
    const role = roleOf(n);
    const tag = tagOf(n);
    /** @type {{ label: string, aria: string, selected: boolean, disabled: boolean }[]} */
    let choices = [];
    if (n.form?.kind === 'select' && Array.isArray(n.form.options)) {
      choices = n.form.options.map((o) => ({
        label: squash(String(o?.text ?? '')), aria: '', selected: o?.selected === true, disabled: o?.disabled === true,
      }));
    } else if (role === 'radiogroup' || tag === 'fieldset' || role === 'group' || role === 'listbox') {
      const radios = radiosIn(n);
      if (radios.length >= 2) {
        choices = radios.map((r) => ({
          label: this.choiceLabel(r), aria: nameOf(r),
          selected: r.form?.checked === true || attr(r, 'aria-checked') === 'true' || attr(r, 'aria-selected') === 'true',
          disabled: isDisabled(r),
        }));
      }
    }
    if (!choices.length) {
      const buttons = kidsOf(n).filter((k) => isButton(k) && (attr(k, 'aria-pressed') !== undefined
        || attr(k, 'aria-checked') !== undefined || attr(k, 'aria-selected') !== undefined));
      if (buttons.length >= 2) {
        choices = buttons.map((b) => ({
          label: idx.visibleText(b) || nameOf(b), aria: nameOf(b),
          selected: ['aria-pressed', 'aria-checked', 'aria-selected'].some((a) => attr(b, a) === 'true'),
          disabled: isDisabled(b),
        }));
      }
    }
    // A custom select: the legend, and a toggle button that shows the current choice (its list is
    // a hidden popup). One choice, selected.
    let single = false;
    if (!choices.length && (tag === 'fieldset' || role === 'group' || role === 'radiogroup')) {
      const toggle = find(n, (c) => c !== n && isButton(c) && attr(c, 'aria-expanded') !== undefined);
      const label = toggle ? squash(idx.visibleText(toggle)) : '';
      if (label && label.length <= 80) {
        choices = [{ label, aria: '', selected: true, disabled: false }];
        single = true;
      }
    }
    if (choices.length < 2 && !single) return null;
    let name = nameOf(n);
    if (!name) {
      const legend = kidsOf(n).find((k) => tagOf(k) === 'legend');
      name = legend ? idx.text(legend) : this.labelNear(n);
    }
    name = name.split(':')[0].trim();
    /** @type {Inline[]} */
    const inl = [];
    choices.forEach((c, i) => {
      const soldOut = SOLD_OUT.test(c.label) || SOLD_OUT.test(c.aria);
      const label = c.label.replace(SOLD_OUT, '').trim();
      if (!label) return;
      if (i && inl.length) inl.push({ t: 'text', s: ' · ' });
      if (c.selected) {
        inl.push({ t: 'strong', s: label }, { t: 'text', s: ' (selected)' });
      } else {
        const suffix = soldOut ? ' (sold out)' : c.disabled ? ' (not available)' : '';
        inl.push({ t: 'text', s: label + suffix });
      }
    });
    return { name: name || 'Option', choices: tidy(inl) };
  }

  /** @param {PageNode} r a radio @returns {string} */
  choiceLabel(r) {
    if (!r.form) {
      const t = this.idx.visibleText(r);
      if (t) return t;
    }
    const name = nameOf(r);
    if (name) return name;
    const p = this.idx.parentOf(r);
    if (p) {
      const sibs = kidsOf(p);
      const next = sibs[sibs.indexOf(r) + 1];
      if (next && tagOf(next) === 'label') return this.idx.text(next);
    }
    return squash(String(r.form?.value ?? ''));
  }

  /**
   * @param {PageNode} form
   * @returns {Block[]}
   */
  productFormBlocks(form) {
    /** @type {{ name: string, choices: Inline[] }[]} */
    const options = [];
    /** @type {{ key: string, value: Inline[] }[]} */
    const pairs = [];
    walk(form, (c) => {
      if (c !== form && this.skip(c)) return false;
      if (isText(c)) return false;
      if (c !== form) {
        // The quantity select is a value ("Quantity: 1"), not an option with choices.
        const picker = isField(c) && QUANTITY.test(nameOf(c)) ? null : this.pickerOf(c);
        if (picker) {
          options.push(picker);
          this.consumed.add(c);
          // A text label right before the picker ("Colour") is part of it.
          const p = this.idx.parentOf(c);
          const sibs = p ? kidsOf(p).filter((k) => !isText(k)) : [];
          const prev = sibs[sibs.indexOf(c) - 1];
          if (prev && this.idx.text(prev).replace(/:$/, '').toLowerCase() === picker.name.toLowerCase()) this.consumed.add(prev);
          return false;
        }
        if (isField(c)) {
          const f = this.fieldOf(c);
          this.consumed.add(c);
          if (f.kind === 'checkbox' || f.kind === 'radio') {
            if (f.label) pairs.push({ key: f.label, value: [{ t: 'text', s: f.checked ? 'Yes' : 'No' }] });
          } else if (f.value && f.label) {
            pairs.push({ key: f.label, value: [{ t: 'text', s: f.value }] });
          }
          return false;
        }
        if (isButton(c)) return false;
      }
      return true;
    });
    /** @type {Block[]} */
    const out = [];
    if (options.length) {
      out.push(this.genHeading('Options'));
      out.push({
        k: 'table', head: ['Option', 'Choices'],
        rows: options.map((o) => [[{ t: 'text', s: o.name }], o.choices]),
      });
    }
    if (pairs.length) out.push({ k: 'kv', pairs });
    out.push(...this.variantBlocks());
    out.push(...this.flow(kidsOf(form)));
    return out;
  }

  // -------------------------------------------------------------------------------------------
  // Forms (§4.7)

  /**
   * @param {PageNode} n a field
   * @returns {Field}
   */
  fieldOf(n) {
    const f = n.form;
    const role = roleOf(n);
    const label = squash(nameOf(n) || f?.placeholder || this.labelNear(n) || attr(n, 'title') || '')
      .replace(/\s*[:*]+$/, '');
    if (f && typeof f === 'object') {
      const kind = f.kind ?? 'text';
      if (kind === 'secret') return { label, value: '(hidden)', kind };
      if (kind === 'checkbox' || kind === 'radio') return { label, value: '', kind, checked: f.checked === true };
      if (kind === 'select') {
        const opts = Array.isArray(f.options) ? f.options : [];
        const sel = opts.filter((o) => o?.selected).map((o) => squash(String(o.text ?? ''))).join(', ');
        return { label, value: sel || squash(String(f.value ?? '')), kind };
      }
      const raw = String(f.value ?? '');
      return { label, value: kind === 'textarea' ? raw.trim() : squash(raw), kind };
    }
    if (role === 'checkbox' || role === 'switch') {
      return { label: label || this.idx.visibleText(n), value: '', kind: 'checkbox', checked: attr(n, 'aria-checked') === 'true' };
    }
    if (role === 'radiogroup') {
      const radios = radiosIn(n);
      const on = radios.find((r) => r.form?.checked === true || attr(r, 'aria-checked') === 'true');
      return { label, value: on ? this.choiceLabel(on) : '', kind: 'select' };
    }
    return { label, value: this.idx.visibleText(n), kind: role === 'combobox' ? 'select' : 'text' };
  }

  /** @param {PageNode} n @returns {string} text of a label next to (or around) the node */
  labelNear(n) {
    const p = this.idx.parentOf(n);
    if (!p) return '';
    const sibs = kidsOf(p);
    for (let i = sibs.indexOf(n) - 1; i >= 0; i--) {
      const s = sibs[i];
      if (isText(s)) { const t = squash(String(s.text ?? '')); if (t) return t; continue; }
      if (tagOf(s) === 'label' || tagOf(s) === 'legend') return this.idx.text(s);
      if (isField(s)) break;
      const t = this.idx.text(s);
      if (t && t.length <= 60) return t;
      break;
    }
    if (tagOf(p) === 'label') return this.idx.text(p);
    return '';
  }

  /**
   * @param {PageNode} root
   * @returns {Field[]}
   */
  collectFields(root) {
    /** @type {Field[]} */
    const fields = [];
    walk(root, (c) => {
      if (c !== root && this.skip(c)) return false;
      if (isText(c) || isButton(c)) return false;
      const role = roleOf(c);
      if (c !== root && (role === 'radiogroup'
        || ((tagOf(c) === 'fieldset' || role === 'group') && radiosIn(c).length >= 2 && !hasNestedGroup(c)))) {
        const radios = radiosIn(c);
        const on = radios.find((r) => r.form?.checked === true || attr(r, 'aria-checked') === 'true');
        let name = nameOf(c);
        if (!name) {
          const legend = kidsOf(c).find((k) => tagOf(k) === 'legend');
          name = legend ? this.idx.text(legend) : this.labelNear(c);
        }
        fields.push({ label: name.replace(/\s*[:*]+$/, ''), value: on ? this.choiceLabel(on) : '', kind: 'select' });
        return false;
      }
      if (c !== root && isField(c)) {
        if ((attr(c, 'type') ?? '').toLowerCase() !== 'hidden') fields.push(this.fieldOf(c));
        return false;
      }
      return true;
    });
    return fields;
  }

  /**
   * @param {PageNode} n a form, role=form or role=search container
   * @returns {Block[]}
   */
  formBlocks(n) {
    const fields = this.collectFields(n);
    if (!fields.length) return this.flow(kidsOf(n));
    const search = roleOf(n) === 'search' || tagOf(n) === 'search' || this.insideSearch(n);
    const name = nameOf(n);
    const title = search ? 'Search' : `Form: ${name || this.lastHeadingText}`.replace(/: $/, '');
    const small = fields.length <= 12;
    const shown = fields
      .filter((f) => f.value !== '' || f.kind === 'checkbox' || f.kind === 'radio' || small)
      // An empty field with no name says nothing.
      .filter((f) => f.value !== '' || squash(String(f.label ?? '')) !== '')
      .map((f) => (f.value === '' && f.kind !== 'checkbox' && f.kind !== 'radio' ? { ...f, value: '(empty)' } : f));
    return [{ k: 'form', title, fields: shown }];
  }

  /** @param {PageNode} n @returns {boolean} */
  insideSearch(n) {
    for (let p = this.idx.parentOf(n); p; p = this.idx.parentOf(p)) if (roleOf(p) === 'search') return true;
    return false;
  }

  // -------------------------------------------------------------------------------------------
  // Blocks

  /** @param {string} text @returns {Block} a heading Thimble adds, one level under the section */
  genHeading(text) {
    return { k: 'heading', level: Math.min(6, (this.realLevel || 1) + 1), inl: [{ t: 'text', s: text }] };
  }

  /**
   * @param {PageNode} n
   * @returns {Block[]}
   */
  blocksOf(n) {
    if (this.skip(n) || isText(n)) return [];
    if (typeof n.disclosure === 'string' && !this.labelled.has(n)) return this.disclosureBlocks(n);
    const tag = tagOf(n);
    const role = roleOf(n);
    if (SKIP_TAGS.has(tag)) return [];
    if (this.productForm === n) return this.productFormBlocks(n);
    if (this.priceRegion.includes(n)) return this.priceRegion[0] === n ? this.priceBlocks() : [];
    // A copied part that is a price block reads like the page copy: "$22.00 (was $26.00)", with
    // the screen-reader labels ("Sale price") used, not printed.
    if (this.env.mode === 'part' && !isText(n) && this.isPriceish(n) && find(n, (c) => c.srOnly === true || c.struck === true) !== null) {
      const blocks = this.priceBlocks([n]);
      if (blocks.length) return blocks;
    }
    if (headingLevel(n)) return this.heading(n);
    // A picker outside the product form (a theme's custom size select): "Size: Box of 4 (selected)".
    if (tag === 'fieldset' || role === 'group' || role === 'radiogroup') {
      const picker = this.pickerOf(n);
      if (picker) return [{ k: 'kv', pairs: [{ key: picker.name, value: picker.choices }] }];
    }
    if (tag === 'table') {
      const t = realTable(n, this.tctx);
      return t ? [t] : this.flow(kidsOf(n));
    }
    if (role === 'grid' || role === 'treegrid' || role === 'table') {
      const t = ariaGrid(n, this.tctx);
      return t ? [t] : this.flow(kidsOf(n));
    }
    if (tag === 'dl') {
      const kv = dlToKv(n, this.tctx);
      return kv ? [kv] : this.flow(kidsOf(n));
    }
    if (role === 'tablist') {
      const tabs = this.tabListBlocks(n);
      if (tabs) return tabs;
    }
    if (tag === 'ul' || tag === 'ol' || tag === 'menu' || role === 'list') return this.listBlocks(n);
    if (tag === 'pre') return this.codeBlocks(n);
    if (tag === 'blockquote') {
      const inner = this.flow(kidsOf(n));
      return inner.length ? [{ k: 'quote', blocks: inner }] : [];
    }
    if (tag === 'hr') return [{ k: 'rule' }];
    if (tag === 'img' || tag === 'picture') {
      const img = tag === 'img' ? n : kidsOf(n).find((k) => tagOf(k) === 'img');
      const info = img ? this.image(img) : null;
      return info ? [{ k: 'image', alt: info.alt, src: info.src }] : [];
    }
    if (tag === 'figure') return this.figureBlocks(n);
    if (tag === 'video' || tag === 'audio') return this.mediaBlocks(n);
    if (tag === 'iframe' || tag === 'frame' || tag === 'object' || tag === 'embed') return this.frameBlocks(n);
    if (tag === 'canvas') return this.canvasBlocks(n);
    if (tag === 'svg') return this.svgBlocks(n);
    if (tag === 'math') {
      const tex = mathTex(n, this.inl);
      return tex ? [{ k: 'para', inl: [{ t: 'text', s: tex }] }] : [];
    }
    if (tag === 'details') return this.detailsBlocks(n);
    if (tag === 'summary') {
      const t = this.idx.text(n);
      return t ? [{ k: 'para', inl: [{ t: 'strong', s: t }] }] : [];
    }
    if (tag === 'form' || role === 'form' || role === 'search' || tag === 'search') return this.formBlocks(n);
    if (tag === 'label' || tag === 'legend') {
      if (!containsField(n) && !this.isFieldLabel(n)) return this.containerBlocks(n);
      return this.loneFields(n);
    }
    if (isField(n)) return this.loneFields(n);
    if (isButton(n)) return isValueButton(n, this.inl) ? [{ k: 'para', inl: [{ t: 'text', s: normalizeRating(this.idx.text(n)) }] }] : [];
    if (role === 'img' && !this.idx.visibleText(n)) {
      const name = nameOf(n);
      return name ? [{ k: 'para', inl: [{ t: 'text', s: normalizeRating(name) }] }] : [];
    }
    if (tag === 'a' && attr(n, 'href') !== undefined) return this.linkBlocks(n);
    return this.containerBlocks(n);
  }

  /**
   * A tab list (§3.7): the tabs switch the view below them, and the open panel is the content.
   * Tabs that are only names are dropped; tabs that carry a value ("Cheapest from $294") become
   * one line with the open tab marked. A tab list that holds other text is read as usual (null).
   * @param {PageNode} n
   * @returns {Block[]|null}
   */
  tabListBlocks(n) {
    /** @type {PageNode[]} */
    const tabs = [];
    walk(n, (c) => {
      if (c === n) return true;
      if (isText(c)) return false;
      if (roleOf(c) === 'tab') { tabs.push(c); return false; }
      return true;
    });
    const bare = (/** @type {string} */ s) => s.replace(/\s+/g, '');
    if (!tabs.length || bare(this.idx.text(n)) !== bare(tabs.map((t) => this.idx.text(t)).join(''))) return null;
    const labels = tabs.map((t) => ({
      text: squash(this.flow(kidsOf(t)).map((b) => (b.k === 'para' ? plainText(b.inl) : '')).join(' ')),
      open: attr(t, 'aria-selected') === 'true',
    })).filter((l) => l.text);
    if (!labels.some((l) => /\d/.test(l.text))) return [];
    const line = labels.map((l) => (l.open && labels.length > 1 ? `${l.text} (selected)` : l.text)).join(' · ');
    return [{ k: 'para', inl: [{ t: 'text', s: line }] }];
  }

  /**
   * A disclosure panel (accordion, tab panel, collapsed or not): its label as a heading one level
   * below the section, then its content (§3.7). No label when it is empty or the content starts
   * with the same heading.
   * @param {PageNode} n
   * @returns {Block[]}
   */
  disclosureBlocks(n) {
    this.labelled.add(n);
    if (n.collapsed === true && this.repeatsOpenPanel(n)) return [];
    const label = squash(String(n.disclosure ?? ''));
    const saved = this.realLevel;
    const level = Math.min(6, (saved || 1) + 1);
    const inner = this.blocksOf(n);
    this.realLevel = saved;
    if (!label || !inner.some((b) => b.k !== 'heading')) return inner;
    const first = inner[0];
    if (first && first.k === 'heading' && squash(plainText(first.inl)).toLowerCase() === label.toLowerCase()) return inner;
    return [{ k: 'heading', level, inl: [{ t: 'text', s: label }] }, ...inner];
  }

  /**
   * A closed panel that shows the same items as an open panel next to it (Google Flights' "Best"
   * and "Cheapest" tabs list the same flights in another order): copying it would repeat them.
   * True when most of its items (list items, rows) are already in an open sibling panel.
   * @param {PageNode} n
   * @returns {boolean}
   */
  repeatsOpenPanel(n) {
    const parent = this.idx.parentOf(n);
    if (!parent) return false;
    /** @param {string} s */
    const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
    const open = kidsOf(parent).filter((k) => k !== n && !isText(k) && k.disclosure !== undefined && k.collapsed !== true);
    if (!open.length) return false;
    const seen = open.map((k) => norm(this.idx.text(k))).join('\n');
    /** @type {{ node: PageNode, text: string }[]} */
    const items = [];
    walk(n, (c) => {
      if (isText(c) || c === n) return true;
      const tag = tagOf(c);
      if (tag === 'li' || tag === 'tr' || roleOf(c) === 'listitem' || roleOf(c) === 'row') {
        const t = norm(this.idx.text(c));
        if (t.length >= 12) items.push({ node: c, text: t });
        return false;
      }
      return true;
    });
    if (items.length < 3) {
      const all = norm(this.idx.text(n));
      return all.length >= 40 && seen.includes(all);
    }
    // An item repeats when its text is in the open panel, or when most of its pieces of text are:
    // a status word that one copy shows and the other does not ("Loading") must not make it new.
    /** @param {PageNode} root @returns {Set<string>} */
    const pieces = (root) => {
      /** @type {Set<string>} */
      const out = new Set();
      walk(root, (c) => {
        if (isText(c)) { const t = norm(String(c.text ?? '')); if (t) out.add(t); return false; }
        return true;
      });
      return out;
    };
    /** @type {Set<string>} */
    const openPieces = new Set();
    for (const k of open) for (const t of pieces(k)) openPieces.add(t);
    const repeated = items.filter((it) => {
      if (seen.includes(it.text)) return true;
      const own = [...pieces(it.node)];
      return own.length >= 2 && own.filter((t) => openPieces.has(t)).length >= 0.75 * own.length;
    });
    return repeated.length >= 0.8 * items.length;
  }

  /** @param {PageNode} n @returns {Block[]} */
  heading(n) {
    let inl = tidy(unemph(inlineOf(kidsOf(n), this.inl)));
    if (!plainText(inl).trim()) {
      const t = this.idx.text(n);
      if (!t) return [];
      inl = [{ t: 'text', s: t }];
    }
    let level = headingLevel(n);
    const first = level === 1 && this.h1Count === 0;
    if (level === 1) level = this.h1Count++ === 0 ? 1 : 2;
    this.realLevel = level;
    this.lastHeadingText = squash(plainText(inl));
    /** @type {Block[]} */
    const out = [{ k: 'heading', level, inl }];
    if (first && n === this.idx.h1s[0]) out.push(...this.productFactsBlocks());
    return out;
  }

  /**
   * A product page whose visible price sits only inside a button ("Sold out • NZ$275") or is not
   * near the main heading: the price and availability from the page's product data, under the
   * heading (§4.5). Nothing when the page shows its own price block.
   * @returns {Block[]}
   */
  productFactsBlocks() {
    const p = this.env.product;
    if (!p || !p.price || this.priceRegion.some((r) => this.showsPrice(r))) return [];
    /** @type {{ key: string, value: Inline[] }[]} */
    const pairs = [{ key: 'Price', value: [{ t: 'text', s: p.price }] }];
    if (p.availability) pairs.push({ key: 'Availability', value: [{ t: 'text', s: p.availability }] });
    return [{ k: 'kv', pairs }];
  }

  /**
   * A link that wraps blocks: the blocks, with the first one linked.
   * @param {PageNode} n
   * @returns {Block[]}
   */
  linkBlocks(n) {
    const blocks = this.containerBlocks(n);
    const href = linkTarget(attr(n, 'href') ?? '', this.env.pageUrl);
    const first = blocks[0];
    if (href && first && (first.k === 'para' || first.k === 'heading')
      && !first.inl.some((i) => i.t === 'link') && !this.idx.isInlineContent(n)) {
      const s = squash(plainText(first.inl));
      if (s && s.length <= 200) first.inl = [{ t: 'link', s, href }];
    }
    return blocks;
  }

  /** @param {PageNode} n @returns {Block[]} */
  containerBlocks(n) {
    const elementKids = kidsOf(n).filter((k) => !isText(k) && !this.skip(k));
    if (elementKids.length >= 3) {
      const pairs = siblingPairs(n, this.tctx);
      if (pairs) return [pairs];
      const cards = this.cardsIn(n);
      if (cards) return cards;
    }
    const row = this.flexRow(n);
    if (row) return row;
    if (this.idx.isInlineContent(n) && !containsField(n) && !containsMedia(n)) return this.runBlocks(kidsOf(n));
    return this.flow(kidsOf(n));
  }

  /**
   * Repeated cards among the children of `n`, rendered in place (§4.3).
   * @param {PageNode} n
   * @returns {Block[]|null}
   */
  cardsIn(n) {
    const group = findCards(n, this.tctx);
    if (!group) return null;
    const kids = kidsOf(n).filter((k) => !isText(k) && !this.skip(k));
    const first = kids.indexOf(group.cards[0]);
    const before = first > 0 ? kids[first - 1] : null;
    const header = before && group.others.includes(before) ? before : null;
    const blocks = cardsToBlocks(group, this.tctx, header);
    const usedHeader = header !== null && blocks.length === 1 && blocks[0].k === 'table'
      && blocks[0].head.join('|') !== '' && headerMatches(blocks[0].head, header, this.idx);
    // Siblings with the cards' tag but another shape (results the reader expanded): one record
    // line each, in place (a run of them is one list).
    const key = (/** @type {PageNode} */ k) => tagOf(k) + '|' + roleOf(k);
    const cardKey = key(group.cards[0]);
    /** @type {Block[]} */
    const out = [];
    let emitted = false;
    /** @type {PageNode[]} */
    let loose = [];
    const flushLoose = () => {
      if (!loose.length) return;
      const list = looseRecords(loose, this.tctx);
      if (list) out.push(list);
      else out.push(...this.flow(loose));
      loose = [];
    };
    for (const k of kidsOf(n)) {
      if (this.skip(k)) continue;
      if (group.cards.includes(k)) {
        flushLoose();
        if (!emitted) out.push(...blocks);
        emitted = true;
        continue;
      }
      if (k === header && usedHeader) continue;
      if (!isText(k) && key(k) === cardKey && k !== header) { loose.push(k); continue; }
      flushLoose();
      out.push(...this.flow([k]));
    }
    flushLoose();
    return out;
  }

  /**
   * A row of short text boxes side by side (flex items) becomes one line (§3.2).
   * @param {PageNode} n
   * @returns {Block[]|null}
   */
  flexRow(n) {
    const kids = kidsOf(n).filter((k) => !this.skip(k) && !(isText(k) && !String(k.text ?? '').trim()));
    const withText = kids.filter((k) => isText(k) || this.idx.text(k));
    if (withText.length < 2 || withText.some((k) => isText(k))) return null;
    if (!withText.every((k) => isBlockBox(k) && this.idx.isInlineContent(k) && !isField(k) && !containsField(k)
      && !headingLevel(k) && !containsMedia(k))) return null;
    const texts = withText.map((k) => this.idx.text(k));
    if (texts.some((t) => t.length > 120) || texts.join(' ').length > 300) return null;
    const first = withText[0].box;
    if (!withText.every((k) => isBox(k.box) && sameLine(first, k.box)) && !this.chipRows(withText, texts)) return null;
    /** @type {Inline[]} */
    const out = [];
    emitList(withText, out, this.inl);
    const inl = tidy(out);
    return inl.length ? [this.para(inl, withText[0])] : [];
  }

  /**
   * Short link chips that wrap onto more lines (a repository's topics): three or more links of a
   * few words each, read left to right and top to bottom.
   * @param {PageNode[]} kids
   * @param {string[]} texts
   * @returns {boolean}
   */
  chipRows(kids, texts) {
    if (kids.length < 3 || texts.some((t) => t.length > 40 || t.split(/\s+/).length > 3)) return false;
    if (!kids.every((k) => tagOf(k) === 'a' && attr(k, 'href') !== undefined && isBox(k.box))) return false;
    for (let i = 1; i < kids.length; i++) {
      const a = /** @type {number[]} */ (kids[i - 1].box);
      const b = /** @type {number[]} */ (kids[i].box);
      if (!(sameLine(a, b) ? b[0] >= a[0] : b[1] >= a[1] + a[3] / 2)) return false;
    }
    return true;
  }

  /**
   * Blocks of sibling nodes: inline runs become paragraphs, block nodes recurse; then
   * "Key: value" lines become key/value lists (§4.4).
   * @param {PageNode[]} list
   * @returns {Block[]}
   */
  flow(list) {
    /** @type {Block[]} */
    const out = [];
    /** @type {PageNode[]} */
    let run = [];
    const flush = () => { if (run.length) out.push(...this.runBlocks(run)); run = []; };
    for (const c of list) {
      if (this.skip(c)) continue;
      if (this.isInlineItem(c)) { run.push(c); continue; }
      flush();
      out.push(...this.blocksOf(c));
    }
    flush();
    return undecorate(codeLabels(mergeForms(kvFromLines(out))));
  }

  /** @param {PageNode} c @returns {boolean} */
  isInlineItem(c) {
    if (isText(c)) return true;
    if (c === this.productForm || this.priceRegion.includes(c)) return false;
    const tag = tagOf(c);
    if (MEDIA_TAGS.has(tag) || isField(c) || headingLevel(c)) return false;
    if (tag === 'label' && (containsField(c) || this.isFieldLabel(c))) return false;
    if (tag === 'svg') return !(isBox(c.box) && c.box[2] >= 48 && c.box[3] >= 48 && nameOf(c));
    if (tag === 'a' && attr(c, 'href') !== undefined && !this.idx.isInlineContent(c)) return false;
    if (roleOf(c) === 'img' && !this.idx.visibleText(c) && isBlockBox(c)) return false;
    return !isBlockBox(c) && this.idx.isInlineContent(c) && !containsField(c) && !containsMedia(c);
  }

  /** @param {PageNode} n a label @returns {boolean} the label names a field next to it */
  isFieldLabel(n) {
    const p = this.idx.parentOf(n);
    return !!p && kidsOf(p).some((k) => k !== n && (isField(k) || containsField(k)));
  }

  /**
   * @param {PageNode[]} run inline-level siblings
   * @returns {Block[]}
   */
  runBlocks(run) {
    const inl = inlineOf(run, this.inl);
    if (!inl.length) return [];
    if (inl.every((i) => i.t === 'img' || (i.t === 'text' && !i.s.trim()))) {
      return inl.filter((i) => i.t === 'img').map((i) => {
        const img = /** @type {{ t: 'img', alt: string, src: string }} */ (i);
        return /** @type {Block} */ ({ k: 'image', alt: img.alt, src: img.src });
      });
    }
    const text = squash(plainText(inl));
    if (COPY_LABEL.test(text)) return [];
    const firstText = run.find((n) => isText(n) && String(n.text ?? '').trim()) ?? findText(run);
    return [this.para(inl, firstText ?? run[0])];
  }

  /**
   * A paragraph; whole-block emphasis is dropped (§3.2); may become a visual heading (§3.1).
   * @param {Inline[]} inl
   * @param {PageNode} fontNode
   * @returns {Block}
   */
  para(inl, fontNode) {
    let content = inl;
    const solo = content.length === 1 && (content[0].t === 'strong' || content[0].t === 'em');
    let bold = false;
    if (solo) {
      bold = content[0].t === 'strong';
      content = [{ t: 'text', s: /** @type {{ s: string }} */ (content[0]).s }];
    }
    /** @type {Block} */
    const block = { k: 'para', inl: content };
    if (this.env.mode === 'page' && this.listDepth === 0) {
      const text = squash(plainText(content));
      const font = this.idx.fontOf(fontNode);
      const weight = bold ? Math.max(700, font.weight) : font.weight;
      const ok = text.length > 0 && text.length <= 120 && !/[.,;]$/.test(text) && /\p{L}/u.test(text)
        && !content.some((i) => i.t === 'br') && classify(text) === 'text'
        && !(content.length === 1 && content[0].t === 'link');
      if (ok && font.size >= 1.25 * this.medianSize) this.visual.set(block, { size: font.size, needsBody: false });
      else if (ok && weight >= 600 && font.size >= this.medianSize) this.visual.set(block, { size: font.size, needsBody: true });
    }
    return block;
  }

  /**
   * Turns visual heading candidates into headings, levels ranked by size (§3.1).
   * @param {Block[]} blocks
   * @returns {Block[]}
   */
  resolveVisualHeadings(blocks) {
    if (!this.visual.size) return blocks;
    /** @type {Block[]} */
    const accepted = [];
    blocks.forEach((b, i) => {
      const v = this.visual.get(b);
      if (!v) return;
      if (v.needsBody) {
        const next = blocks[i + 1];
        if (!next || next.k !== 'para' || this.visual.has(next)) return;
      }
      accepted.push(b);
    });
    if (!accepted.length) return blocks;
    const sizes = [...new Set(accepted.map((b) => /** @type {{ size: number }} */ (this.visual.get(b)).size))].sort((a, b) => b - a);
    let real = 1;
    return blocks.map((b) => {
      if (b.k === 'heading') { real = b.level; return b; }
      if (!accepted.includes(b) || b.k !== 'para') return b;
      const rank = sizes.indexOf(/** @type {{ size: number }} */ (this.visual.get(b)).size);
      const level = Math.max(2, Math.min(4, real + 1 + rank));
      return { k: 'heading', level, inl: unemph(b.inl) };
    });
  }

  /** @param {PageNode} n @returns {Block[]} */
  listBlocks(n) {
    const cards = kidsOf(n).filter((k) => !isText(k)).length >= 3 ? this.cardsIn(n) : null;
    if (cards) return cards;
    const items = kidsOf(n).filter((k) => !isText(k) && !this.skip(k));
    const ordered = tagOf(n) === 'ol';
    const reversed = attr(n, 'reversed') !== undefined;
    const startAttr = Number.parseInt(attr(n, 'start') ?? '', 10);
    const start = Number.isFinite(startAttr) ? startAttr : reversed ? items.length : 1;
    /** @type {{ task?: boolean, checked?: boolean, blocks: Block[] }[]} */
    const out = [];
    this.listDepth++;
    for (const li of items) {
      /** @type {{ task?: boolean, checked?: boolean, blocks: Block[] }} */
      const item = { blocks: [] };
      const box = roleOf(li) === 'checkbox' ? li : find(li, (c) => !isText(c) && (c.form?.kind === 'checkbox' || roleOf(c) === 'checkbox'));
      if (box && (box === li || isFirstContent(li, box, this.idx))) {
        item.task = true;
        item.checked = box.form ? box.form.checked === true : attr(box, 'aria-checked') === 'true';
        if (box !== li) this.consumed.add(box);
      }
      item.blocks = box === li ? this.runBlocks(kidsOf(li)) : this.flow(kidsOf(li));
      if (item.task && !item.blocks.length && box) {
        const name = nameOf(box) || this.labelNear(box);
        if (name) item.blocks = [{ k: 'para', inl: [{ t: 'text', s: name }] }];
      }
      if (item.blocks.length || item.task) out.push(item);
    }
    this.listDepth--;
    if (!out.length) return [];
    // A gallery: every item is only images.
    if (out.every((it) => !it.task && it.blocks.length && it.blocks.every((b) => b.k === 'image'))) {
      return out.flatMap((it) => it.blocks);
    }
    /** @type {Block} */
    const block = { k: 'list', ordered, start, items: out };
    if (reversed && ordered) block.reversed = true;
    return [block];
  }

  /** @param {PageNode} n @returns {Block[]} */
  codeBlocks(n) {
    const lang = codeLanguage(n, this.idx);
    let text = '';
    /** @param {PageNode} c */
    const visit = (c) => {
      if (this.skip(c)) return;
      if (isText(c)) {
        const raw = String(c.text ?? '');
        text += raw.replace(/[​-‍⁠﻿‪-‮⁦-⁩­]|[\u{E0000}-\u{E007F}]/gu, '')
          .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '').replace(/\r\n?/g, '\n').replace(/ /g, ' ');
        return;
      }
      const tag = tagOf(c);
      if (tag === 'br') { text += '\n'; return; }
      if (isButton(c) || SKIP_TAGS.has(tag)) return;
      if (classTokens(c).some((t) => /line-?numbers?|lineno|gutter/i.test(t))) return;
      const block = isBlockBox(c);
      if (block && text && !text.endsWith('\n')) text += '\n';
      const start = text.length;
      for (const k of kidsOf(c)) visit(k);
      if (block && (text.length === start || !text.endsWith('\n'))) text += '\n';
    };
    for (const k of kidsOf(n)) visit(k);
    text = text.replace(/^\n/, '').replace(/\n+$/, '');
    if (!text.trim()) return [];
    return [{ k: 'code', lang, text }];
  }

  /** @param {PageNode} n @returns {Block[]} */
  figureBlocks(n) {
    const cap = kidsOf(n).find((k) => tagOf(k) === 'figcaption');
    /** @type {PageNode[]} */
    const imgs = [];
    walk(n, (c) => { if (isText(c)) return false; if (tagOf(c) === 'img' && this.image(c)) imgs.push(c); return true; });
    const capText = cap ? this.idx.text(cap) : '';
    const otherText = squash(this.idx.text(n).replace(capText, ''));
    if (imgs.length === 1 && !otherText) {
      const info = /** @type {{ alt: string, src: string }} */ (this.image(imgs[0]));
      /** @type {Block} */
      const b = { k: 'image', alt: info.alt, src: info.src };
      if (capText) b.caption = capText;
      return [b];
    }
    const blocks = this.flow(kidsOf(n).filter((k) => k !== cap));
    if (capText) blocks.push({ k: 'para', inl: [{ t: 'em', s: capText }] });
    return blocks;
  }

  /** @param {PageNode} n @returns {Block[]} */
  mediaBlocks(n) {
    const kind = tagOf(n) === 'audio' ? 'audio' : 'video';
    let src = attr(n, 'src') ?? '';
    if (!src) {
      const source = kidsOf(n).find((k) => tagOf(k) === 'source');
      src = source ? attr(source, 'src') ?? '' : '';
    }
    if (/^\s*(blob|data|javascript):/i.test(src)) src = '';
    const file = src ? decodeSafe(src.split(/[?#]/)[0].split('/').pop() ?? '') : '';
    const title = nameOf(n) || squash(attr(n, 'title') ?? '') || file || (kind === 'audio' ? 'audio' : 'video');
    return [{ k: 'media', kind, title, src }];
  }

  /** @param {PageNode} n @returns {Block[]} */
  frameBlocks(n) {
    if (n.frame === '') {
      const src = attr(n, 'src') ?? '';
      const title = nameOf(n) || squash(attr(n, 'title') ?? '');
      // No note for a frame nobody reads: a tracking pixel or a hidden frame (under 48 px), or an
      // ad slot (named "Sponsored ad", "Advertisement", or served by an ad network).
      const box = n.box;
      if (isBox(box) && (box[2] < 48 || box[3] < 48)) return [];
      if (AD_FRAME_NAME.test(title) || AD_FRAME_NAME.test(attr(n, 'id') ?? '') || AD_HOST.test(hostOf(src))) return [];
      return [{ k: 'frame', src, title }];
    }
    return this.flow(kidsOf(n));
  }

  /** @param {PageNode} n @returns {Block[]} */
  canvasBlocks(n) {
    if (this.idx.text(n)) return this.flow(kidsOf(n));
    const box = n.box;
    if (!isBox(box)) return [];
    const vw = Number(this.env.viewport?.width) || 1280;
    const vh = Number(this.env.viewport?.height) || 800;
    if (box[2] * box[3] < 0.1 * vw * vh) return [];
    // Wider than the page on either side: a backdrop effect (a blurred copy of a video), not a picture.
    if (box[0] < -1 || box[0] + box[2] > vw + 1) return [];
    return [{ k: 'canvas', width: Math.round(box[2]), height: Math.round(box[3]) }];
  }

  /** @param {PageNode} n @returns {Block[]} */
  svgBlocks(n) {
    if (isBox(n.box) && (n.box[2] < 48 || n.box[3] < 48)) return [];
    let name = nameOf(n);
    if (!name) {
      const t = kidsOf(n).find((k) => tagOf(k) === 'title' || tagOf(k) === 'desc');
      name = t ? this.idx.text(t) : '';
    }
    return name ? [{ k: 'para', inl: [{ t: 'text', s: name }] }] : [];
  }

  /** @param {PageNode} n @returns {Block[]} */
  detailsBlocks(n) {
    const summary = kidsOf(n).find((k) => tagOf(k) === 'summary');
    /** @type {Block[]} */
    const out = [];
    const s = summary ? this.idx.text(summary) : '';
    if (s) out.push({ k: 'para', inl: [{ t: 'strong', s }] });
    out.push(...this.flow(kidsOf(n).filter((k) => k !== summary)));
    return out;
  }

  /**
   * Fields outside a form: a title-less form block per run (empty ones left out).
   * @param {PageNode} n
   * @returns {Block[]}
   */
  loneFields(n) {
    if ((attr(n, 'type') ?? '').toLowerCase() === 'hidden') return [];
    const fields = isField(n) && roleOf(n) !== 'radiogroup' ? [this.fieldOf(n)] : this.collectFields(n);
    const shown = fields.filter((f) => f.value !== '' || f.kind === 'checkbox' || f.kind === 'radio');
    return shown.length ? [{ k: 'form', title: '', fields: shown }] : [];
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers

/**
 * Emphasis inside a heading is dropped (the heading is already emphasis).
 * @param {Inline[]} inl
 * @returns {Inline[]}
 */
function unemph(inl) {
  return inl.map((i) => (i.t === 'strong' || i.t === 'em' ? /** @type {Inline} */ ({ t: 'text', s: i.s }) : i));
}

/**
 * @param {PageNode} f
 * @param {RegExp} re
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
function hasButton(f, re, idx) {
  return find(f, (c) => !isText(c) && isButton(c) && (re.test(idx.text(c)) || re.test(nameOf(c))
    || re.test(attr(c, 'value') ?? ''))) !== null;
}

/** @param {PageNode} n @returns {PageNode[]} radio inputs or role=radio elements inside */
function radiosIn(n) {
  /** @type {PageNode[]} */
  const out = [];
  walk(n, (c) => {
    if (isText(c)) return false;
    if (c.form?.kind === 'radio' || roleOf(c) === 'radio' || roleOf(c) === 'option') { out.push(c); return false; }
    return true;
  });
  return out;
}

/** @param {PageNode} n @returns {boolean} */
function hasNestedGroup(n) {
  return find(n, (c) => c !== n && !isText(c) && (roleOf(c) === 'radiogroup'
    || ((tagOf(c) === 'fieldset' || roleOf(c) === 'group') && radiosIn(c).length >= 2))) !== null;
}

/** @param {PageNode} n @returns {boolean} */
function isDisabled(n) {
  return n.form?.disabled === true || attr(n, 'disabled') !== undefined || attr(n, 'aria-disabled') === 'true';
}

/** @param {PageNode} n @returns {boolean} a field below n */
function containsField(n) {
  return find(n, (c) => c !== n && !isText(c) && isField(c)) !== null;
}

/** @param {PageNode} n @returns {boolean} */
function containsMedia(n) {
  return find(n, (c) => c !== n && !isText(c) && MEDIA_TAGS.has(tagOf(c))) !== null;
}

/** @param {PageNode[]} run @returns {PageNode|null} */
function findText(run) {
  for (const n of run) {
    const t = find(n, (c) => isText(c) && String(c.text ?? '').trim() !== '');
    if (t) return t;
  }
  return null;
}

/**
 * @param {PageNode} li
 * @param {PageNode} box
 * @param {TreeIndex} idx
 * @returns {boolean} the checkbox comes before any text in the item
 */
function isFirstContent(li, box, idx) {
  let before = '';
  let done = false;
  walk(li, (c) => {
    if (done) return false;
    if (c === box) { done = true; return false; }
    if (isText(c)) { before += String(c.text ?? ''); return false; }
    return true;
  });
  void idx;
  return done && !before.trim();
}

/**
 * @param {PageNode} pre
 * @param {TreeIndex} idx
 * @returns {string} the code language from class names or data-lang
 */
function codeLanguage(pre, idx) {
  const code = kidsOf(pre).find((k) => tagOf(k) === 'code');
  const parent = idx.parentOf(pre);
  for (const n of [pre, code, parent]) {
    if (!n) continue;
    const data = attr(n, 'data-lang') ?? attr(n, 'data-language');
    if (data && /^[\w+#.-]{1,30}$/.test(data)) return data.toLowerCase();
    const tokens = classTokens(n);
    for (const [i, t] of tokens.entries()) {
      const m = /^(?:language|lang|highlight(?:-source)?)-([\w+#.-]{1,30})$/i.exec(t);
      if (m) return m[1].toLowerCase();
      // SyntaxHighlighter: class="brush: js" or "brush:js".
      const b = /^brush:([\w+#.-]{0,30})$/i.exec(t);
      if (b) {
        const lang = b[1] || tokens[i + 1] || '';
        if (/^[\w+#.-]{1,30}$/.test(lang)) return lang.toLowerCase();
      }
    }
  }
  return '';
}

/** A short line wrapped in the same decoration on both sides: "- LIMITED RELEASE -", "~ New ~". */
const DECORATED = /^([-–—*~•=_])\s+(\S.{0,60}?)\s+\1$/;

/**
 * Drops the decoration around a short line, so "- LIMITED RELEASE -" does not read as a list
 * item (and need an escape).
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
function undecorate(blocks) {
  return blocks.flatMap((b) => {
    // A key/value item with nothing on one side ("- **MDN:**", "- **:** ^a") is not a fact: an
    // empty value goes, an empty key leaves its value as a line.
    if (b.k === 'kv') {
      /** @type {Block[]} */
      const loose = [];
      const pairs = b.pairs.filter((p) => {
        const v = squash(plainText(p.value));
        if (!v) return false;
        if (!squash(p.key).replace(/[:\s]/g, '')) {
          if (/[\p{L}\p{N}]{2}/u.test(v)) loose.push({ k: 'para', inl: p.value });
          return false;
        }
        return true;
      });
      return [...(pairs.length ? [{ ...b, pairs }] : []), ...loose];
    }
    if (b.k !== 'para' || b.inl.length !== 1 || b.inl[0].t !== 'text') return [b];
    const m = DECORATED.exec(b.inl[0].s.trim());
    return [m ? { k: 'para', inl: [{ t: 'text', s: m[2] }] } : b];
  });
}

/** Names a code block's header may show for its language. */
const CODE_LANG_LABEL = /^(js|javascript|ts|typescript|jsx|tsx|html|css|scss|json|jsonc|bash|sh|shell|zsh|console|terminal|powershell|ps1|cmd|bat|python|py|ruby|rb|go|golang|rust|rs|java|kotlin|kt|swift|c|cpp|c\+\+|cs|c#|csharp|php|sql|yaml|yml|toml|ini|xml|svg|diff|text|plaintext|plain text|markdown|md|graphql|http|dockerfile|makefile|r|scala|dart|lua|perl|elixir|haskell|vue|svelte)$/i;

/**
 * A short line that only names the language of the code block right after it (the header of a
 * code sample: "js", "Shell") is dropped; the name becomes the fence language when the
 * block has none.
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
function codeLabels(blocks) {
  /** @type {Block[]} */
  const out = [];
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    const next = blocks[i + 1];
    if (b.k === 'para' && next && next.k === 'code') {
      const label = squash(plainText(b.inl));
      if (CODE_LANG_LABEL.test(label)) {
        if (!next.lang && /^[\w+#.-]{1,30}$/.test(label)) next.lang = label.toLowerCase();
        continue;
      }
    }
    out.push(b);
  }
  return out;
}

/**
 * Adjacent title-less form blocks (fields outside forms) merge into one.
 * @param {Block[]} blocks
 * @returns {Block[]}
 */
function mergeForms(blocks) {
  /** @type {Block[]} */
  const out = [];
  for (const b of blocks) {
    const last = out[out.length - 1];
    if (b.k === 'form' && !b.title && last && last.k === 'form' && !last.title) {
      out[out.length - 1] = { k: 'form', title: '', fields: [...last.fields, ...b.fields] };
    } else out.push(b);
  }
  return out;
}

/**
 * @param {string[]} head
 * @param {PageNode} header
 * @param {TreeIndex} idx
 * @returns {boolean}
 */
function headerMatches(head, header, idx) {
  const t = idx.text(header);
  return head.every((h) => t.includes(h));
}

/** @param {string} s @returns {string} */
function decodeSafe(s) {
  try { return decodeURIComponent(s); } catch { return s; }
}
