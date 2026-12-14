// @ts-check
// Web components: product tiles with open shadow roots, a closed-shadow notice, and tabs whose
// slotted light-DOM content is rendered through <slot>. The page tree holds the composed result.
import { h, page } from '../dsl.js';

const BASE = 'https://components.example.net';

const tile = (/** @type {string} */ name, /** @type {string} */ price, /** @type {string} */ rating, /** @type {number} */ x) =>
  h('product-tile', { shadow: true, display: 'block', box: [x, 300, 280, 360] },
    h('div', { cls: 'tile', part: 'tile' },
      h('img', { src: `${BASE}/img/${name.toLowerCase().replace(/ /g, '-')}.png`, alt: name, box: [x, 300, 280, 200] }),
      h('h3', { cls: 'tile__name' }, name),
      h('div', { cls: 'tile__rating', role: 'img', name: rating }),
      h('p', { cls: 'tile__price' }, price)));

export default page({
  url: `${BASE}/shop/lamps`,
  title: 'Desk lamps – Lumen Components demo',
  lang: 'en',
  meta: { 'og:site_name': 'Lumen Components' },
  stats: { shadowRoots: 5 },
  body: h('body',
    h('site-header', { shadow: true, role: 'banner', display: 'block' }, h('nav', { role: 'navigation' }, h('a', { href: `${BASE}/` }, 'Home'), ' ', h('a', { href: `${BASE}/shop` }, 'Shop'))),
    h('main', { role: 'main' },
      h('h1', 'Desk lamps'),
      h('notice-banner', { shadow: true, display: 'block' },
        h('div', { cls: 'notice', role: 'status' }, h('strong', 'Heads up:'), ' orders placed after 2 pm ship the next working day.')),
      h('div', { cls: 'tiles', display: 'grid' },
        tile('Arc Desk Lamp', '$89.00', '4.6 out of 5 stars', 40),
        tile('Pivot Task Light', '$129.00', '4.8 out of 5 stars', 340),
        tile('Halo Clip Lamp', '$39.00', '4.1 out of 5 stars', 640)),
      h('tab-set', { shadow: true, display: 'block' },
        h('div', { role: 'tablist', display: 'flex' },
          h('button', { role: 'tab', 'aria-selected': 'true' }, 'Care'),
          h('button', { role: 'tab', 'aria-selected': 'false' }, 'Warranty')),
        h('div', { role: 'tabpanel', name: 'Care' },
          h('p', 'Wipe with a dry cloth. Do not use sprays on the switch.'))))),
});
