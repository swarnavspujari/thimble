// @ts-check
// A second e-commerce layout (not Shopify): Tailwind-style utility classes, an AggregateOffer
// with no variant list, colour swatches as role=radio with names, a size picker as a listbox, a
// "Save 15%" badge, a spec table, tabs, and an upsell carousel.
import { h, page, sr } from '../dsl.js';

const BASE = 'https://shop.northpeak.eu';

const swatch = (/** @type {string} */ name, /** @type {boolean} */ on, /** @type {boolean} */ out) =>
  h('div', { role: 'radio', name: out ? `${name} (out of stock)` : name, 'aria-checked': on ? 'true' : 'false', 'aria-disabled': out ? 'true' : undefined, cls: 'h-8 w-8 rounded-full ring-2', box: [0, 0, 32, 32] });

const upsell = (/** @type {string} */ name, /** @type {string} */ price, /** @type {number} */ x) =>
  h('div', { cls: 'w-56 shrink-0' },
    h('img', { src: `${BASE}/img/${name.toLowerCase().replace(/ /g, '-')}.webp`, alt: name, box: [x, 1500, 220, 220] }),
    h('p', { cls: 'mt-2 text-sm font-medium' }, name),
    h('p', { cls: 'text-sm text-gray-600' }, price));

export default page({
  url: `${BASE}/en/p/ridge-insulated-jacket?colour=moss`,
  title: 'Ridge Insulated Jacket | Northpeak',
  lang: 'en',
  meta: { 'og:site_name': 'Northpeak', 'og:type': 'product' },
  jsonLd: [{
    '@context': 'https://schema.org/',
    '@type': 'Product',
    name: 'Ridge Insulated Jacket',
    brand: 'Northpeak',
    sku: 'NP-RIJ-24',
    image: { '@type': 'ImageObject', url: `${BASE}/img/ridge-moss-1.webp` },
    offers: { '@type': 'AggregateOffer', lowPrice: 159, highPrice: 179, priceCurrency: 'EUR', offerCount: 12, availability: 'https://schema.org/InStock' },
  }],
  body: h('body', { cls: 'antialiased' },
    h('div', { cls: 'bg-black text-white text-xs', role: 'banner' }, h('p', 'Free returns within 60 days')),
    h('main', { role: 'main', cls: 'mx-auto max-w-7xl' },
      h('div', { cls: 'grid grid-cols-2 gap-8', display: 'grid' },
        h('div', { cls: 'col-span-1' },
          h('img', { src: `${BASE}/img/ridge-moss-1.webp?w=800`, 'srcset-best': `${BASE}/img/ridge-moss-1.webp?w=1600`, alt: 'Ridge Insulated Jacket in moss, front', box: [40, 120, 600, 720] })),
        h('div', { cls: 'col-span-1 flex flex-col gap-4', display: 'flex' },
          h('p', { cls: 'text-sm uppercase tracking-wider text-gray-500' }, 'Northpeak'),
          h('h1', { cls: 'text-3xl font-bold' }, 'Ridge Insulated Jacket'),
          h('div', { cls: 'flex items-baseline gap-3', display: 'flex' },
            h('span', { cls: 'text-2xl font-semibold text-red-700' }, '€152.15'),
            h('span', { cls: 'text-gray-500 line-through', struck: true }, '€179.00'),
            h('span', { cls: 'rounded bg-red-100 px-2 text-xs text-red-800' }, 'Save 15%')),
          h('p', { cls: 'text-sm text-gray-500' }, 'Incl. VAT, free shipping over €100'),
          h('form', { cls: 'space-y-6', name: 'Add to bag' },
            h('div',
              h('p', { cls: 'text-sm font-medium' }, 'Colour'),
              h('div', { role: 'radiogroup', name: 'Colour', cls: 'flex gap-2', display: 'flex' },
                swatch('Moss', true, false), swatch('Midnight', false, false), swatch('Sand', false, true))),
            h('div',
              h('p', { cls: 'text-sm font-medium', id: 'size-label' }, 'Size'),
              h('div', { role: 'listbox', name: 'Size', cls: 'grid grid-cols-5 gap-2', display: 'grid' },
                h('div', { role: 'option', 'aria-selected': 'false' }, 'S'),
                h('div', { role: 'option', 'aria-selected': 'true' }, 'M'),
                h('div', { role: 'option', 'aria-selected': 'false' }, 'L'),
                h('div', { role: 'option', 'aria-selected': 'false', 'aria-disabled': 'true' }, 'XL'))),
            h('button', { type: 'submit', cls: 'w-full rounded-md bg-gray-900 py-3 text-white' }, 'Add to bag')),
          h('div', { cls: 'border-t pt-4' },
            h('div', { role: 'tablist', display: 'flex' },
              h('button', { role: 'tab', 'aria-selected': 'true' }, 'Details'),
              h('button', { role: 'tab', 'aria-selected': 'false' }, 'Care')),
            h('div', { role: 'tabpanel', name: 'Details', disclosure: 'Details' },
              h('p', 'A warm, packable jacket for cold, dry days. Recycled synthetic fill keeps you warm when damp.'),
              h('table', { cls: 'mt-4 w-full text-sm' },
                h('tbody',
                  h('tr', h('th', { cls: 'text-left' }, 'Fill'), h('td', '100 g recycled polyester')),
                  h('tr', h('th', { cls: 'text-left' }, 'Shell'), h('td', 'Ripstop nylon, PFC-free DWR')),
                  h('tr', h('th', { cls: 'text-left' }, 'Weight'), h('td', '540 g (size M)'))))))))),
    h('section', { cls: 'mt-16 upsell-carousel' },
      h('h2', 'Complete the look'),
      h('div', { cls: 'flex gap-4 overflow-x-auto', display: 'flex' },
        upsell('Summit Beanie', '€29.00', 40), upsell('Trail Gloves', '€45.00', 300), upsell('Base Layer Crew', '€69.00', 560))),
    h('footer', { role: 'contentinfo' }, h('p', '© Northpeak AB'), sr('Footer'))),
});
