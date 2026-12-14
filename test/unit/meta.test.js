// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  availabilityWords, availableCell, buildFrontMatter, jsonLdItems, mainEntity, offerPrice, productInfo,
} from '../../src/lib/meta.js';

/**
 * @param {Record<string, any>} [meta]  PageMeta fields
 * @param {Record<string, any>} [input]  other buildFrontMatter inputs
 */
function fm(meta = {}, input = {}) {
  return buildFrontMatter({
    meta: { title: '', url: 'https://www.shop.test/p/1', meta: {}, jsonLd: [], microdata: [], ...meta },
    clippedAt: '2026-12-13T21:58:04Z', h1: '', navBreadcrumb: '', headingTime: '', ...input,
  });
}

const PRODUCT = {
  '@type': 'Product',
  name: 'Beans',
  sku: 'S-1',
  brand: { '@type': 'Brand', name: 'Fernway' },
  image: ['https://shop.test/a.jpg', 'https://shop.test/b.jpg'],
  aggregateRating: { ratingValue: '4.8', bestRating: '5', reviewCount: '126' },
  offers: [
    { '@type': 'Offer', name: 'Beans - 250 g', sku: 'A', price: '22.00', priceCurrency: 'USD', availability: 'http://schema.org/InStock' },
    { '@type': 'Offer', name: 'Beans - 1 kg', sku: 'B', price: '72.00', priceCurrency: 'USD', availability: 'https://schema.org/OutOfStock' },
  ],
};

test('§2 fields appear in the specified order, only when they have a value', () => {
  const { fm: out } = fm({
    title: 'Page – Shop',
    lang: 'en',
    meta: { 'og:title': 'Beans', description: 'Tasty', author: 'Ada', 'article:published_time': '2026-11-02', 'article:modified_time': '2026-11-03' },
    jsonLd: [{ '@type': 'Article', name: 'Beans' }],
  }, { part: 'Table · 12 rows', warning: 'careful' });
  assert.deepEqual(Object.keys(out), [
    'title', 'url', 'clipped', 'site', 'description', 'author', 'published', 'updated', 'language', 'type', 'part', 'warning',
  ]);
});

test('§2 an empty page gives only url, clipped and site', () => {
  assert.deepEqual(Object.keys(fm().fm), ['url', 'clipped', 'site']);
});

test('§2 title: og:title first', () => {
  const r = fm({ title: 'Doc title', meta: { 'og:title': 'OG' }, jsonLd: [{ '@type': 'Product', name: 'LD' }] });
  assert.equal(r.fm.title, 'OG');
});

test('§2 title: JSON-LD name of the main entity when no og:title', () => {
  const r = fm({ title: 'Doc title', jsonLd: [{ '@type': 'Product', name: 'LD name' }] });
  assert.equal(r.fm.title, 'LD name');
});

test('§2 title: <title> with a trailing " – Site", " | Site", " - Site" removed when Site equals site', () => {
  for (const sep of [' – ', ' | ', ' - ']) {
    const r = fm({ title: `Beans${sep}Fernway`, meta: { 'og:site_name': 'Fernway' } });
    assert.equal(r.fm.title, 'Beans', sep);
  }
});

test('§2 title: the suffix stays when it is not the site name', () => {
  const r = fm({ title: 'Beans | Something Else', meta: { 'og:site_name': 'Fernway' } });
  assert.equal(r.fm.title, 'Beans | Something Else');
});

test('§2 title: the first h1 is the last resort', () => {
  assert.equal(fm({ title: '' }, { h1: 'Heading' }).fm.title, 'Heading');
});

test('§2 url: the canonical URL when it has the same host', () => {
  const r = fm({ url: 'https://shop.test/p/1?variant=2', canonical: 'https://shop.test/products/beans' });
  assert.equal(r.fm.url, 'https://shop.test/products/beans');
});

test('§2 url: location.href when the canonical host differs', () => {
  const r = fm({ url: 'https://shop.test/p/1?variant=2', canonical: 'https://other.test/products/beans' });
  assert.equal(r.fm.url, 'https://shop.test/p/1?variant=2');
});

test('§2 url: tracking parameters are removed', () => {
  const r = fm({ url: 'https://shop.test/p/1?utm_source=n&gclid=1&variant=2' });
  assert.equal(r.fm.url, 'https://shop.test/p/1?variant=2');
});

