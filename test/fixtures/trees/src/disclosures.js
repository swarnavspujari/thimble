// @ts-check
// Content in collapsed disclosures (output-format.md §3.7): a closed details, an accordion whose
// buttons control hidden panels, tabs with an inactive panel, and a FAQ answer hidden under its
// heading. The header's mobile menu, a closed dialog and hidden text that is no disclosure stay out
// (the snapshot never puts them in the tree).
import { h, page } from '../dsl.js';

const BASE = 'https://fernway.coffee';

export default page({
  url: `${BASE}/journal/cold-brew-at-home`,
  title: 'Cold brew at home | Fernway Coffee',
  lang: 'en',
  meta: { 'og:site_name': 'Fernway Coffee' },
  body: h('body',
    h('header', { role: 'banner', display: 'flex' },
      h('a', { href: `${BASE}/` }, 'Fernway Coffee'),
      h('button', { type: 'button', attrs: { 'aria-expanded': 'false' } }, 'Menu')),
    h('main', { role: 'main' },
      h('h1', 'Cold brew at home'),
      h('p', 'Cold brew is coffee steeped in cold water for a long time. It is smooth, sweet and easy to make.'),
      h('details', { role: 'group' },
        h('summary', 'What you need'),
        h('ul', { collapsed: undefined },
          h('li', '100 g coarse ground coffee'), h('li', '1 litre cold water'), h('li', 'A large jar and a fine filter'))),
      h('div', { cls: 'accordion' },
        h('div', { cls: 'accordion__panel', id: 'panel-steps', role: 'region', hidden: '', disclosure: 'Steps', collapsed: true },
          h('ol', h('li', 'Stir the coffee into the water.'), h('li', 'Cover and leave it in the fridge for 16 hours.'), h('li', 'Strain it through the filter.'))),
        h('div', { cls: 'accordion__panel', id: 'panel-storage', role: 'region', hidden: '', disclosure: 'Storage', collapsed: true },
          h('p', 'Keep it in a closed bottle in the fridge for up to two weeks.'))),
      h('div', { role: 'tablist', name: 'Serving', display: 'flex' }),
      h('div', { role: 'tabpanel', id: 'tab-milk', disclosure: 'With milk' }, h('p', 'Mix one part cold brew with one part milk.')),
      h('div', { role: 'tabpanel', id: 'tab-ice', hidden: '', disclosure: 'Over ice', collapsed: true }, h('p', 'Pour it over ice and add a splash of water if it tastes strong.')),
      h('div', { cls: 'faq' },
        h('h3', 'Can I use espresso beans?'),
        h('div', { cls: 'faq-answer', disclosure: '', collapsed: true }, h('p', 'Yes. Grind them coarse, or the brew turns muddy.'))),
      h('p', 'Enjoy it within a few days for the best taste.'))),
});
