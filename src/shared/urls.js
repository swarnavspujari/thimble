// @ts-check
// Which tab URLs Thimble may read: classifyUrl.

const RESTRICTED_PROTOCOLS = new Set([
  'chrome:', 'chrome-extension:', 'chrome-untrusted:', 'devtools:', 'edge:', 'brave:',
  'view-source:', 'about:', 'data:', 'javascript:', 'blob:', 'filesystem:',
]);

/**
 * @param {string|undefined} url  tab.url (undefined when Chrome hides it)
 * @param {boolean} fileAccess    chrome.extension.isAllowedFileSchemeAccess()
 * @returns {null | 'E_NO_PAGE' | 'E_RESTRICTED_PAGE' | 'E_WEB_STORE' | 'E_FILE_ACCESS'}
 * Rules, first match wins:
 *  - no url, about:blank, chrome://newtab, chrome-search:, edge://newtab   → E_NO_PAGE
 *  - protocol chrome:, chrome-extension:, chrome-untrusted:, devtools:, edge:, brave:,
 *    view-source:, about:, data:, javascript:, blob: (top level), filesystem:  → E_RESTRICTED_PAGE
 *  - host chromewebstore.google.com, or host chrome.google.com with a path starting /webstore,
 *    or host microsoftedge.microsoft.com with a path starting /addons            → E_WEB_STORE
 *  - protocol file: and !fileAccess                                              → E_FILE_ACCESS
 *  - protocol http: or https: or file:                                           → null
 *  - anything else                                                               → E_RESTRICTED_PAGE
 * Pure. Uses new URL(); an unparsable URL → E_RESTRICTED_PAGE.
 */
export function classifyUrl(url, fileAccess) {
  if (typeof url !== 'string' || url.trim() === '') return 'E_NO_PAGE';
  /** @type {URL} */
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return 'E_RESTRICTED_PAGE';
  }
  const { protocol, hostname, pathname } = parsed;
  if (protocol === 'about:' && pathname === 'blank') return 'E_NO_PAGE';
  if (protocol === 'chrome-search:') return 'E_NO_PAGE';
  if ((protocol === 'chrome:' || protocol === 'edge:') && hostname === 'newtab') return 'E_NO_PAGE';
  if (RESTRICTED_PROTOCOLS.has(protocol)) return 'E_RESTRICTED_PAGE';
  if (hostname === 'chromewebstore.google.com') return 'E_WEB_STORE';
  if (hostname === 'chrome.google.com' && pathname.startsWith('/webstore')) return 'E_WEB_STORE';
  if (hostname === 'microsoftedge.microsoft.com' && pathname.startsWith('/addons')) {
    return 'E_WEB_STORE';
  }
  if (protocol === 'file:') return fileAccess ? null : 'E_FILE_ACCESS';
  if (protocol === 'http:' || protocol === 'https:') return null;
  return 'E_RESTRICTED_PAGE';
}
