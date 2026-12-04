// @node: F17.3
// The background map: picture pixels of screen4-bg.webp -> screen pixels. Every element that sits on a painted
// shape (the Return ring, the preview box, the windows, later the 3D scene) is placed through it, so it stays on
// its frame at every window size. Pure; no DOM.
import { SCREEN4_BG } from '../../config/screen4Limits';

export interface BgMap {
  /** Scale: screen px per picture px. */
  s: number;
  /** Screen position of the picture's top-left corner. */
  x: number;
  y: number;
}

/** Landscape windows: cover-fit and centred. Narrower windows: fit the height, anchored left (the left side holds the card). */
export function bgMap(vw: number, vh: number, pic: { w: number; h: number } = SCREEN4_BG): BgMap {
  const w = Math.max(1, vw);
  const h = Math.max(1, vh);
  if (w / h >= 1.2) {
    const s = Math.max(w / pic.w, h / pic.h);
    return { s, x: (w - pic.w * s) / 2, y: (h - pic.h * s) / 2 };
  }
  return { s: h / pic.h, x: 0, y: 0 };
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
