// @ts-check
// Zip writer (pure): packs entries that are already stored or raw-deflated. No ZIP64, no extra
// fields, no comments; UTF-8 names (output-format.md §7.2).

export const METHOD_STORE = 0;
export const METHOD_DEFLATE = 8;

/** General purpose flag bit 11: names are UTF-8. */
const FLAG_UTF8 = 0x0800;
const MAX_U32 = 0xffffffff;

/**
 * @typedef {Object} ZipEntry
 * @property {string} name     entry name (a KIT_FILES constant; never page data)
 * @property {0|8} method      METHOD_STORE or METHOD_DEFLATE
 * @property {Uint8Array} data the bytes as written: raw for STORE, raw deflate for DEFLATE
 * @property {number} crc      CRC-32 of the uncompressed bytes
 * @property {number} size     uncompressed size in bytes
 */

/**
 * DOS date and time of a local time (2-second resolution, years 1980 to 2107).
 * @param {Date} date
 * @returns {{ time: number, date: number }}
 */
export function dosDateTime(date) {
  const year = Math.min(Math.max(date.getFullYear(), 1980), 2107);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * @param {ZipEntry[]} entries in the order they go into the zip
 * @param {Date} when the kit's time, used for every entry
 * @returns {Uint8Array[]} the zip, as parts to concatenate (or pass to a Blob)
 * @throws {RangeError} when the zip would need ZIP64 (more than 4 GiB or 65,535 entries)
 */
export function buildZip(entries, when) {
  const encoder = new TextEncoder();
  const { time, date } = dosDateTime(when);
  /** @type {Uint8Array[]} */
  const parts = [];
  /** @type {Uint8Array[]} */
  const central = [];
  let offset = 0;
  if (entries.length > 0xffff) throw new RangeError('too many zip entries');

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    if (entry.data.length > MAX_U32 || entry.size > MAX_U32) throw new RangeError('zip entry too large');

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed: 2.0
    lv.setUint16(6, FLAG_UTF8, true);
    lv.setUint16(8, entry.method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, entry.crc >>> 0, true);
    lv.setUint32(18, entry.data.length, true);
    lv.setUint32(22, entry.size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);

    const head = new Uint8Array(46 + name.length);
    const cv = new DataView(head.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by: 2.0, MS-DOS
    cv.setUint16(6, 20, true);
    cv.setUint16(8, FLAG_UTF8, true);
    cv.setUint16(10, entry.method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, entry.crc >>> 0, true);
    cv.setUint32(20, entry.data.length, true);
    cv.setUint32(24, entry.size, true);
    cv.setUint16(28, name.length, true);
    // 30 extra length, 32 comment length, 34 disk, 36 internal attrs, 38 external attrs: 0
    cv.setUint32(42, offset, true);
    head.set(name, 46);

    parts.push(local, entry.data);
    central.push(head);
    offset += local.length + entry.data.length;
    if (offset > MAX_U32) throw new RangeError('zip too large');
  }

  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  return [...parts, ...central, end];
}

/** @param {Uint8Array[]} parts @returns {number} */
export function partsLength(parts) {
  return parts.reduce((sum, part) => sum + part.length, 0);
}
