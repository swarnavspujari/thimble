// @ts-check
// A recipe page behind a full-screen consent dialog with obfuscated class names, a sticky
// newsletter bar, and an ad slot.
import { h, page } from '../dsl.js';

const BASE = 'https://www.example-kitchen.com';

export default page({
  url: `${BASE}/recipes/lemon-orzo`,
  title: 'One-pot lemon orzo | Example Kitchen',
  lang: 'en',
  meta: { 'og:site_name': 'Example Kitchen' },
  jsonLd: [{ '@context': 'https://schema.org', '@type': 'Recipe', name: 'One-pot lemon orzo', author: { '@type': 'Person', name: 'Mira Chen' }, datePublished: '2026-05-14' }],
  body: h('body',
    h('div', { cls: 'qc-cmp2-container', fixed: true, box: [0, 0, 1280, 800], role: 'dialog', name: 'We value your privacy' },
      h('div', { cls: 'qc-cmp2-summary-section' },
        h('h2', 'We value your privacy'),
        h('p', 'We and our 812 partners store and access information on your device, such as cookies, to show you personalised ads and content.'),
        h('div', { display: 'flex' }, h('button', { type: 'button' }, 'Accept all'), h('button', { type: 'button' }, 'More options')))),
    h('div', { cls: 'sticky-bar xY7kq', fixed: true, box: [0, 720, 1280, 80] },
      h('p', 'Get a new recipe every week. Sign up for free.'), h('a', { href: `${BASE}/join` }, 'Join')),
    h('main', { role: 'main' },
      h('h1', 'One-pot lemon orzo'),
      h('p', 'Ready in 25 minutes. Serves 4.'),
      h('div', { cls: 'ad-slot advert-leaderboard', box: [140, 300, 1000, 120] }, h('p', 'Advertisement')),
      h('h2', 'Ingredients'),
      h('ul', h('li', '300 g orzo'), h('li', '1 litre vegetable stock'), h('li', '2 lemons, zest and juice'), h('li', '60 g parmesan, grated')),
      h('h2', 'Method'),
      h('ol',
        h('li', 'Toast the orzo in a little oil for 2 minutes.'),
        h('li', 'Add the stock and simmer for 12 minutes, stirring often.'),
        h('li', 'Stir in the lemon and parmesan and serve at once.')))),
});
