// @node: F16.15
// The Edit canvas's arithmetic, as pure functions: fitting the page board into the canvas, snapping, reading and
// writing move / rotate / flip, align and distribute, crop, layers order, auto layout and constraints, and colour
// reading for the eyedropper. Every output is a list of validated style declarations (no AI, no page access).
import { isSafeDeclaration, isShapePicture, type StyleDeclaration } from './styleModel';

export interface Rect { id: number; left: number; top: number; width: number; height: number; parentId?: number }

export const ZOOM_MIN = 0.1;
export const ZOOM_MAX = 4;

/** The scale that fits a board of `w x h` into an area, with a margin. */
export function fitScale(w: number, h: number, areaW: number, areaH: number, margin = 24): number {
  if (!(w > 0 && h > 0 && areaW > 0 && areaH > 0)) return 1;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.min((areaW - margin * 2) / w, (areaH - margin * 2) / h)));
}

export function zoomStep(z: number, dir: 1 | -1): number {
  const steps = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4];
  if (dir > 0) return steps.find((s) => s > z + 1e-3) ?? ZOOM_MAX;
  return [...steps].reverse().find((s) => s < z - 1e-3) ?? ZOOM_MIN;
}

export const snap = (v: number, grid: number, on: boolean) => (on && grid > 0 ? Math.round(v / grid) * grid : Math.round(v));

/** "12px 30px" (or "none" / "") to numbers. */
export function parseTranslate(v: string | null | undefined): { x: number; y: number } {
  const m = /^\s*(-?[\d.]+)px(?:\s+(-?[\d.]+)px)?/.exec(v ?? '');
  return m ? { x: Math.round(+m[1]!), y: Math.round(+(m[2] ?? 0)) } : { x: 0, y: 0 };
}
export function parseRotate(v: string | null | undefined): number {
  const m = /^\s*(-?[\d.]+)deg/.exec(v ?? '');
  return m ? +m[1]! : 0;
}
export function parseScale(v: string | null | undefined): { x: 1 | -1; y: 1 | -1 } {
  const m = /^\s*(-?[\d.]+)(?:\s+(-?[\d.]+))?/.exec(v ?? '');
  if (!m) return { x: 1, y: 1 };
  const x = +m[1]! < 0 ? -1 : 1;
  const y = (m[2] !== undefined ? +m[2] : +m[1]!) < 0 ? -1 : 1;
  return { x, y };
}

const safe = (d: StyleDeclaration[]) => d.filter(isSafeDeclaration);

export function moveDecls(cur: { x: number; y: number }, dx: number, dy: number, grid = 8, snapOn = false): StyleDeclaration[] {
  const x = Math.max(-20000, Math.min(20000, snap(cur.x + dx, grid, snapOn)));
  const y = Math.max(-20000, Math.min(20000, snap(cur.y + dy, grid, snapOn)));
  return safe([{ prop: 'translate', value: `${x}px ${y}px` }]);
}

/** Angle in degrees, wrapped to -180..180, with 15-degree steps when `steps` is on. */
export function rotateDecls(deg: number, steps = false): StyleDeclaration[] {
  let d = ((deg % 360) + 540) % 360 - 180;
  d = steps ? Math.round(d / 15) * 15 : Math.round(d * 2) / 2;
  if (d === -180) d = 180;
  return safe([{ prop: 'rotate', value: `${d}deg` }]);
}

export function flipDecls(cur: { x: 1 | -1; y: 1 | -1 }, axis: 'h' | 'v'): StyleDeclaration[] {
  const x = axis === 'h' ? -cur.x : cur.x;
  const y = axis === 'v' ? -cur.y : cur.y;
  return safe([{ prop: 'scale', value: `${x} ${y}` }]);
}

export function sizeDecls(w: number, h: number): StyleDeclaration[] {
  const c = (n: number) => Math.max(1, Math.min(5000, Math.round(n)));
  return safe([{ prop: 'width', value: `${c(w)}px` }, { prop: 'height', value: `${c(h)}px` }]);
}

