// @ts-check
// loaded.har.json (HAR 1.2, output-format.md §7.5): from the full kit's network records, or from
// the page's resource timing (basic kit, and requests that finished before the kit started).

import { LIMITS } from '../../shared/constants.js';

/**
 * @typedef {import('./recorder.js').NetRequest} NetRequest
 * @typedef {import('./redact.js').Redactor} Redactor
 * @typedef {{ name: string, type: string, start: number, duration: number, transferSize: number,
 *   encodedBodySize: number, initiatorType: string }} TimingEntry
 * @typedef {'api'|'page'|'script'|'style'|'image'|'font'|'media'|'other'} LoadKind
 *
 * @typedef {Object} LoadedRow  one row of the "What the page loaded" summary in INDEX.md
 * @property {number} index
 * @property {string} method
 * @property {string} url        redacted
 * @property {number} status
 * @property {string} mimeType
 * @property {number|null} bytes
 * @property {boolean} body      a body is in the HAR
 * @property {LoadKind} kind
 * @property {number} startMs    wall time
 *
 * @typedef {Object} HarResult
 * @property {any} har
 * @property {LoadedRow[]} rows        every entry kept, in start order
 * @property {number} dropped          entries beyond LIMITS.kitMaxEntries
 * @property {Record<LoadKind, { n: number, bytes: number }>} byKind
 * @property {number} totalBytes
 * @property {{ cap: number, tooLarge: number }} bodiesLeftOut
 */

/** Order in which bodies are read (contracts 7.2 step 7). Images, media and fonts never. */
export const BODY_ORDER = Object.freeze(['XHR', 'Fetch', 'Document', 'Script', 'Stylesheet', 'Other']);

/** @param {string} mime @returns {boolean} text we keep as a body */
export function isTextMime(mime) {
  const m = String(mime ?? '').toLowerCase().split(';')[0]?.trim() ?? '';
  if (m === '') return false;
  if (m.startsWith('text/')) return true;
  return /(^|[/+])(json|xml|javascript|ecmascript|x-www-form-urlencoded|graphql|svg\+xml)($|[;+])/.test(m)
    || m.endsWith('+json') || m.endsWith('+xml');
}

/** @param {string} url @returns {string} lower-case extension of the path, '' when none */
function extensionOf(url) {
  try {
    const path = new URL(url).pathname;
    const m = /\.([a-z0-9]{1,6})$/i.exec(path);
    return m ? (m[1] ?? '').toLowerCase() : '';
  } catch {
    return '';
  }
}

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico', 'bmp']);
const FONT_EXT = new Set(['woff', 'woff2', 'ttf', 'otf', 'eot']);
const MEDIA_EXT = new Set(['mp4', 'webm', 'mov', 'mp3', 'ogg', 'wav', 'm4a', 'm3u8', 'ts']);

/**
 * @param {string} resourceType CDP ResourceType
 * @returns {LoadKind}
 */
export function kindOfType(resourceType) {
  switch (resourceType) {
    case 'XHR': case 'Fetch': return 'api';
    case 'Document': return 'page';
    case 'Script': return 'script';
    case 'Stylesheet': return 'style';
    case 'Image': return 'image';
    case 'Font': return 'font';
    case 'Media': return 'media';
    default: return 'other';
  }
}

/**
 * @param {TimingEntry} t
 * @returns {{ kind: LoadKind, resourceType: string }}
 */
