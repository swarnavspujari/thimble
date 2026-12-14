// @ts-check
// A developer settings page that shows keys in plain text. Fake keys are built from pieces so no
// real-looking key sits in the repository.
import { h, page } from '../dsl.js';

const A = (/** @type {string} */ ch, /** @type {number} */ n) => ch.repeat(n);
export const JWT = `eyJ${A('h', 12)}.eyJ${A('p', 14)}.${A('s', 16)}`;
export const AI_KEY = `sk-proj-${A('Q', 24)}`;
export const AWS_KEY = `AKIA${A('Z', 16)}`;

export default page({
  url: 'https://console.example.dev/settings/api?tab=keys',
  title: 'API keys · Example Console',
  lang: 'en',
  meta: {},
  body: h('body',
    h('main', { role: 'main' },
      h('h1', 'API keys'),
      h('p', 'Your session token is ', h('code', JWT), '.'),
      h('table',
        h('thead', h('tr', h('th', 'Name'), h('th', 'Key'), h('th', 'Created'))),
        h('tbody',
          h('tr', h('td', 'Model access'), h('td', h('code', AI_KEY)), h('td', '2026-11-30')),
          h('tr', h('td', 'Backups'), h('td', h('code', AWS_KEY)), h('td', '2026-10-02')))),
      h('pre', { pre: true }, h('code', { pre: true }, `export OPENAI_API_KEY=${AI_KEY}\nexport REGION=eu-west-1`)),
      h('p', 'Webhook: ', h('a', { href: `https://deploy:${A('x', 12)}@hooks.example.dev/build` }, 'build hook')),
      h('form', { name: 'Rotate key' },
        h('label', 'Account email'), h('input', { type: 'email', name: 'Account email', form: { kind: 'text', value: 'dev@example.dev' } }),
        h('label', 'Current password'), h('input', { type: 'password', name: 'Current password', form: { kind: 'secret' } }),
        h('button', { type: 'submit' }, 'Rotate')))),
});
