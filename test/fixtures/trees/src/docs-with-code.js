// @ts-check
// A documentation page: sidebar, breadcrumb, inline code, a highlighted code block with a line
// number gutter and a copy button, an options table, a note, an open details block, and a pager.
import { h, page } from '../dsl.js';

const BASE = 'https://docs.tidewire.dev';

const line = (/** @type {number} */ n, /** @type {(string|ReturnType<typeof h>)[]} */ ...parts) =>
  h('span', { cls: 'line', display: 'block' }, h('span', { cls: 'line-number', attrs: {} }, String(n)), ...parts);

const tok = (/** @type {string} */ cls, /** @type {string} */ text) => h('span', { cls: `token ${cls}` }, text);

export default page({
  url: `${BASE}/guides/retries#configure`,
  title: 'Retries and backoff – Tidewire Docs',
  lang: 'en',
  meta: { description: 'Configure automatic retries with exponential backoff in the Tidewire client.', 'og:site_name': 'Tidewire Docs' },
  body: h('body',
    h('header', { role: 'banner', cls: 'navbar', fixed: true, box: [0, 0, 1280, 60] },
      h('a', { href: `${BASE}/`, cls: 'navbar__brand' }, 'Tidewire'),
      h('div', { cls: 'navbar__search', role: 'search' }, h('input', { type: 'search', name: 'Search docs', form: { kind: 'text', value: '' } }))),
    h('div', { cls: 'docs-layout', display: 'flex' },
      h('aside', { cls: 'sidebar', role: 'complementary' },
        h('nav', { role: 'navigation', name: 'Docs' },
          h('ul', { cls: 'menu' },
            h('li', h('a', { href: `${BASE}/start` }, 'Getting started')),
            h('li', h('a', { href: `${BASE}/guides/auth` }, 'Authentication')),
            h('li', h('a', { href: `${BASE}/guides/retries`, 'aria-current': 'page' }, 'Retries and backoff')),
            h('li', h('a', { href: `${BASE}/guides/webhooks` }, 'Webhooks'))))),
      h('main', { role: 'main', cls: 'docs-main' },
        h('nav', { cls: 'breadcrumbs', role: 'navigation', name: 'Breadcrumbs' },
          h('ul', h('li', h('a', { href: `${BASE}/` }, 'Docs')), h('li', h('a', { href: `${BASE}/guides` }, 'Guides')), h('li', h('span', 'Retries and backoff')))),
        h('article', { cls: 'markdown' },
          h('h1', 'Retries and backoff'),
          h('p', 'The client retries failed requests for you. Pass ', h('code', 'retries'), ' to ', h('code', 'createClient()'), ' to change how often, and set ', h('code', 'backoff'), ' to ', h('code', "'exponential'"), ' for busy APIs.'),
          h('h2', { id: 'configure' }, 'Configure retries'),
          h('div', { cls: 'code-block language-js' },
            h('div', { cls: 'code-block__toolbar', display: 'flex' },
              h('span', { cls: 'code-block__title' }, 'client.js'),
              h('button', { type: 'button', cls: 'copy-button', name: 'Copy code' }, 'Copy')),
            h('pre', { cls: 'prism-code language-js', pre: true },
              h('code', { pre: true },
                line(1, tok('keyword', 'import'), ' { createClient } ', tok('keyword', 'from'), ' ', tok('string', "'tidewire'"), ';'),
                line(2, ''),
                line(3, tok('keyword', 'const'), ' client = createClient({'),
                line(4, '\tretries: ', tok('number', '5'), ','),
                line(5, '\tbackoff: ', tok('string', "'exponential'"), ', ', tok('comment', '// 200 ms, 400 ms, 800 ms …')),
                line(6, '\tretryOn: [', tok('number', '429'), ', ', tok('number', '503'), '],'),
                line(7, '});')))),
          h('h2', 'Options'),
          h('table', { cls: 'options-table' },
            h('thead', h('tr', h('th', 'Option'), h('th', 'Type'), h('th', 'Default'), h('th', 'Description'))),
            h('tbody',
              h('tr', h('td', h('code', 'retries')), h('td', 'number'), h('td', h('code', '3')), h('td', 'How many times to retry. ', h('code', '0'), ' turns retries off.')),
              h('tr', h('td', h('code', 'backoff')), h('td', 'string'), h('td', h('code', "'linear'")), h('td', h('code', "'linear'"), ' or ', h('code', "'exponential'"), '.')),
              h('tr', h('td', h('code', 'retryOn')), h('td', 'number[]'), h('td', h('code', '[503]')), h('td', 'Status codes that trigger a retry. Use ', h('code', '|'), ' never.')))),
          h('div', { cls: 'admonition admonition-note', role: 'note' },
            h('p', { cls: 'admonition__title', font: { size: 16, weight: 700 } }, 'Note'),
            h('p', 'Requests with a body are retried only when you set ', h('code', 'idempotencyKey'), '.')),
          h('details', { open: true },
            h('summary', 'Retry a single request'),
            h('pre', { pre: true, cls: 'language-bash' }, h('code', { pre: true }, 'curl -X POST "https://api.tidewire.dev/v2/messages" \\\n  -H "Idempotency-Key: 7d1c" \\\n  --retry 3'))),
          h('p', 'Press ', h('kbd', 'Ctrl'), ' + ', h('kbd', 'C'), ' to stop a long retry loop in the CLI.')),
        h('nav', { cls: 'pagination-nav', name: 'Docs pages', role: 'navigation' },
          h('a', { href: `${BASE}/guides/auth`, cls: 'pagination-nav__link' }, 'Previous: Authentication'),
          h('a', { href: `${BASE}/guides/webhooks`, cls: 'pagination-nav__link' }, 'Next: Webhooks'))),
      h('aside', { cls: 'toc', role: 'complementary', name: 'On this page' },
        h('ul', h('li', h('a', { href: `${BASE}/guides/retries#configure` }, 'Configure retries')), h('li', h('a', { href: `${BASE}/guides/retries#options` }, 'Options')))))),
});