export function kindOfTiming(t) {
  const ext = extensionOf(t.name);
  const it = t.initiatorType;
  if (it === 'xmlhttprequest' || it === 'fetch' || it === 'beacon') {
    return { kind: 'api', resourceType: it === 'fetch' ? 'Fetch' : it === 'beacon' ? 'Ping' : 'XHR' };
  }
  if (it === 'navigation' || it === 'iframe' || it === 'frame') return { kind: 'page', resourceType: 'Document' };
  if (FONT_EXT.has(ext)) return { kind: 'font', resourceType: 'Font' };
  if (IMAGE_EXT.has(ext) || it === 'img' || it === 'image') return { kind: 'image', resourceType: 'Image' };
  if (MEDIA_EXT.has(ext) || it === 'video' || it === 'audio') return { kind: 'media', resourceType: 'Media' };
  if (ext === 'css' || (it === 'link' && ext === '')) return { kind: 'style', resourceType: 'Stylesheet' };
  if (ext === 'js' || ext === 'mjs' || it === 'script') return { kind: 'script', resourceType: 'Script' };
  if (it === 'css') return { kind: 'image', resourceType: 'Image' };
  return { kind: 'other', resourceType: 'Other' };
}

/**
 * Which finished requests to read bodies for, in reading order.
 * @param {NetRequest[]} requests
 * @returns {NetRequest[]}
 */
export function bodyCandidates(requests) {
  /** @type {NetRequest[]} */
  const out = [];
  for (const type of BODY_ORDER) {
    for (const r of requests) {
      const t = BODY_ORDER.includes(r.resourceType) ? r.resourceType : 'Other';
      if (t !== type || !r.finished || r.failed !== null || r.redirectURL !== '' || !r.response) continue;
      if (kindOfType(r.resourceType) === 'image' || kindOfType(r.resourceType) === 'font'
        || kindOfType(r.resourceType) === 'media') continue;
      out.push(r);
    }
  }
  return out;
}

/**
 * Per-body and total caps on response bodies (output-format.md §7.10).
 * @param {number} [maxBody]
 * @param {number} [maxTotal]
 */
export function createBodyBudget(maxBody = LIMITS.kitMaxBodyBytes, maxTotal = LIMITS.kitMaxBodiesBytes) {
  let used = 0;
  return {
    /**
     * @param {string} text the body as returned
     * @param {boolean} base64 CDP base64Encoded
     * @param {string} mimeType
     * @returns {{ text: string|null, state: 'included'|'binary'|'too-large'|'cap' }}
     */
    take(text, base64, mimeType) {
      if (base64 || !isTextMime(mimeType)) return { text: null, state: 'binary' };
      const bytes = utf8Length(text);
      if (bytes > maxBody) return { text: null, state: 'too-large' };
      if (used + bytes > maxTotal) return { text: null, state: 'cap' };
      used += bytes;
      return { text, state: 'included' };
    },
    /**
     * A request body (POST data): counts against the same budget as response bodies.
     * @param {string} text
     * @returns {{ state: 'included'|'too-large'|'cap' }}
     */
    takeRequest(text) {
      const bytes = utf8Length(text);
      if (bytes > maxBody) return { state: 'too-large' };
      if (used + bytes > maxTotal) return { state: 'cap' };
      used += bytes;
      return { state: 'included' };
    },
    /** @returns {boolean} the total cap is reached: stop asking */
    full() { return used >= maxTotal; },
    get used() { return used; },
  };
}

/** @param {string} s @returns {number} UTF-8 byte length without allocating */
export function utf8Length(s) {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      n += 4;
      i++;
    } else n += 3;
  }
  return n;
}

/** @param {string} url @returns {{ name: string, value: string }[]} */
function queryString(url) {
  try {
    const u = new URL(url);
    /** @type {{ name: string, value: string }[]} */
    const out = [];
    u.searchParams.forEach((value, name) => out.push({ name, value }));
    return out;
  } catch {
    return [];
  }
}

/** @param {Record<string, number>|null} t CDP ResourceTiming @param {number} total ms */
function harTimings(t, total) {
  if (!t) return { blocked: -1, dns: -1, connect: -1, ssl: -1, send: 0, wait: Math.max(0, total), receive: 0 };
  /** @param {string} a @param {string} b @returns {number} */
  const span = (a, b) => {
    const x = t[a];
    const y = t[b];
    return typeof x === 'number' && typeof y === 'number' && x >= 0 && y >= 0 ? Math.max(0, y - x) : -1;
  };
  const send = Math.max(0, span('sendStart', 'sendEnd'));
  const headersEnd = typeof t['receiveHeadersEnd'] === 'number' ? t['receiveHeadersEnd'] : 0;
  const wait = Math.max(0, span('sendEnd', 'receiveHeadersEnd'));
  return {
    blocked: -1,
    dns: span('dnsStart', 'dnsEnd'),
    connect: span('connectStart', 'connectEnd'),
    ssl: span('sslStart', 'sslEnd'),
    send,
    wait,
    receive: Math.max(0, total - headersEnd),
  };
}

