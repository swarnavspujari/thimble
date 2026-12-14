// @ts-check
// Front matter from PageMeta: OpenGraph, JSON-LD, microdata (output-format.md §2), and the product
// data behind the Variants table (§4.6). Page data is read field by field (threat model TH7).

import { stripTracking } from './inline.js';
import { cutAtWord, squash, stripInvisible } from './text.js';
import { formatPrice } from './classify.js';

/** @typedef {import('../shared/types.js').PageMeta} PageMeta */
/** @typedef {import('../shared/types.js').FrontMatter} FrontMatter */

/**
 * @typedef {Object} Offer
 * @property {string} name
 * @property {string} price      as written in the data ("22.00")
 * @property {number} value      numeric price, NaN when unknown
 * @property {string} currency
 * @property {string} availability  schema.org short name ("InStock"), '' when unknown
 * @property {string} sku
 */

/**
 * @typedef {Object} ProductInfo
 * @property {string} name
 * @property {string} brand
 * @property {string} sku
 * @property {string} price      "22.00–72.00 USD"
 * @property {string} availability  in words
 * @property {string} rating     "4.8 of 5 (126 reviews)"
 * @property {string} image
 * @property {Offer[]} offers    named offers (variants)
 */

const MAX_ITEMS = 300;
const MAX_DEPTH = 6;

/**
 * Own property of a parsed object, or undefined.
 * @param {unknown} o
 * @param {string} k
 * @returns {unknown}
 */
function get(o, k) {
  if (o === null || typeof o !== 'object' || Array.isArray(o)) return undefined;
  return Object.prototype.hasOwnProperty.call(o, k) ? /** @type {Record<string, unknown>} */ (o)[k] : undefined;
}

/** @param {unknown} v @returns {string} */
function str(v) {
  if (typeof v === 'string') return squash(stripInvisible(v));
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
}

/** @param {unknown} v @returns {unknown[]} */
function arr(v) {
  if (Array.isArray(v)) return v.slice(0, MAX_ITEMS);
  return v === undefined || v === null ? [] : [v];
}

/** @param {unknown} v @returns {string} a name from a string or an object with `name` */
function nameish(v) {
  if (typeof v === 'string') return str(v);
  return str(get(v, 'name'));
}

