// @ts-check
// An admin dashboard: KPI tiles, a virtualised data grid built from ARIA roles (no <table>),
// status badges, links in cells, and an app sidebar.
import { h, page } from '../dsl.js';

const BASE = 'https://app.ledgerline.io';

const kpi = (/** @type {string} */ label, /** @type {string} */ value, /** @type {string} */ delta) =>
  h('div', { cls: 'rounded-lg border bg-white p-4 shadow-sm' },
    h('p', { cls: 'text-xs font-medium uppercase tracking-wide text-gray-500', font: { size: 12, weight: 500 } }, label),
    h('p', { cls: 'mt-1 text-2xl font-semibold text-gray-900', font: { size: 24, weight: 600 } }, value),
    h('p', { cls: 'text-xs text-emerald-600', font: { size: 12, weight: 400 } }, delta));

const cell = (/** @type {number} */ col, /** @type {any[]} */ ...kids) =>
  h('div', { role: 'gridcell', 'aria-colindex': String(col), cls: 'cell' }, ...kids);

const row = (/** @type {number} */ i, /** @type {string} */ id, /** @type {string} */ customer, /** @type {string} */ status, /** @type {string} */ amount, /** @type {string} */ date) =>
  h('div', { role: 'row', 'aria-rowindex': String(i + 1), cls: 'grid-row', display: 'flex' },
    cell(1, h('a', { href: `${BASE}/invoices/${id}` }, id)),
    cell(2, customer),
    cell(3, h('span', { cls: `badge badge--${status.toLowerCase()}` }, status)),
    cell(5, amount),
    cell(4, h('time', { datetime: date }, date)));

export default page({
  url: `${BASE}/invoices?status=all&sort=-date`,
  title: 'Invoices · Ledgerline',
  lang: 'en',
  meta: {},
  body: h('body', { cls: 'h-full bg-gray-50' },
    h('div', { cls: 'flex h-full', display: 'flex' },
      h('nav', { cls: 'w-64 shrink-0 border-r bg-white', role: 'navigation', name: 'App' },
        h('ul', { role: 'list' },
          h('li', h('a', { href: `${BASE}/` }, 'Overview')),
          h('li', h('a', { href: `${BASE}/invoices`, 'aria-current': 'page' }, 'Invoices')),
          h('li', h('a', { href: `${BASE}/customers` }, 'Customers')),
          h('li', h('a', { href: `${BASE}/settings` }, 'Settings')))),
      h('main', { role: 'main', cls: 'flex-1 p-8' },
        h('h1', { cls: 'text-xl font-semibold' }, 'Invoices'),
        h('div', { cls: 'mt-6 grid grid-cols-3 gap-4', display: 'grid' },
          kpi('Outstanding', '$48,210.00', '+4.1% vs last month'),
          kpi('Overdue', '$6,940.50', '3 invoices'),
          kpi('Paid this month', '$112,300.00', '+12% vs last month')),
        h('div', { role: 'grid', name: 'Invoices', 'aria-rowcount': '1241', 'aria-colcount': '5', cls: 'mt-8 rounded-lg border bg-white' },
          h('div', { role: 'rowgroup', cls: 'sticky top-0' },
            h('div', { role: 'row', 'aria-rowindex': '1', display: 'flex' },
              h('div', { role: 'columnheader', 'aria-colindex': '1', 'aria-sort': 'none' }, 'Invoice'),
              h('div', { role: 'columnheader', 'aria-colindex': '2' }, 'Customer'),
              h('div', { role: 'columnheader', 'aria-colindex': '3' }, 'Status'),
              h('div', { role: 'columnheader', 'aria-colindex': '4', 'aria-sort': 'descending' }, 'Due'),
              h('div', { role: 'columnheader', 'aria-colindex': '5' }, 'Amount'))),
          h('div', { role: 'rowgroup' },
            row(1, 'INV-2041', 'Northwind Traders', 'Overdue', '$2,400.00', '2026-11-30'),
            row(2, 'INV-2040', 'Blue Heron Studio', 'Paid', '$860.00', '2026-12-01'),
            row(3, 'INV-2039', 'Acme | Partners', 'Draft', '$12,000.00', '2026-12-05'),
            row(4, 'INV-2038', 'Okafor & Sons', 'Sent', '$3,150.75', '2026-12-08'),
            row(5, 'INV-2037', 'Lumen Health', 'Paid', '$1,999.99', '2026-12-10'))),
        h('div', { cls: 'mt-4 flex items-center justify-between text-sm', display: 'flex', box: [300, 900, 900, 24] },
          h('p', { box: [300, 900, 300, 24] }, 'Showing 1–5 of 1,240'),
          h('div', { display: 'flex', box: [900, 900, 200, 24] },
            h('button', { type: 'button' }, 'Previous'),
            h('button', { type: 'button' }, 'Next')))))),
});