/** @param {string} protocol @returns {string} */
function httpVersion(protocol) {
  const p = String(protocol ?? '').toLowerCase();
  if (p === 'h2') return 'HTTP/2';
  if (p === 'h3' || p.startsWith('h3-')) return 'HTTP/3';
  if (p === 'http/1.0') return 'HTTP/1.0';
  if (p.startsWith('http/')) return 'HTTP/1.1';
  return p === '' ? 'HTTP/1.1' : p;
}

/** @returns {Record<LoadKind, { n: number, bytes: number }>} */
function emptyKinds() {
  return {
    api: { n: 0, bytes: 0 }, page: { n: 0, bytes: 0 }, script: { n: 0, bytes: 0 }, style: { n: 0, bytes: 0 },
    image: { n: 0, bytes: 0 }, font: { n: 0, bytes: 0 }, media: { n: 0, bytes: 0 }, other: { n: 0, bytes: 0 },
  };
}

/**
 * @param {Object} input
 * @param {NetRequest[]} input.requests      network records (full kit); [] in a basic kit
 * @param {TimingEntry[]} input.timing       resource timing of the page
 * @param {number} input.timeOrigin          performance.timeOrigin of the page (ms since the epoch)
 * @param {string} input.title
 * @param {string} input.pageUrl
 * @param {Date} input.startedAt
 * @param {string} input.version             Thimble version
 * @param {Redactor} input.redactor
 * @param {string} [input.topFrameId]
 * @param {number} [input.maxEntries]
 * @returns {HarResult}
 */
