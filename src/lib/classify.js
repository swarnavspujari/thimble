// @ts-check
// Cell classifiers for repeated cards (output-format.md §4.3) and the price block (§4.5).

/**
 * @typedef {'time'|'time-range'|'duration'|'stops'|'layover'|'price'|'points'|'airport-pair'
 *   |'airport'|'date'|'rating'|'count'|'percent'|'emissions'|'byline'|'text'} Kind
 */

const T = String.raw`\d{1,2}:\d{2}(?:\s?[AaPp]\.?[Mm]\.?)?(?:\s?[+]\d)?`;
const DUR = String.raw`(?:\d+\s?(?:hr|hrs|h|hours?)(?:\s?\d+\s?(?:min|mins|m))?|\d+\s?mins?)`;
const CURRENCY_SIGN = '[$€£¥₹₩₽₺₴₦₱฿]';
const CURRENCY_CODE =
  '(?:USD|EUR|GBP|JPY|INR|CAD|AUD|CHF|CNY|SEK|NOK|DKK|NZD|SGD|HKD|MXN|BRL|ZAR|AED|PLN|CZK|KRW|TRY|ILS)';
const MONTH =
  '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const WEEKDAY = '(?:Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun)(?:day|sday|nesday|urday|rsday)?';

export const RE = Object.freeze({
  time: new RegExp(`^${T}$`),
  timeRange: new RegExp(`^(${T})\\s?[–—-]\\s?(${T})$`),
  duration: new RegExp(`^${DUR}$`, 'i'),
  stops: /^(nonstop|non-stop|direct|\d+\s+stops?)\b/i,
  layover: new RegExp(`^(?:(${DUR})\\s+([A-Z]{3}(?:,\\s?[A-Z]{3})*)|([A-Z]{3}(?:,\\s?[A-Z]{3})*)\\s+(${DUR}))$`, 'i'),
  price: new RegExp(
    `(?:${CURRENCY_SIGN}|\\b${CURRENCY_CODE}\\b|\\bRs\\.?)\\s?-?\\d|\\d[\\d.,]*\\s?(?:${CURRENCY_SIGN}|\\b${CURRENCY_CODE}\\b|\\bkr\\b|zł)`,
  ),
  points: /^[\d.,]+\s?k?\s?(pts|points|miles|avios|skymiles)\b/i,
  airportPair: /^([A-Z]{3})\s?[–-]\s?([A-Z]{3})$/,
  airport: /^[A-Z]{3}$/,
  date: new RegExp(
    `^(?:${WEEKDAY},?\\s+)?(?:${MONTH}\\.?\\s+\\d{1,2}(?:,?\\s+\\d{4})?|\\d{1,2}\\s+${MONTH}\\.?(?:,?\\s+\\d{4})?)$|^\\d{4}-\\d{2}-\\d{2}(?:[T ][\\d:.]+Z?)?$|^${WEEKDAY},?\\s+\\d{1,2}$`,
    'i',
  ),
  rating: /^(?:rated\s+)?\d{1,2}(?:[.,]\d{1,2})?\s?(?:out of \d+(?:[.,]\d+)?|\/\s?\d+|★|stars?)/i,
  count: /^\(?\d[\d,.]*\s?[KkMm]?\+?\s(?:total\s)?(?:reviews?|ratings?|results?|votes?)\)?$/i,
  percent: /^-?\d+(?:\.\d+)?\s?%/,
  emissions: /^[\d,]+\s?kg\s?CO2e?\b/i,
  byline: /^by\s+(\S.{0,60})$/i,
});

/** Column names per kind (§4.3 table). */
export const KIND_NAME = Object.freeze({
  time: 'Time', 'time-range': 'Time', duration: 'Duration', stops: 'Stops', layover: 'Stops',
  price: 'Price', points: 'Points', 'airport-pair': 'Airport', airport: 'Airport', date: 'Date',
  rating: 'Rating', count: 'Reviews', percent: 'Percent', emissions: 'Emissions', byline: 'By',
  text: 'Details',
});

/**
 * Column order of a card table: a record reads when, where, how, what, then numbers and cost.
 * (output-format.md leaves the order open; the worked example follows this order.)
 */
export const KIND_RANK = Object.freeze({
  date: 0, time: 1, 'time-range': 1, 'airport-pair': 2, airport: 3, stops: 4, layover: 4,
  duration: 5, text: 6, byline: 6, rating: 7, count: 8, percent: 9, emissions: 10, price: 11,
  points: 12,
});

/**
 * @param {string} s
 * @returns {boolean} the text is a price: a currency sign or code next to a number, and short
 */
export function isPrice(s) {
  const t = s.trim();
  if (!RE.price.test(t)) return false;
  const words = t.split(/\s+/).length;
  return t.length <= 24 || words <= 4;
}

