// @ts-check
// A virtualised list: only the rows near the scroll position exist. The snapshot reports a gather
// hint, and the list items carry aria-setsize.
import { h, page } from '../dsl.js';

const BASE = 'https://jobs.example.io';

const job = (/** @type {number} */ i, /** @type {string} */ title, /** @type {string} */ company, /** @type {string} */ place, /** @type {string} */ salary, /** @type {string} */ posted) =>
  h('li', { cls: 'job-row', 'aria-setsize': '480', 'aria-posinset': String(i), box: [200, 200 + i * 80, 880, 72] },
    h('a', { cls: 'job-row__title', href: `${BASE}/jobs/${i}` }, title),
    h('div', { cls: 'job-row__meta', display: 'flex' },
      h('span', { cls: 'job-row__company' }, company),
      h('span', { cls: 'job-row__place' }, place),
      h('span', { cls: 'job-row__salary' }, salary)),
    h('time', { cls: 'job-row__posted', datetime: '2026-12-10' }, posted));

const ROWS = [
  [1, 'Senior Backend Engineer', 'Kelp Labs', 'Remote (EU)', '€85,000–€100,000', '2 days ago'],
  [2, 'Product Designer', 'Atlas Freight', 'Berlin', '€65,000–€78,000', '3 days ago'],
  [3, 'Data Analyst', 'Orchard Health', 'Lisbon', '€42,000–€50,000', '3 days ago'],
  [4, 'Site Reliability Engineer', 'Kelp Labs', 'Remote (EU)', '€90,000–€110,000', '4 days ago'],
  [5, 'Technical Writer', 'Ferrous', 'Amsterdam', '€55,000–€62,000', '5 days ago'],
  [6, 'iOS Engineer', 'Atlas Freight', 'Berlin', '€70,000–€84,000', '6 days ago'],
];

export default page({
  url: `${BASE}/search?q=engineer&loc=europe`,
  title: 'Jobs in Europe | Example Jobs',
  lang: 'en',
  meta: { 'og:site_name': 'Example Jobs' },
  gather: { ref: 3, rows: 6, expected: 480, reason: 'aria-count' },
  body: h('body',
    h('main', { role: 'main' },
      h('h1', '480 jobs in Europe'),
      h('ul', { cls: 'job-list', role: 'list' },
        ROWS.map((r) => job(/** @type {number} */ (r[0]), .../** @type {[string, string, string, string, string]} */ (r.slice(1))))))),
});
