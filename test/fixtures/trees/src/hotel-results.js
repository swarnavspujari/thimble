// @ts-check
// A hotel search results page: whole cards are links, images, a review score with a word, an
// amenity list, a nightly price, a "Free cancellation" note on some cards, a "Sponsored" card,
// and a filter sidebar with ticked boxes.
import { h, page } from '../dsl.js';

const BASE = 'https://www.staybird.com';

/**
 * @param {{ name: string, area: string, score: string, word: string, reviews: string, amenities: string[], price: string, free?: boolean, slug: string }} o
 * @param {number} y
 */
const hotel = (o, y) => h('div', { cls: 'sr-card', 'data-testid': 'property-card', box: [300, y, 900, 200] },
  h('div', { cls: 'sr-card__media', box: [300, y, 240, 200] },
    h('img', { src: `${BASE}/images/${o.slug}.jpg?w=240`, 'srcset-best': `${BASE}/images/${o.slug}.jpg?w=480`, alt: o.name, box: [300, y, 240, 200] })),
  h('div', { cls: 'sr-card__body', box: [560, y, 440, 200] },
    h('h3', { cls: 'sr-card__title' }, h('a', { href: `${BASE}/hotel/${o.slug}` }, o.name)),
    h('span', { cls: 'sr-card__area' }, o.area),
    h('div', { cls: 'sr-card__score', display: 'flex' },
      h('div', { cls: 'score-badge', name: `Scored ${o.score}` }, `${o.score}/10`),
      h('div', { cls: 'score-word' }, o.word),
      h('div', { cls: 'score-count' }, o.reviews)),
    h('ul', { cls: 'sr-card__amenities' }, o.amenities.map((a) => h('li', a)))),
  h('div', { cls: 'sr-card__price', box: [1010, y, 190, 200] },
    h('span', { cls: 'price-display' }, o.price), ' ',
    h('span', { cls: 'price-unit' }, 'per night'),
    o.free ? h('p', { cls: 'sr-card__perk' }, 'Free cancellation') : null,
    h('a', { cls: 'btn btn-primary', href: `${BASE}/hotel/${o.slug}#availability` }, 'See availability')));

export default page({
  url: `${BASE}/search?city=lisbon&checkin=2027-03-12&checkout=2027-03-14&adults=2`,
  title: 'Lisbon hotels · 2 adults · 12–14 Mar | Staybird',
  lang: 'en',
  meta: { 'og:site_name': 'Staybird' },
  body: h('body',
    h('header', { role: 'banner' }, h('a', { href: `${BASE}/` }, 'Staybird'), h('a', { href: `${BASE}/signin` }, 'Sign in')),
    h('div', { cls: 'sr-layout', display: 'flex' },
      h('aside', { cls: 'filters', role: 'complementary', name: 'Filters' },
        h('form', { name: 'Filters' },
          h('h2', 'Filter by'),
          h('label', h('input', { type: 'checkbox', name: 'Free cancellation', form: { kind: 'checkbox', checked: true } }), ' Free cancellation'),
          h('label', h('input', { type: 'checkbox', name: 'Breakfast included', form: { kind: 'checkbox', checked: false } }), ' Breakfast included'),
          h('label', h('input', { type: 'checkbox', name: 'Score 8+', form: { kind: 'checkbox', checked: true } }), ' Score 8+'))),
      h('main', { role: 'main', cls: 'sr-main' },
        h('h1', 'Lisbon: 214 places found'),
        h('div', { cls: 'sr-list', role: 'list' },
          hotel({ name: 'Casa do Largo', area: 'Alfama, Lisbon', score: '9.1', word: 'Superb', reviews: '1,204 reviews', amenities: ['Free WiFi', 'Breakfast'], price: '€168', free: true, slug: 'casa-do-largo' }, 200),
          hotel({ name: 'Hotel Miradouro', area: 'Chiado, Lisbon', score: '8.6', word: 'Excellent', reviews: '3,977 reviews', amenities: ['Free WiFi', 'Bar', 'Lift'], price: '€214', slug: 'hotel-miradouro' }, 420),
          hotel({ name: 'Tejo Riverside Suites', area: 'Cais do Sodré, Lisbon', score: '8.9', word: 'Fabulous', reviews: '640 reviews', amenities: ['Kitchen', 'Free WiFi'], price: '€189', free: true, slug: 'tejo-riverside' }, 640),
          hotel({ name: 'Pátio 33', area: 'Graça, Lisbon', score: '9.4', word: 'Exceptional', reviews: '212 reviews', amenities: ['Garden', 'Breakfast'], price: '€152', free: true, slug: 'patio-33' }, 860)),
        h('nav', { cls: 'pagination', name: 'Pages', role: 'navigation' },
          h('a', { href: `${BASE}/search?city=lisbon&page=2` }, '2'), h('a', { href: `${BASE}/search?city=lisbon&page=3` }, '3'), h('a', { href: `${BASE}/search?city=lisbon&page=2` }, 'Next'))))),
});
