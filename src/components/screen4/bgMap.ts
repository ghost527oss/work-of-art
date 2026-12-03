// @node: F17.3
// The background map: picture pixels of screen4-bg.webp -> screen pixels. Every element that sits on a painted
// shape (the Return ring, the preview box, the windows, later the 3D scene) is placed through it, so it stays on
// its frame at every window size. Pure; no DOM.
import { SCREEN4_BG, SCREEN4_SAFE } from '../../config/screen4Limits';

export interface BgMap {
  /** Scale: screen px per picture px. */
  s: number;
  /** Screen position of the picture's top-left corner. */
  x: number;
  y: number;
}

/**
 * @node: F17.14 Cover-fit and centred, but never so large that the safe box (every painted frame, every window and the
 * ground band) is cut: the scale is capped so the box fits, and the picture is moved just enough to keep the box on
 * screen. On screens shaped like the picture this is plain cover; on 4:3, portrait and phone screens the whole scene
 * shows, smaller, on the dark ground; on very wide screens it fits the height.
 */
export function bgMap(vw: number, vh: number, pic: { w: number; h: number } = SCREEN4_BG, safe: { x0: number; y0: number; x1: number; y1: number } = SCREEN4_SAFE): BgMap {
  const w = Math.max(1, vw);
  const h = Math.max(1, vh);
  const cover = Math.max(w / pic.w, h / pic.h);
  const s = Math.min(cover, w / (safe.x1 - safe.x0), h / (safe.y1 - safe.y0));
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  // Keep the safe box inside the screen: x + x0 s >= 0 and x + x1 s <= w (the same for y).
  const x = clamp((w - pic.w * s) / 2, -safe.x0 * s, w - safe.x1 * s);
  const y = clamp((h - pic.h * s) / 2, -safe.y0 * s, h - safe.y1 * s);
  return { s, x, y };
}

export function toScreen(m: BgMap, px: number, py: number): { x: number; y: number } {
  return { x: m.x + px * m.s, y: m.y + py * m.s };
}

export interface Rect { x: number; y: number; w: number; h: number }

/** A picture rect (corners) on screen. */
export function rectOf(m: BgMap, r: { x0: number; y0: number; x1: number; y1: number }): Rect {
  const a = toScreen(m, r.x0, r.y0);
  return { x: a.x, y: a.y, w: (r.x1 - r.x0) * m.s, h: (r.y1 - r.y0) * m.s };
}

/** A painted circle on screen, as the box that holds it. */
export function circleOf(m: BgMap, c: { cx: number; cy: number; r: number }): Rect {
  const a = toScreen(m, c.cx - c.r, c.cy - c.r);
  return { x: a.x, y: a.y, w: 2 * c.r * m.s, h: 2 * c.r * m.s };
}

/** The CSS variables the Screen 4 root carries (elements use calc(var(--bg-x) + px * var(--bg-s))). */
export function bgVars(m: BgMap): Record<'--bg-s' | '--bg-x' | '--bg-y', string> {
  return { '--bg-s': m.s.toFixed(5), '--bg-x': `${m.x.toFixed(2)}px`, '--bg-y': `${m.y.toFixed(2)}px` };
}
