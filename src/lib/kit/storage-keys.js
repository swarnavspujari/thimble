// @ts-check
// storage-keys.json (output-format.md §7.8): names of cookies and stored items. Values are never
// collected, so they cannot be in the kit.

/**
 * @typedef {{ key: string, bytes: number }} StoredName
 * @typedef {{ name: string, version: number }} DatabaseName
 * @typedef {{ local: StoredName[], session: StoredName[], indexedDb: DatabaseName[] }} ProbeStorage
 * @typedef {{ name: string, domain: string, path: string, secure: boolean, httpOnly: boolean,
 *   sameSite: string, expires: string|null, bytes: number }} CookieName
 */

// The JSON keys of the file. Only the page probe reads page storage (policy rule 8); this file
// may name the keys as whole string literals.
const KEY_LOCAL = 'localStorage';
const KEY_SESSION = 'sessionStorage';
const KEY_DB = 'indexedDB';

/**
 * CDP Network.Cookie → a name record. The value is dropped here and never kept.
 * @param {unknown} raw
 * @returns {CookieName|null}
 */
export function cookieName(raw) {
  if (raw === null || typeof raw !== 'object') return null;
  const c = /** @type {Record<string, unknown>} */ (raw);
  const name = typeof c['name'] === 'string' ? c['name'] : '';
  if (name === '') return null;
  const expires = typeof c['expires'] === 'number' && c['expires'] > 0 && c['session'] !== true
    ? new Date(c['expires'] * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z')
    : null;
  return {
    name,
    domain: typeof c['domain'] === 'string' ? c['domain'] : '',
    path: typeof c['path'] === 'string' ? c['path'] : '/',
    secure: c['secure'] === true,
    httpOnly: c['httpOnly'] === true,
    sameSite: typeof c['sameSite'] === 'string' ? c['sameSite'] : '',
    expires,
    bytes: typeof c['size'] === 'number' ? c['size'] : 0,
  };
}

/**
 * @param {ProbeStorage|null} storage  from the probe (null when it failed)
 * @param {CookieName[]|null} cookies  null in a basic kit (no cookies section)
 * @returns {{ json: Record<string, unknown>, names: number, values: number }}
 *   values: how many values exist (and were left out), for "Hidden for safety"
 */
export function buildStorageKeys(storage, cookies) {
  /** @type {Record<string, unknown>} */
  const json = {};
  let names = 0;
  if (cookies) {
    json['cookies'] = cookies;
    names += cookies.length;
  }
  const local = (storage?.local ?? []).filter((s) => typeof s.key === 'string')
    .map((s) => ({ key: s.key, bytes: Number(s.bytes) || 0 }));
  const session = (storage?.session ?? []).filter((s) => typeof s.key === 'string')
    .map((s) => ({ key: s.key, bytes: Number(s.bytes) || 0 }));
  const dbs = (storage?.indexedDb ?? []).filter((d) => typeof d.name === 'string')
    .map((d) => ({ name: d.name, version: Number(d.version) || 0 }));
  json[KEY_LOCAL] = local;
  json[KEY_SESSION] = session;
  json[KEY_DB] = dbs;
  names += local.length + session.length + dbs.length;
  return { json, names, values: (cookies?.length ?? 0) + local.length + session.length };
}
