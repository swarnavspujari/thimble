// @ts-check
// Builds every file of the kit from one capture (output-format.md §7), applies redaction and the
// size caps, and returns the files in zip order plus the numbers the Done screen and the clipboard
// index show. Pure: the kit page compresses and zips the result.

import { KIT_FILES, LIMITS } from '../../shared/constants.js';
import { buildErrorsJsonl, networkErrors } from './errors-log.js';
import { formatBytes, formatCount, kitZipName } from './format.js';
import { buildHar, utf8Length } from './har.js';
import { buildIndexMd } from './index-md.js';
import { buildMedia } from './media.js';
import { axToOutline, outlineExcerpt, renderOutline } from './outline.js';
import { createRedactor, totalHidden } from './redact.js';
import { buildStorageKeys } from './storage-keys.js';
import { buildStyles } from './styles.js';

/**
 * @typedef {import('../../shared/settings.js').KitChoices} KitChoices
 * @typedef {import('./recorder.js').NetRequest} NetRequest
 * @typedef {import('./recorder.js').ErrorRecord} ErrorRecord
 * @typedef {import('./outline.js').OutlineNode} OutlineNode
 * @typedef {import('./outline.js').RefInfo} RefInfo
 * @typedef {import('./media.js').RawMediaItem} RawMediaItem
 * @typedef {import('./media.js').MediaKind} MediaKind
 * @typedef {import('./storage-keys.js').ProbeStorage} ProbeStorage
 * @typedef {import('./storage-keys.js').CookieName} CookieName
 * @typedef {import('./har.js').TimingEntry} TimingEntry
 *
 * What src/page/kit-probe.js returns (contracts 5.7, plus outline, text and frames).
 * @typedef {Object} KitProbe
 * @property {string} title
 * @property {string} url
 * @property {string} lang
 * @property {import('../../shared/types.js').FrameSnapshot|null} snapshot   null when snapshot.js is not there
 * @property {string} text            the page's visible text (used only when there is no snapshot)
 * @property {string} html            serialized page, structural secrets already replaced when redact
 * @property {boolean} htmlCut
 * @property {number} htmlHidden      values the probe replaced in page.html (form fields, csrf, nonces)
 * @property {OutlineNode[]} outline
 * @property {RefInfo[]} refs
 * @property {RawMediaItem[]} media
 * @property {ProbeStorage} storage
 * @property {unknown} styles
 * @property {TimingEntry[]} timing
 * @property {number} timeOrigin
 * @property {{ userAgent: string, viewport: { width: number, height: number, scrollX: number, scrollY: number, dpr: number } }} env
 * @property {{ url: string, title: string, crossOrigin: boolean }[]} frames
 * @property {number} parts           outline nodes (checklist count)
 * @property {[number, number, number, number][]} [secretBoxes]  boxes of secret fields (page CSS px)
 *
 * @typedef {Object} KitCapture
 * @property {boolean} full
 * @property {KitChoices} choices
 * @property {boolean} hideSecrets
 * @property {boolean} reloaded
 * @property {Date} at
 * @property {string} version
 * @property {{ url: string, title: string }} tab
 * @property {KitProbe|null} probe
 * @property {string} cleanText        clean text (front matter excluded); '' when none
 * @property {number} cleanTextHidden  secrets the text engine already hid in it
 * @property {[string, string][]} facts
 * @property {NetRequest[]} requests   full kit only
 * @property {ErrorRecord[]} errors    full kit only
 * @property {CookieName[]|null} cookies   names only; null in a basic kit
 * @property {{ url: string, title: string, nodes: unknown[] }[]} axFrames
 * @property {{ bytes: Uint8Array, width: number, height: number, whole: boolean, cut: boolean, cssWidth?: number }|null} screenshot
 * @property {string[]} notes          "Not included" lines from the capture
 *
 * @typedef {{ name: string, bytes: Uint8Array, store: boolean }} KitFile
 *
 * @typedef {Object} KitSummary
 * @property {string} zipName
 * @property {string[]} files
 * @property {{ total: number, apiCalls: number, bytes: number }|null} requests
 * @property {Record<MediaKind, number>|null} media
 * @property {{ errors: number, warnings: number }|null} errors
 * @property {number} hidden
 * @property {boolean} hideSecrets
 * @property {boolean} full
 * @property {string} title
 * @property {string} url              redacted
 */

