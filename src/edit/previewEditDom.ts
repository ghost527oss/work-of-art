// @node: F8.6
// The browser adapter for the Edit pad. Writes ONLY through style.setProperty and style.removeProperty, with validated
// names and values, on elements that carry a data-pb number from the element table. Never runs page code.
import { isSafeDeclaration, type StyleDeclaration } from './styleModel';
import type { Rect } from './geometry';

type Win = Window & { Document: typeof Document; Element: typeof Element };

function byId(doc: Document, id: number): HTMLElement | null {
  if (!Number.isInteger(id) || id < 0) return null;
  const win = doc.defaultView as Win | null;
  if (!win) return null;
  return win.Document.prototype.querySelector.call(doc, `[data-pb="${id}"]`) as HTMLElement | null;
}

const clamp = (n: number) => (Number.isFinite(n) ? Math.max(-100_000, Math.min(100_000, n)) : 0);

export function readRects(doc: Document, ids: readonly number[]): Rect[] {
  const out: Rect[] = [];
  for (const id of ids) {
    const el = byId(doc, id);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    const p = el.parentElement?.closest('[data-pb]');
    const pr = p?.getAttribute('data-pb');
    const parentId = pr ? Number(pr) : undefined;
    out.push({ id, left: clamp(r.left), top: clamp(r.top), width: clamp(r.width), height: clamp(r.height), ...(Number.isInteger(parentId) ? { parentId } : {}) });
  }
  return out;
}

export function elementAtPoint(doc: Document, x: number, y: number, known: ReadonlySet<number>): number | undefined {
  const list = doc.elementsFromPoint(clamp(x), clamp(y));
  for (const el of list) {
    const raw = el.getAttribute('data-pb');
    if (raw === null || raw === '') continue;
    const n = Number(raw);
    if (Number.isInteger(n) && known.has(n)) return n;
  }
  return undefined;
}

export function applyLiveStyle(doc: Document, id: number, decls: readonly StyleDeclaration[]): void {
  const el = byId(doc, id);
  if (!el) return;
  for (const d of decls) if (isSafeDeclaration(d)) el.style.setProperty(d.prop, d.value);
}

export function removeLiveStyle(doc: Document, id: number, props: readonly string[]): void {
  const el = byId(doc, id);
  if (!el) return;
  for (const p of props) if (/^[a-z-]+$/.test(p)) el.style.removeProperty(p);
}

export function getScroll(win: Window): { x: number; y: number } {
  return { x: clamp(win.scrollX), y: clamp(win.scrollY) };
}

export function setScroll(win: Window, pos: { x: number; y: number }): void {
  win.scrollTo(clamp(pos.x), clamp(pos.y));
}

export function scrollPreview(win: Window, dx: number, dy: number): void {
  win.scrollBy(clamp(dx), clamp(dy));
}

/** The element's content-box size in px (what a "width"/"height" style sets), clamped. */
export function contentSize(doc: Document, id: number): { width: number; height: number } | null {
  const el = byId(doc, id);
  const win = doc.defaultView;
  if (!el || !win) return null;
  const cs = win.getComputedStyle(el);
  const w = parseFloat(cs.width);
  const h = parseFloat(cs.height);
  return { width: clamp(Number.isFinite(w) ? w : el.clientWidth), height: clamp(Number.isFinite(h) ? h : el.clientHeight) };
}

/**
 * @node: F16.15 What the Edit canvas needs to mirror one element: a style reader (computed style, read only), its
 * own text when it holds no child elements (at most 120 characters), and its transform values. Never writes.
 */
export function readMirror(doc: Document, id: number): { style(prop: string): string; text?: string; leaf: boolean; translate: string; rotate: string; scale: string; zIndex: string } | null {
  const el = byId(doc, id);
  const win = doc.defaultView;
  if (!el || !win) return null;
  const cs = win.getComputedStyle(el);
  const leaf = el.children.length === 0;
  const raw = leaf ? (el.textContent ?? '').replace(/\s+/g, ' ').trim() : '';
  return {
    style: (p) => cs.getPropertyValue(p),
    ...(raw ? { text: raw.slice(0, 120) } : {}),
    leaf,
    translate: cs.getPropertyValue('translate'),
    rotate: cs.getPropertyValue('rotate'),
    scale: cs.getPropertyValue('scale'),
    zIndex: cs.getPropertyValue('z-index'),
  };
}

/** The page background as the canvas shows it (body, else html), read only. */
export function readPageBackground(doc: Document): { color: string; image: string } {
  const win = doc.defaultView;
  if (!win || !doc.body) return { color: '#ffffff', image: '' };
  const b = win.getComputedStyle(doc.body);
  const h = win.getComputedStyle(doc.documentElement);
  const transparent = (c: string) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  return { color: transparent(b.backgroundColor) ? (transparent(h.backgroundColor) ? '#ffffff' : h.backgroundColor) : b.backgroundColor, image: b.backgroundImage !== 'none' ? b.backgroundImage : '' };
}