test('§2 clipped: ISO 8601 UTC with seconds precision', () => {
  assert.equal(fm({}, { clippedAt: '2026-12-13T21:58:04.123Z' }).fm.clipped, '2026-12-13T21:58:04Z');
  assert.equal(fm({}, { clippedAt: '2026-12-13T23:58:04+02:00' }).fm.clipped, '2026-12-13T21:58:04Z');
});

test('§2 clipped: an unparseable time is kept as text, an empty one is left out', () => {
  assert.equal(fm({}, { clippedAt: 'yesterday' }).fm.clipped, 'yesterday');
  assert.equal('clipped' in fm({}, { clippedAt: '' }).fm, false);
});

test('§2 site: og:site_name, then JSON-LD publisher.name, then the host without www.', () => {
  assert.equal(fm({ meta: { 'og:site_name': 'Fernway Coffee' } }).fm.site, 'Fernway Coffee');
  assert.equal(fm({ jsonLd: [{ '@type': 'Article', publisher: { name: 'Pub Inc' } }] }).fm.site, 'Pub Inc');
  assert.equal(fm().fm.site, 'shop.test');
});

test('§2 description: og:description, then <meta name=description>', () => {
  assert.equal(fm({ meta: { 'og:description': 'OG d', description: 'plain d' } }).fm.description, 'OG d');
  assert.equal(fm({ meta: { description: 'plain d' } }).fm.description, 'plain d');
});

test('§2 description: at most 300 characters, cut at a word', () => {
  const long = 'alpha '.repeat(80).trim();
  const d = String(fm({ meta: { description: long } }).fm.description);
  assert.ok(d.length <= 300);
  assert.ok(d.endsWith('alpha'));
  assert.ok(long.startsWith(d));
});

test('§2 author: JSON-LD author names joined with ", ", then meta author, then article:author', () => {
  const ld = [{ '@type': 'Article', name: 'T', author: [{ name: 'Ada' }, { name: 'Bo' }, 'Cy'] }];
  assert.equal(fm({ jsonLd: ld, meta: { author: 'X' } }).fm.author, 'Ada, Bo, Cy');
  assert.equal(fm({ meta: { author: 'Meta Author', 'article:author': 'Z' } }).fm.author, 'Meta Author');
  assert.equal(fm({ meta: { 'article:author': 'Z' } }).fm.author, 'Z');
});

test('§2 published: JSON-LD datePublished, then article:published_time, then the first time in the heading section', () => {
  const ld = [{ '@type': 'Article', name: 'T', datePublished: '2026-11-02' }];
  assert.equal(fm({ jsonLd: ld, meta: { 'article:published_time': '2020-01-01' } }, { headingTime: '2019-01-01' }).fm.published, '2026-11-02');
  assert.equal(fm({ meta: { 'article:published_time': '2020-01-01' } }, { headingTime: '2019-01-01' }).fm.published, '2020-01-01');
  assert.equal(fm({}, { headingTime: '2019-01-01' }).fm.published, '2019-01-01');
});

test('§2 updated: JSON-LD dateModified, then article:modified_time', () => {
  const ld = [{ '@type': 'Article', name: 'T', dateModified: '2026-11-03' }];
  assert.equal(fm({ jsonLd: ld, meta: { 'article:modified_time': '2020' } }).fm.updated, '2026-11-03');
  assert.equal(fm({ meta: { 'article:modified_time': '2020' } }).fm.updated, '2020');
});

test('§2 language: <html lang>', () => {
  assert.equal(fm({ lang: 'en-GB' }).fm.language, 'en-GB');
});

test('§2 breadcrumb: BreadcrumbList JSON-LD, current page excluded', () => {
  const ld = [{
    '@type': 'BreadcrumbList',
    itemListElement: [
      { position: 2, name: 'Coffee', item: 'https://shop.test/c' },
      { position: 1, name: 'Home', item: 'https://shop.test/' },
      { position: 3, name: 'Beans', item: 'https://www.shop.test/p/1' },
    ],
  }];
  assert.equal(fm({ jsonLd: ld }).fm.breadcrumb, 'Home / Coffee');
});

