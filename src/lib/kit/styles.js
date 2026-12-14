// @ts-check
// styles.json (output-format.md §7.8): fonts, colours, CSS variables and the look of each ref.

import { LIMITS } from '../../shared/constants.js';

/**
 * @typedef {Object} StylesSummary
 * @property {{ family: string, weights: number[], sizes: number[], uses: number }[]} fonts
 * @property {{ text: { value: string, uses: number }[], background: { value: string, uses: number }[] }} colors
 * @property {Record<string, string>} cssVariables
 * @property {Record<string, Record<string, string>>} elements
 */

/** @param {unknown} v @returns {any[]} */
const arr = (v) => (Array.isArray(v) ? v : []);
/** @param {unknown} v @returns {Record<string, unknown>} */
const rec = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? /** @type {Record<string, unknown>} */ (v) : {});

/**
 * Copies the probe's summary field by field (page data is never merged into our objects) and
 * hides secret patterns in CSS variable values.
 * @param {unknown} raw
 * @param {import('./redact.js').Redactor} redactor
 * @returns {StylesSummary}
 */
export function buildStyles(raw, redactor) {
  const s = rec(raw);
  const fonts = arr(s['fonts']).slice(0, 50).map((f) => {
    const o = rec(f);
    return {
      family: String(o['family'] ?? ''),
      weights: arr(o['weights']).filter((n) => typeof n === 'number').slice(0, 20),
      sizes: arr(o['sizes']).filter((n) => typeof n === 'number').slice(0, 40),
      uses: Number(o['uses']) || 0,
    };
  });
  const colors = rec(s['colors']);
  /** @param {unknown} list */
  const top = (list) => arr(list).slice(0, 12).map((c) => {
    const o = rec(c);
    return { value: String(o['value'] ?? ''), uses: Number(o['uses']) || 0 };
  });
  /** @type {Record<string, string>} */
  const cssVariables = Object.create(null);
  let n = 0;
  for (const [k, v] of Object.entries(rec(s['cssVariables']))) {
    if (n++ >= LIMITS.kitMaxCssVars) break;
    if (!k.startsWith('--')) continue;
    cssVariables[k] = redactor.text(String(v ?? '').slice(0, 500));
  }
  /** @type {Record<string, Record<string, string>>} */
  const elements = Object.create(null);
  for (const [ref, v] of Object.entries(rec(s['elements']))) {
    if (!/^e\d+$/.test(ref)) continue;
    /** @type {Record<string, string>} */
    const style = Object.create(null);
    for (const [prop, value] of Object.entries(rec(v))) {
      if (/^[a-zA-Z]+$/.test(prop)) style[prop] = String(value ?? '').slice(0, 200);
    }
    elements[ref] = style;
  }
  return {
    fonts,
    colors: { text: top(colors['text']), background: top(colors['background']) },
    cssVariables: { ...cssVariables },
    elements: { ...elements },
  };
}
