// @ts-check
// A Google Flights results page: div soup, obfuscated class names, flex layout, no tables
// (output-format.md §6.2).
import { h, page } from '../dsl.js';

const TFS = 'CBwQAhooEgoyMDI3LTAxLTEwagwIAhIIL20vMDJfMjhyDAgCEggvbS8wNHZtcBoAQAFIAXABggELCP___________wGYAQI';
const URL = `https://www.google.com/travel/flights/search?tfs=${TFS}&gclid=EAIaIQobChMI8x&utm_campaign=winter`;

/**
 * @typedef {Object} Flight
 * @property {string} dep
 * @property {string} arr
 * @property {string} plus
 * @property {string[]} airlines
 * @property {string} dur
 * @property {string} from
 * @property {string} to
 * @property {string} stops
 * @property {string} [layover]
 * @property {string} co2
 * @property {string} price
 * @property {string} [points]
 */

/**
 * One result card, laid out like the real page: logo, times and airlines, duration and airports,
 * stops and layover, emissions, price.
 * @param {Flight} f
 * @param {number} y
 */
const flight = (f, y) => h('li', { cls: 'pIav2d', box: [24, y, 1100, 92] },
  h('div', { cls: 'JMc5Xc', box: [24, y, 1100, 92] },
    h('div', { cls: 'yR1fYc', display: 'flex', box: [24, y, 1100, 92] },
      h('div', { cls: 'mxvQLc ZVk93d', box: [40, y + 28, 35, 35] },
        h('img', { cls: 'EbY4Pc', src: `https://www.gstatic.com/flights/airline_logos/70px/${f.airlines[0].slice(0, 2).toUpperCase()}.png`, alt: '', box: [40, y + 28, 35, 35] })),
      h('div', { cls: 'Ir0Voe', box: [100, y + 18, 260, 56] },
        h('div', { cls: 'zxVSec YMlIz tPgKwe ogfYpf', box: [100, y + 18, 260, 24] },
          h('span', { cls: 'mv1WYe' },
            h('span', h('span', f.dep)), ' – ',
            h('span', h('span', f.arr, h('span', { cls: 'bOzv6', font: { size: 11, weight: 400 } }, f.plus))))),
        h('div', { cls: 'sSHqwe tPgKwe ogfYpf', display: 'flex', box: [100, y + 46, 260, 20] },
          f.airlines.map((a, i) => h('span', { cls: 'h1fkLb', box: [100 + i * 110, y + 46, 100, 20] }, a)))),
      h('div', { cls: 'Ak5kof', box: [380, y + 18, 140, 56] },
        h('div', { cls: 'gvkrdb AdWm1c tPgKwe ogfYpf', box: [380, y + 18, 140, 24] }, f.dur),
        h('div', { cls: 'PTuQse sSHqwe tPgKwe ogfYpf', box: [380, y + 46, 140, 20] },
          h('span', { cls: 'eoY5cb' }, f.from), '–', h('span', { cls: 'eoY5cb' }, f.to))),
      h('div', { cls: 'BbR8Ec', box: [540, y + 18, 160, 56] },
        h('div', { cls: 'EfT7Ae AdWm1c tPgKwe', box: [540, y + 18, 160, 24] }, h('span', { cls: 'ogfYpf' }, f.stops)),
        f.layover ? h('div', { cls: 'sSHqwe tPgKwe ogfYpf', box: [540, y + 46, 160, 20] }, f.layover) : null),
      h('div', { cls: 'y0NSEe V1iAHe tPgKwe ogfYpf', box: [720, y + 18, 140, 56] },
        h('div', { cls: 'O7CXue', box: [720, y + 18, 140, 24] }, f.co2)),
      h('div', { cls: 'U3gSDe ETvUZc', box: [900, y + 18, 140, 56] },
        h('div', { cls: 'FpEdX', box: [900, y + 18, 140, 24] }, h('span', { 'data-gs': 'CjRIa', cls: 'YMlIz FpEdX' }, f.price)),
        f.points ? h('div', { cls: 'N872Rd sSHqwe', box: [900, y + 46, 140, 20] }, f.points) : null),
      h('div', { cls: 'vJccne trZjtf', box: [1060, y + 30, 40, 40] },
        h('button', { cls: 'VfPpkd-LgbsSe', name: 'Flight details', 'aria-expanded': 'false', type: 'button' })))));

