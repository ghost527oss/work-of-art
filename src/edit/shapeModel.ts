// @node: F16.7
// Shape changes for the Lasso pull-out, by fixed rules (no AI). A preset or a hand-drawn outline becomes plain
// style declarations (border-radius or clip-path). They go through the Edit pad's normal commit path, so the
// practice copy of the real source file is rewritten in the background exactly like any other style change.
// Also the hit test for a free-form lasso loop. Pure code: no page, no React.
import { isSafeDeclaration, type StyleDeclaration } from './styleModel';

export type ShapePreset = 'square' | 'round' | 'pill' | 'circle' | 'triangle' | 'diamond' | 'hexagon' | 'star' | 'arrow';
export interface Pt { x: number; y: number }
export interface RectLike { left: number; top: number; width: number; height: number }

export const SHAPE_PRESETS: ReadonlyArray<{ id: ShapePreset; label: string }> = [
  { id: 'square', label: 'Square corners' },
  { id: 'round', label: 'Rounded' },
  { id: 'pill', label: 'Pill' },
  { id: 'circle', label: 'Circle' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'hexagon', label: 'Hexagon' },
  { id: 'star', label: 'Star' },
  { id: 'arrow', label: 'Arrow' },
];

/** The outline of each polygon preset, in percent of the element's box. */
export const PRESET_POINTS: Partial<Record<ShapePreset, ReadonlyArray<readonly [number, number]>>> = {
  triangle: [[50, 0], [100, 100], [0, 100]],
  diamond: [[50, 0], [100, 50], [50, 100], [0, 50]],
  hexagon: [[25, 0], [75, 0], [100, 50], [75, 100], [25, 100], [0, 50]],
  star: [[50, 0], [61, 35], [98, 35], [68, 57], [79, 91], [50, 70], [21, 91], [32, 57], [2, 35], [39, 35]],
  arrow: [[0, 30], [62, 30], [62, 0], [100, 50], [62, 100], [62, 70], [0, 70]],
};

const MAX_POINTS = 40;
const r1 = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** `polygon(x% y%, ...)` from percent points (clamped to 0..100, one decimal). */
export function polygonValue(points: ReadonlyArray<readonly [number, number]>): string {
  return `polygon(${points.map(([x, y]) => `${r1(clamp(x))}% ${r1(clamp(y))}%`).join(', ')})`;
}

/** The declarations for a preset. `size` (the element's box in px) is needed only for a true circle. */
export function shapeDecls(preset: ShapePreset, size?: { width: number; height: number }): StyleDeclaration[] {
  let out: StyleDeclaration[];
  switch (preset) {
    case 'square': out = [{ prop: 'border-radius', value: '0px' }, { prop: 'clip-path', value: 'none' }]; break;
    case 'round': out = [{ prop: 'border-radius', value: '12px' }, { prop: 'clip-path', value: 'none' }]; break;
    case 'pill': out = [{ prop: 'border-radius', value: '999px' }, { prop: 'clip-path', value: 'none' }]; break;
    case 'circle': {
      out = [{ prop: 'border-radius', value: '50%' }, { prop: 'clip-path', value: 'none' }];
      const side = size && Number.isFinite(size.width) && Number.isFinite(size.height) ? Math.round(Math.max(size.width, size.height)) : 0;
      if (side > 0 && side <= 5000) out.unshift({ prop: 'width', value: `${side}px` }, { prop: 'height', value: `${side}px` });
      break;
    }
    default: {
      const pts = PRESET_POINTS[preset];
      if (!pts) return [];
      out = [{ prop: 'clip-path', value: polygonValue(pts) }, { prop: 'border-radius', value: '0px' }];
    }
  }
  return out.filter(isSafeDeclaration);
}

function distToSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Douglas-Peucker simplification (keeps the first and last point). */
export function simplify(points: readonly Pt[], tolerance: number): Pt[] {
  if (points.length <= 2) return [...points];
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const d = distToSegment(points[i]!, points[0]!, points[points.length - 1]!);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst <= tolerance) return [points[0]!, points[points.length - 1]!];
  const left = simplify(points.slice(0, at + 1), tolerance);
  const right = simplify(points.slice(at), tolerance);
  return [...left.slice(0, -1), ...right];
}

/**
 * A hand-drawn outline (page px) around an element (its box in the same px) as a clip-path polygon.
 * The loop is turned into percent of the box, clamped, and simplified to at most 40 points.
 */
export function outlineDecls(points: readonly Pt[], box: RectLike): { ok: true; decls: StyleDeclaration[] } | { ok: false; error: string } {
  if (!(box.width > 0 && box.height > 0)) return { ok: false, error: 'The element has no size.' };
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 3) return { ok: false, error: 'Draw a loop around the element first.' };
  const pct = pts.map((p) => ({ x: clamp(((p.x - box.left) / box.width) * 100), y: clamp(((p.y - box.top) / box.height) * 100) }));
  let tol = 0.8;
  let s = simplify(pct, tol);
  while (s.length > MAX_POINTS && tol < 50) { tol *= 1.6; s = simplify(pct, tol); }
  // Drop a closing point equal to the first one.
  if (s.length > 3) { const a = s[0]!; const b = s[s.length - 1]!; if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5) s = s.slice(0, -1); }
  if (s.length < 3) return { ok: false, error: 'The loop is too small. Draw a bigger loop.' };
  const decl = { prop: 'clip-path', value: polygonValue(s.slice(0, MAX_POINTS).map((p) => [p.x, p.y] as const)) };
  if (!isSafeDeclaration(decl)) return { ok: false, error: 'This outline cannot be used.' };
  return { ok: true, decls: [decl, { prop: 'border-radius', value: '0px' }] };
}

/** Ray-casting point-in-polygon test. */
export function pointInPolygon(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1e-9) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The elements a free-form lasso loop goes around: those whose box centre is inside the loop. When the loop
 * holds several nested ones, the outermost are kept (a button, not the text inside it).
 */
export function loopSelect<T extends RectLike & { id: number; parentId?: number }>(rects: readonly T[], loop: readonly Pt[]): number[] {
  if (loop.length < 3) return [];
  const inside = rects.filter((r) => pointInPolygon({ x: r.left + r.width / 2, y: r.top + r.height / 2 }, loop));
  const ids = new Set(inside.map((r) => r.id));
  return inside.filter((r) => r.parentId === undefined || !ids.has(r.parentId)).map((r) => r.id);
}
