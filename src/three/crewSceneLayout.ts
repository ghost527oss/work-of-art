// @node: F17.9
// The Screen 4 camera and the mapping between picture px (screen4-bg.webp), screen px, and the 3D world. One
// PerspectiveCamera with a 30 degree view sits at the distance where the plane z = 0 shows exactly W x H CSS px,
// so a world unit is a screen pixel on that plane. Pure.
import type { BgMap } from '../components/screen4/bgMap';

export const FOV_DEG = 30;

export function cameraDistance(h: number, fovDeg = FOV_DEG): number {
  return h / 2 / Math.tan(((fovDeg / 2) * Math.PI) / 180);
}

export interface View { w: number; h: number; map: BgMap }

/** Picture px (+ depth in picture px) -> world. */
export function pictureToWorld(v: View, px: number, py: number, pz = 0): { x: number; y: number; z: number } {
  return { x: v.map.x + px * v.map.s - v.w / 2, y: v.h / 2 - (v.map.y + py * v.map.s), z: pz * v.map.s };
}

/** World -> picture px (+ depth), the inverse of pictureToWorld (no perspective: the same point, not where it shows). */
export function worldToPicture(v: View, x: number, y: number, z: number): { x: number; y: number; z: number } {
  return { x: (x + v.w / 2 - v.map.x) / v.map.s, y: (v.h / 2 - y - v.map.y) / v.map.s, z: z / v.map.s };
}

/** Where a world point shows on screen (perspective), in CSS px. */
export function project(v: View, x: number, y: number, z: number): { x: number; y: number; k: number } {
  const d = cameraDistance(v.h);
  const k = d / Math.max(1, d - z);
  return { x: v.w / 2 + x * k, y: v.h / 2 - y * k, k };
}

/** The screen box of a standing skeleton (feet point, height in picture px, scale) for its DOM button. */
export function skeletonBox(v: View, px: number, py: number, pz: number, heightPx: number, scale: number): { x: number; y: number; w: number; h: number } {
  const w = pictureToWorld(v, px, py, pz);
  const p = project(v, w.x, w.y, w.z);
  const h = heightPx * v.map.s * scale * p.k;
  // @node: F17.14 Never wider than the gap between two bottom slots (90 picture px), so neighbours never overlap on a
  // small scene (a 375 px phone still gets 25 px; a 320 px one 21 px).
  const width = Math.min(Math.max(36, h * 0.55), 90 * v.map.s);
  return { x: p.x - width / 2, y: p.y - h, w: width, h: Math.max(44, h) };
}