/** @param {unknown} o @returns {string[]} the @type values, without the schema.org prefix */
function typesOf(o) {
  return arr(get(o, '@type')).map((t) => str(t).replace(/^.*[/#]/, '')).filter(Boolean);
}

/**
 * Every JSON-LD object, @graph members included, in source order.
 * @param {unknown[]} jsonLd
 * @returns {unknown[]}
 */
export function jsonLdItems(jsonLd) {
  /** @type {unknown[]} */
  const out = [];
  /** @param {unknown} v @param {number} depth */
  const visit = (v, depth) => {
    if (out.length >= MAX_ITEMS || depth > MAX_DEPTH) return;
    if (Array.isArray(v)) { for (const x of v.slice(0, MAX_ITEMS)) visit(x, depth + 1); return; }
    if (v === null || typeof v !== 'object') return;
    const graph = get(v, '@graph');
    if (Array.isArray(graph)) { for (const x of graph.slice(0, MAX_ITEMS)) visit(x, depth + 1); }
    if (get(v, '@type') !== undefined) out.push(v);
  };
  visit(Array.isArray(jsonLd) ? jsonLd : [], 0);
  return out;
}

const GENERIC = new Set([
  'WebSite', 'WebPage', 'Organization', 'BreadcrumbList', 'SearchAction', 'ImageObject', 'Person',
  'ListItem', 'ItemList', 'SiteNavigationElement', 'Brand', 'Offer', 'AggregateOffer',
  'AggregateRating', 'Rating', 'Review', 'LocalBusiness', 'CollectionPage', 'SearchResultsPage',
  'FAQPage', 'Question', 'Answer', 'VideoObject', 'WPHeader', 'WPFooter', 'WPSideBar', 'Thing',
]);

/** @param {string[]} types @returns {number} lower is a better main entity */
function entityRank(types) {
  if (types.some((t) => t === 'Product' || t === 'ProductGroup')) return 0;
  if (types.some((t) => /Article$|^BlogPosting$|^Report$/.test(t))) return 1;
  if (types.some((t) => t === 'Recipe' || t === 'Event' || t === 'JobPosting' || /Event$/.test(t))) return 2;
  if (types.some((t) => !GENERIC.has(t))) return 3;
  return 9;
}

/**
 * The page's main JSON-LD entity, or null.
 * @param {unknown[]} jsonLd
 * @returns {unknown}
 */
export function mainEntity(jsonLd) {
  const items = jsonLdItems(jsonLd);
  /** @type {unknown} */
  let best = null;
  let bestRank = 9;
  for (const it of items) {
    let cand = it;
    if (typesOf(it).includes('WebPage') || typesOf(it).includes('ItemPage')) {
      const me = get(it, 'mainEntity');
      if (me && typeof me === 'object' && !Array.isArray(me)) cand = me;
    }
    const r = entityRank(typesOf(cand));
    if (r < bestRank) { best = cand; bestRank = r; }
  }
  return best;
}

/** @param {unknown} entity @returns {string} front matter `type` */
function typeName(entity) {
  const types = typesOf(entity);
  const t = types.find((x) => !GENERIC.has(x)) ?? types[0] ?? '';
  if (t === 'Product' || t === 'ProductGroup') return 'product';
  if (/Article$|^BlogPosting$|^Report$/.test(t)) return 'article';
  if (t === 'JobPosting') return 'job';
  if (/Event$/.test(t)) return 'event';
  return t.toLowerCase();
}

const AVAIL_WORDS = /** @type {Record<string, string>} */ ({
  InStock: 'In stock', OutOfStock: 'Out of stock', PreOrder: 'Pre-order', PreSale: 'Pre-sale',
  BackOrder: 'Backorder', SoldOut: 'Sold out', Discontinued: 'Discontinued',
  LimitedAvailability: 'Limited availability', OnlineOnly: 'Online only',
  InStoreOnly: 'In store only', Reserved: 'Reserved', MadeToOrder: 'Made to order',
});

/** @param {string} a schema.org availability short name @returns {string} */
export function availabilityWords(a) {
  return AVAIL_WORDS[a] ?? a;
}

/** @param {string} a @returns {string} the Variants table "Available" cell */
export function availableCell(a) {
  if (['InStock', 'LimitedAvailability', 'OnlineOnly', 'InStoreOnly', 'MadeToOrder'].includes(a)) return 'Yes';
  if (['OutOfStock', 'SoldOut', 'Discontinued'].includes(a)) return 'No';
  if (a === 'PreOrder' || a === 'PreSale') return 'Pre-order';
  if (a === 'BackOrder') return 'Backorder';
  return '';
}

/**
 * @param {unknown} o an Offer
 * @param {string} productName
 * @returns {Offer}
 */
function readOffer(o, productName) {
  const price = str(get(o, 'price')) || str(get(get(o, 'priceSpecification'), 'price'));
  const currency = str(get(o, 'priceCurrency')) || str(get(get(o, 'priceSpecification'), 'priceCurrency'));
  let name = str(get(o, 'name'));
  if (productName && name.startsWith(productName + ' - ')) name = name.slice(productName.length + 3);
  return {
    name,
    price,
    value: Number(price.replace(/,/g, '')),
    currency,
    availability: str(get(o, 'availability')).replace(/^.*[/#]/, ''),
    sku: str(get(o, 'sku')),
  };
}

/** @param {unknown} v @returns {string} */
function firstImage(v) {
  for (const it of arr(v)) {
    if (typeof it === 'string') { const s = str(it); if (s) return s; }
    const u = str(get(it, 'url')) || str(get(it, 'contentUrl'));
    if (u) return u;
  }
  return '';
}

/**
 * Product facts from JSON-LD, or from microdata when there is no JSON-LD product.
 * @param {PageMeta|undefined} meta
 * @returns {ProductInfo|null}
 */
export function productInfo(meta) {
  const entity = mainEntity(arr(get(meta, 'jsonLd')));
  if (entity && typeName(entity) === 'product') return productFromEntity(entity);
  return productFromMicrodata(arr(get(meta, 'microdata')));
}

/**
 * @param {unknown} e
 * @returns {ProductInfo}
 */
function productFromEntity(e) {
  const name = str(get(e, 'name'));
  /** @type {Offer[]} */
  const all = [];
  /** @type {string[]} */
  const lows = [];
  /** @type {string[]} */
  const highs = [];
  let aggCurrency = '';
  for (const o of arr(get(e, 'offers'))) {
    if (typesOf(o).includes('AggregateOffer')) {
      const lo = str(get(o, 'lowPrice'));
      const hi = str(get(o, 'highPrice'));
      if (lo) lows.push(lo);
      if (hi) highs.push(hi);
      aggCurrency = str(get(o, 'priceCurrency'));
      for (const inner of arr(get(o, 'offers'))) all.push(readOffer(inner, name));
    } else {
      all.push(readOffer(o, name));
    }
  }
  for (const v of arr(get(e, 'hasVariant'))) {
    const vname = str(get(v, 'name'));
    for (const o of arr(get(v, 'offers'))) {
      const off = readOffer(o, name);
      if (!off.name) off.name = vname.startsWith(name + ' - ') ? vname.slice(name.length + 3) : vname;
      if (!off.sku) off.sku = str(get(v, 'sku'));
      all.push(off);
    }
  }
  const brand = nameish(get(e, 'brand')) || nameish(get(e, 'manufacturer'));
  const sku = str(get(e, 'sku')) || all.find((o) => o.sku)?.sku || '';
  return {
    name,
    brand,
    sku,
    price: priceRange(all, lows, highs, aggCurrency),
    availability: overallAvailability(all),
    rating: ratingText(get(e, 'aggregateRating')),
    image: firstImage(get(e, 'image')),
    offers: all.length >= 2 ? all.filter((o) => o.name || o.sku) : [],
  };
}

/**
 * @param {Offer[]} offers
 * @param {string[]} lows
 * @param {string[]} highs
 * @param {string} aggCurrency
 * @returns {string}
 */
function priceRange(offers, lows, highs, aggCurrency) {
  /** @type {{ s: string, v: number }[]} */
  const prices = [];
  for (const o of offers) if (o.price && Number.isFinite(o.value)) prices.push({ s: o.price, v: o.value });
  for (const s of lows.concat(highs)) {
    const v = Number(s.replace(/,/g, ''));
    if (Number.isFinite(v)) prices.push({ s, v });
  }
  if (!prices.length) return '';
  prices.sort((a, b) => a.v - b.v);
  const lo = prices[0];
  const hi = prices[prices.length - 1];
  const currency = offers.find((o) => o.currency)?.currency || aggCurrency;
  const amount = lo.v === hi.v ? lo.s : `${lo.s}–${hi.s}`;
  return currency ? `${amount} ${currency}` : amount;
}

/** @param {Offer[]} offers @returns {string} */
function overallAvailability(offers) {
  if (!offers.length) return '';
  if (offers.some((o) => o.availability === 'InStock')) return 'In stock';
  const first = offers.find((o) => o.availability);
  return first ? availabilityWords(first.availability) : '';
}

/** @param {unknown} r an AggregateRating @returns {string} */
function ratingText(r) {
  const value = str(get(r, 'ratingValue'));
  if (!value) return '';
  const best = str(get(r, 'bestRating')) || '5';
  const reviews = str(get(r, 'reviewCount'));
  const ratings = str(get(r, 'ratingCount'));
  const count = reviews ? ` (${reviews} reviews)` : ratings ? ` (${ratings} ratings)` : '';
  return `${value} of ${best}${count}`;
}

/**
 * @param {unknown[]} items MicroItem[]
 * @returns {ProductInfo|null}
 */
function productFromMicrodata(items) {
  const item = items.find((it) => /Product$/.test(str(get(it, 'type'))));
  if (!item) return null;
  const props = get(item, 'props');
  /** @param {unknown} p @param {string} k @returns {unknown[]} */
  const vals = (p, k) => arr(get(p, k));
  /** @param {unknown} p @param {string} k @returns {string} */
  const one = (p, k) => {
    for (const v of vals(p, k)) {
      if (typeof v === 'string') return str(v);
      const inner = get(get(v, 'props'), 'name');
      if (inner) return str(arr(inner)[0]);
    }
    return '';
  };
  const name = one(props, 'name');
  /** @type {Offer[]} */
  const offers = [];
  for (const o of vals(props, 'offers')) {
    const op = get(o, 'props');
    const price = one(op, 'price');
    offers.push({
      name: one(op, 'name'), price, value: Number(price.replace(/,/g, '')),
      currency: one(op, 'priceCurrency'), availability: one(op, 'availability').replace(/^.*[/#]/, ''),
      sku: one(op, 'sku'),
    });
  }
  const rp = get(arr(get(props, 'aggregateRating'))[0], 'props');
  const rv = one(rp, 'ratingValue');
  const rc = one(rp, 'reviewCount') || one(rp, 'ratingCount');
  return {
    name,
    brand: one(props, 'brand'),
    sku: one(props, 'sku') || offers.find((o) => o.sku)?.sku || '',
    price: priceRange(offers, [], [], ''),
    availability: overallAvailability(offers),
    rating: rv ? `${rv} of ${one(rp, 'bestRating') || '5'}${rc ? ` (${rc} reviews)` : ''}` : '',
    image: one(props, 'image'),
    offers: offers.length >= 2 ? offers.filter((o) => o.name || o.sku) : [],
  };
}

/**
 * @param {Offer} o
 * @returns {string} the price as the page would show it
 */
export function offerPrice(o) {
  return o.price ? formatPrice(o.price, o.currency) : '';
}

/** @param {string} url @returns {string} host without www. */
function hostOf(url) {
  try { return new URL(url).host.replace(/^www\./, ''); } catch { return ''; }
}

/**
 * The site name a title ends with: "List of tallest buildings - Wikipedia" → "Wikipedia".
 * @param {string} title
 * @returns {string} '' when the last part is not a short name
 */
function titleSuffix(title) {
  const parts = title.split(/\s+[-–—|·•]\s+/);
  if (parts.length < 2) return '';
  const last = parts[parts.length - 1].trim();
  return last.length >= 2 && last.length <= 30 && last.split(/\s+/).length <= 4 ? last : '';
}

/**
 * @param {string} title
 * @param {string} site
 * @returns {string} the title without a trailing " | Site"
 */
function stripSiteSuffix(title, site) {
  if (!site) return title;
  for (const sep of [' – ', ' | ', ' - ', ' — ', ' · ']) {
    const suffix = sep + site;
    if (title.length > suffix.length && title.toLowerCase().endsWith(suffix.toLowerCase())) {
      return title.slice(0, title.length - suffix.length).trim();
    }
  }
  return title;
}

/**
 * @param {unknown} entity
 * @param {string} pageUrl
 * @param {string} title
 * @param {unknown[]} jsonLd
 * @returns {string}
 */
function breadcrumbFromJsonLd(entity, pageUrl, title, jsonLd) {
  void entity;
  const list = jsonLdItems(jsonLd).find((it) => typesOf(it).includes('BreadcrumbList'));
  if (!list) return '';
  /** @type {{ pos: number, name: string, url: string }[]} */
  const items = [];
  arr(get(list, 'itemListElement')).forEach((el, i) => {
    const item = get(el, 'item');
    const name = str(get(el, 'name')) || nameish(item);
    const url = typeof item === 'string' ? str(item) : str(get(item, '@id')) || str(get(item, 'url'));
    const pos = Number(str(get(el, 'position')));
    if (name) items.push({ pos: Number.isFinite(pos) ? pos : i + 1, name, url });
  });
  items.sort((a, b) => a.pos - b.pos);
  const last = items[items.length - 1];
  const norm = (/** @type {string} */ u) => u.split('#')[0].split('?')[0].replace(/\/$/, '');
  if (last && (!last.url || norm(last.url) === norm(pageUrl) || last.name === title)) items.pop();
  return items.map((i) => i.name).join(' / ');
}

/**
 * @typedef {Object} FrontMatterInput
 * @property {PageMeta|undefined} meta
 * @property {string} clippedAt
 * @property {string} h1          text of the page's first h1 ('' when none)
 * @property {string} navBreadcrumb   breadcrumb from a nav named "breadcrumb" ('' when none)
 * @property {string} headingTime  first <time datetime> in the main heading's section
 * @property {string} [part]
 * @property {string} [warning]
 */

/**
 * Builds the front matter, keys in §2 order, only those with a value.
 * @param {FrontMatterInput} input
 * @returns {{ fm: FrontMatter, title: string, product: ProductInfo|null, pageUrl: string }}
 */
export function buildFrontMatter(input) {
  const meta = input.meta;
  const og = get(meta, 'meta');
  /** @param {string} k @returns {string} */
  const m = (k) => str(get(og, k));
  const jsonLd = arr(get(meta, 'jsonLd'));
  const entity = mainEntity(jsonLd);
  const href = str(get(meta, 'url'));
  const canonical = str(get(meta, 'canonical'));
  const hrefHost = hostOf(href);
  const pageUrl = stripTracking(canonical && hostOf(canonical) === hrefHost ? canonical : href);
  const rawTitle = str(get(meta, 'title'));
  // The site's name before its owner's legal name: og:site_name, application-name, the title's
  // " - Site" suffix, then the publisher ("Wikipedia", not "Wikimedia Foundation, Inc.").
  const site = m('og:site_name') || m('application-name') || titleSuffix(rawTitle)
    || nameish(get(entity, 'publisher')) || hrefHost;
  const title = m('og:title') || str(get(entity, 'name')) || stripSiteSuffix(rawTitle, site) || input.h1;
  const description = cutAtWord(m('og:description') || m('description'), 300);
  const authors = arr(get(entity, 'author')).map(nameish).filter(Boolean);
  const author = authors.join(', ') || m('author') || m('article:author');
  const published = str(get(entity, 'datePublished')) || m('article:published_time') || input.headingTime;
  const updated = str(get(entity, 'dateModified')) || m('article:modified_time');
  const language = str(get(meta, 'lang'));
  const breadcrumb = breadcrumbFromJsonLd(entity, pageUrl, title, jsonLd) || input.navBreadcrumb;
  const type = entity ? typeName(entity) : m('og:type').toLowerCase();
  const product = productInfo(meta);

  /** @type {FrontMatter} */
  const fm = {};
  /** @param {string} k @param {string} v */
  const put = (k, v) => { if (v) fm[k] = v; };
  put('title', title);
  put('url', pageUrl);
  put('clipped', clippedText(input.clippedAt));
  put('site', site);
  put('description', description);
  put('author', author);
  put('published', published);
  put('updated', updated);
  put('language', language);
  put('breadcrumb', breadcrumb);
  put('type', type);
  put('part', input.part ?? '');
  if (type === 'product' && product) {
    /** @type {Record<string, string>} */
    const p = {};
    /** @param {string} k @param {string} v */
    const pp = (k, v) => { if (v) p[k] = v; };
    pp('name', product.name);
    pp('brand', product.brand);
    pp('sku', product.sku);
    pp('price', product.price);
    pp('availability', product.availability);
    pp('rating', product.rating);
    pp('image', product.image);
    if (Object.keys(p).length) fm.product = p;
  }
  put('warning', input.warning ?? '');
  return { fm, title, product: type === 'product' || !entity ? product : null, pageUrl };
}

/** @param {string} iso @returns {string} ISO 8601 UTC with seconds precision */
function clippedText(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return str(iso);
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}
