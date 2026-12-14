// @ts-check
// page-errors.jsonl (output-format.md §7.6): errors and warnings in time order, one JSON per line.

import { LIMITS } from '../../shared/constants.js';

/**
 * @typedef {import('./recorder.js').ErrorRecord} ErrorRecord
 * @typedef {import('./recorder.js').NetRequest} NetRequest
 * @typedef {import('./redact.js').Redactor} Redactor
 */

/** @param {string} s @param {number} max @returns {string} */
function cut(s, max) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/**
 * Failed requests and HTTP errors as error records.
 * @param {NetRequest[]} requests
 * @param {Redactor} redactor  the address is hidden here, once
 * @returns {ErrorRecord[]}
 */
export function networkErrors(requests, redactor) {
  /** @type {ErrorRecord[]} */
  const out = [];
  for (const r of requests) {
    const status = r.response?.status ?? 0;
    if (r.failed === null && status < 400) continue;
    if (r.failed === 'net::ERR_ABORTED' || r.failed === 'canceled') continue;
    const url = redactor.url(r.url);
    out.push({
      at: r.wallTime,
      kind: 'network',
      level: 'error',
      text: `${r.method} ${url} → ${r.failed ?? status}`,
      url,
      line: null,
      column: null,
      stack: '',
    });
  }
  return out;
}

/**
 * @param {ErrorRecord[]} records  page errors and network errors, any order
 * @param {Redactor} redactor
 * @param {{ maxLines?: number, maxChars?: number }} [caps]
 * @returns {{ text: string, errors: number, warnings: number, lines: number, dropped: number,
 *   first: { level: string, text: string, url: string, line: number|null }[] }}
 */
export function buildErrorsJsonl(records, redactor, caps = {}) {
  const maxLines = caps.maxLines ?? LIMITS.kitMaxErrors;
  const maxChars = caps.maxChars ?? LIMITS.kitMaxErrorChars;
  const sorted = [...records].sort((a, b) => a.at - b.at);
  const kept = sorted.slice(0, maxLines);
  let errors = 0;
  let warnings = 0;
  for (const r of sorted) {
    if (r.level === 'warning') warnings++;
    else errors++;
  }
  /** @type {{ level: string, text: string, url: string, line: number|null }[]} */
  const first = [];
  const lines = kept.map((r) => {
    const text = cut(redactor.text(r.text), maxChars);
    const url = r.kind === 'network' ? r.url : redactor.url(r.url);
    if (first.length < 10) first.push({ level: r.level, text, url, line: r.line });
    /** @type {Record<string, unknown>} */
    const line = {
      at: new Date(r.at).toISOString(),
      kind: r.kind,
      level: r.level,
      text,
      url,
    };
    if (r.line !== null) line['line'] = r.line;
    if (r.column !== null) line['column'] = r.column;
    if (r.stack !== '') line['stack'] = cut(redactor.text(r.stack), maxChars);
    return JSON.stringify(line);
  });
  return {
    text: lines.length > 0 ? `${lines.join('\n')}\n` : '',
    errors,
    warnings,
    lines: lines.length,
    dropped: sorted.length - kept.length,
    first,
  };
}
