// @node: F16.7
// @node: F16.16 (shapes as an SVG fill with an outline that follows the shape; no clipping, text always fits)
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

/** `polygon(x% y%, ...)` from percent points (clamped to 0..100, one decimal). Kept for older callers. */
export function polygonValue(points: ReadonlyArray<readonly [number, number]>): string {
  return `polygon(${points.map(([x, y]) => `${r1(clamp(x))}% ${r1(clamp(y))}%`).join(', ')})`;
}

// F16.16: shapes are drawn as an SVG picture behind the element (fill and an outline that follows the exact
// shape), never cut with clip-path, so the border always shows and the text is never clipped.
export interface ShapeLook { fill: string; stroke: string }
const HEX = /^#[0-9a-fA-F]{6}$/;
const look = (l?: Partial<ShapeLook>): ShapeLook => ({ fill: l?.fill && HEX.test(l.fill) ? l.fill.toLowerCase() : '#ffd27a', stroke: l?.stroke && HEX.test(l.stroke) ? l.stroke.toLowerCase() : '#3a2a10' });

/** Relative luminance (WCAG) of #rrggbb. */
export function luminance(hex: string): number {
  if (!HEX.test(hex)) return 1;
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export const contrast = (a: string, b: string) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
/** Black or near-white text, whichever reads better on `bg`. */
export const readableOn = (bg: string) => (contrast(bg, '#111111') >= contrast(bg, '#f5f5f5') ? '#111111' : '#f5f5f5');

/** The SVG picture (100 x 100 view box, stretched to the element) as a CSS url() value with nothing unencoded. */
export function shapeSvgUrl(body: string): string {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'>${body}</svg>`;
  return `url(data:image/svg+xml,${encodeURIComponent(svg).replace(/[()'!*~]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)})`;
}

function svgBody(kind: 'polygon' | 'ellipse', l: ShapeLook, pts?: ReadonlyArray<readonly [number, number]>): string {
  const paint = `fill='${l.fill}' stroke='${l.stroke}' stroke-width='3' vector-effect='non-scaling-stroke' stroke-linejoin='round'`;
  if (kind === 'ellipse') return `<ellipse cx='50' cy='50' rx='48.5' ry='48.5' ${paint}/>`;
  // Pull the points in a little so the outline is never cut at the box edge.
  const inset = (v: number) => r1(1.5 + (clamp(v) * 97) / 100);
  return `<polygon points='${(pts ?? []).map(([x, y]) => `${inset(x)},${inset(y)}`).join(' ')}' ${paint}/>`;
}

/** How much bigger than the button each shape must be so its text fits inside the shape. */
const GROW: Partial<Record<ShapePreset, { w: number; h: number; square?: boolean }>> = {
  circle: { w: 1.25, h: 1.25, square: true },
  triangle: { w: 2, h: 2.1 },
  diamond: { w: 1.75, h: 2 },
  hexagon: { w: 1.25, h: 1.55 },
  star: { w: 2.1, h: 2.1, square: true },
  arrow: { w: 1.35, h: 1.9 },
};

const centred = (): StyleDeclaration[] => [{ prop: 'display', value: 'inline-flex' }, { prop: 'align-items', value: 'center' }, { prop: 'justify-content', value: 'center' }, { prop: 'text-align', value: 'center' }];
const pad = (y: number, x: number): StyleDeclaration[] => [{ prop: 'padding-top', value: `${y}px` }, { prop: 'padding-bottom', value: `${y}px` }, { prop: 'padding-left', value: `${x}px` }, { prop: 'padding-right', value: `${x}px` }];
const pictureBg = (url: string): StyleDeclaration[] => [{ prop: 'background-color', value: 'transparent' }, { prop: 'background-image', value: url }, { prop: 'background-size', value: '100% 100%' }, { prop: 'background-repeat', value: 'no-repeat' }, { prop: 'border-style', value: 'none' }, { prop: 'clip-path', value: 'none' }, { prop: 'border-radius', value: '0px' }];

/** The declarations for a preset. `size` is the element's box in px (to grow it so the text fits). */
export function shapeDecls(preset: ShapePreset, size?: { width: number; height: number }, colours?: Partial<ShapeLook>): StyleDeclaration[] {
  const l = look(colours);
  const text: StyleDeclaration = { prop: 'color', value: readableOn(l.fill) };
  const w0 = size && Number.isFinite(size.width) && size.width > 0 ? size.width : 0;
  const h0 = size && Number.isFinite(size.height) && size.height > 0 ? size.height : 0;
  const box = (g: { w: number; h: number; square?: boolean }): StyleDeclaration[] => {
    if (!w0 || !h0) return [{ prop: 'min-width', value: '96px' }, { prop: 'min-height', value: '64px' }];
    let w = Math.round(Math.max(w0 * g.w, 48));
    let h = Math.round(Math.max(h0 * g.h, 40));
    if (g.square) w = h = Math.max(w, h);
    return [{ prop: 'width', value: `${Math.min(5000, w)}px` }, { prop: 'height', value: `${Math.min(5000, h)}px` }, { prop: 'min-width', value: '48px' }, { prop: 'min-height', value: '40px' }];
  };
  let out: StyleDeclaration[];
  switch (preset) {
    case 'square':
    case 'round':
    case 'pill':
      out = [
        { prop: 'border-radius', value: preset === 'square' ? '0px' : preset === 'round' ? '12px' : '999px' },
        { prop: 'clip-path', value: 'none' }, { prop: 'background-image', value: 'none' }, { prop: 'background-color', value: l.fill },
        { prop: 'border-width', value: '2px' }, { prop: 'border-style', value: 'solid' }, { prop: 'border-color', value: l.stroke },
        ...pad(8, preset === 'pill' ? 22 : 16), { prop: 'width', value: 'auto' }, { prop: 'height', value: 'auto' }, { prop: 'min-width', value: '64px' }, { prop: 'min-height', value: '36px' }, text,
      ];
      break;
    case 'circle':
      out = [...pictureBg(shapeSvgUrl(svgBody('ellipse', l))), ...box(GROW.circle!), ...centred(), ...pad(6, 8), text];
      break;
    default: {
      const pts = PRESET_POINTS[preset];
      if (!pts) return [];
      out = [...pictureBg(shapeSvgUrl(svgBody('polygon', l, pts))), ...box(GROW[preset]!), ...centred(), ...pad(6, 8), text];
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

/** The padding every outline shape gets (top and bottom, left and right), in px. */
const OUTLINE_PAD = { y: 6, x: 10 } as const;

export interface OutlineOptions {
  /** The element's current `translate` in px (its canvas position offset). With it, the shape is moved to sit exactly where the loop was drawn. */
  origin?: { x: number; y: number } | undefined;
  /** False when the element's width and height do not include its padding (content-box): the padding is taken off so the shape is exactly the loop's size. Default true. */
  borderBox?: boolean | undefined;
}

/**
 * A hand-drawn outline (page px) around an element (its box in the same px) as the element's own shape. Phase 5 C2: the
 * shape is exactly the loop: the loop's own box becomes the element's box (its width and height, padding included), the
 * loop's points become percent points of that box (at most 40, nothing re-shaped into a preset), and the element is
 * moved so the shape sits where the loop was drawn. It is drawn as an SVG picture with a fill and an outline that follows
 * it, so nothing is clipped and the text stays readable.
 */
export function outlineDecls(points: readonly Pt[], box: RectLike, colours?: Partial<ShapeLook>, opts: OutlineOptions = {}): { ok: true; decls: StyleDeclaration[] } | { ok: false; error: string } {
  if (!(box.width > 0 && box.height > 0)) return { ok: false, error: 'The element has no size.' };
  const pts = points.filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
  if (pts.length < 3) return { ok: false, error: 'Draw a loop around the element first.' };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const lb = { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(1, Math.max(...xs) - Math.min(...xs)), height: Math.max(1, Math.max(...ys) - Math.min(...ys)) };
  const pct = pts.map((p) => ({ x: clamp(((p.x - lb.left) / lb.width) * 100), y: clamp(((p.y - lb.top) / lb.height) * 100) }));
  let tol = 0.8;
  let s = simplify(pct, tol);
  while (s.length > MAX_POINTS && tol < 50) { tol *= 1.6; s = simplify(pct, tol); }
  if (s.length > 3) { const a = s[0]!; const b = s[s.length - 1]!; if (Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5) s = s.slice(0, -1); }
  if (s.length < 3) return { ok: false, error: 'The loop is too small. Draw a bigger loop.' };
  const l = look(colours);
  // The shape is the loop's size (never smaller than a tap target); a content-box element adds its padding on top of its width and height.
  const w = Math.round(Math.max(48, lb.width));
  const h = Math.round(Math.max(40, lb.height));
  const inner = opts.borderBox === false;
  const cw = inner ? Math.max(1, w - 2 * OUTLINE_PAD.x) : w;
  const ch = inner ? Math.max(1, h - 2 * OUTLINE_PAD.y) : h;
  const decls: StyleDeclaration[] = [
    ...pictureBg(shapeSvgUrl(svgBody('polygon', l, s.slice(0, MAX_POINTS).map((p) => [p.x, p.y] as const)))),
    { prop: 'width', value: `${Math.min(5000, cw)}px` }, { prop: 'height', value: `${Math.min(5000, ch)}px` }, { prop: 'min-width', value: '1px' }, { prop: 'min-height', value: '1px' },
    ...centred(), ...pad(OUTLINE_PAD.y, OUTLINE_PAD.x), { prop: 'color', value: readableOn(l.fill) },
  ];
  if (opts.origin) {
    // The element's box is where it shows now; its top-left goes to the loop's top-left.
    const tx = Math.round(opts.origin.x + (lb.left - box.left));
    const ty = Math.round(opts.origin.y + (lb.top - box.top));
    decls.push({ prop: 'translate', value: `${Math.max(-20000, Math.min(20000, tx))}px ${Math.max(-20000, Math.min(20000, ty))}px` });
  }
  if (!decls.every(isSafeDeclaration)) return { ok: false, error: 'This outline cannot be used.' };
  return { ok: true, decls };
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
