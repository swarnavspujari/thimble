// @ts-check
// media.json (output-format.md §7.7): every image, video, audio, font and download link, with size,
// type, dimensions, alt and where it appears. Duplicates by URL are merged.

import { LIMITS } from '../../shared/constants.js';

/**
 * @typedef {'image'|'background'|'icon'|'video'|'audio'|'poster'|'font'|'download'} MediaKind
 * @typedef {{ ref?: string, css?: string, section?: string }} MediaWhere
 * @typedef {Object} RawMediaItem   what the kit probe reports for one element
 * @property {string} url
 * @property {MediaKind} kind
 * @property {string} [type]
 * @property {[number, number]|null} [natural]
 * @property {[number, number]|null} [shown]
 * @property {string} [alt]
 * @property {string[]} [candidates]
 * @property {MediaWhere} [where]
 *
 * @typedef {Object} MediaItem
 * @property {string} url
 * @property {MediaKind} kind
 * @property {string} type
 * @property {number|null} bytes
 * @property {[number, number]|null} natural
 * @property {[number, number]|null} shown
 * @property {string} alt
 * @property {string[]} candidates
 * @property {MediaWhere|MediaWhere[]} where
 *
 * @typedef {import('./redact.js').Redactor} Redactor
 */

const KINDS = new Set(['image', 'background', 'icon', 'video', 'audio', 'poster', 'font', 'download']);

/** @param {string} url @returns {string} a type guessed from the extension, '' when unknown */
export function typeFromUrl(url) {
  const m = /\.([a-z0-9]{2,5})(?:$|[?#])/i.exec(url);
  const ext = (m?.[1] ?? '').toLowerCase();
  /** @type {Record<string, string>} */
  const types = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
    avif: 'image/avif', svg: 'image/svg+xml', ico: 'image/x-icon', mp4: 'video/mp4', webm: 'video/webm',
    mov: 'video/quicktime', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
    woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', pdf: 'application/pdf',
    zip: 'application/zip', csv: 'text/csv',
  };
  return types[ext] ?? '';
}

/** @param {unknown} v @returns {[number, number]|null} */
function pair(v) {
  if (!Array.isArray(v) || v.length !== 2) return null;
  const [a, b] = v;
  return typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)
    ? [Math.round(a), Math.round(b)] : null;
}

/**
 * @param {Object} input
 * @param {string} input.pageUrl              already redacted
 * @param {RawMediaItem[]} input.items          from the probe
 * @param {{ url: string, mimeType: string }[]} input.fontRequests  font files the page loaded
 * @param {Map<string, number>} input.sizes     bytes by URL (network or resource timing)
 * @param {Redactor} input.redactor
 * @param {number} [input.max]
 * @returns {{ json: { page: string, items: MediaItem[] }, counts: Record<MediaKind, number>,
 *   largestImages: MediaItem[], imageBytes: number, cut: number }}
 */
export function buildMedia(input) {
  const max = input.max ?? LIMITS.kitMaxMedia;
  /** @type {Map<string, MediaItem>} */
  const byUrl = new Map();
  /** @type {MediaItem[]} */
  const list = [];
  let cut = 0;
  const raw = [
    ...input.items,
    ...input.fontRequests.map((f) => /** @type {RawMediaItem} */ ({ url: f.url, kind: 'font', type: f.mimeType })),
  ];
  for (const it of raw) {
    if (!it || typeof it.url !== 'string' || it.url === '' || !KINDS.has(it.kind)) continue;
    const isData = it.url.startsWith('data:');
    const key = `${it.kind === 'font' ? 'font' : 'm'}|${it.url}`;
    const where = it.where ? cleanWhere(it.where, input.redactor) : null;
    const existing = byUrl.get(key);
    if (existing) {
      if (where) {
        existing.where = Array.isArray(existing.where) ? [...existing.where, where] : [existing.where, where];
      }
      if (!existing.alt && it.alt) existing.alt = input.redactor.text(String(it.alt));
      continue;
    }
    if (list.length >= max) {
      cut++;
      continue;
    }
    const url = isData ? it.url : input.redactor.url(it.url);
    /** @type {MediaItem} */
    const item = {
      url,
      kind: it.kind,
      type: typeof it.type === 'string' && it.type !== '' ? it.type : typeFromUrl(it.url),
      bytes: isData ? dataBytes(it.url) : (input.sizes.get(it.url) ?? null),
      natural: pair(it.natural),
      shown: pair(it.shown),
      alt: input.redactor.text(typeof it.alt === 'string' ? it.alt : ''),
      candidates: Array.isArray(it.candidates)
        ? it.candidates.filter((c) => typeof c === 'string').slice(0, 20).map((c) => input.redactor.url(c))
        : [],
      where: where ?? {},
    };
    byUrl.set(key, item);
    list.push(item);
  }
  /** @type {Record<MediaKind, number>} */
  const counts = { image: 0, background: 0, icon: 0, video: 0, audio: 0, poster: 0, font: 0, download: 0 };
  let imageBytes = 0;
  for (const item of list) {
    counts[item.kind]++;
    if (item.kind === 'image' || item.kind === 'background') imageBytes += item.bytes ?? 0;
  }
  const area = (/** @type {MediaItem} */ m) => (m.natural ? m.natural[0] * m.natural[1] : 0);
  const largestImages = list
    .filter((m) => m.kind === 'image')
    .sort((a, b) => (b.bytes ?? 0) - (a.bytes ?? 0) || area(b) - area(a))
    .slice(0, 20);
  return { json: { page: input.pageUrl, items: list }, counts, largestImages, imageBytes, cut };
}

/** @param {string} summary "data: image/png, 412 bytes" @returns {number|null} */
function dataBytes(summary) {
  const m = /, (\d+) bytes$/.exec(summary);
  return m ? Number(m[1]) : null;
}

/** @param {MediaWhere} w @param {Redactor} redactor @returns {MediaWhere} */
function cleanWhere(w, redactor) {
  /** @type {MediaWhere} */
  const out = {};
  if (typeof w.ref === 'string' && w.ref !== '') out.ref = w.ref;
  if (typeof w.css === 'string' && w.css !== '') out.css = w.css;
  if (typeof w.section === 'string' && w.section !== '') out.section = redactor.text(w.section);
  return out;
}
