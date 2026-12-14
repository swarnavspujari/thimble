// @ts-check
// Safe file names for downloads (threat model TH14).

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)$/;

/**
 * @param {string} s
 * @returns {string} lowercase ASCII words joined by hyphens
 */
function slugPart(s) {
  return String(s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * File-name slug: lowercase ASCII, hyphens, ≤ 60 chars, never empty, never starts with a dot or a
 * hyphen, never a Windows device name.
 * @param {string} title
 * @param {string} [host]
 * @returns {string}
 */
export function fileSlug(title, host) {
  let slug = slugPart(title);
  if (!slug) slug = slugPart(String(host ?? '').replace(/^www\./, ''));
  if (!slug) slug = 'page';
  if (slug.length > 60) {
    slug = slug.slice(0, 60);
    const cut = slug.lastIndexOf('-');
    if (cut >= 30) slug = slug.slice(0, cut);
    slug = slug.replace(/-+$/, '');
  }
  if (RESERVED.test(slug)) slug += '-page';
  return slug;
}
