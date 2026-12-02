// @node: F16.11
// The zip writer and the repository zip: valid archives (read back here), CRC-32, safe names, limits, the not-included list.
import { describe, expect, it, vi } from 'vitest';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { createDownloader } from '../src/export/download';
import { buildRepoZip, NOT_INCLUDED_NAME, repoZipName } from '../src/export/repoZip';
import { buildZip, crc32, safeZipName } from '../src/export/zipWriter';

/** A tiny reader: walks the central directory and returns each file's name and bytes, checking CRC and headers. */
function readZip(z: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
  const eocd = z.length - 22;
  expect(v.getUint32(eocd, true)).toBe(0x06054b50);
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(p, true)).toBe(0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const size = v.getUint32(p + 24, true);
    const nameLen = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const name = dec.decode(z.subarray(p + 46, p + 46 + nameLen));
    expect(v.getUint32(local, true)).toBe(0x04034b50);
    expect(v.getUint16(local + 6, true) & 0x0800).toBe(0x0800); // UTF-8 names
    const lnl = v.getUint16(local + 26, true);
    const data = z.subarray(local + 30 + lnl, local + 30 + lnl + size);
    expect(crc32(data)).toBe(crc);
    out.set(name, data);
    p += 46 + nameLen;
  }
  return out;
}

describe('zip writer', () => {
  it('CRC-32 matches the standard check values', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
  it('writes an archive that reads back with every file equal to its input (folders, unicode, empty file)', () => {
    const enc = new TextEncoder();
    const files = [
      { name: 'repo/index.html', data: enc.encode('<h1>hi</h1>') },
      { name: 'repo/src/ünïcødé.ts', data: enc.encode('export const a = 1;\n') },
      { name: 'repo/empty.txt', data: new Uint8Array() },
      { name: 'repo/bin.png', data: new Uint8Array([0, 255, 1, 254]) },
    ];
    const r = buildZip(files);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const back = readZip(r.bytes);
    expect([...back.keys()]).toEqual(files.map((f) => f.name));
    for (const f of files) expect([...back.get(f.name)!]).toEqual([...f.data]);
  });
  it('refuses unsafe names and an archive over the size limit, and drops exact duplicates', () => {
    for (const bad of ['../x', 'a/../b', 'C:/x', 'a//b', '', 'a\u0000b']) expect(safeZipName(bad), bad).toBeNull();
    expect(safeZipName('\\a\\b.txt')).toBe('a/b.txt');
    expect(buildZip([{ name: '../evil', data: new Uint8Array() }]).ok).toBe(false);
    const big = buildZip([{ name: 'a', data: new Uint8Array(2000) }], undefined, 1000);
    expect(big).toEqual({ ok: false, reason: expect.stringContaining('larger than') });
    const dup = buildZip([{ name: 'a', data: new Uint8Array([1]) }, { name: 'a', data: new Uint8Array([2]) }]);
    expect(dup.ok && dup.files).toBe(1);
  });
});

describe('repository zip', () => {
  it('holds every loaded file with the session changes applied, the pictures, and the not-included list', () => {
    const snap = buildSampleSnapshot('static-site', 1);
    const index = snap.files.find((f) => f.path === 'index.html')!.content!;
    const lines = index.split('\n');
    const at = lines.findIndex((l) => l.includes('</body>'));
    const applied = [{ id: 'h1', path: 'index.html', title: 't', at: 1, diff: `--- a/index.html\n+++ b/index.html\n@@ -${at + 1},1 +${at + 1},2 @@\n+<p>ZIPPED-CHANGE</p>\n ${lines[at]}\n`, beforeHash: '', afterHash: '' }];
    const z = buildRepoZip(snap, applied, new Date(2026, 11, 2));
    expect(z.result.ok).toBe(true);
    if (!z.result.ok) return;
    const back = readZip(z.result.bytes);
    const dec = new TextDecoder();
    expect(dec.decode(back.get('static-site/index.html'))).toContain('ZIPPED-CHANGE');
    for (const f of snap.files.filter((x) => typeof x.content === 'string')) expect(back.has(`static-site/${f.path}`), f.path).toBe(true);
    const note = dec.decode(back.get(`static-site/${NOT_INCLUDED_NAME}`));
    expect(note).toContain('1 changed in this session');
    for (const line of z.notIncluded) expect(note).toContain(line);
    expect(z.changed).toBe(1);
    expect(repoZipName(snap)).toBe('static-site-updated.zip');
  });
});

describe('binary download', () => {
  it('downloads bytes with the zip type and releases the object URL later', () => {
    const revoke = vi.fn();
    const timers: Array<() => void> = [];
    const a = { href: '', download: '', rel: '', click: vi.fn() };
    const d = createDownloader({
      Blob: class { constructor(public parts: unknown[], public opts: { type: string }) {} } as unknown as typeof Blob,
      URL: { createObjectURL: () => 'blob:1', revokeObjectURL: revoke },
      document: { createElement: () => a as unknown as HTMLElement, body: { appendChild: () => undefined, removeChild: () => undefined } } as never,
      setTimeout: (fn) => { timers.push(fn); return 0; },
    });
    expect(d.downloadBytes('x.zip', new Uint8Array([1, 2]))).toBe(true);
    expect(a.download).toBe('x.zip');
    expect(a.click).toHaveBeenCalledTimes(1);
    timers.forEach((t) => t());
    expect(revoke).toHaveBeenCalledWith('blob:1');
  });
});