/**
 * @param {string} text  trimmed leaf text
 * @returns {Kind}
 */
export function classify(text) {
  const s = String(text ?? '').trim();
  if (!s) return 'text';
  if (RE.time.test(s)) return 'time';
  if (RE.timeRange.test(s)) return 'time-range';
  if (RE.duration.test(s)) return 'duration';
  if (RE.stops.test(s) && s.length <= 30) return 'stops';
  if (RE.layover.test(s)) return 'layover';
  if (RE.points.test(s)) return 'points';
  if (RE.emissions.test(s)) return 'emissions';
  if (RE.airportPair.test(s)) return 'airport-pair';
  if (RE.airport.test(s)) return 'airport';
  if (RE.rating.test(s) && s.length <= 40) return 'rating';
  if (RE.count.test(s)) return 'count';
  if (isPrice(s)) return 'price';
  if (RE.percent.test(s) && s.length <= 30) return 'percent';
  if (RE.date.test(s)) return 'date';
  if (RE.byline.test(s) && s.split(/\s+/).length <= 6) return 'byline';
  return 'text';
}

/**
 * Star widgets say "4.8 out of 5 stars"; the copy says "4.8 of 5". Other forms are kept as written.
 * @param {string} s
 * @returns {string}
 */
export function normalizeRating(s) {
  const m = /^(?:rated\s+)?(\d{1,2}(?:[.,]\d{1,2})?)\s*out of\s*(\d+(?:[.,]\d+)?)(?:\s*stars?)?\.?$/i.exec(s.trim());
  if (!m) return s.trim();
  return `${m[1]} of ${m[2].replace(/[.,]0+$/, '')}`;
}

/**
 * "(126)", "126 reviews", "126 total reviews" → "126 reviews"; null when not a count.
 * @param {string} s
 * @returns {string|null}
 */
export function normalizeCount(s) {
  const t = s.trim();
  let m = /^\(?(\d[\d,.]*\s?[KkMm]?\+?)\)?$/.exec(t);
  if (m) return `${m[1]} reviews`;
  m = /^\(?(\d[\d,.]*\s?[KkMm]?\+?)\s(?:total\s)?(reviews?|ratings?|votes?)\)?$/i.exec(t);
  if (m) return `${m[1]} ${m[2].toLowerCase()}`;
  return null;
}

/** Text after a price that belongs to it ("per night", "/month", "round trip"). */
export const PRICE_QUALIFIER =
  /^(?:\/\s?|per\s|a\s|each\b)?\s?(?:night|nights|month|mo|year|yr|person|adult|guest|week|day|hour|hr|seat|user|total|round trip|one way|each|incl\.? taxes|\+ taxes)\b[\w\s.+&,]{0,24}$/i;

/** Words that follow a review score ("8.6 Excellent"). */
export const RATING_WORD =
  /^(?:exceptional|superb|fabulous|wonderful|excellent|very good|good|pleasant|fair|okay|poor|great|amazing)$/i;

/**
 * A layover leaf "2 hr 30 min DXB" → { airports: 'DXB', duration: '2 hr 30 min' }.
 * @param {string} s
 * @returns {{ airports: string, duration: string }|null}
 */
export function parseLayover(s) {
  const m = RE.layover.exec(s.trim());
  if (!m) return null;
  return m[1] ? { duration: m[1], airports: m[2] } : { duration: m[4], airports: m[3] };
}

/** Sold-out wording in option labels (§4.6). */
export const SOLD_OUT = /\s*[-–—(,]?\s*(?:variant\s+)?(?:sold\s*out|unavailable|out of stock)(?:\s+or\s+unavailable)?\)?\s*$/i;

/** Availability wording near a price (§4.5). */
export const AVAILABILITY =
  /\b(in stock|out of stock|sold out|available|unavailable|ships? (in|within|today|tomorrow)|pre-?order|backorder|only \d+ left|low stock|limited stock)\b/i;

/** A sale badge next to a price (§4.5). */
export const SALE_BADGE = /^(sale|on sale|save\b.{0,20}|-?\d+\s?% off|deal|clearance|limited[- ]time deal|special offer|reduced)$/i;

const SYMBOL = /** @type {Record<string, string>} */ ({ USD: '$', EUR: '€', GBP: '£', JPY: '¥', INR: '₹' });

/**
 * A structured price as the page would show it: "22.00" USD → "$22.00"; unknown codes trail.
 * @param {string} amount
 * @param {string} currency
 * @returns {string}
 */
export function formatPrice(amount, currency) {
  const code = String(currency ?? '').toUpperCase();
  const sym = SYMBOL[code];
  if (!code) return amount;
  if (sym && code === 'EUR') return `€${amount}`;
  return sym ? `${sym}${amount}` : `${amount} ${code}`;
}
