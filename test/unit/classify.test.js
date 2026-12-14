// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AVAILABILITY, KIND_NAME, KIND_RANK, PRICE_QUALIFIER, RATING_WORD, SALE_BADGE, SOLD_OUT,
  classify, formatPrice, isPrice, normalizeCount, normalizeRating, parseLayover,
} from '../../src/lib/classify.js';

/**
 * @param {string} kind
 * @param {string[]} yes
 */
function expectKind(kind, yes) {
  for (const s of yes) assert.equal(classify(s), kind, s);
}

test('§4.3 classifier time: clock times with optional AM/PM and +N', () => {
  expectKind('time', ['7:05 PM', '7:05PM', '19:05', '6:50 AM+2', '10:35 PM +1', '9:00 a.m.']);
});

test('§4.3 classifier duration: hours and minutes', () => {
  expectKind('duration', ['25 hr 15 min', '2 hr', '18 hours', '45 min', '1 h 5 m']);
});

test('§4.3 classifier stops: nonstop, direct, N stops', () => {
  expectKind('stops', ['Nonstop', 'Direct', '1 stop', '2 stops', 'Non-stop']);
});

test('§4.3 classifier price: a currency sign or code next to a number', () => {
  expectKind('price', ['$22.00', '€ 22,00', '22,00 €', '£5', '¥1,200', '₹999', 'USD 40', '40 EUR', 'Rs. 500']);
});

test('§4.3 classifier points: a number followed by pts, points, miles, Avios, SkyMiles', () => {
  expectKind('points', ['89,000 pts', '12500 points', '40,000 miles', '74,000 Avios', '9,500 SkyMiles']);
});

test('§4.3 classifier airport pair: AAA–BBB', () => {
  expectKind('airport-pair', ['JFK–BOM', 'JFK-BOM', 'JFK – BOM']);
});

test('§4.3 classifier airport: three capitals', () => {
  expectKind('airport', ['JFK', 'BOM']);
});

test('§4.3 classifier date: weekday and month names with a day number, or ISO dates', () => {
  expectKind('date', ['Sat, Jan 10', 'Dec 2, 2026', 'January 10', '10 Jan 2026', '2026-12-13', 'Sat, 10']);
});

test('§4.3 classifier rating: out of 5, /5, stars', () => {
  expectKind('rating', ['4.8 out of 5', '4.8/5', '4.8 / 5', '4.5 stars', '5 ★', 'Rated 4 out of 5 stars']);
});

test('§4.3 classifier count: number with reviews, ratings or results', () => {
  expectKind('count', ['126 reviews', '(126 reviews)', '1,204 ratings', '3 results', '1 review']);
});

test('§4.3 classifier percent', () => {
  expectKind('percent', ['12%', '-15 %', '99.5%']);
});

test('§4.3 classifier emissions', () => {
  expectKind('emissions', ['948 kg CO2e', '1,104 kg CO2', '820kg CO2e']);
});

test('§4.3 classifier text: anything else', () => {
  expectKind('text', ['Emirates', 'Virgin Atlantic', 'Free shipping', '']);
});

test('§4.3 classify trims and tolerates non-strings', () => {
  assert.equal(classify('  $5  '), 'price');
  assert.equal(classify(/** @type {any} */ (null)), 'text');
  assert.equal(classify(/** @type {any} */ (undefined)), 'text');
});

test('§4.3 a layover leaf is classified, and the airport codes can lead or trail', () => {
  expectKind('layover', ['2 hr 30 min DXB', 'DXB 2 hr 30 min', '9 hr 20 min LHR']);
});

test('§4.3 a "by Name" line is a byline', () => {
  expectKind('byline', ['by Dana R.', 'By Marcus T.']);
  assert.equal(classify('by the time you read this the sale will have ended long ago'), 'text');
});

test('§4.3 a long sentence that mentions a price is text, not a price', () => {
  assert.equal(classify('Free shipping on orders over $40 within the continental United States only'), 'text');
  assert.equal(isPrice('Free shipping on orders over $40 within the continental United States only'), false);
  assert.equal(isPrice('From $40 each'), true);
});

test('§4.3 times beat prices and clock-like text is not a price', () => {
  assert.equal(classify('7:05'), 'time');
  assert.equal(classify('Version 2.5'), 'text');
});

