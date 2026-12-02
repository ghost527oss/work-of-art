// @node: F16.11
// A small .zip writer (store method: files are kept as they are, no compression), written here so no new
// dependency is needed. UTF-8 file names, CRC-32 checks, at most 65,535 files and ZIP_MAX_BYTES in total
// (no ZIP64). Pure: it returns bytes; the caller downloads them.

export interface ZipEntry { name: string; data: Uint8Array }
export type ZipResult = { ok: true; bytes: Uint8Array; files: number } | { ok: false; reason: string };

/** The whole archive stays well inside a 4 GB-RAM laptop's comfort zone. */
export const ZIP_MAX_BYTES = 96 * 1024 * 1024;
export const ZIP_MAX_FILES = 65_535;

let table: Uint32Array | null = null;
function crcTable(): Uint32Array {
  if (table) return table;
  table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
}

export function crc32(data: Uint8Array): number {
  const t = crcTable();
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = t[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A safe archive path: forward slashes, no leading slash, no `..`, no drive letter, no control characters. */
export function safeZipName(name: string): string | null {
  const n = name.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!n || n.length > 1000 || /[\u0000-\u001f]/.test(n) || /^[A-Za-z]:/.test(n)) return null;
  if (n.split('/').some((part) => part === '..' || part === '')) return null;
  return n;
}

function dosTime(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

export function buildZip(entries: readonly ZipEntry[], when: Date = new Date(1980, 0, 1), maxBytes = ZIP_MAX_BYTES): ZipResult {
  if (entries.length > ZIP_MAX_FILES) return { ok: false, reason: `A zip holds at most ${ZIP_MAX_FILES} files.` };
  const enc = new TextEncoder();
  const { time, date } = dosTime(when);
  const prepared: Array<{ name: Uint8Array; data: Uint8Array; crc: number; offset: number }> = [];
  const seen = new Set<string>();
  let size = 22;
  for (const e of entries) {
    const n = safeZipName(e.name);
    if (!n) return { ok: false, reason: `This file name cannot go in a zip: ${e.name.slice(0, 80)}` };
    if (seen.has(n)) continue;
    seen.add(n);
    const name = enc.encode(n);
    size += 30 + name.length + e.data.length + 46 + name.length;
    if (size > maxBytes) return { ok: false, reason: `The zip would be larger than ${Math.round(maxBytes / 1024 / 1024)} MB.` };
    prepared.push({ name, data: e.data, crc: crc32(e.data), offset: 0 });
  }
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let p = 0;
  const u16 = (v: number) => { view.setUint16(p, v, true); p += 2; };
  const u32 = (v: number) => { view.setUint32(p, v >>> 0, true); p += 4; };
  const bytes = (b: Uint8Array) => { out.set(b, p); p += b.length; };
  for (const f of prepared) {
    f.offset = p;
    u32(0x04034b50); u16(20); u16(0x0800); u16(0); u16(time); u16(date);
    u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0);
    bytes(f.name); bytes(f.data);
  }
  const cdStart = p;
  for (const f of prepared) {
    u32(0x02014b50); u16(20); u16(20); u16(0x0800); u16(0); u16(time); u16(date);
    u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(f.offset);
    bytes(f.name);
  }
  const cdSize = p - cdStart;
  u32(0x06054b50); u16(0); u16(0); u16(prepared.length); u16(prepared.length); u32(cdSize); u32(cdStart); u16(0);
  return { ok: true, bytes: out.subarray(0, p), files: prepared.length };
}

/** Base64 (as stored for pictures) to bytes. Returns null for bad input. */
export function base64Bytes(b64: string): Uint8Array | null {
  try {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
