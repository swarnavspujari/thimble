// @ts-check
// A camera spec sheet: definition lists (one with div wrappers and several dd), "Key: value"
// list items, and a bold-label paragraph block.
import { h, page } from '../dsl.js';

export default page({
  url: 'https://www.lumacam.com/cameras/x200/specs',
  title: 'Lumacam X200 specifications',
  lang: 'en-US',
  meta: { 'og:site_name': 'Lumacam' },
  body: h('body',
    h('main', { role: 'main', cls: 'spec-page' },
      h('h1', 'Lumacam X200 specifications'),
      h('section', { cls: 'spec-group' },
        h('h2', 'Sensor'),
        h('dl', { cls: 'spec-list' },
          h('div', { cls: 'spec-list__row' }, h('dt', 'Type'), h('dd', 'Full-frame BSI CMOS')),
          h('div', { cls: 'spec-list__row' }, h('dt', 'Resolution'), h('dd', '24.2 MP')),
          h('div', { cls: 'spec-list__row' }, h('dt', 'ISO range'), h('dd', '100–51,200'), h('dd', 'Expanded: 50–204,800')))),
      h('section', { cls: 'spec-group' },
        h('h2', 'Video'),
        h('dl',
          h('dt', 'Formats'), h('dd', '4K 60p (10-bit 4:2:2)'), h('dd', '1080p 240p'),
          h('dt', 'Codecs'), h('dd', 'H.265, ', h('abbr', { title: 'Apple ProRes' }, 'ProRes'), ' RAW'))),
      h('section', { cls: 'spec-group' },
        h('h2', 'Body'),
        h('ul', { cls: 'spec-bullets' },
          h('li', 'Weight: 658 g with battery'),
          h('li', 'Dimensions: 134 × 98 × 81 mm'),
          h('li', 'Weather sealing: Yes'))),
      h('section', { cls: 'spec-group' },
        h('h2', 'In the box'),
        h('p', h('b', 'Battery:'), ' LB-90 (2,280 mAh)', h('br'), h('b', 'Charger:'), ' USB-C, 30 W', h('br'), h('b', 'Strap:'), ' Leather neck strap')))),
});
