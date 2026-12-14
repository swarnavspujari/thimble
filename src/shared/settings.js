// @ts-check
// Settings and kit-checklist choices: defaults, normalization and render options.

/**
 * @typedef {Object} Settings
 * @property {1} v
 * @property {boolean} copyOnOpen   clicking the Thimble button copies the page at once
 * @property {boolean} links
 * @property {boolean} images
 * @property {boolean} frontMatter  "Page facts at the top"
 * @property {boolean} hideSecrets
 * @property {boolean} showToast    message in the page after every copy
 * @property {boolean} toastStays   keep the message until it is closed
 */
export const DEFAULT_SETTINGS = Object.freeze({
  v: 1, copyOnOpen: true, links: true, images: true, frontMatter: true,
  hideSecrets: true, showToast: true, toastStays: false,
});

/**
 * Remembered checklist of the kit page. hideSecrets is not here: it starts on every time.
 * @typedef {Object} KitChoices
 * @property {1} v
 * @property {boolean} text @property {boolean} outline @property {boolean} html
 * @property {boolean} requests @property {boolean} errors @property {boolean} media
 * @property {boolean} storageKeys @property {boolean} styles @property {boolean} screenshot
 * @property {boolean} reload
 */
export const DEFAULT_KIT_CHOICES = Object.freeze({
  v: 1, text: true, outline: true, html: true, requests: true, errors: true, media: true,
  storageKeys: true, styles: true, screenshot: true, reload: false,
});

/**
 * Copies the boolean keys of `defaults` from `raw`; anything else takes the default.
 * @param {Readonly<Record<string, unknown>>} defaults
 * @param {unknown} raw
 * @returns {Record<string, unknown>}
 */
function pickBooleans(defaults, raw) {
  const source = raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? /** @type {Record<string, unknown>} */ (raw)
    : {};
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, fallback] of Object.entries(defaults)) {
    if (key === 'v') out[key] = 1;
    else out[key] = Object.hasOwn(source, key) && typeof source[key] === 'boolean' ? source[key] : fallback;
  }
  return out;
}

/**
 * Unknown keys dropped, wrong types replaced by the default. Never throws.
 * @param {unknown} raw
 * @returns {Settings}
 */
export function normalizeSettings(raw) {
  return /** @type {Settings} */ (pickBooleans(DEFAULT_SETTINGS, raw));
}

/**
 * @param {unknown} raw
 * @returns {KitChoices}
 */
export function normalizeKitChoices(raw) {
  return /** @type {KitChoices} */ (pickBooleans(DEFAULT_KIT_CHOICES, raw));
}

/** @param {Settings} s @returns {import('./types.js').RenderOptions} */
export function renderOptionsFrom(s) {
  return { links: s.links, images: s.images, frontMatter: s.frontMatter, hideSecrets: s.hideSecrets };
}