/** @param {string} url @returns {string} */
function hostOf(url) {
  try {
    return new URL(url).host;
  } catch {
    return 'another site';
  }
}

/**
 * Drops response bodies, largest first, until the kit's raw size fits the zip cap.
 * @param {NetRequest[]} requests
 * @param {number} otherBytes everything else in the kit
 * @param {number} cap
 * @returns {number} bodies dropped
 */
export function fitBodies(requests, otherBytes, cap) {
  const withBodies = requests.filter((r) => r.body?.text != null);
  let total = otherBytes + withBodies.reduce((s, r) => s + utf8Length(r.body?.text ?? ''), 0);
  if (total <= cap) return 0;
  withBodies.sort((a, b) => (b.body?.text?.length ?? 0) - (a.body?.text?.length ?? 0));
  let dropped = 0;
  for (const r of withBodies) {
    if (total <= cap) break;
    total -= utf8Length(r.body?.text ?? '');
    r.body = { text: null, state: 'cap' };
    dropped++;
  }
  return dropped;
}

/**
 * @param {KitCapture} cap
 * @param {{ maxZipBytes?: number }} [limits]
 * @returns {{ files: KitFile[], summary: KitSummary }}
 */
export function assembleKit(cap, limits = {}) {
  const enc = new TextEncoder();
  const redactor = createRedactor(cap.hideSecrets);
  const probe = cap.probe;
  const ch = cap.choices;
  const notes = [...cap.notes];
  const pageUrl = probe?.url || cap.tab.url;
  const title = probe?.title || cap.tab.title;
  const safePageUrl = redactor.url(pageUrl);
  /** @type {Map<string, Uint8Array>} */
  const made = new Map();

  // page.html first: its size counts against the zip cap.
  /** @type {Uint8Array|null} */
  let htmlBytes = null;
  if (ch.html && probe) {
    redactor.addForms(probe.htmlHidden);
    htmlBytes = enc.encode(redactor.html(probe.html));
    if (probe.htmlCut) notes.push(`The page as it looks now: cut at ${formatBytes(LIMITS.kitMaxHtmlBytes)}.`);
  }
  const screenshotBytes = ch.screenshot && cap.screenshot ? cap.screenshot.bytes : null;

  // Bodies: drop largest first when the whole kit would pass the zip cap.
  if (ch.requests && cap.full) {
    const other = (htmlBytes?.length ?? 0) + (screenshotBytes?.length ?? 0) + utf8Length(cap.cleanText) * 2
      + 4_000_000; // outline, media, styles, headers: a generous allowance
    const dropped = fitBodies(cap.requests, other, limits.maxZipBytes ?? LIMITS.kitMaxZipBytes);
    if (dropped > 0) notes.push(`${formatCount(dropped)} response bodies, so the zip stays under ${formatBytes(LIMITS.kitMaxZipBytes)}.`);
  }

  // Outline (also used by INDEX.md).
  /** @type {string|null} */
  let outlineText = null;
  if (ch.outline && probe) {
    /** @type {OutlineNode[]} */
    const roots = [...probe.outline];
    for (const f of cap.axFrames) {
      const kids = axToOutline(f.nodes);
      roots.push({ role: 'iframe', name: f.title || undefined, note: `cross-origin, from ${hostOf(f.url)}`, kids });
    }
    const outline = renderOutline(roots, probe.refs, redactor);
    outlineText = outline.text;
    if (outline.cut) notes.push('How the page is built: cut at 20,000 lines.');
    made.set(KIT_FILES.outline, enc.encode(outline.text));
  }
  if (htmlBytes) made.set(KIT_FILES.html, htmlBytes);

  // Requests.
  /** @type {import('./har.js').HarResult|null} */
  let har = null;
  if (ch.requests) {
    const topFrame = cap.requests.find((r) => r.resourceType === 'Document')?.frameId;
    har = buildHar({
      requests: cap.full ? cap.requests : [],
      timing: probe?.timing ?? [],
      timeOrigin: probe?.timeOrigin ?? cap.at.getTime(),
      title,
      pageUrl,
      startedAt: cap.at,
      version: cap.version,
      redactor,
      ...(topFrame !== undefined ? { topFrameId: topFrame } : {}),
    });
    if (har.dropped > 0) notes.push(`What the page loaded: ${formatCount(har.dropped)} requests after the first ${formatCount(LIMITS.kitMaxEntries)}.`);
    if (har.bodiesLeftOut.cap > 0) notes.push(`What the page loaded: ${formatCount(har.bodiesLeftOut.cap)} response bodies after the ${formatBytes(LIMITS.kitMaxBodiesBytes)} limit (marked "cap" in the HAR).`);
    if (har.bodiesLeftOut.tooLarge > 0) notes.push(`What the page loaded: ${formatCount(har.bodiesLeftOut.tooLarge)} response bodies larger than ${formatBytes(LIMITS.kitMaxBodyBytes)} (marked "too-large").`);
    made.set(KIT_FILES.requests, enc.encode(`${JSON.stringify(har.har, null, 1)}\n`));
  }

  // Errors (full kit only).
  /** @type {ReturnType<typeof buildErrorsJsonl>|null} */
  let errors = null;
  if (ch.errors && cap.full) {
    errors = buildErrorsJsonl([...cap.errors, ...networkErrors(cap.requests, redactor)], redactor);
    if (errors.dropped > 0) notes.push(`Errors on the page: ${formatCount(errors.dropped)} lines after the first ${formatCount(LIMITS.kitMaxErrors)}.`);
    made.set(KIT_FILES.errors, enc.encode(errors.text));
  } else if (ch.errors && !cap.full) {
    notes.push('Page errors: needs page access (basic kit).');
  }

  // Media.
  /** @type {ReturnType<typeof buildMedia>|null} */
  let media = null;
  if (ch.media && probe) {
    /** @type {Map<string, number>} */
    const sizes = new Map();
    for (const t of probe.timing) {
      const b = t.transferSize > 0 ? t.transferSize : t.encodedBodySize;
      if (b > 0) sizes.set(t.name, b);
    }
    for (const r of cap.requests) if (r.encodedBytes) sizes.set(r.url, r.encodedBytes);
    const fontRequests = cap.full
      ? cap.requests.filter((r) => r.resourceType === 'Font').map((r) => ({ url: r.url, mimeType: r.response?.mimeType ?? '' }))
      : probe.timing.filter((t) => /\.(woff2?|ttf|otf|eot)(?:$|[?#])/i.test(t.name)).map((t) => ({ url: t.name, mimeType: '' }));
    media = buildMedia({ pageUrl: safePageUrl, items: probe.media, fontRequests, sizes, redactor });
    if (media.cut > 0) notes.push(`Images, videos and files: ${formatCount(media.cut)} items after the first ${formatCount(LIMITS.kitMaxMedia)}.`);
    made.set(KIT_FILES.media, enc.encode(`${JSON.stringify(media.json, null, 1)}\n`));
  }

  // Storage names.
  if (ch.storageKeys) {
    const storage = buildStorageKeys(probe?.storage ?? null, cap.full ? cap.cookies ?? [] : null);
    redactor.addStorage(storage.values);
    if (!cap.full) notes.push('Cookie names: needs page access (basic kit).');
    made.set(KIT_FILES.storageKeys, enc.encode(`${JSON.stringify(storage.json, null, 1)}\n`));
  }

  if (ch.styles && probe) {
    made.set(KIT_FILES.styles, enc.encode(`${JSON.stringify(buildStyles(probe.styles, redactor), null, 1)}\n`));
  }

  if (ch.screenshot) {
    if (screenshotBytes && cap.screenshot) {
      made.set(KIT_FILES.screenshot, screenshotBytes);
      if (cap.screenshot.cut) notes.push(`Screenshot: only the top ${formatCount(LIMITS.kitScreenshotMaxHeight)} px of the page.`);
    }
  }

  // Frames Thimble could not read.
  for (const f of probe?.frames ?? []) {
    if (!f.crossOrigin) continue;
    if (cap.axFrames.some((a) => a.url === f.url)) continue;
    notes.push(`Embedded part from ${hostOf(f.url)}: Thimble can't read it.`);
  }

  // Not chosen.
  /** @type {[keyof KitChoices, string][]} */
  const labels = [
    ['text', 'The clean text'], ['outline', 'How the page is built'], ['html', 'The page as it looks now'],
    ['requests', 'What the page loaded'], ['errors', 'Errors on the page'], ['media', 'Images, videos and files'],
    ['storageKeys', 'Cookie and storage names'], ['styles', 'Fonts and colours'], ['screenshot', 'Screenshot'],
  ];
  for (const [key, label] of labels) if (!ch[key]) notes.unshift(`${label}: not chosen.`);

  const cleanText = ch.text ? redactor.text(cap.cleanText) : null;
  if (cap.hideSecrets && ch.text) redactor.counts.text += Math.max(0, cap.cleanTextHidden);

  const files = /** @type {string[]} */ (Object.values(KIT_FILES)).filter((n) => n === KIT_FILES.index || made.has(n));
  const apiCalls = har ? har.rows.filter((r) => r.kind === 'api').length : 0;
  const indexText = buildIndexMd({
    title,
    url: safePageUrl,
    at: cap.at,
    full: cap.full,
    reloaded: cap.reloaded,
    lang: probe?.lang ?? '',
    viewport: probe ? { width: probe.env.viewport.width, height: probe.env.viewport.height, dpr: probe.env.viewport.dpr } : null,
    userAgent: probe?.env.userAgent ?? '',
    facts: cap.facts.map(([k, v]) => [k, redactor.text(v)]),
    files,
    hideSecrets: cap.hideSecrets,
    requests: har ? { rows: har.rows, byKind: har.byKind, total: har.rows.length, totalBytes: har.totalBytes, apiCalls } : null,
    media: media ? { counts: media.counts, largestImages: media.largestImages, imageBytes: media.imageBytes } : null,
    errors: errors ? { errors: errors.errors, warnings: errors.warnings, first: errors.first } : null,
    outlineExcerpt: outlineText !== null ? outlineExcerpt(outlineText, LIMITS.kitIndexOutlineLines) : null,
    cleanText,
    screenshot: made.has(KIT_FILES.screenshot) && cap.screenshot
      ? { width: cap.screenshot.width, height: cap.screenshot.height, whole: cap.screenshot.whole } : null,
    hidden: redactor.counts,
    notIncluded: notes,
  });

  /** @type {KitFile[]} */
  const out = [{ name: KIT_FILES.index, bytes: enc.encode(indexText), store: false }];
  for (const name of files) {
    if (name === KIT_FILES.index) continue;
    const bytes = made.get(name);
    if (bytes) out.push({ name, bytes, store: name === KIT_FILES.screenshot });
  }
  return {
    files: out,
    summary: {
      zipName: kitZipName(pageUrl, cap.at),
      files,
      requests: har ? { total: har.rows.length, apiCalls, bytes: har.totalBytes } : null,
      media: media ? media.counts : null,
      errors: errors ? { errors: errors.errors, warnings: errors.warnings } : null,
      hidden: totalHidden(redactor.counts),
      hideSecrets: cap.hideSecrets,
      full: cap.full,
      title,
      url: safePageUrl,
    },
  };
}
