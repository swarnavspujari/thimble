// @ts-check
/**
 * A very large page tree, built in code (a JSON file of 200,000 nodes would be ~20 MB). It mirrors
 * `test/fixtures/pages/huge.html`, whose script builds the same structure in the browser:
 * sections with a heading, paragraphs with links and emphasis, a list, a table and repeated cards.
 */
import { finish, h, frame } from './dsl.js';

/**
 * @param {number} [target] approximate node count
 * @returns {import('../../../src/shared/types.js').FrameSnapshot[]}
 */
export function hugeFrames(target = 200_000) {
  /** @type {import('../../../src/shared/types.js').PageNode[]} */
  const sections = [];
  let nodes = 0;
  for (let s = 0; nodes < target; s++) {
    const kids = [
      h('h2', `Section ${s + 1}`),
      h('p', `Paragraph ${s + 1} talks about `, h('a', { href: `https://huge.example.com/topic/${s}` }, `topic ${s}`), ' and ', h('em', 'why it matters'), '. It is long enough to read like real text in an article body.'),
      h('ul', [0, 1, 2, 3, 4].map((i) => h('li', `Point ${i + 1} of section ${s + 1}`))),
      h('table', h('thead', h('tr', h('th', 'Item'), h('th', 'Count'), h('th', 'Price'))),
        h('tbody', [0, 1, 2, 3].map((i) => h('tr', h('td', `Item ${s}-${i}`), h('td', String(i * 3)), h('td', `$${i + 1}.00`))))),
      h('div', { cls: 'cards' }, [0, 1, 2].map((i) => h('div', { cls: 'card' }, h('h3', `Card ${s}-${i}`), h('span', { cls: 'card__price' }, `$${i + 10}.00`), ' ', h('span', { cls: 'card__note' }, 'In stock')))),
    ];
    sections.push(h('section', { cls: 'block' }, ...kids));
    nodes += 75;
  }
  const body = finish(h('body', h('main', { role: 'main' }, h('h1', 'A very large page'), ...sections)));
  return [frame({
    key: '0', top: true, url: 'https://huge.example.com/', title: 'A very large page', lang: 'en',
    body, stats: { truncated: true },
  })];
}