/** @type {Flight[]} */
const top = [
  { dep: '5:30 PM', arr: '10:35 PM', plus: '+1', airlines: ['Emirates'], dur: '18 hr 35 min', from: 'JFK', to: 'BOM', stops: '1 stop', layover: '2 hr 30 min DXB', co2: '948 kg CO2e', price: '$989' },
  { dep: '8:45 PM', arr: '11:05 PM', plus: '+1', airlines: ['Air India'], dur: '15 hr 50 min', from: 'JFK', to: 'BOM', stops: 'Nonstop', co2: '845 kg CO2e', price: '$1,312', points: '89,000 pts' },
  { dep: '10:10 PM', arr: '11:55 PM', plus: '+1', airlines: ['United'], dur: '15 hr 15 min', from: 'EWR', to: 'BOM', stops: 'Nonstop', co2: '820 kg CO2e', price: '$1,276', points: '82,500 pts' },
  { dep: '7:05 PM', arr: '6:50 AM', plus: '+2', airlines: ['Virgin Atlantic', 'Delta'], dur: '25 hr 15 min', from: 'JFK', to: 'BOM', stops: '1 stop', layover: '9 hr 20 min LHR', co2: '1,104 kg CO2e', price: '$1,148', points: '68,000 pts' },
];
/** @type {Flight[]} */
const other = [
  { dep: '11:00 PM', arr: '3:40 AM', plus: '+2', airlines: ['Qatar Airways'], dur: '18 hr 10 min', from: 'JFK', to: 'BOM', stops: '1 stop', layover: '2 hr 10 min DOH', co2: '912 kg CO2e', price: '$942' },
  { dep: '9:55 PM', arr: '4:15 AM', plus: '+2', airlines: ['Lufthansa'], dur: '19 hr 50 min', from: 'JFK', to: 'BOM', stops: '1 stop', layover: '3 hr 25 min FRA', co2: '1,020 kg CO2e', price: '$1,034' },
  { dep: '6:20 PM', arr: '3:35 AM', plus: '+2', airlines: ['British Airways'], dur: '22 hr 45 min', from: 'JFK', to: 'BOM', stops: '1 stop', layover: '6 hr 50 min LHR', co2: '1,066 kg CO2e', price: '$1,121', points: '74,000 Avios' },
];

const chip = (/** @type {string} */ label) =>
  h('button', { cls: 'VfPpkd-LgbsSe VfPpkd-LgbsSe-OWXEXe-Bz112c-UbuQg', type: 'button', name: `${label}, Not selected` }, h('span', label));

