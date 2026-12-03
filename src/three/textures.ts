// @node: F17.7
// Small textures made in code as plain pixel arrays (no canvas, no DOM, no file): the portal's three-armed spiral
// and the spiders' flame. Built once per Screen 4 visit and freed with the kit. The pixel makers are pure.
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three';

/** A three-armed spiral, white on black, brighter towards the rim, as RGBA bytes (size x size). */
export function spiralPixels(size = 128, arms = 3): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x - c) / c;
      const dy = (y - c) / c;
      const r = Math.hypot(dx, dy);
      const a = Math.atan2(dy, dx);
      const swirl = 0.5 + 0.5 * Math.sin(arms * a + 9 * r);
      const core = Math.exp(-r * 2.4) * 0.35;
      const rim = Math.max(0, 1 - Math.abs(r - 0.86) * 7) * 0.7;
      const v = Math.min(1, (swirl * 0.75 + 0.15) * Math.min(1, r * 1.6) + rim + core);
      const i = (y * size + x) * 4;
      const b = Math.round(255 * Math.max(0, v));
      px[i] = b; px[i + 1] = b; px[i + 2] = b; px[i + 3] = 255;
    }
  }
  return px;
}

/** A soft teardrop flame: white-yellow core, orange, red edge, transparent outside (w x h, tip at the top). */
export function flamePixels(w = 32, h = 64): Uint8Array {
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = 1 - y / (h - 1); // 0 at the bottom row, 1 at the top
    const half = 0.5 * Math.sin(Math.PI * Math.min(1, (1 - v) * 1.15)) * (1 - v * 0.35);
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5;
      const d = half > 0 ? Math.abs(u) / half : 2;
      const body = Math.max(0, 1 - d) * Math.max(0, Math.min(1, (1 - v) * 4));
      const heat = body * (1 - v * 0.6);
      const i = ((h - 1 - y) * w + x) * 4; // row 0 of the texture is the bottom
      px[i] = Math.round(255 * Math.min(1, 0.6 + heat));
      px[i + 1] = Math.round(255 * Math.min(1, heat * 1.15));
      px[i + 2] = Math.round(255 * Math.max(0, heat * heat - 0.25));
      px[i + 3] = Math.round(255 * Math.min(1, body * 1.4));
    }
  }
  return px;
}

function texture(px: Uint8Array, w: number, h: number): DataTexture {
  const t = new DataTexture(px, w, h, RGBAFormat, UnsignedByteType);
  t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export function makeSpiralTexture(size = 128): DataTexture {
  return texture(spiralPixels(size), size, size);
}

export function makeFlameTexture(w = 32, h = 64): DataTexture {
  return texture(flamePixels(w, h), w, h);
}

/**
 * @node: F17.12 The Screen 5 arena floor: a dark disc, a little warmer in the middle, with a faint ember rim, fading to
 * transparent at the edge so it sits on the CSS arena background (size x size RGBA, premultiplied look by alpha).
 */
export function floorPixels(size = 128): Uint8Array {
  const px = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = Math.hypot((x - c) / c, (y - c) / c);
      const i = (y * size + x) * 4;
      if (r > 1) { px[i + 3] = 0; continue; }
      // A thin, low ember line near the edge (no neon ring), a slightly warmer middle, a soft fade outside.
      const rim = Math.max(0, 1 - Math.abs(r - 0.86) * 16);
      const warm = Math.max(0, 1 - r * 1.4) * 0.35;
      px[i] = Math.round(255 * Math.min(1, 0.07 + warm * 0.14 + rim * 0.2));
      px[i + 1] = Math.round(255 * Math.min(1, 0.06 + warm * 0.09 + rim * 0.09));
      px[i + 2] = Math.round(255 * Math.min(1, 0.06 + warm * 0.05 + rim * 0.03));
      px[i + 3] = Math.round(255 * Math.min(1, (1 - Math.pow(r, 3)) * 0.9 + rim * 0.12));
    }
  }
  return px;
}

export function makeFloorTexture(size = 128): DataTexture {
  return texture(floorPixels(size), size, size);
}