test('§2 breadcrumb: else a nav named "breadcrumb"', () => {
  assert.equal(fm({}, { navBreadcrumb: 'Home / Docs' }).fm.breadcrumb, 'Home / Docs');
});

test('§2 type: JSON-LD @type lower case, with product, article, job and event names', () => {
  assert.equal(fm({ jsonLd: [{ '@type': 'Product', name: 'x' }] }).fm.type, 'product');
  assert.equal(fm({ jsonLd: [{ '@type': 'NewsArticle', name: 'x' }] }).fm.type, 'article');
  assert.equal(fm({ jsonLd: [{ '@type': 'Recipe', name: 'x' }] }).fm.type, 'recipe');
  assert.equal(fm({ jsonLd: [{ '@type': 'JobPosting', title: 'x' }] }).fm.type, 'job');
  assert.equal(fm({ jsonLd: [{ '@type': 'MusicEvent', name: 'x' }] }).fm.type, 'event');
});

test('§2 type: else og:type', () => {
  assert.equal(fm({ meta: { 'og:type': 'Website' } }).fm.type, 'website');
});

test('§2 part: only for part copies', () => {
  assert.equal(fm({}, { part: '3 parts' }).fm.part, '3 parts');
  assert.equal('part' in fm().fm, false);
});

test('§2 warning: only when given', () => {
  assert.equal(fm({}, { warning: 'W' }).fm.warning, 'W');
  assert.equal('warning' in fm().fm, false);
});

test('§2 product mapping: name, brand, sku, price range, availability, rating, image in that order', () => {
  const { fm: out } = fm({ jsonLd: [PRODUCT] });
  assert.equal(out.type, 'product');
  assert.deepEqual(out.product, {
    name: 'Beans', brand: 'Fernway', sku: 'S-1', price: '22.00–72.00 USD', availability: 'In stock',
    rating: '4.8 of 5 (126 reviews)', image: 'https://shop.test/a.jpg',
  });
  assert.deepEqual(Object.keys(/** @type {object} */ (out.product)),
    ['name', 'brand', 'sku', 'price', 'availability', 'rating', 'image']);
});

test('§2 product mapping: a single price has no range', () => {
  const p = productInfo({ title: '', url: '', meta: {}, jsonLd: [{ '@type': 'Product', name: 'x', offers: { price: '9.50', priceCurrency: 'EUR' } }], microdata: [] });
  assert.equal(p?.price, '9.50 EUR');
});

test('§2 product mapping: AggregateOffer low and high prices make the range', () => {
  const p = productInfo({
    title: '', url: '', meta: {}, microdata: [],
    jsonLd: [{ '@type': 'Product', name: 'x', offers: { '@type': 'AggregateOffer', lowPrice: '5', highPrice: '9', priceCurrency: 'GBP' } }],
  });
  assert.equal(p?.price, '5–9 GBP');
});

test('§2 availability in words: InStock, OutOfStock, PreOrder', () => {
  assert.equal(availabilityWords('InStock'), 'In stock');
  assert.equal(availabilityWords('OutOfStock'), 'Out of stock');
  assert.equal(availabilityWords('PreOrder'), 'Pre-order');
  assert.equal(availabilityWords('Whatever'), 'Whatever');
});

test('§4.6 availableCell for the Variants table: Yes, No, Pre-order', () => {
  assert.equal(availableCell('InStock'), 'Yes');
  assert.equal(availableCell('OutOfStock'), 'No');
  assert.equal(availableCell('PreOrder'), 'Pre-order');
  assert.equal(availableCell('Mystery'), '');
});

test('§4.6 productInfo lists named offers as variants, with the product name prefix removed', () => {
  const p = productInfo({ title: '', url: '', meta: {}, jsonLd: [PRODUCT], microdata: [] });
  assert.deepEqual(p?.offers.map((o) => [o.name, o.sku, o.price, o.availability]), [
    ['250 g', 'A', '22.00', 'InStock'], ['1 kg', 'B', '72.00', 'OutOfStock'],
  ].map((r) => r));
});

