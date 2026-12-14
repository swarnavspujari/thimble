// @ts-check
// A page that draws everything on a canvas (a whiteboard app): no text to copy.
import { h, page } from '../dsl.js';

export default page({
  url: 'https://board.example.app/b/9f3k2',
  title: 'Sprint planning – Example Board',
  lang: 'en',
  meta: {},
  viewport: { width: 1280, height: 800 },
  stats: { canvasArea: 1280 * 760 },
  body: h('body', { cls: 'app' },
    h('div', { cls: 'toolbar', display: 'flex', box: [0, 0, 1280, 40] },
      h('button', { type: 'button', name: 'Pen' }), h('button', { type: 'button', name: 'Sticky note' })),
    h('canvas', { width: '2560', height: '1520', box: [0, 40, 1280, 760] })),
});
