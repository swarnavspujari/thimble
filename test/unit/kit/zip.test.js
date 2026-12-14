// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import zlib from 'node:zlib';
import { crc32 } from '../../../src/lib/kit/crc32.js';
import { METHOD_DEFLATE, METHOD_STORE, buildZip, dosDateTime } from '../../../src/lib/kit/zip.js';

/** @param {Uint8Array[]} parts */
const concat = (parts) => Buffer.concat(parts.map((p) => Buffer.from(p)));

/**
 * Reads a zip through its central directory.
 * @param {Buffer} buf
 */
function readZip(buf) {
  const endAt = buf.length - 22;
  assert.equal(buf.readUInt32LE(endAt), 0x06054b50, 'end of central directory signature');
  const count = buf.readUInt16LE(endAt + 10);
  const cdSize = buf.readUInt32LE(endAt + 12);
  let p = buf.readUInt32LE(endAt + 16);
  assert.equal(p + cdSize, endAt, 'central directory ends where the end record starts');
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const time = buf.readUInt16LE(p + 12);
    const date = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nlen).toString('utf8');
    assert.equal(xlen, 0, 'no extra fields');
    assert.equal(clen, 0, 'no comments');
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    assert.equal(buf.readUInt16LE(local + 6), flags, 'local flags match');
    assert.equal(buf.readUInt32LE(local + 14), crc, 'local CRC matches');
    const lnlen = buf.readUInt16LE(local + 26);
    const lxlen = buf.readUInt16LE(local + 28);
    const dataAt = local + 30 + lnlen + lxlen;
    const data = buf.subarray(dataAt, dataAt + csize);
    entries.push({ name, flags, method, time, date, crc, size, data });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

test('crc32 matches the standard check value and zlib', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  assert.equal(crc32(new Uint8Array()), 0);
  const bytes = new Uint8Array(70_000).map((_, i) => (i * 31) & 0xff);
  assert.equal(crc32(bytes), zlib.crc32(bytes));
  // chunked input gives the same value
  assert.equal(crc32(bytes.subarray(1000), crc32(bytes.subarray(0, 1000))), zlib.crc32(bytes));
});

test('§7.2 zip: every entry inflates with zlib and its CRC32 matches', () => {
  const enc = new TextEncoder();
  const files = [
    { name: 'INDEX.md', text: '# Thimble kit: Ünïcode ✓\n'.repeat(200), store: false },
    { name: 'page.html', text: '<!doctype html><p>hello</p>'.repeat(1000), store: false },
    { name: 'empty.txt', text: '', store: false },
    { name: 'screenshot.png', bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3, 255]), store: true },
  ];
  const entries = files.map((f) => {
    const raw = f.bytes ?? enc.encode(f.text ?? '');
    const data = f.store ? raw : new Uint8Array(zlib.deflateRawSync(raw));
    return {
      name: f.name,
      method: /** @type {0|8} */ (f.store ? METHOD_STORE : METHOD_DEFLATE),
      data,
      crc: crc32(raw),
      size: raw.length,
      raw,
    };
  });
  const when = new Date(2026, 11, 13, 22, 4, 31);
  const zip = concat(buildZip(entries, when));
  const read = readZip(zip);
  assert.deepEqual(read.map((e) => e.name), files.map((f) => f.name), 'entries in the given order');
  const dos = dosDateTime(when);
  for (const [i, e] of read.entries()) {
    const src = /** @type {(typeof entries)[number]} */ (entries[i]);
    assert.equal(e.flags & 0x0800, 0x0800, 'UTF-8 flag set');
    assert.equal(e.time, dos.time);
    assert.equal(e.date, dos.date);
    const out = e.method === METHOD_STORE ? e.data : zlib.inflateRawSync(e.data);
    assert.equal(e.method, src.method);
    assert.equal(out.length, e.size);
    assert.equal(zlib.crc32(out), e.crc, `CRC of ${e.name}`);
    assert.deepEqual(new Uint8Array(out), src.raw);
  }
});

test('dosDateTime encodes local time with 2-second steps', () => {
  const { time, date } = dosDateTime(new Date(2026, 11, 13, 22, 4, 31));
  assert.equal(time >> 11, 22);
  assert.equal((time >> 5) & 0x3f, 4);
  assert.equal((time & 0x1f) * 2, 30);
  assert.equal((date >> 9) + 1980, 2026);
  assert.equal((date >> 5) & 0xf, 12);
  assert.equal(date & 0x1f, 13);
});

test('an empty zip is a valid end record only', () => {
  const zip = concat(buildZip([], new Date()));
  assert.equal(zip.length, 22);
  assert.equal(readZip(zip).length, 0);
});