export default page({
  url: URL,
  title: 'New York to Mumbai | Google Flights',
  lang: 'en',
  meta: {
    description: 'Find the best flights fast, track prices, and book with confidence.',
    'og:site_name': 'Google Flights',
    viewport: 'width=device-width, initial-scale=1',
  },
  viewport: { width: 1280, height: 800 },
  stats: { canvasArea: 60000 },
  body: h('body', { cls: 'gb_Ve' },
    h('header', { cls: 'gb_Ia gb_8a gb_Za', role: 'banner', fixed: true, box: [0, 0, 1280, 64] },
      h('div', { cls: 'gb_Ld gb_Pd', display: 'flex' },
        h('a', { cls: 'gb_6d', href: 'https://www.google.com/travel/', name: 'Google' }, h('span', 'Travel')),
        h('nav', { cls: 'gb_Pc', name: 'Travel', role: 'navigation', display: 'flex' },
          h('a', { href: 'https://www.google.com/travel/explore' }, 'Explore'),
          h('a', { href: 'https://www.google.com/travel/flights', 'aria-current': 'page' }, 'Flights'),
          h('a', { href: 'https://www.google.com/travel/search' }, 'Hotels'),
          h('a', { href: 'https://www.google.com/travel/search?ts=CAEaHBIaEhQKBwjqDxABGAoSBwjqDxABGBEYBzIECAAQAA' }, 'Vacation rentals')),
        h('a', { cls: 'gb_Ea gb_od', href: 'https://accounts.google.com/ServiceLogin' }, 'Sign in'))),
    h('div', { cls: 'Ma6Kgb', role: 'search', name: 'Flight search', box: [0, 80, 1280, 160] },
      h('div', { cls: 'RLVa8 GeHXyb', display: 'flex', box: [120, 96, 1040, 40] },
        h('div', { cls: 'VfPpkd-TkwUic', role: 'combobox', name: 'Trip', 'aria-expanded': 'false', box: [120, 96, 120, 40] },
          h('span', { cls: 'VfPpkd-uusGie-fmcmS' }, 'One way')),
        h('div', { cls: 'VfPpkd-TkwUic', role: 'combobox', name: 'Passengers', 'aria-expanded': 'false', box: [250, 96, 80, 40] },
          h('span', { cls: 'VfPpkd-uusGie-fmcmS' }, '1')),
        h('div', { cls: 'zQ0aEc', role: 'radiogroup', name: 'Class', display: 'flex', box: [340, 96, 420, 40] },
          h('div', { cls: 'zDA5kc', role: 'radio', 'aria-checked': 'true' }, 'Economy'),
          h('div', { cls: 'zDA5kc', role: 'radio', 'aria-checked': 'false' }, 'Premium economy'),
          h('div', { cls: 'zDA5kc', role: 'radio', 'aria-checked': 'false' }, 'Business'),
          h('div', { cls: 'zDA5kc', role: 'radio', 'aria-checked': 'false' }, 'First'))),
      h('div', { cls: 'cQnuXe k0gFV', display: 'flex', box: [120, 150, 1040, 56] },
        h('div', { cls: 'e5F5td BGeFcf' },
          h('input', { cls: 'II2One j0Ppje zmMKJ LbIaRd', type: 'text', name: 'Where from?', role: 'combobox', form: { kind: 'text', value: 'New York' } })),
        h('button', { cls: 'VfPpkd-Bz112c-LgbsSe', type: 'button', name: 'Swap origin and destination.' }),
        h('div', { cls: 'e5F5td vxNK6d' },
          h('input', { cls: 'II2One j0Ppje zmMKJ LbIaRd', type: 'text', name: 'Where to?', role: 'combobox', form: { kind: 'text', value: 'Mumbai' } })),
        h('div', { cls: 'GYgkab YICvqf kStSsc' },
          h('input', { cls: 'TP4Lpb eoY5cb j0Ppje', type: 'text', name: 'Departure', form: { kind: 'text', value: 'Sat, Jan 10' } }))),
      h('button', { cls: 'VfPpkd-LgbsSe VfPpkd-LgbsSe-OWXEXe-k8QpJ', type: 'button', name: 'Search' }, h('span', 'Search'))),
    h('main', { cls: 'gws-flights__main', role: 'main', box: [0, 240, 1280, 1400] },
      h('div', { cls: 'zISZ5c', display: 'flex', box: [120, 256, 1040, 40] },
        chip('Stops'), chip('Airlines'), chip('Bags'), chip('Price'), chip('Times'), chip('Emissions'),
        h('button', { cls: 'VfPpkd-LgbsSe', type: 'button' }, h('span', 'All filters'))),
      h('div', { cls: 'frOi8 AdWm1c fVSoi', box: [120, 312, 1040, 24] },
        h('span', 'Prices are currently ', h('span', { cls: 'gOatQ', font: { size: 16, weight: 600 } }, 'typical'), ' for your search.'), ' ',
        h('span', 'Flights like this usually cost $850–$1,350.')),
      h('div', { cls: 'Rk10dc', box: [120, 344, 1040, 140] },
        h('div', { cls: 'ixdbse', display: 'flex' },
          h('button', { type: 'button', cls: 'VfPpkd-LgbsSe' }, 'Date grid'),
          h('button', { type: 'button', cls: 'VfPpkd-LgbsSe' }, 'Price graph')),
        h('canvas', { cls: 'TjZBkd', width: '600', height: '100', box: [340, 380, 600, 100] })),
      h('div', { cls: 'zISZ5c QB2Jof', box: [120, 500, 1040, 520] },
        h('h2', { cls: 'zBTtmb ZSxxwc', font: { size: 22, weight: 400 } }, 'Top departing flights'),
        h('div', { cls: 'm8WDmb', display: 'flex', box: [120, 532, 1040, 20] },
          h('div', { cls: 'pmHsUc', box: [120, 532, 270, 20] }, 'Ranked based on price and convenience.'),
          h('div', { cls: 'ofW3ue', box: [396, 532, 340, 20] }, 'Prices include required taxes + fees for 1 adult.')),
        h('ul', { cls: 'Rk10dc', role: 'list' }, top.map((f, i) => flight(f, 560 + i * 100)))),
      h('div', { cls: 'zISZ5c QB2Jof', box: [120, 1040, 1040, 400] },
        h('h2', { cls: 'zBTtmb ZSxxwc', font: { size: 22, weight: 400 } }, 'Other departing flights'),
        h('ul', { cls: 'Rk10dc', role: 'list' }, other.map((f, i) => flight(f, 1080 + i * 100))),
        h('div', { cls: 'ZVk93d' },
          h('button', { cls: 'VfPpkd-LgbsSe', type: 'button' }, h('span', 'View more flights'))))),
    h('footer', { cls: 'Gsj7nd', role: 'contentinfo', box: [0, 1700, 1280, 120] },
      h('div', { cls: 'xVJnF', display: 'flex' },
        h('button', { cls: 'VfPpkd-LgbsSe', type: 'button' }, 'Language · English (United States)'),
        h('button', { cls: 'VfPpkd-LgbsSe', type: 'button' }, 'Location · United States'),
        h('button', { cls: 'VfPpkd-LgbsSe', type: 'button' }, 'Currency · USD')),
      h('div', { cls: 'xmvUEd', display: 'flex' },
        h('a', { href: 'https://www.google.com/about/' }, 'About'),
        h('a', { href: 'https://www.google.com/policies/privacy/' }, 'Privacy'),
        h('a', { href: 'https://www.google.com/policies/terms/' }, 'Terms')))),
});
