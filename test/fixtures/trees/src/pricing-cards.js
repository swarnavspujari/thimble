// @ts-check
// A SaaS pricing grid: three plan cards with a "Most popular" badge on one, price plus "/month",
// a short line, a feature list and a button; a monthly/yearly switch; an FAQ with details.
import { h, page } from '../dsl.js';

const plan = (/** @type {string} */ name, /** @type {string} */ price, /** @type {string} */ blurb, /** @type {string[]} */ features, /** @type {boolean} */ popular) =>
  h('div', { cls: `rounded-2xl p-8 ring-1 ${popular ? 'ring-2 ring-indigo-600' : 'ring-gray-200'}` },
    popular ? h('p', { cls: 'rounded-full bg-indigo-600/10 px-2.5 py-1 text-xs font-semibold text-indigo-600' }, 'Most popular') : null,
    h('h3', { cls: 'text-lg font-semibold leading-8' }, name),
    h('p', { cls: 'mt-4 text-sm leading-6 text-gray-600' }, blurb),
    h('p', { cls: 'mt-6 flex items-baseline gap-x-1' },
      h('span', { cls: 'text-4xl font-bold tracking-tight' }, price),
      h('span', { cls: 'text-sm font-semibold leading-6 text-gray-600' }, '/month')),
    h('a', { href: 'https://www.parcelbase.app/signup', cls: 'mt-6 block rounded-md px-3 py-2 text-center' }, 'Get started'),
    h('ul', { role: 'list', cls: 'mt-8 space-y-3 text-sm leading-6 text-gray-600' }, features.map((f) => h('li', { cls: 'flex gap-x-3' }, f))));

export default page({
  url: 'https://www.parcelbase.app/pricing',
  title: 'Pricing - Parcelbase',
  lang: 'en',
  meta: { 'og:site_name': 'Parcelbase', description: 'Simple pricing for shipping teams of every size.' },
  body: h('body',
    h('main', { role: 'main' },
      h('h1', { cls: 'text-4xl font-bold' }, 'Pricing plans for teams of all sizes'),
      h('div', { role: 'switch', 'aria-checked': 'false', name: 'Bill yearly', cls: 'toggle' }, h('span', 'Monthly'), h('span', 'Yearly')),
      h('div', { cls: 'isolate mx-auto mt-10 grid max-w-md grid-cols-1 gap-8 lg:max-w-none lg:grid-cols-3', display: 'grid' },
        plan('Starter', '$0', 'For trying it out with a few parcels.', ['50 labels a month', '1 user', 'Email support'], false),
        plan('Team', '$49', 'For small shops that ship every day.', ['2,000 labels a month', '5 users', 'Returns portal', 'Chat support'], true),
        plan('Scale', '$199', 'For warehouses and marketplaces.', ['Unlimited labels', 'Unlimited users', 'SLA 99.9%', 'Phone support'], false)),
      h('h2', 'Questions'),
      h('details', { open: true }, h('summary', 'Can I change plans later?'), h('p', 'Yes. Changes apply from your next bill.')),
      h('details', h('summary', 'Do you charge per parcel?')))),
});