export function buildHar(input) {
  const { redactor } = input;
  const maxEntries = input.maxEntries ?? LIMITS.kitMaxEntries;
  /** @type {{ startMs: number, entry: any, row: Omit<LoadedRow, 'index'> }[]} */
  const items = [];
  const seen = new Set();

  for (const r of input.requests) {
    seen.add(r.url);
    const res = r.response;
    const total = r.end !== null && r.end >= r.start ? (r.end - r.start) * 1000 : 0;
    const body = r.body;
    const mime = res?.mimeType ?? '';
    const kind = kindOfType(r.resourceType);
    const state = body?.state ?? (kind === 'image' || kind === 'font' || kind === 'media' ? 'binary' : 'unavailable');
    /** @type {Record<string, unknown>} */
    const content = { size: body?.text != null ? utf8Length(body.text) : (r.encodedBytes ?? 0), mimeType: mime };
    if (body?.text != null) content['text'] = redactor.body(body.text, mime);
    const safeUrl = redactor.url(r.url);
    /** @type {Record<string, unknown>} */
    const request = {
      method: r.method,
      url: safeUrl,
      httpVersion: httpVersion(res?.protocol ?? ''),
      headers: redactor.headers(r.headers),
      queryString: queryString(safeUrl),
      cookies: [],
      headersSize: -1,
      bodySize: r.postData === null ? (r.postDataState === 'none' || r.postDataState === undefined ? 0 : -1) : utf8Length(r.postData),
    };
    if (r.postData === null && r.postDataState !== undefined && r.postDataState !== 'none' && r.postDataState !== 'included') {
      request['comment'] = `Thimble left out the request body (${r.postDataState}).`;
    }
    if (r.postData !== null) {
      const type = r.headers.find((h) => h.name.toLowerCase() === 'content-type')?.value ?? '';
      request['postData'] = { mimeType: type, text: redactor.body(r.postData, type) };
    }
    const entry = {
      pageref: 'page_1',
      startedDateTime: new Date(r.wallTime).toISOString(),
      time: Math.round(total * 1000) / 1000,
      request,
      response: {
        status: res?.status ?? 0,
        statusText: res?.statusText ?? (r.failed ?? ''),
        httpVersion: httpVersion(res?.protocol ?? ''),
        headers: redactor.headers(res?.headers ?? []),
        cookies: [],
        content,
        redirectURL: redactor.url(r.redirectURL),
        headersSize: -1,
        bodySize: r.encodedBytes ?? -1,
      },
      cache: {},
      timings: harTimings(res?.timing ?? null, total),
      _thimble: {
        resourceType: r.resourceType,
        source: 'network',
        frame: input.topFrameId !== undefined && r.frameId !== '' && r.frameId !== input.topFrameId ? 'child' : 'top',
        body: state,
        ...(r.failed !== null ? { error: r.failed } : {}),
      },
    };
    items.push({
      startMs: r.wallTime,
      entry,
      row: {
        method: r.method, url: safeUrl, status: res?.status ?? 0, mimeType: mime,
        bytes: r.encodedBytes, body: state === 'included', kind, startMs: r.wallTime,
      },
    });
  }

  for (const t of input.timing) {
    if (seen.has(t.name)) continue;
    seen.add(t.name);
    const { kind, resourceType } = kindOfTiming(t);
    const startMs = Math.round(input.timeOrigin + t.start);
    const url = redactor.url(t.name);
    const bytes = t.transferSize > 0 ? t.transferSize : t.encodedBodySize > 0 ? t.encodedBodySize : null;
    const entry = {
      pageref: 'page_1',
      startedDateTime: new Date(startMs).toISOString(),
      time: Math.round(t.duration * 1000) / 1000,
      request: {
        method: 'GET', url, httpVersion: 'HTTP/1.1', headers: [], queryString: queryString(url), cookies: [],
        headersSize: -1, bodySize: 0,
      },
      response: {
        status: 0, statusText: '', httpVersion: 'HTTP/1.1', headers: [], cookies: [],
        content: { size: t.encodedBodySize > 0 ? t.encodedBodySize : 0, mimeType: '' },
        redirectURL: '', headersSize: -1, bodySize: bytes ?? -1,
      },
      cache: {},
      timings: { blocked: -1, dns: -1, connect: -1, ssl: -1, send: 0, wait: Math.max(0, t.duration), receive: 0 },
      _thimble: { resourceType, source: 'timing', frame: 'top', body: 'not-recorded' },
    };
    items.push({
      startMs, entry,
      row: { method: 'GET', url, status: 0, mimeType: '', bytes, body: false, kind, startMs },
    });
  }

  items.sort((a, b) => a.startMs - b.startMs);
  const kept = items.slice(0, maxEntries);
  const dropped = items.length - kept.length;
  const byKind = emptyKinds();
  let totalBytes = 0;
  let cap = 0;
  let tooLarge = 0;
  const rows = kept.map((item, i) => {
    const k = byKind[item.row.kind];
    k.n++;
    k.bytes += item.row.bytes ?? 0;
    totalBytes += item.row.bytes ?? 0;
    const state = item.entry._thimble.body;
    if (state === 'cap') cap++;
    if (state === 'too-large') tooLarge++;
    return { index: i + 1, ...item.row };
  });

  /** @type {Record<string, unknown>} */
  const log = {
    version: '1.2',
    creator: { name: 'Thimble', version: input.version },
    pages: [{
      id: 'page_1',
      title: redactor.text(input.title),
      startedDateTime: input.startedAt.toISOString(),
      pageTimings: {},
    }],
    entries: kept.map((item) => item.entry),
  };
  if (dropped > 0) {
    log['comment'] = `Thimble kept the first ${maxEntries} requests and left out ${dropped} more.`;
  }
  return { har: { log }, rows, dropped, byKind, totalBytes, bodiesLeftOut: { cap, tooLarge } };
}
