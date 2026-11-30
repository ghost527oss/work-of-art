import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/** Create a temp root with the given files ({ 'a/b.css': 'text' | Buffer }). Returns its path. */
export async function makeRoot(files = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'pbvg-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(root, name);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content);
  }
  return root;
}

export const rm = (root) => fs.rm(root, { recursive: true, force: true });

/** Minimal PNG header (signature + IHDR length/type/width/height). Enough for header parsing. */
export function pngHeader(width, height, padTo = 64) {
  const b = Buffer.alloc(Math.max(padTo, 33));
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write('IHDR', 12, 'latin1');
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}