/** Crop to an inset rectangle (percent of the box on each side). */
export function cropDecls(top: number, right: number, bottom: number, left: number): StyleDeclaration[] {
  const p = (n: number) => Math.round(Math.max(0, Math.min(49, n)) * 10) / 10;
  return safe([{ prop: 'clip-path', value: `inset(${p(top)}% ${p(right)}% ${p(bottom)}% ${p(left)}%)` }]);
}

export type AlignMode = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** How far each rectangle must move (dx, dy) to line up. One rectangle lines up with the page (`page`). */
export function alignOffsets(rects: readonly Rect[], mode: AlignMode, page: { width: number; height: number }): Map<number, { dx: number; dy: number }> {
  const out = new Map<number, { dx: number; dy: number }>();
  if (rects.length === 0) return out;
  const box = rects.length === 1 ? { left: 0, top: 0, right: page.width, bottom: page.height } : {
    left: Math.min(...rects.map((r) => r.left)), top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.left + r.width)), bottom: Math.max(...rects.map((r) => r.top + r.height)),
  };
  for (const r of rects) {
    let dx = 0;
    let dy = 0;
    if (mode === 'left') dx = box.left - r.left;
    if (mode === 'center') dx = (box.left + box.right) / 2 - (r.left + r.width / 2);
    if (mode === 'right') dx = box.right - (r.left + r.width);
    if (mode === 'top') dy = box.top - r.top;
    if (mode === 'middle') dy = (box.top + box.bottom) / 2 - (r.top + r.height / 2);
    if (mode === 'bottom') dy = box.bottom - (r.top + r.height);
    out.set(r.id, { dx: Math.round(dx), dy: Math.round(dy) });
  }
  return out;
}

/** Even gaps between three or more rectangles along one axis (the two outer ones stay). */
export function distributeOffsets(rects: readonly Rect[], axis: 'h' | 'v'): Map<number, { dx: number; dy: number }> {
  const out = new Map<number, { dx: number; dy: number }>();
  if (rects.length < 3) return out;
  const key = axis === 'h' ? (r: Rect) => r.left : (r: Rect) => r.top;
  const size = axis === 'h' ? (r: Rect) => r.width : (r: Rect) => r.height;
  const sorted = [...rects].sort((a, b) => key(a) - key(b));
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const span = key(last) + size(last) - key(first);
  const gap = (span - sorted.reduce((s, r) => s + size(r), 0)) / (sorted.length - 1);
  let at = key(first);
  for (const r of sorted) {
    const d = Math.round(at - key(r));
    out.set(r.id, axis === 'h' ? { dx: d, dy: 0 } : { dx: 0, dy: d });
    at += size(r) + gap;
  }
  return out;
}

export function layerDecls(z: number): StyleDeclaration[] {
  return safe([{ prop: 'position', value: 'relative' }, { prop: 'z-index', value: String(Math.max(-999, Math.min(9999, Math.round(z)))) }]);
}

export interface AutoLayout { direction: 'row' | 'column'; gap: number; justify: 'flex-start' | 'center' | 'flex-end' | 'space-between'; align: 'flex-start' | 'center' | 'flex-end' | 'stretch'; wrap: boolean; padding: number }
export function autoLayoutDecls(a: AutoLayout): StyleDeclaration[] {
  const g = Math.max(0, Math.min(400, Math.round(a.gap)));
  const p = Math.max(0, Math.min(500, Math.round(a.padding)));
  return safe([
    { prop: 'display', value: 'flex' }, { prop: 'flex-direction', value: a.direction }, { prop: 'gap', value: `${g}px` },
    { prop: 'justify-content', value: a.justify }, { prop: 'align-items', value: a.align }, { prop: 'flex-wrap', value: a.wrap ? 'wrap' : 'nowrap' },
    ...['top', 'right', 'bottom', 'left'].map((s) => ({ prop: `padding-${s}`, value: `${p}px` })),
  ]);
}