test('§4.3 every classifier kind has a default column name', () => {
  assert.equal(KIND_NAME.time, 'Time');
  assert.equal(KIND_NAME.duration, 'Duration');
  assert.equal(KIND_NAME.stops, 'Stops');
  assert.equal(KIND_NAME.price, 'Price');
  assert.equal(KIND_NAME.points, 'Points');
  assert.equal(KIND_NAME.airport, 'Airport');
  assert.equal(KIND_NAME.date, 'Date');
  assert.equal(KIND_NAME.rating, 'Rating');
  assert.equal(KIND_NAME.count, 'Reviews');
  assert.equal(KIND_NAME.percent, 'Percent');
  assert.equal(KIND_NAME.emissions, 'Emissions');
  assert.equal(KIND_NAME.text, 'Details');
  assert.equal(KIND_NAME.byline, 'By');
});

test('§4.3 column order by classifier rank: when, where, how, what, numbers, cost', () => {
  const order = ['date', 'time', 'airport-pair', 'airport', 'stops', 'duration', 'text', 'rating', 'count',
    'percent', 'emissions', 'price', 'points'];
  const ranks = order.map((k) => /** @type {Record<string, number>} */ (KIND_RANK)[k]);
  const sorted = [...ranks].sort((a, b) => a - b);
  assert.deepEqual(ranks, sorted);
  assert.ok(KIND_RANK.time === KIND_RANK['time-range']);
});

test('§4.3 normalizeRating turns star widgets into "4.8 of 5"', () => {
  assert.equal(normalizeRating('4.8 out of 5 stars'), '4.8 of 5');
  assert.equal(normalizeRating('Rated 4 out of 5'), '4 of 5');
  assert.equal(normalizeRating('4,5 out of 5.0 stars'), '4,5 of 5');
});

test('§4.3 normalizeRating keeps other forms as written', () => {
  assert.equal(normalizeRating('4.8/5'), '4.8/5');
  assert.equal(normalizeRating('  ★★★★☆ '), '★★★★☆');
});

test('§4.3 normalizeCount gives "126 reviews"', () => {
  assert.equal(normalizeCount('(126)'), '126 reviews');
  assert.equal(normalizeCount('126 reviews'), '126 reviews');
  assert.equal(normalizeCount('126 total reviews'), '126 reviews');
  assert.equal(normalizeCount('3 ratings'), '3 ratings');
  assert.equal(normalizeCount('1.2K'), '1.2K reviews');
  assert.equal(normalizeCount('plenty'), null);
});

test('§4.3 parseLayover merges airports and duration in either order', () => {
  assert.deepEqual(parseLayover('2 hr 30 min DXB'), { airports: 'DXB', duration: '2 hr 30 min' });
  assert.deepEqual(parseLayover('DXB 2 hr 30 min'), { airports: 'DXB', duration: '2 hr 30 min' });
  assert.deepEqual(parseLayover('2 hr 30 min DXB, DOH'), { airports: 'DXB, DOH', duration: '2 hr 30 min' });
  assert.equal(parseLayover('Emirates'), null);
});

test('§4.3 a price qualifier ("per night", "/month") follows a price', () => {
  for (const s of ['per night', '/month', '/ month', 'per person', 'round trip', 'incl. taxes', 'total']) {
    assert.match(s, PRICE_QUALIFIER, s);
  }
  assert.doesNotMatch('Free cancellation', PRICE_QUALIFIER);
});

test('§4.3 a rating word follows a review score', () => {
  assert.match('Excellent', RATING_WORD);
  assert.match('Very good', RATING_WORD);
  assert.doesNotMatch('Cheap', RATING_WORD);
});

test('§4.5 sale badges, availability words and sold-out labels', () => {
  for (const s of ['Sale', 'On sale', 'Save 20%', '-15% off', 'Clearance']) assert.match(s, SALE_BADGE, s);
  assert.doesNotMatch('Salesperson', SALE_BADGE);
  for (const s of ['In stock', 'Out of stock', 'Ships in 2 days', 'Only 3 left', 'Pre-order']) assert.match(s, AVAILABILITY, s);
  assert.match('French press - Sold out', SOLD_OUT);
  assert.match('Large (unavailable)', SOLD_OUT);
  assert.doesNotMatch('Whole bean', SOLD_OUT);
});

test('§2 formatPrice writes a price the way a page shows it', () => {
  assert.equal(formatPrice('22.00', 'USD'), '$22.00');
  assert.equal(formatPrice('22,00', 'EUR'), '€22,00');
  assert.equal(formatPrice('9.99', 'GBP'), '£9.99');
  assert.equal(formatPrice('500', 'INR'), '₹500');
  assert.equal(formatPrice('40.00', 'CAD'), '40.00 CAD');
  assert.equal(formatPrice('40.00', ''), '40.00');
  assert.equal(formatPrice('40.00', 'usd'), '$40.00');
});
