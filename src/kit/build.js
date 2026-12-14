// @ts-check
// Packs the kit files into one zip Blob: raw deflate through CompressionStream for every file but
// the screenshot, which is stored (output-format.md §7.2). src/lib/kit/zip.js stays pure.

import { crc32 } from '../lib/kit/crc32.js';
import { METHOD_DEFLATE, METHOD_STORE, buildZip } from '../lib/kit/zip.js';

/**
 * @param {Uint8Array} bytes
 * @returns {Promise<Uint8Array>} raw deflate
 */
export async function deflateRaw(bytes) {
  const stream = new Blob([/** @type {BlobPart} */ (bytes)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * @param {import('../lib/kit/assemble.js').KitFile[]} files in zip order
 * @param {Date} when
 * @returns {Promise<Blob>}
 */
export async function packZip(files, when) {
  /** @type {import('../lib/kit/zip.js').ZipEntry[]} */
  const entries = [];
  for (const f of files) {
    const data = f.store ? f.bytes : await deflateRaw(f.bytes);
    entries.push({
      name: f.name,
      method: f.store ? METHOD_STORE : METHOD_DEFLATE,
      data,
      crc: crc32(f.bytes),
      size: f.bytes.length,
    });
  }
  return new Blob(/** @type {BlobPart[]} */ (buildZip(entries, when)), { type: 'application/zip' });
}