export type Constraint = 'left' | 'center' | 'right' | 'stretch';
export function constraintDecls(c: Constraint): StyleDeclaration[] {
  switch (c) {
    case 'left': return safe([{ prop: 'margin-left', value: '0px' }, { prop: 'margin-right', value: 'auto' }]);
    case 'right': return safe([{ prop: 'margin-left', value: 'auto' }, { prop: 'margin-right', value: '0px' }]);
    case 'center': return safe([{ prop: 'margin-left', value: 'auto' }, { prop: 'margin-right', value: 'auto' }]);
    default: return safe([{ prop: 'width', value: 'auto' }, { prop: 'max-width', value: '100%' }, { prop: 'margin-left', value: '0px' }, { prop: 'margin-right', value: '0px' }]);
  }
}

export function opacityDecls(o: number): StyleDeclaration[] {
  const v = Math.max(0, Math.min(1, Math.round(o * 100) / 100));
  return safe([{ prop: 'opacity', value: v === 1 ? '1' : String(v).replace(/^0(?=\.)/, '0') }]);
}
export function blurDecls(px: number): StyleDeclaration[] {
  const v = Math.max(0, Math.min(40, Math.round(px)));
  return safe([{ prop: 'filter', value: v === 0 ? 'none' : `blur(${v}px)` }]);
}

/** "rgb(12, 34, 56)" or "rgba(...)" or "#abc" to "#rrggbb" (null when transparent or unreadable). */
export function toHex(css: string | null | undefined): string | null {
  const v = (css ?? '').trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(v)) return `#${[...v.slice(1)].map((c) => c + c).join('')}`.toLowerCase();
  const m = /^rgba?\(\s*(\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?\s*\)$/.exec(v);
  if (!m) return null;
  if (m[4] !== undefined && +m[4] === 0) return null;
  return `#${[m[1], m[2], m[3]].map((n) => Math.max(0, Math.min(255, +n!)).toString(16).padStart(2, '0')).join('')}`;
}

/** The style a canvas object copies from the page element (only harmless visual properties; no url()). */
export const MIRROR_PROPS = ['background-color', 'color', 'border-top-width', 'border-top-style', 'border-top-color', 'border-radius', 'padding-top', 'padding-left', 'display', 'align-items', 'justify-content', 'font-size', 'font-family', 'font-weight', 'font-style', 'text-align', 'opacity', 'box-shadow', 'clip-path', 'visibility'] as const;
export function mirrorStyle(read: (prop: string) => string, scale: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of MIRROR_PROPS) {
    let v = read(p);
    if (!v || /url\(|expression|javascript:/i.test(v) || v.length > 300) continue;
    if (p === 'font-size') { const n = parseFloat(v); if (!Number.isFinite(n)) continue; v = `${Math.max(1, n * scale)}px`; }
    if (p === 'border-top-width') { const n = parseFloat(v); if (!Number.isFinite(n)) continue; v = `${Math.max(0, n * scale)}px`; }
    if (p === 'border-radius' && /px/.test(v)) v = v.replace(/([\d.]+)px/g, (_, n: string) => `${+n * scale}px`);
    out[p] = v;
  }
  const bg = read('background-image');
  if (bg && /^(linear|radial)-gradient\(/.test(bg) && !/url\(/i.test(bg) && bg.length < 400) out['background-image'] = bg;
  // The app's own shape picture (decoded and checked against the strict pattern) is shown on the canvas too.
  const pic = bg ? bg.replace(/^url\("(.*)"\)$/, 'url($1)') : '';
  if (pic && isShapePicture(pic)) { out['background-image'] = pic; out['background-size'] = '100% 100%'; out['background-repeat'] = 'no-repeat'; }
  return out;
}

/** Relative path from a page (for example "pages/a.html") to a repository file (for example "img/x.png"). */
export function relativePath(fromPage: string, to: string): string {
  const from = fromPage.split('/').slice(0, -1);
  const target = to.split('/');
  let i = 0;
  while (i < from.length && i < target.length - 1 && from[i] === target[i]) i++;
  return [...from.slice(i).map(() => '..'), ...target.slice(i)].join('/') || to;
}
