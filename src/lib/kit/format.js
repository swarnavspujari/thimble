// @ts-check
// Small formatters for the kit: sizes, counts, plurals, local times, the zip name, YAML strings.

/** @param {number} n @returns {string} en-US grouping: 2,140 */
export function formatCount(n) {
  return Math.round(Number.isFinite(n) ? n : 0).toLocaleString('en-US');
}

/**
 * @param {number|null|undefined} bytes
 * @returns {string} "412 B", "14.2 KB", "4.1 MB", "1.2 GB"; "" when unknown
 */
export function formatBytes(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1000) return `${Math.round(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.95 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/**
 * @param {number} n
 * @param {string} one
 * @param {string} [many] default one + 's'
 * @returns {string} "1 word", "2,140 words"
 */
export function plural(n, one, many) {
  return `${formatCount(n)} ${n === 1 ? one : (many ?? `${one}s`)}`;
}

/** @param {number} n @returns {string} */
const pad2 = (n) => String(n).padStart(2, '0');

/** @param {Date} d @returns {string} "2026-12-13 22:04" (local time) */
export function localDateTime(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/**
 * @param {string} url the page URL
 * @returns {string} host without a leading "www.", dots kept, only [a-z0-9.-]; "page" when none
 */
export function kitHost(url) {
  let host = '';
  try {
    host = new URL(url).hostname;
  } catch {
    host = '';
  }
  host = host.toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9.-]/g, '-');
  host = host.replace(/^[.-]+|[.-]+$/g, '').slice(0, 60);
  return host === '' ? 'page' : host;
}

/**
 * output-format.md §7.2: thimble-kit-<host>-<yyyymmdd>-<hhmm>.zip, local time.
 * @param {string} url
 * @param {Date} d
 * @returns {string}
 */
export function kitZipName(url, d) {
  const day = `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  return `thimble-kit-${kitHost(url)}-${day}-${pad2(d.getHours())}${pad2(d.getMinutes())}.zip`;
}

/**
 * A YAML double-quoted scalar on one line. Control characters, quotes and backslashes escaped.
 * @param {string} s
 * @param {number} [max] cut to this many characters (with …)
 * @returns {string}
 */
export function yamlQuote(s, max) {
  let text = typeof s === 'string' ? s : String(s ?? '');
  if (max !== undefined && text.length > max) text = `${text.slice(0, max - 1)}…`;
  const body = text.replace(/[\\"\u0000-\u001f\u007f\u2028\u2029]/g, (c) => {
    if (c === '\\') return '\\\\';
    if (c === '"') return '\\"';
    if (c === '\n') return '\\n';
    if (c === '\t') return '\\t';
    if (c === '\r') return '\\r';
    return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
  });
  return `"${body}"`;
}

/**
 * Text for a Markdown table cell: one line, pipes escaped, cut.
 * @param {string} s
 * @param {number} [max]
 * @returns {string}
 */
export function cell(s, max = 200) {
  let text = String(s ?? '').replace(/\s+/g, ' ').trim();
  if (text.length > max) text = `${text.slice(0, max - 1)}…`;
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|');
}
