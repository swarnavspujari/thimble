// @ts-check
// Real tables: two header rows with colspan, rowspan in the body, a caption, a footer row, a
// two-column key/value table, and a layout table that must render as blocks.
import { h, page } from '../dsl.js';

const td = (/** @type {any[]} */ ...kids) => h("td", ...kids);

export default page({
  url: 'https://stats.example.org/reports/regional-sales-2026',
  title: 'Regional sales 2026',
  lang: 'en',
  meta: { 'og:site_name': 'Example Stats' },
  body: h('body',
    h('main', { role: 'main' },
      h('h1', 'Regional sales 2026'),
      h('p', 'Units sold per region, first half of 2026.'),
      h('table', { cls: 'report' },
        h('caption', 'Units sold, H1 2026'),
        h('thead',
          h('tr', h('th', { rowspan: '2' }, 'Region'), h('th', { rowspan: '2' }, 'Store'), h('th', { colspan: '3' }, 'Q1'), h('th', { colspan: '3' }, 'Q2')),
          h('tr', h('th', 'Jan'), h('th', 'Feb'), h('th', 'Mar'), h('th', 'Apr'), h('th', 'May'), h('th', 'Jun'))),
        h('tbody',
          h('tr', h('th', { rowspan: '2', scope: 'row' }, 'North'), td('Leeds'), td('120'), td('135'), td('150'), td('160'), td('171'), td('180')),
          h('tr', td('York'), td('80'), td('84'), td('90'), td('95'), td('101'), td('99')),
          h('tr', h('th', { scope: 'row' }, 'South'), td('Brighton'), td('210'), td('190'), td('230'), td('240'), td('255'), td('260')),
          h('tr', h('th', { scope: 'row' }, 'West'), td('Bristol', h('br'), 'Old Market'), td({ colspan: '3' }, 'Closed for refit'), td('70'), td('88'), td('93'))),
        h('tfoot', h('tr', h('th', { colspan: '2' }, 'Total'), td('410'), td('409'), td('470'), td('565'), td('615'), td('632')))),
      h('h2', 'Report details'),
      h('table', { cls: 'meta-table' },
        h('tbody',
          h('tr', h('th', 'Prepared by'), td('Regional analytics team')),
          h('tr', h('th', 'Source'), td(h('a', { href: 'https://stats.example.org/data/pos-feed' }, 'Point-of-sale feed'))),
          h('tr', h('th', 'Last updated'), td('7 July 2026')))),
      h('h2', 'Notes'),
      h('table', { role: 'presentation', cls: 'layout' },
        h('tr',
          h('td', h('p', 'Bristol reopened on 1 April after a refit.'), h('p', 'York numbers include the pop-up store.')),
          h('td', h('ul', h('li', 'All numbers are units, not revenue.'), h('li', 'Returns are not subtracted.'))))))),
});
