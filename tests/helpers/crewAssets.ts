// @node: F17.7
// Loads the real Screen 4 model files in Node for the kit tests: fetch reads from public/, and TextureLoader.load
// hands back an empty Texture named after its resolved URL (Node has no image decoder). GLTFLoader reads `self.URL`, so
// `self` points at globalThis. Call `restoreCrewAssets()` in afterAll.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { vi } from 'vitest';
import { Texture, TextureLoader } from 'three';

export const PUBLIC = resolve(__dirname, '../../public');

export function fileBytes(rel: string): ArrayBuffer {
  const b = readFileSync(resolve(PUBLIC, rel.replace(/^\//, '')));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/** Every URL the loaders asked for (fetch and TextureLoader), in order. */
export const requested: string[] = [];

export function stubCrewAssets(): void {
  requested.length = 0;
  vi.stubGlobal('self', globalThis);
  vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(function (this: TextureLoader, u: string, onLoad?: (t: Texture<HTMLImageElement>) => void) {
    // As ImageLoader does: the loader's path first, then the manager's URL modifier.
    const full = this.manager.resolveURL((this.path ?? '') + u);
    requested.push(`texture:${full}`);
    const t = new Texture() as Texture<HTMLImageElement>;
    t.name = full;
    queueMicrotask(() => onLoad?.(t));
    return t;
  });
  vi.stubGlobal('fetch', async (u: string) => {
    requested.push(`fetch:${u}`);
    return { ok: true, status: 200, arrayBuffer: async () => fileBytes(decodeURIComponent(String(u))) };
  });
}

export function restoreCrewAssets(): void {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}