test('§4.6 variants also come from hasVariant', () => {
  const p = productInfo({
    title: '', url: '', meta: {}, microdata: [],
    jsonLd: [{ '@type': 'ProductGroup', name: 'Tee', hasVariant: [
      { name: 'Tee - Red', sku: 'R', offers: { price: '10', priceCurrency: 'USD', availability: 'InStock' } },
      { name: 'Tee - Blue', sku: 'U', offers: { price: '12', priceCurrency: 'USD', availability: 'OutOfStock' } },
    ] }],
  });
  assert.deepEqual(p?.offers.map((o) => [o.name, o.sku]), [['Red', 'R'], ['Blue', 'U']]);
});

test('§4.6 one offer is not a variants table', () => {
  const p = productInfo({ title: '', url: '', meta: {}, jsonLd: [{ '@type': 'Product', name: 'x', offers: { name: 'only', price: '1', priceCurrency: 'USD' } }], microdata: [] });
  assert.deepEqual(p?.offers, []);
});

test('§2 product facts fall back to microdata when there is no JSON-LD product', () => {
  const p = productInfo({
    title: '', url: '', meta: {}, jsonLd: [],
    microdata: [{ type: 'https://schema.org/Product', props: {
      name: ['Mug'], sku: ['M-1'],
      offers: [{ type: 'Offer', props: { price: ['12.00'], priceCurrency: ['USD'], availability: ['https://schema.org/InStock'] } }],
    } }],
  });
  assert.equal(p?.name, 'Mug');
  assert.equal(p?.sku, 'M-1');
  assert.equal(p?.price, '12.00 USD');
  assert.equal(p?.availability, 'In stock');
});

test('§2 productInfo is null when the page has no product data', () => {
  assert.equal(productInfo({ title: '', url: '', meta: {}, jsonLd: [{ '@type': 'Article', name: 'x' }], microdata: [] }), null);
  assert.equal(productInfo(undefined), null);
});

test('§4.5 offerPrice shows a price as the page would', () => {
  assert.equal(offerPrice({ name: '', price: '22.00', value: 22, currency: 'USD', availability: '', sku: '' }), '$22.00');
  assert.equal(offerPrice({ name: '', price: '', value: NaN, currency: 'USD', availability: '', sku: '' }), '');
});

test('§2 jsonLdItems reads @graph members and nested arrays', () => {
  const items = jsonLdItems([{ '@context': 'x', '@graph': [{ '@type': 'WebSite' }, { '@type': 'Product', name: 'P' }] }, [{ '@type': 'Article' }]]);
  assert.deepEqual(items.map((i) => /** @type {any} */ (i)['@type']), ['WebSite', 'Product', 'Article']);
});

test('§2 mainEntity prefers a product over an article over generic types', () => {
  const m = mainEntity([{ '@type': 'WebSite', name: 'W' }, { '@type': 'Article', name: 'A' }, { '@type': 'Product', name: 'P' }]);
  assert.equal(/** @type {any} */ (m).name, 'P');
  assert.equal(mainEntity([{ '@type': 'WebSite' }]), null);
});

test('§2 mainEntity follows WebPage.mainEntity', () => {
  const m = mainEntity([{ '@type': 'WebPage', mainEntity: { '@type': 'Recipe', name: 'R' } }]);
  assert.equal(/** @type {any} */ (m).name, 'R');
});

test('§2 invisible characters and line breaks never survive in meta values', () => {
  const r = fm({ meta: { 'og:title': 'Be\u200Bans\n\u202Efoo' } });
  assert.equal(r.fm.title, 'Beans foo');
});

test('§2 buildFrontMatter reads odd input field by field and never throws', () => {
  const odd = [
    undefined, null, {}, { jsonLd: 'x', meta: 5, microdata: null },
    { title: 42, url: {}, canonical: [], lang: false, meta: { 'og:title': { a: 1 } }, jsonLd: [null, 1, 'x', [[]], { '@type': 5 }, { '@graph': 7 }] },
  ];
  for (const meta of odd) {
    const r = buildFrontMatter({ meta: /** @type {any} */ (meta), clippedAt: '', h1: '', navBreadcrumb: '', headingTime: '' });
    assert.equal(typeof r.fm, 'object');
  }
});

test('§2 JSON-LD prototype-pollution style keys are ignored', () => {
  const evil = JSON.parse('{"@type":"Product","__proto__":{"name":"pwn"},"constructor":{"name":"x"}}');
  const r = fm({ jsonLd: [evil] });
  assert.equal(r.fm.title, undefined);
  assert.equal(({}).constructor === Object, true);
});
