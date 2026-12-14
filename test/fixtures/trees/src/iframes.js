// @ts-check
// Frames: a same-origin iframe (inlined by the snapshot), a cross-origin iframe Thimble could
// read (a child FrameSnapshot stitched in place), one it could not read, and a video player.
import { frame, h, page } from '../dsl.js';

const BASE = 'https://travel.example.com';
const OTHER = 'https://widgets.example.org';

const weather = frame({
  key: '7',
  top: false,
  url: `${OTHER}/weather?city=porto`,
  title: 'Porto weather',
  body: h('body',
    h('h2', 'Porto this week'),
    h('table',
      h('thead', h('tr', h('th', 'Day'), h('th', 'High'), h('th', 'Low'))),
      h('tbody',
        h('tr', h('td', 'Mon'), h('td', '17 °C'), h('td', '9 °C')),
        h('tr', h('td', 'Tue'), h('td', '15 °C'), h('td', '8 °C'))))),
});

export default page({
  url: `${BASE}/guides/porto`,
  title: 'A weekend in Porto',
  lang: 'en',
  meta: { 'og:site_name': 'Example Travel' },
  stats: { framesUnreadable: 1 },
  frames: [weather],
  body: h('body',
    h('main', { role: 'main' },
      h('h1', 'A weekend in Porto'),
      h('p', 'Start at the river and walk up through Ribeira.'),
      h('iframe', { src: `${BASE}/embed/map-notes`, name: 'Map notes', box: [40, 200, 800, 120] },
        h('body', h('p', 'Meet at the Luís I bridge, upper deck, at 10:00.'))),
      h('iframe', { src: `${OTHER}/weather?city=porto`, name: 'Weather', frame: '', box: [40, 340, 800, 200] }),
      h('iframe', { src: 'https://maps.example.net/embed?q=porto', name: 'Map', frame: '', box: [40, 560, 800, 400] }),
      h('iframe', { src: 'https://www.youtube.com/embed/abc123XYZ', name: 'Porto in 60 seconds', frame: '', box: [40, 980, 800, 450] }),
      h('p', 'Finish with dinner in Foz.'))),
});
