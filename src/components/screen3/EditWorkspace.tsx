// @node: F16.15
// The Edit workspace of Screen 3: MS Word-style ribbon tabs on top (30 Figma and Paint features, icons only, with
// small pop-up menus for sub-options) and a large open canvas below. The canvas is a live board of the screen
// shown in the Sandbox: what is selected there comes straight onto the canvas, where it can be moved, resized,
// rotated, styled and reshaped; drawings, shapes, text, frames and pictures can be added; the screen background can
// be changed. Every change is written into the practice copy of the real source file by the app's own code engine
// (style rules in styleModel/canvasMath, markup in sourceWrite) — never by AI — and the Sandbox rebuilds at once.
// @node: F16.16 (60 fps dragging with one write on release; readable text on dark backgrounds; clear canvas text)
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { alignOffsets, autoLayoutDecls, blurDecls, constraintDecls, cropDecls, distributeOffsets, fitScale, flipDecls, layerDecls, mirrorStyle, moveDecls, opacityDecls, parseRotate, parseScale, parseTranslate, relativePath, rotateDecls, sizeDecls, toHex, zoomStep, type AlignMode, type AutoLayout, type Constraint, type Rect } from '../../edit/canvasMath';
import { boardSvg, canvasBytes, jpegPdf, svgToCanvas, type Board } from '../../edit/exportBoard';
import { previewHandle, previewInfoStore } from '../../edit/previewHandle';
import { isLoadedPreviewUrl } from '../../preview/previewFlags';
import { contentSize, readMirror, readPageBackground, readRects } from '../../edit/previewEditDom';
import { contrast, loopSelect, readableOn, type Pt } from '../../edit/shapeModel';
import { bodyBackground, drawingMarkup, duplicateElement, frameMarkup, imageMarkup, insertBeforeBodyEnd, leafText, MAX_EDIT_TEXT, removeDrawing, removeElement, rewriteBodyStyle, setElementText, shapeMarkup, textMarkup, type ShapeKind, type Stroke } from '../../edit/sourceWrite';
import * as S from '../../edit/styleModel';
import type { StyleDeclaration } from '../../edit/styleModel';
import { practiceContent } from '../../engine/practiceScript';
import { browserDownloader } from '../../export/download';
import { layoutStore } from '../../hooks/useLayout';
import type { EditActions } from '../../hooks/useEditPad';
import type { HarnessActions } from '../../hooks/useHarness';
import type { PreviewActions } from '../../hooks/usePreview';
import { tokenizeHtml } from '../../preview/htmlTokens';
import { openPanelById } from '../../store/layoutSlice';
import { editMenu, sandboxControls } from '../../store/screen3Ui';
import { studioStore, useStudioStore } from '../../store/useStudioStore';
import { BackgroundFields, BorderFields, CornerFields, ShadowFields, SizeFields } from '../EditPads';
import { AnchoredMenu } from './AnchoredMenu';
import { FontsMenu, ShapeMenu } from './EditDock';
import { IconButton } from './IconButton';
import { Icon } from './icons';
import { downloadRepoZip, saveNowInBrowser } from './saveActions';
import { ALL_TOOLS, overlayTool, PAGE_TOOLS, TABS, type TabId, type ToolDef, type ToolId } from './workspaceTools';

const MAX_OBJECTS = 400;
const SWATCHES = ['#000000', '#ffffff', '#7f7f7f', '#c3c3c3', '#880015', '#ed1c24', '#ff7f27', '#fff200', '#22b14c', '#00a2e8', '#3f48cc', '#a349a4', '#b97a57', '#ffaec9', '#ffc90e', '#efe4b0', '#b5e61d', '#99d9ea', '#7092be', '#c8bfe7'];
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;

interface Obj { id: number; key: string; rect: Rect; style: Record<string, string>; text?: string; leaf: boolean; translate: string; rotate: string; scale: string; z: number; draw: boolean }
interface BoardData { w: number; h: number; scrollX: number; scrollY: number; bg: string; bgImage: string; text: string; objects: Obj[] }

let seq = 0;
const newDrawId = () => `pb${Date.now().toString(36)}${(seq++).toString(36)}`.slice(0, 20).toLowerCase();

function useInfo() {
  return useSyncExternalStore(previewInfoStore.subscribe, previewInfoStore.getState, previewInfoStore.getState);
}

function readBoard(elements: ReturnType<typeof previewInfoStore.getState>['elements'], drawKeys: ReadonlySet<string>): BoardData | null {
  const f = previewHandle.frame;
  const doc = f?.contentDocument;
  const win = doc?.defaultView;
  if (!doc || !win || !isLoadedPreviewUrl(doc.URL) || !doc.body) return null;
  const withKey = elements.filter((e) => e.key).slice(0, MAX_OBJECTS);
  const byId = new Map(withKey.map((e) => [e.id, e] as const));
  const rects = readRects(doc, withKey.map((e) => e.id));
  const objects: Obj[] = [];
  for (const r of rects) {
    const e = byId.get(r.id);
    if (!e || r.width <= 0 || r.height <= 0) continue;
    const m = readMirror(doc, r.id);
    if (!m) continue;
    objects.push({ id: r.id, key: e.key!, rect: r, style: mirrorStyle(m.style, 1), text: m.text, leaf: m.leaf, translate: m.translate, rotate: m.rotate, scale: m.scale, z: Number.parseInt(m.zIndex, 10) || 0, draw: drawKeys.has(e.key!) });
  }
  const bg = readPageBackground(doc);
  return { w: win.innerWidth, h: win.innerHeight, scrollX: win.scrollX, scrollY: win.scrollY, bg: bg.color, bgImage: /url\(/i.test(bg.image) ? '' : bg.image, text: win.getComputedStyle(doc.body).color, objects };
}

export interface EditWorkspaceProps { pad: EditActions; preview: PreviewActions; harness: HarnessActions }

export default function EditWorkspace({ pad, preview, harness }: EditWorkspaceProps) {
  const info = useInfo();
  const pv = useStudioStore((s) => s.preview);
  const edit = useStudioStore((s) => s.edit);
  const snapshot = useStudioStore((s) => s.snapshot);
  const applied = useStudioStore((s) => s.work.applied);
  const ctl = useSyncExternalStore(sandboxControls.subscribe, sandboxControls.getState, sandboxControls.getState);

  const [tab, setTab] = useState<TabId>('select');
  const [tool, setToolState] = useState<ToolId>('select');
  const [menu, setMenu] = useState<{ id: ToolId; anchor: HTMLElement } | null>(null);
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [grid, setGrid] = useState({ show: false, snap: false, size: 8 });
  const [rulers, setRulers] = useState(true);
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [color, setColor] = useState('#ffd27a');
  const [stroke, setStroke] = useState({ color: '#000000', width: 2 });
  const [brush, setBrush] = useState<{ kind: 'brush' | 'marker' | 'spray'; size: number }>({ kind: 'brush', size: 6 });
  const [shapeKind, setShapeKind] = useState<ShapeKind>('rectangle');
  const [font, setFont] = useState<{ family?: string; size: number }>({ size: 24 });
  const [picture, setPicture] = useState<string | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [locked, setLocked] = useState<Set<string>>(new Set());
  const [groups, setGroups] = useState<string[][]>([]);
  const [clipboard, setClipboard] = useState<StyleDeclaration[] | null>(null);
  const [notice, setNotice] = useState('');
  const [tick, setTick] = useState(0);
  const [area, setArea] = useState({ w: 600, h: 400 });
  const [drag, setDrag] = useState<null | { kind: 'move' | 'box' | 'lasso' | 'draw' | 'shape' | 'pan' | 'resize' | 'rotate' | 'erase'; x0: number; y0: number; x1: number; y1: number; pts: Pt[]; pan0?: { x: number; y: number } }>(null);
  const [penPts, setPenPts] = useState<Pt[]>([]);
  const [textAt, setTextAt] = useState<Pt | null>(null);
  // Phase 5 C1: the text of an element that is already on the page, edited where it stands.
  const [editText, setEditText] = useState<null | { key: string; line: number; offset: number; rect: Rect; size: number; original: string; openedAt: number }>(null);
  const editRef = useRef(editText);
  editRef.current = editText;
  const cancelTextRef = useRef<() => void>(() => undefined);
  const [pageQuery, setPageQuery] = useState('');
  const canvasRef = useRef<HTMLDivElement | null>(null);

  // The workspace wants room: open the panel wide once, and turn scripts off (editing needs look-only).
  useEffect(() => { layoutStore.update((l) => (l.width === 'narrow' && l.openPanel === 'edit' ? { ...l, width: 'wide' } : l)); }, []);
  useEffect(() => { if (pv.scripts) preview.setScripts(false); }, [pv.scripts, preview]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) setArea({ w: r.width, h: r.height }); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-read the board when the page rebuilds or scrolls.
  useEffect(() => {
    const win = previewHandle.frame?.contentWindow;
    if (!win) return undefined;
    let raf = 0;
    const on = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; setTick((n) => n + 1); }); };
    try { win.addEventListener('scroll', on); win.addEventListener('resize', on); } catch { return undefined; }
    return () => { try { win.removeEventListener('scroll', on); win.removeEventListener('resize', on); } catch { /* gone */ } if (raf) cancelAnimationFrame(raf); };
  }, [info.buildId]);

  const page = info.path;
  const content = useMemo(() => (snapshot && page ? practiceContent(snapshot, applied, page) : undefined), [snapshot, applied, page]);
  const drawKeys = useMemo(() => {
    const out = new Set<string>();
    if (!content) return out;
    for (const e of info.elements) {
      if (!e.key || e.path !== page) continue;
      const t = tokenizeHtml(content.slice(e.startOffset, e.endOffset))[0];
      if (t?.attrs?.some((a) => a.name === 'data-pb-draw')) out.add(e.key);
    }
    return out;
  }, [content, info.elements, page]);
  // `tick` and `buildId` force a fresh read of the live page (scroll, rebuild).
  const board = useMemo(() => readBoard(info.elements, drawKeys), [info.elements, info.buildId, info.ready, drawKeys, tick]);

  const ready = !!board && info.editable && pv.status === 'ready' && pv.mode === 'static';
  const selection = edit.selection;
  const selected = new Set(selection);
  const scale = zoom === 'fit' ? (board ? fitScale(board.w, board.h, area.w - (rulers ? 18 : 0), area.h - (rulers ? 18 : 0)) : 1) : zoom;
  const objOf = (key: string) => board?.objects.find((o) => o.key === key);
  const selObjs = selection.map(objOf).filter((o): o is Obj => !!o);
  const single = selObjs.length === 1 ? selObjs[0]! : null;
  const groupOf = (key: string) => groups.find((g) => g.includes(key)) ?? [key];

  const setTool = (t: ToolId) => {
    setToolState(t);
    const o = overlayTool(t);
    if (o) pad.setTool(o);
    setPenPts([]);
    setTextAt(null);
    cancelTextRef.current();
  };
  const say = (t: string) => setNotice(t);

  /**
   * When a background colour is set, make sure the text on it stays readable: if the current text colour has less
   * than 4.5:1 contrast with the new background, add light or dark text (unless the change already sets a colour).
   */
  const readable = (decls: StyleDeclaration[], currentText: string | null | undefined): StyleDeclaration[] => {
    if (decls.some((d) => d.prop === 'color')) return decls;
    const bgDecl = decls.find((d) => d.prop === 'background-color' && /^#[0-9a-f]{6}$/i.test(d.value));
    const grad = decls.find((d) => d.prop === 'background-image' && /^linear-gradient/.test(d.value))?.value.match(/#[0-9a-f]{6}/gi);
    const bg = bgDecl?.value ?? (grad && grad.length ? grad[0]! : null);
    if (!bg) return decls;
    const cur = toHex(currentText) ?? '#000000';
    const worst = grad && grad.length > 1 ? Math.min(...grad.map((g) => contrast(cur, g))) : contrast(cur, bg);
    return worst >= 4.5 ? decls : [...decls, { prop: 'color', value: readableOn(bg) }];
  };

  // ---- The code engine entry points (all fixed rules, no AI) ----
  const commitTo = (keys: readonly string[], decls: StyleDeclaration[] | ((o: Obj) => StyleDeclaration[])) => {
    const before = studioStore.getState().edit.selection;
    for (const k of keys) {
      const o = objOf(k);
      const d = typeof decls === 'function' ? (o ? decls(o) : []) : decls;
      if (d.length === 0) continue;
      pad.select([k]);
      const r = pad.commit(d);
      if (r.previewOnly > 0 && r.reasons[0]) say(r.reasons[0]);
    }
    pad.select([...before]);
  };
  const commitSel = (d0: StyleDeclaration[]) => {
    if (!selection.length) return;
    const d = readable(d0, selObjs[0]?.style.color);
    const r = pad.commit(d);
    if (r.previewOnly > 0 && r.reasons[0]) say(r.reasons[0]);
  };
  const writePage = (fn: (text: string) => string | null, title: string) => {
    if (!page || content === undefined) { say('Open a page in the Sandbox first.'); return false; }
    const next = fn(content);
    if (next === null) { say('This change cannot be written to the source.'); return false; }
    const why = pad.writeFile(page, next, title);
    if (why) { say(why); return false; }
    setNotice('');
    return true;
  };
  const toPage = (p: Pt): Pt => ({ x: p.x + (board?.scrollX ?? 0), y: p.y + (board?.scrollY ?? 0) });
  const boxOf = (a: Pt, b: Pt) => ({ left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) });
  const remember = (c: string) => setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 10));

  // ---- Pointer on the board (coordinates in the page's viewport pixels) ----
  const local = (e: { clientX: number; clientY: number; currentTarget: EventTarget }): Pt => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const hit = (p: Pt): Obj | undefined => {
    const inside = (board?.objects ?? []).filter((o) => p.x >= o.rect.left && p.x <= o.rect.left + o.rect.width && p.y >= o.rect.top && p.y <= o.rect.top + o.rect.height);
    return inside.sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
  };

  /** Phase 5 fix pass: the text-only element inside `parent` to edit when `parent` itself holds no direct text. */
  const textChildOf = (parent: Obj, p: Pt): Obj | null => {
    if (!board || !content) return null;
    const pe = info.elements.find((x) => x.key === parent.key && x.path === page);
    const within = (c: Obj) => c.rect.left >= parent.rect.left - 1 && c.rect.top >= parent.rect.top - 1 && c.rect.left + c.rect.width <= parent.rect.left + parent.rect.width + 1 && c.rect.top + c.rect.height <= parent.rect.top + parent.rect.height + 1;
    const kids = board.objects.filter((c) => {
      if (c.key === parent.key || !c.leaf || !within(c)) return false;
      const ce = info.elements.find((x) => x.key === c.key && x.path === page);
      return !!ce && (!pe || ce.startOffset > pe.startOffset) && !!leafText(content, ce.startOffset);
    });
    if (kids.length === 0) return null;
    const at = kids.find((c) => p.x >= c.rect.left && p.x <= c.rect.left + c.rect.width && p.y >= c.rect.top && p.y <= c.rect.top + c.rect.height);
    return at ?? kids.reduce((a, b) => (b.rect.top < a.rect.top || (b.rect.top === a.rect.top && b.rect.left < a.rect.left) ? b : a));
  };
  /**
   * Phase 5 C1: opens the text of the element under `p` for editing, filled with what it says now. Only an element that
   * holds nothing but text qualifies; the source is changed by `setElementText`, which touches that text and nothing else.
   * Returns false when there is no such element (the Text tool then adds a new text block, as before).
   */
  const openTextEditor = (p: Pt): boolean => {
    const hitObj = hit(p);
    // A box that wraps text (a header around a heading) has none of its own: edit the text-only element inside it.
    const o = hitObj && !hitObj.leaf ? textChildOf(hitObj, p) : hitObj;
    if (!o || !o.leaf || !content) return false;
    const e = info.elements.find((x) => x.key === o.key && x.path === page);
    const leaf = e ? leafText(content, e.startOffset) : null;
    if (!e || !leaf) return false;
    setTextAt(null);
    pad.select([o.key]);
    setEditText({ key: o.key, line: e.line, offset: e.startOffset, rect: o.rect, size: Number.parseFloat(o.style['font-size'] ?? '') || 16, original: leaf.text, openedAt: performance.now() });
    return true;
  };
  const commitText = (value: string) => {
    const t = editRef.current;
    if (!t) return; // already committed or cancelled (a blur follows Enter and Escape)
    editRef.current = null;
    setEditText(null);
    const v = value.replace(/\s+/g, ' ').trim();
    if (v === '') { say('Type some text. To remove the element, select it and use Delete.'); return; }
    if (v === t.original) return;
    writePage((txt) => setElementText(txt, t.offset, v), `Canvas: edit text at line ${t.line}`);
  };
  const cancelText = () => { editRef.current = null; setEditText(null); };
  cancelTextRef.current = cancelText;

  // Leaving a tool without picking another: Escape (when no menu or text box is taking it) returns to Select and move, and a
  // press outside the canvas, the ribbon, the Sandbox overlay, a menu and a pop-up also ends Lasso.
  const leaveTool = useRef<() => void>(() => undefined);
  leaveTool.current = () => setTool('select');
  const menuOpen = useRef(false);
  menuOpen.current = menu !== null;
  useEffect(() => {
    if (tool === 'select') return undefined;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !menuOpen.current) leaveTool.current(); };
    const onPress = (e: PointerEvent) => {
      if (tool !== 'lasso') return;
      const el = e.target;
      if (!(el instanceof Element)) return;
      if (el.closest('.s3-canvas, .s3-ribbon, .edit-overlay, .s3-menu, .s3-popup')) return;
      leaveTool.current();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress, true);
    return () => { window.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPress, true); };
  }, [tool]);

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (!board || !ready) return;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = local(e);
    const start = { x0: p.x, y0: p.y, x1: p.x, y1: p.y, pts: [p] };
    if (tool === 'hand' || e.button === 1) { setDrag({ kind: 'pan', ...start, pan0: pan }); return; }
    if (tool === 'select') {
      const o = hit(p);
      if (!o) { if (!e.shiftKey) pad.clear(); setDrag({ kind: 'box', ...start }); return; }
      const keys = groupOf(o.key);
      if (e.shiftKey) pad.select(keys, 'toggle'); else if (!selected.has(o.key)) pad.select(keys);
      if (!locked.has(o.key)) setDrag({ kind: 'move', ...start });
      return;
    }
    if (tool === 'box') { setDrag({ kind: 'box', ...start }); return; }
    if (tool === 'lasso') { setDrag({ kind: 'lasso', ...start }); return; }
    if (tool === 'pencil' || tool === 'brush') { setDrag({ kind: 'draw', ...start }); return; }
    if (tool === 'eraser') { setDrag({ kind: 'erase', ...start }); return; }
    if (tool === 'shape' || tool === 'frame' || tool === 'image') { setDrag({ kind: 'shape', ...start }); return; }
    if (tool === 'pen') { setPenPts((q) => [...q, p]); return; }
    if (tool === 'text') { if (!openTextEditor(p)) setTextAt(p); return; }
    if (tool === 'bucket') {
      const o = hit(p);
      const d = S.background(color);
      if (!d.ok) return;
      remember(color);
      if (o) commitTo([o.key], readable([d.decl, { prop: 'background-image', value: 'none' }], o.style.color));
      else writePage((t) => rewriteBodyStyle(t, readable([d.decl, { prop: 'background-image', value: 'none' }], board.text)), 'Canvas: screen background colour');
      return;
    }
    if (tool === 'eyedropper') {
      const o = hit(p);
      const c = o ? toHex(o.style['background-color']) ?? toHex(o.style.color) : toHex(board.bg);
      if (c) { setColor(c); remember(c); say(`Picked ${c}`); }
    }
  };
  // One update per animation frame while dragging (smooth at 60 fps); nothing is written until release.
  const moveRaf = useRef(0);
  const lastMove = useRef<Pt | null>(null);
  useEffect(() => () => { if (moveRaf.current) cancelAnimationFrame(moveRaf.current); }, []);
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    lastMove.current = local(e);
    if (moveRaf.current) return;
    moveRaf.current = requestAnimationFrame(() => { moveRaf.current = 0; const p = lastMove.current; if (p) moveTo(p); });
  };
  const moveTo = (p: Pt) => {
    if (!drag) return;
    if (drag.kind === 'pan') { setPan({ x: drag.pan0!.x + (p.x - drag.x0) * scale, y: drag.pan0!.y + (p.y - drag.y0) * scale }); return; }
    const last = drag.pts[drag.pts.length - 1]!;
    const pts = Math.hypot(p.x - last.x, p.y - last.y) * scale >= 2 && drag.pts.length < 3000 ? [...drag.pts, p] : drag.pts;
    setDrag({ ...drag, x1: p.x, y1: p.y, pts });
    if (drag.kind === 'move' && single && !locked.has(single.key)) {
      pad.live(moveDecls(parseTranslate(single.translate), p.x - drag.x0, p.y - drag.y0, grid.size, grid.snap));
    }
    if (drag.kind === 'resize' && single) { const g = resizeGhost(drag, p); pad.live(sizeDecls(g.w, g.h)); }
    if (drag.kind === 'rotate' && single) pad.live(rotateDecls(rotateGhost(drag, p), grid.snap));
  };
  const startSize = useRef<{ w: number; h: number } | null>(null);
  const resizeGhost = (d: { x0: number; y0: number }, p: Pt) => {
    const s0 = startSize.current ?? { w: single?.rect.width ?? 0, h: single?.rect.height ?? 0 };
    return { w: Math.max(1, s0.w + (p.x - d.x0)), h: Math.max(1, s0.h + (p.y - d.y0)) };
  };
  const rotateGhost = (d: { x0: number; y0: number }, p: Pt) => {
    if (!single) return 0;
    const c = { x: single.rect.left + single.rect.width / 2, y: single.rect.top + single.rect.height / 2 };
    return parseRotate(single.rotate) + ((Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(d.y0 - c.y, d.x0 - c.x)) * 180) / Math.PI;
  };
  const onUp = () => {
    if (moveRaf.current) { cancelAnimationFrame(moveRaf.current); moveRaf.current = 0; }
    const d0 = drag;
    const lp = lastMove.current;
    const d = d0 && lp ? { ...d0, x1: lp.x, y1: lp.y, pts: Math.hypot(lp.x - d0.pts[d0.pts.length - 1]!.x, lp.y - d0.pts[d0.pts.length - 1]!.y) > 0 ? [...d0.pts, lp] : d0.pts } : d0;
    lastMove.current = null;
    setDrag(null);
    if (!d || !board) return;
    const dx = d.x1 - d.x0;
    const dy = d.y1 - d.y0;
    if (d.kind === 'move') {
      if (Math.hypot(dx, dy) * scale < 2) { pad.cancelLive(['translate']); return; }
      commitTo(selection.filter((k) => !locked.has(k)), (o) => moveDecls(parseTranslate(o.translate), dx, dy, grid.size, grid.snap));
      return;
    }
    if (d.kind === 'box') {
      const b = boxOf({ x: d.x0, y: d.y0 }, { x: d.x1, y: d.y1 });
      if (b.width < 3 && b.height < 3) return;
      const keys = board.objects.filter((o) => o.rect.left >= b.left && o.rect.top >= b.top && o.rect.left + o.rect.width <= b.left + b.width && o.rect.top + o.rect.height <= b.top + b.height);
      const ids = new Set(keys.map((o) => o.id));
      pad.select(keys.filter((o) => o.rect.parentId === undefined || !ids.has(o.rect.parentId)).map((o) => o.key));
      return;
    }
    if (d.kind === 'lasso') {
      const ids = loopSelect(board.objects.map((o) => o.rect), d.pts).slice(0, 20);
      const keys = ids.map((id) => board.objects.find((o) => o.id === id)!.key);
      pad.select(keys);
      const one = ids.length === 1 ? board.objects.find((o) => o.id === ids[0]) : undefined;
      editMenu.update((s) => ({ ...s, loop: one ? { points: d.pts, key: one.key, box: { left: one.rect.left, top: one.rect.top, width: one.rect.width, height: one.rect.height } } : null }));
      return;
    }
    if (d.kind === 'draw') {
      if (d.pts.length < 2) return;
      const s: Stroke = tool === 'pencil'
        ? { points: d.pts.map(toPage), color, width: 2, kind: 'pencil' }
        : { points: d.pts.map(toPage), color, width: brush.size, kind: brush.kind };
      const mk = drawingMarkup(newDrawId(), [s]);
      if (mk) { remember(color); writePage((t) => insertBeforeBodyEnd(t, mk), `Canvas: ${tool === 'pencil' ? 'pencil' : `${brush.kind}`} drawing`); }
      return;
    }
    if (d.kind === 'erase') {
      const touched = board.objects.filter((o) => o.draw && d.pts.some((p) => p.x >= o.rect.left - 6 && p.x <= o.rect.left + o.rect.width + 6 && p.y >= o.rect.top - 6 && p.y <= o.rect.top + o.rect.height + 6));
      if (touched.length === 0 || !content) { say('The eraser removes drawings and shapes made here.'); return; }
      writePage((t) => {
        let out: string | null = t;
        for (const o of touched) {
          const e = info.elements.find((x) => x.key === o.key);
          const tok = e ? tokenizeHtml(t.slice(e.startOffset, e.endOffset))[0] : undefined;
          const id = tok?.attrs?.find((a) => a.name === 'data-pb-draw')?.value;
          if (id && out) out = removeDrawing(out, id);
        }
        return out;
      }, `Canvas: erased ${touched.length} drawing${touched.length === 1 ? '' : 's'}`);
      return;
    }
    if (d.kind === 'shape') {
      const a = toPage({ x: d.x0, y: d.y0 });
      const z = toPage({ x: d.x1, y: d.y1 });
      const small = Math.hypot(dx, dy) * scale < 4;
      const b = small ? { left: a.x - 60, top: a.y - 40, width: 120, height: 80 } : boxOf(a, z);
      const id = newDrawId();
      let mk: string | null = null;
      if (tool === 'frame') mk = frameMarkup(id, b, '#ffffff');
      else if (tool === 'image') {
        if (!picture || !page) { say('Choose a picture in the Picture menu first.'); return; }
        mk = imageMarkup(id, b, relativePath(page, picture), picture.split('/').pop());
      } else mk = shapeMarkup(id, shapeKind, b, color, stroke.color, stroke.width, small ? undefined : a, small ? undefined : z);
      if (mk) { remember(color); writePage((t) => insertBeforeBodyEnd(t, mk!), `Canvas: ${tool === 'shape' ? shapeKind : tool}`); }
    }
  };

  const finishPen = () => {
    if (penPts.length < 2) { setPenPts([]); return; }
    const mk = drawingMarkup(newDrawId(), [{ points: penPts.map(toPage), color: stroke.color, width: Math.max(1, stroke.width), kind: 'pen' }]);
    setPenPts([]);
    if (mk) writePage((t) => insertBeforeBodyEnd(t, mk), 'Canvas: pen path');
  };

  // Resize and rotate handles on the one selected object.
  const startHandle = (e: RPointerEvent, kind: 'resize' | 'rotate') => {
    e.stopPropagation();
    if (!single || locked.has(single.key)) return;
    const board0 = (e.currentTarget as HTMLElement).closest('.s3-board') as HTMLElement | null;
    if (!board0) return;
    board0.setPointerCapture?.(e.pointerId);
    const doc = previewHandle.frame?.contentDocument;
    const cs = doc ? contentSize(doc, single.id) : null;
    startSize.current = cs ? { w: cs.width, h: cs.height } : { w: single.rect.width, h: single.rect.height };
    const r = board0.getBoundingClientRect();
    const p = { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
    setDrag({ kind, x0: p.x, y0: p.y, x1: p.x, y1: p.y, pts: [p] });
  };
  const handleUp = () => {
    const d = drag;
    if (!d || !single || (d.kind !== 'resize' && d.kind !== 'rotate')) { onUp(); return; }
    if (moveRaf.current) { cancelAnimationFrame(moveRaf.current); moveRaf.current = 0; }
    setDrag(null);
    const end = lastMove.current ?? { x: d.x1, y: d.y1 };
    if (d.kind === 'resize') { const g = resizeGhost(d, end); commitSel(sizeDecls(g.w, g.h)); }
    else commitSel(rotateDecls(rotateGhost(d, end), grid.snap));
  };

  // ---- Ribbon actions ----
  const pages = ctl?.pages ?? (page ? [page] : []);
  const pictures = useMemo(() => (snapshot?.inventory.entries ?? []).filter((e) => e.entryType === 'file' && PICTURE.test(e.path)).map((e) => e.path).slice(0, 200), [snapshot]);
  const act = (t: ToolDef, anchor: HTMLElement) => {
    setNotice('');
    // A canvas mode without a menu (Lasso, Box, Hand, Pencil, ...) is a switch: pressing the active one turns it off and
    // returns to Select and move.
    if (t.mode && !t.menu && tool === t.id && t.id !== 'select') { setTool('select'); return; }
    if (t.mode) setTool(t.id);
    if (t.menu) { setMenu((m) => (m?.id === t.id ? null : { id: t.id, anchor })); return; }
    switch (t.id) {
      case 'undo': harness.run('undo'); break;
      case 'redo': harness.run('redo'); break;
      case 'history': layoutStore.update((s) => openPanelById(s, 'history')); break;
      case 'copy': if (single) { setClipboard(styleOf(single)); say('Style copied'); } break;
      case 'paste': if (clipboard) commitSel(clipboard); break;
      case 'duplicate': {
        const e = single && info.elements.find((x) => x.key === single.key);
        if (e) writePage((txt) => duplicateElement(txt, e.startOffset), `Canvas: duplicate ${e.tag} at line ${e.line}`);
        break;
      }
      case 'delete': {
        const e = single && info.elements.find((x) => x.key === single.key);
        if (e) { pad.clear(); writePage((txt) => removeElement(txt, e.startOffset), `Canvas: delete ${e.tag} at line ${e.line}`); }
        break;
      }
      default: break;
    }
  };
  /** The copyable style of an object: what the canvas reads, turned into validated declarations. */
  const styleOf = (o: Obj): StyleDeclaration[] => {
    const out: StyleDeclaration[] = [];
    const bg = toHex(o.style['background-color']);
    const fg = toHex(o.style.color);
    if (bg) out.push({ prop: 'background-color', value: bg });
    if (fg) out.push({ prop: 'color', value: fg });
    const r = /^(\d+)px$/.exec(o.style['border-radius'] ?? '');
    if (r) out.push({ prop: 'border-radius', value: `${r[1]}px` });
    return out.filter(S.isSafeDeclaration);
  };

  const applyOffsets = (offsets: Map<number, { dx: number; dy: number }>) => {
    const keys = selObjs.filter((o) => offsets.has(o.id) && !locked.has(o.key)).map((o) => o.key);
    commitTo(keys, (o) => { const v = offsets.get(o.id)!; return moveDecls(parseTranslate(o.translate), v.dx, v.dy); });
  };

  const menuBody = (id: ToolId): ReactNode => {
    const commitP = { onCommit: commitSel, onResetGroup: (props: string[]) => { const keys = new Set(selection); pad.removePreviewOnly((c) => keys.has(c.elementKey) && props.includes(c.property)); } };
    const choice = (label: string, on: () => void, pressed?: boolean) => <button key={label} type="button" aria-pressed={pressed} onClick={on}>{label}</button>;
    switch (id) {
      case 'zoom': return <div className="s3-menu-choices">{choice('Zoom in', () => setZoom(zoomStep(scale, 1)))}{choice('Zoom out', () => setZoom(zoomStep(scale, -1)))}{choice('Fit', () => { setZoom('fit'); setPan({ x: 0, y: 0 }); }, zoom === 'fit')}{choice('100%', () => setZoom(1), zoom === 1)}<p className="note">{Math.round(scale * 100)}%</p></div>;
      case 'rulers': return <div className="s3-menu-choices">{choice(rulers ? 'Hide rulers' : 'Show rulers', () => setRulers((r) => !r))}{choice('Add a vertical guide', () => setGuides((g) => ({ ...g, x: [...g.x, Math.round((board?.w ?? 0) / 2)] })))}{choice('Add a horizontal guide', () => setGuides((g) => ({ ...g, y: [...g.y, Math.round((board?.h ?? 0) / 2)] })))}{choice('Clear guides', () => setGuides({ x: [], y: [] }))}</div>;
      case 'grid': return <div className="s3-menu-choices">{choice('Grid', () => setGrid((g) => ({ ...g, show: !g.show })), grid.show)}{choice('Snap', () => setGrid((g) => ({ ...g, snap: !g.snap })), grid.snap)}{[4, 8, 16, 32].map((n) => choice(`${n} px`, () => setGrid((g) => ({ ...g, size: n })), grid.size === n))}</div>;
      case 'handles': return <div className="s3-menu-choices">{choice('Rotate left', () => single && commitSel(rotateDecls(parseRotate(single.rotate) - 90)))}{choice('Rotate right', () => single && commitSel(rotateDecls(parseRotate(single.rotate) + 90)))}{choice('No rotation', () => commitSel(rotateDecls(0)))}<p className="note">Drag the corner to resize and the top knob to rotate.</p></div>;
      case 'brush': return <><div className="s3-menu-choices">{(['brush', 'marker', 'spray'] as const).map((k) => choice(k[0]!.toUpperCase() + k.slice(1), () => setBrush((b) => ({ ...b, kind: k })), brush.kind === k))}</div><div className="s3-menu-choices">{[2, 4, 8, 16, 32].map((n) => <button key={n} type="button" aria-pressed={brush.size === n} aria-label={`${n} px`} onClick={() => setBrush((b) => ({ ...b, size: n }))}><span className="s3-dot" style={{ width: Math.min(24, n), height: Math.min(24, n) }} /></button>)}</div></>;
      case 'shape': return <><div className="s3-menu-choices">{(['rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'star'] as const).map((k) => <IconButton key={k} size="sm" icon={k === 'line' ? 'lineTool' : k === 'arrow' ? 'arrowTool' : k === 'star' ? 'shape' : k} label={k[0]!.toUpperCase() + k.slice(1)} pressed={shapeKind === k} onClick={() => { setShapeKind(k); setTool('shape'); }} />)}</div>{single && <><p className="s3-menu-title">Reshape the selected item</p><ShapeMenu selection={selection} onCommit={commitSel} /></>}</>;
      case 'text': return <><FontsMenu onCommit={(d) => { const fam = d[0]?.value; setFont((f) => ({ ...f, family: fam })); if (selection.length) commitSel(d); }} /><p><label>Size <input type="number" min={6} max={200} value={font.size} onChange={(e) => setFont((f) => ({ ...f, size: Math.max(6, Math.min(200, +e.target.value || 24)) }))} /></label></p></>;
      case 'image': return pictures.length === 0 ? <p>This project has no pictures.</p> : <ul className="s3-pick-list">{pictures.map((p) => <li key={p}><button type="button" aria-pressed={picture === p} onClick={() => { setPicture(p); setTool('image'); }}>{p}</button></li>)}</ul>;
      case 'fill': return <><BackgroundFields {...commitP} />{pictures.length > 0 && <><p className="s3-menu-title">Picture fill</p><ul className="s3-pick-list">{pictures.slice(0, 40).map((p) => <li key={p}><button type="button" onClick={() => page && commitSel([{ prop: 'background-image', value: `url(${relativePath(page, p)})` }, { prop: 'background-size', value: 'cover' }, { prop: 'background-position', value: 'center' }, { prop: 'background-repeat', value: 'no-repeat' }].filter(S.isSafeDeclaration))}>{p}</button></li>)}</ul></>}</>;
      case 'stroke': return <><BorderFields {...commitP} /><p className="s3-menu-title">Outline</p><div className="s3-menu-choices">{[0, 1, 2, 4].map((n) => choice(`${n} px`, () => commitSel([{ prop: 'outline-width', value: `${n}px` }, { prop: 'outline-style', value: n ? 'solid' : 'none' }, ...(S.color('outline-color', stroke.color).ok ? [{ prop: 'outline-color', value: stroke.color }] : [])].filter(S.isSafeDeclaration))))}</div><p><label>Line colour <input type="color" value={stroke.color} onChange={(e) => setStroke((s) => ({ ...s, color: e.target.value }))} /></label> <label>Line width <input type="number" min={0} max={40} value={stroke.width} onChange={(e) => setStroke((s) => ({ ...s, width: Math.max(0, Math.min(40, +e.target.value || 0)) }))} /></label></p></>;
      case 'palette': return <><div className="s3-swatches">{[...recent, ...SWATCHES.filter((c) => !recent.includes(c))].slice(0, 28).map((c) => <button key={c} type="button" className="s3-swatch" aria-label={c} aria-pressed={color === c} style={{ background: c }} onClick={() => setColor(c)} />)}</div><p><label>Custom colour <input type="color" value={color} onChange={(e) => { setColor(e.target.value); remember(e.target.value); }} /></label></p></>;
      case 'effects': return <><ShadowFields {...commitP} /><LiveRange label="Blur" min={0} max={20} start={0} onLive={(v) => pad.live(blurDecls(v))} onCommit={(v) => commitSel(blurDecls(v))} /></>;
      case 'opacity': return <><LiveRange label="Opacity" min={0} max={100} start={100} onLive={(v) => pad.live(opacityDecls(v / 100))} onCommit={(v) => commitSel(opacityDecls(v / 100))} /><CornerFields {...commitP} /></>;
      case 'layers': {
        const list = [...(board?.objects ?? [])].slice(0, 80);
        return <ul className="s3-layers">{list.map((o) => {
          const e = info.elements.find((x) => x.key === o.key);
          const hidden = o.style.visibility === 'hidden';
          return (
            <li key={o.key} className={selected.has(o.key) ? 'is-on' : ''}>
              <button type="button" className="s3-layer-name" onClick={() => pad.select([o.key])}>{e ? `${e.tag} · line ${e.line}` : o.key}{o.draw ? ' · drawing' : ''}</button>
              <IconButton size="sm" icon={hidden ? 'eyeOff' : 'eye'} label={hidden ? 'Show' : 'Hide'} onClick={() => commitTo([o.key], [{ prop: 'visibility', value: hidden ? 'visible' : 'hidden' }])} />
              <IconButton size="sm" icon={locked.has(o.key) ? 'lock' : 'unlock'} label={locked.has(o.key) ? 'Unlock' : 'Lock'} onClick={() => setLocked((l) => { const n = new Set(l); if (n.has(o.key)) n.delete(o.key); else n.add(o.key); return n; })} />
              <IconButton size="sm" icon="up" label="Bring forward" onClick={() => commitTo([o.key], layerDecls(o.z + 1))} />
              <IconButton size="sm" icon="down" label="Send backward" onClick={() => commitTo([o.key], layerDecls(o.z - 1))} />
            </li>
          );
        })}</ul>;
      }
      case 'align': {
        const rects = selObjs.map((o) => o.rect);
        const pageBox = { width: board?.w ?? 0, height: board?.h ?? 0 };
        const al = (m: AlignMode) => applyOffsets(alignOffsets(rects, m, pageBox));
        const icons: Array<[AlignMode, string]> = [['left', 'Left'], ['center', 'Centre'], ['right', 'Right'], ['top', 'Top'], ['middle', 'Middle'], ['bottom', 'Bottom']];
        return <><div className="s3-menu-choices">{icons.map(([m, l]) => choice(l, () => al(m)))}</div><div className="s3-menu-choices">{choice('Spread across', () => applyOffsets(distributeOffsets(rects, 'h')))}{choice('Spread down', () => applyOffsets(distributeOffsets(rects, 'v')))}</div><div className="s3-menu-choices">{choice('Group', () => { if (selection.length > 1) setGroups((g) => [...g.filter((x) => !x.some((k) => selected.has(k))), [...selection]]); })}{choice('Ungroup', () => setGroups((g) => g.filter((x) => !x.some((k) => selected.has(k)))))}</div></>;
      }
      case 'autolayout': return <AutoLayoutMenu onLayout={(a) => commitSel(autoLayoutDecls(a))} onConstraint={(c) => commitSel(constraintDecls(c))} />;
      case 'crop': return <CropMenu onCrop={(t, r, b, l) => commitSel(cropDecls(t, r, b, l))} onReset={() => commitSel([{ prop: 'clip-path', value: 'none' }])} />;
      case 'flip': return <div className="s3-menu-choices">{choice('Flip across', () => single && commitSel(flipDecls(parseScale(single.scale), 'h')))}{choice('Flip up and down', () => single && commitSel(flipDecls(parseScale(single.scale), 'v')))}</div>;
      case 'rotate': return <div className="s3-menu-choices">{[-90, 90, 180].map((a) => choice(`${a > 0 ? '+' : ''}${a}°`, () => single && commitSel(rotateDecls(parseRotate(single.rotate) + a))))}{choice('Straighten', () => commitSel(rotateDecls(0)))}</div>;
      case 'resize': return <SizeFields {...commitP} />;
      case 'export': return <div className="s3-menu-choices">{(['SVG', 'PNG', 'PDF'] as const).map((k) => choice(k, () => void exportAs(k)))}</div>;
      case 'save': return <div className="s3-menu-choices">{choice('Save', () => say(saveNowInBrowser().message))}{choice('Download .zip', () => say(downloadRepoZip().message))}</div>;
      case 'pages': {
        const q = pageQuery.trim().toLowerCase();
        return <><input type="search" aria-label="Find a screen" placeholder="Find a screen" value={pageQuery} onChange={(e) => setPageQuery(e.target.value)} /><ul className="s3-pick-list">{pages.filter((p) => !q || p.toLowerCase().includes(q)).map((p) => {
          const bg = snapshot ? bodyBackground(practiceContent(snapshot, applied, p)) : {};
          return <li key={p}><button type="button" aria-pressed={p === page} onClick={() => { pad.clear(); preview.setEntry(p); }}><span className="s3-swatch-sm" style={bg.color && /^#[0-9a-f]{6}$/i.test(bg.color) ? { background: bg.color } : undefined} />{p}</button></li>;
        })}</ul></>;
      }
      case 'background': {
        const cur = toHex(board?.bg) ?? '#ffffff';
        const write = (d: StyleDeclaration[], what: string) => writePage((t) => rewriteBodyStyle(t, readable(d, board?.text)), `Canvas: screen background ${what}`);
        const liveBody = (c: string) => { try { const b = previewHandle.frame?.contentDocument?.body; if (b && /^#[0-9a-f]{6}$/i.test(c)) b.style.setProperty('background-color', c); } catch { /* the page changed */ } };
        return <BackgroundMenu current={cur} pictures={pictures} page={page} onLive={liveBody} onColour={(c) => write([{ prop: 'background-color', value: c }], 'colour')} onGradient={(a, b, ang) => { const g = S.gradient(a, b, ang); if (g.ok) write([g.decl], 'gradient'); }} onPicture={(p) => page && write([{ prop: 'background-image', value: `url(${relativePath(page, p)})` }, { prop: 'background-size', value: 'cover' }, { prop: 'background-position', value: 'center' }, { prop: 'background-repeat', value: 'no-repeat' }].filter(S.isSafeDeclaration), 'picture')} onRemove={() => write([{ prop: 'background-color', value: 'transparent' }, { prop: 'background-image', value: 'none' }], 'removed')} />;
      }
      default: return null;
    }
  };

  async function exportAs(kind: 'SVG' | 'PNG' | 'PDF') {
    if (!board) return;
    const b: Board = {
      width: board.w, height: board.h, background: toHex(board.bg) ?? '#ffffff',
      objects: board.objects.map((o) => ({ left: o.rect.left, top: o.rect.top, width: o.rect.width, height: o.rect.height, fill: toHex(o.style['background-color']) ?? undefined, radius: parseFloat(o.style['border-radius'] ?? '0') || 0, text: o.text, color: toHex(o.style.color) ?? undefined, fontSize: parseFloat(o.style['font-size'] ?? '14') || 14 })),
    };
    const svg = boardSvg(b);
    const d = browserDownloader();
    const name = (page ?? 'screen').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.html?$/i, '');
    if (kind === 'SVG') { d.download(`${name}.svg`, svg, 'image/svg+xml'); return; }
    const c = await svgToCanvas(svg, board.w, board.h);
    if (!c) { say('The picture could not be made.'); return; }
    if (kind === 'PNG') { const bytes = await canvasBytes(c, 'image/png'); if (bytes) d.downloadBytes(`${name}.png`, bytes, 'image/png'); }
    else { const jpg = await canvasBytes(c, 'image/jpeg'); if (jpg) d.downloadBytes(`${name}.pdf`, jpegPdf(jpg, c.width, c.height, board.w * 0.75, board.h * 0.75), 'application/pdf'); }
    c.width = c.height = 0;
  }

  const activeTab = TABS.find((t) => t.id === tab)!;
  const toolButton = (t: ToolDef) => (
    <IconButton
      key={t.id}
      icon={t.icon}
      size="sm"
      label={t.label}
      hint={t.label}
      data-tool={t.id}
      pressed={(t.mode && tool === t.id) || menu?.id === t.id}
      disabled={!ready || (!!t.needsSelection && selection.length === 0)}
      onClick={(e) => act(t, e.currentTarget)}
    />
  );

  const W = (board?.w ?? 0) * scale;
  const H = (board?.h ?? 0) * scale;
  const ox = Math.max(0, (area.w - W) / 2) + pan.x;
  const oy = Math.max(0, (area.h - H) / 2) + pan.y;
  const live = drag && drag.kind === 'move' ? { dx: (drag.x1 - drag.x0) * scale, dy: (drag.y1 - drag.y0) * scale } : null;

  return (
    <section className="s3-workspace" aria-label="Edit workspace">
      <div className="s3-ribbon">
        <div className="s3-ribbon-tabs" role="tablist" aria-label="Edit tabs">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className="s3-rtab" data-hint={t.label} onClick={() => { setTab(t.id); setMenu(null); }}>
              <Icon name={t.icon} size={16} />
              <span>{t.label}</span>
            </button>
          ))}
        </div>
        <div className="s3-ribbon-tools" role="toolbar" aria-label={`${activeTab.label} tools`}>
          {activeTab.tools.map(toolButton)}
          <span className="s3-ribbon-gap" />
          {PAGE_TOOLS.map(toolButton)}
        </div>
      </div>
      {menu && (() => {
        const def = ALL_TOOLS.find((t) => t.id === menu.id);
        return <AnchoredMenu anchor={menu.anchor} title={def?.label ?? ''} onClose={() => setMenu(null)} prefer={['below', 'left', 'right']} width={menu.id === 'layers' || menu.id === 'pages' ? 300 : 260}>{menuBody(menu.id)}</AnchoredMenu>;
      })()}
      {notice && <p className="s3-ws-notice" role="status">{notice}</p>}
      <div ref={canvasRef} className={`s3-canvas${rulers ? ' has-rulers' : ''}`} data-tool={tool}>
        {!board || !ready ? (
          <div className="s3-canvas-empty"><Icon name="window" size={56} /></div>
        ) : (
          <div
            className="s3-board"
            style={{ left: ox, top: oy, width: W, height: H, background: board.bg, backgroundImage: board.bgImage || undefined, backgroundSize: grid.show ? `${grid.size * scale}px ${grid.size * scale}px` : undefined }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={handleUp}
            onPointerCancel={() => { setDrag(null); pad.cancelLive(['translate']); }}
            onDoubleClick={(e) => { if (tool === 'pen') finishPen(); else if (tool === 'select' && !openTextEditor(local(e))) say('There is no text to edit here. Double-click the text itself.'); }}
            onWheel={(e) => { if (e.ctrlKey || e.metaKey) { setZoom(zoomStep(scale, e.deltaY < 0 ? 1 : -1)); } else setPan((p) => ({ x: p.x - e.deltaX, y: p.y - e.deltaY })); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && tool === 'pen') finishPen(); if (e.key === 'Escape') { setPenPts([]); setTextAt(null); cancelText(); } }}
            tabIndex={0}
            role="application"
            aria-label="Canvas"
          >
            {grid.show && <div className="s3-grid" style={{ backgroundSize: `${grid.size * scale}px ${grid.size * scale}px` }} />}
            {board.objects.map((o) => {
              const sel = selected.has(o.key);
              const st: Record<string, string | number> = { left: o.rect.left * scale, top: o.rect.top * scale, width: o.rect.width * scale, height: o.rect.height * scale };
              if (o.leaf || sel) Object.assign(st, mirrorStyleScaled(o.style, scale));
              else if (o.style['background-color']) st.backgroundColor = o.style['background-color'];
              if (sel && live && !locked.has(o.key)) st.transform = `translate(${live.dx}px, ${live.dy}px)`;
              if (sel && single && drag && lastMove.current && (drag.kind === 'resize' || drag.kind === 'rotate')) {
                if (drag.kind === 'resize') { const g = resizeGhost(drag, lastMove.current); st.width = (g.w + (o.rect.width - (startSize.current?.w ?? o.rect.width))) * scale; st.height = (g.h + (o.rect.height - (startSize.current?.h ?? o.rect.height))) * scale; }
                else st.transform = `rotate(${rotateGhost(drag, lastMove.current) - parseRotate(o.rotate)}deg)`;
              }
              // The canvas always shows text clearly: on a background it cannot be read on, show it light or dark.
              if (o.leaf && o.text) {
                const fg = toHex(o.style.color);
                // A shape picture carries its own fill (and the shape model already chose readable text for it).
                const pic = o.style['background-image'];
                const fill = pic ? /fill%3D%27(%23|#)([0-9a-f]{6})/i.exec(pic) : null;
                const bgc = fill ? `#${fill[2]!.toLowerCase()}` : toHex(o.style['background-color']) ?? toHex(board.bg) ?? '#ffffff';
                if (fg && contrast(fg, bgc) < 3) st.color = readableOn(bgc);
              }
              return (
                <div key={o.key} className={`s3-obj${sel ? ' is-sel' : ''}${o.leaf ? ' is-leaf' : ''}${locked.has(o.key) ? ' is-locked' : ''}`} style={st} data-key={o.key}>
                  {o.leaf && o.text ? <span className="s3-obj-text">{o.text}</span> : null}
                </div>
              );
            })}
            {single && !drag && (
              <div className="s3-handles" style={{ left: single.rect.left * scale, top: single.rect.top * scale, width: single.rect.width * scale, height: single.rect.height * scale }}>
                <span className="s3-h-rotate" onPointerDown={(e) => startHandle(e, 'rotate')} aria-hidden="true" />
                <span className="s3-h-resize" onPointerDown={(e) => startHandle(e, 'resize')} aria-hidden="true" />
              </div>
            )}
            {guides.x.map((x, i) => <div key={`gx${i}`} className="s3-guide s3-guide-v" style={{ left: x * scale }} />)}
            {guides.y.map((y, i) => <div key={`gy${i}`} className="s3-guide s3-guide-h" style={{ top: y * scale }} />)}
            <svg className="s3-board-ink" width={W} height={H} aria-hidden="true">
              {drag && (drag.kind === 'draw' || drag.kind === 'lasso' || drag.kind === 'erase') && (
                <polyline points={drag.pts.map((p) => `${p.x * scale},${p.y * scale}`).join(' ')} className={`ink-${drag.kind}`} style={drag.kind === 'draw' ? { stroke: color, strokeWidth: (tool === 'pencil' ? 2 : brush.size) * scale } : undefined} />
              )}
              {drag && (drag.kind === 'box' || drag.kind === 'shape') && (() => { const b = boxOf({ x: drag.x0, y: drag.y0 }, { x: drag.x1, y: drag.y1 }); return <rect x={b.left * scale} y={b.top * scale} width={b.width * scale} height={b.height * scale} className="ink-box" />; })()}
              {penPts.length > 0 && <polyline points={penPts.map((p) => `${p.x * scale},${p.y * scale}`).join(' ')} className="ink-pen" />}
            </svg>
            {editText && (
              <input
                className="s3-text-input is-edit"
                style={{ left: editText.rect.left * scale, top: editText.rect.top * scale, width: Math.max(96, editText.rect.width * scale + 12), fontSize: Math.max(10, editText.size * scale) }}
                // Focus once the click that opened it has finished: the browser moves focus to the board at the end of that click.
                ref={(el) => { if (el && el.dataset.ready !== '1') { el.dataset.ready = '1'; window.setTimeout(() => { el.focus(); el.select(); }, 0); } }}
                aria-label="Edit text"
                defaultValue={editText.original}
                maxLength={MAX_EDIT_TEXT}
                onPointerDown={(e) => e.stopPropagation()}
                onBlur={(e) => {
                  // A blur in the first moments is that same click taking focus away: keep the editor open and take focus back.
                  if (performance.now() - editText.openedAt < 300) { e.currentTarget.focus(); return; }
                  commitText(e.currentTarget.value);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') { e.stopPropagation(); cancelText(); return; }
                  if (e.key === 'Enter') { e.preventDefault(); commitText(e.currentTarget.value); }
                }}
              />
            )}
            {textAt && (
              <input
                className="s3-text-input"
                style={{ left: textAt.x * scale, top: textAt.y * scale, fontSize: Math.max(10, font.size * scale) }}
                autoFocus
                aria-label="Text"
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') { setTextAt(null); return; }
                  if (e.key !== 'Enter') return;
                  const v = (e.target as HTMLInputElement).value;
                  const at = toPage(textAt);
                  const mk = textMarkup(newDrawId(), { left: at.x, top: at.y, width: Math.max(40, v.length * font.size * 0.6), height: font.size * 1.4 }, v, color, font.size, font.family);
                  setTextAt(null);
                  if (mk) writePage((t) => insertBeforeBodyEnd(t, mk), 'Canvas: text');
                }}
              />
            )}
          </div>
        )}
        {rulers && board && ready && <Rulers scale={scale} ox={ox} oy={oy} w={board.w} h={board.h} onGuide={(axis, v) => setGuides((g) => (axis === 'x' ? { ...g, x: [...g.x, v] } : { ...g, y: [...g.y, v] }))} />}
      </div>
    </section>
  );
}

function mirrorStyleScaled(style: Record<string, string>, scale: number): Record<string, string> {
  const out: Record<string, string> = {};
  const camel = (p: string) => p.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  for (const [k, v] of Object.entries(style)) {
    let val = v;
    if (k === 'font-size' || k === 'border-top-width') { const n = parseFloat(v); if (Number.isFinite(n)) val = `${Math.max(k === 'font-size' ? 1 : 0, n * scale)}px`; }
    if (k === 'border-radius') val = v.replace(/([\d.]+)px/g, (_, n: string) => `${+n * scale}px`);
    if (k === 'padding-top' || k === 'padding-left') { const n = parseFloat(v); if (!Number.isFinite(n)) continue; val = `${n * scale}px`; }
    if (k === 'display') { if (v === 'inline-flex' || v === 'flex') { out.display = 'flex'; } continue; }
    if (k === 'visibility') { if (v === 'hidden') out.opacity = '0.25'; continue; }
    if (k.startsWith('border-top-')) out[camel(k.replace('border-top-', 'border-'))] = val;
    else out[camel(k)] = val;
  }
  return out;
}

function Rulers({ scale, ox, oy, w, h, onGuide }: { scale: number; ox: number; oy: number; w: number; h: number; onGuide(axis: 'x' | 'y', v: number): void }) {
  const step = scale >= 1 ? 50 : scale >= 0.5 ? 100 : 200;
  const xs = Array.from({ length: Math.floor(w / step) + 1 }, (_, i) => i * step);
  const ys = Array.from({ length: Math.floor(h / step) + 1 }, (_, i) => i * step);
  return (
    <>
      <div className="s3-ruler s3-ruler-x" onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); onGuide('x', Math.round((e.clientX - r.left - ox) / scale)); }} aria-hidden="true">
        {xs.map((x) => <span key={x} style={{ left: ox + x * scale }}>{x}</span>)}
      </div>
      <div className="s3-ruler s3-ruler-y" onPointerDown={(e) => { const r = e.currentTarget.getBoundingClientRect(); onGuide('y', Math.round((e.clientY - r.top - oy) / scale)); }} aria-hidden="true">
        {ys.map((y) => <span key={y} style={{ top: oy + y * scale }}>{y}</span>)}
      </div>
    </>
  );
}

function AutoLayoutMenu({ onLayout, onConstraint }: { onLayout(a: AutoLayout): void; onConstraint(c: Constraint): void }) {
  const [a, setA] = useState<AutoLayout>({ direction: 'row', gap: 12, justify: 'flex-start', align: 'center', wrap: false, padding: 8 });
  const sel = <K extends keyof AutoLayout>(k: K, opts: ReadonlyArray<[AutoLayout[K], string]>) => (
    <div className="s3-menu-choices">{opts.map(([v, l]) => <button key={String(v)} type="button" aria-pressed={a[k] === v} onClick={() => setA({ ...a, [k]: v })}>{l}</button>)}</div>
  );
  return (
    <>
      {sel('direction', [['row', 'Across'], ['column', 'Down']])}
      {sel('justify', [['flex-start', 'Start'], ['center', 'Centre'], ['flex-end', 'End'], ['space-between', 'Spread']])}
      {sel('align', [['flex-start', 'Top'], ['center', 'Middle'], ['flex-end', 'Bottom'], ['stretch', 'Fill']])}
      <p><label>Gap <input type="number" min={0} max={400} value={a.gap} onChange={(e) => setA({ ...a, gap: +e.target.value || 0 })} /></label> <label>Padding <input type="number" min={0} max={500} value={a.padding} onChange={(e) => setA({ ...a, padding: +e.target.value || 0 })} /></label></p>
      <p><label className="check"><input type="checkbox" checked={a.wrap} onChange={(e) => setA({ ...a, wrap: e.target.checked })} /> Wrap</label></p>
      <p><button type="button" onClick={() => onLayout(a)}>Apply auto layout</button></p>
      <p className="s3-menu-title">Constraints</p>
      <div className="s3-menu-choices">{(['left', 'center', 'right', 'stretch'] as const).map((c) => <button key={c} type="button" onClick={() => onConstraint(c)}>{c === 'center' ? 'Centre' : c[0]!.toUpperCase() + c.slice(1)}</button>)}</div>
    </>
  );
}

function CropMenu({ onCrop, onReset }: { onCrop(t: number, r: number, b: number, l: number): void; onReset(): void }) {
  const [v, setV] = useState({ t: 0, r: 0, b: 0, l: 0 });
  const f = (k: keyof typeof v, label: string) => <label key={k}>{label} % <input type="number" min={0} max={49} value={v[k]} onChange={(e) => setV({ ...v, [k]: Math.max(0, Math.min(49, +e.target.value || 0)) })} /></label>;
  return <><div className="s3-crop-grid">{f('t', 'Top')}{f('r', 'Right')}{f('b', 'Bottom')}{f('l', 'Left')}</div><p><button type="button" onClick={() => onCrop(v.t, v.r, v.b, v.l)}>Crop</button> <button type="button" onClick={onReset}>Uncrop</button></p></>;
}

function BackgroundMenu({ current, pictures, page, onColour, onLive, onGradient, onPicture, onRemove }: { current: string; pictures: readonly string[]; page?: string; onColour(c: string): void; onLive(c: string): void; onGradient(a: string, b: string, angle: string): void; onPicture(p: string): void; onRemove(): void }) {
  const [g, setG] = useState({ a: current, b: '#000000', angle: '180' });
  return (
    <>
      <p className="s3-bg-now"><span className="s3-swatch-sm" style={{ background: current }} /> {page ?? ''}</p>
      <p><label>Colour <LiveColor value={current} onLive={onLive} onCommit={onColour} /></label></p>
      <p><label>Gradient <input type="color" value={g.a} onChange={(e) => setG({ ...g, a: e.target.value })} /></label> <input type="color" aria-label="Gradient end" value={g.b} onChange={(e) => setG({ ...g, b: e.target.value })} /> <input type="number" aria-label="Angle" min={0} max={360} value={g.angle} onChange={(e) => setG({ ...g, angle: e.target.value })} /> <button type="button" onClick={() => onGradient(g.a, g.b, g.angle)}>Use</button></p>
      {pictures.length > 0 && <ul className="s3-pick-list">{pictures.slice(0, 40).map((p) => <li key={p}><button type="button" onClick={() => onPicture(p)}>{p}</button></li>)}</ul>}
      <p><button type="button" onClick={onRemove}>Remove background</button></p>
    </>
  );
}

/** A slider that shows the change live while it moves and writes it once when let go. */
function LiveRange({ label, min, max, start, onLive, onCommit }: { label: string; min: number; max: number; start: number; onLive(v: number): void; onCommit(v: number): void }) {
  const [v, setV] = useState(start);
  const done = (x: number) => onCommit(x);
  return (
    <p><label>{label} <input type="range" min={min} max={max} value={v}
      onChange={(e) => { const x = +e.target.value; setV(x); onLive(x); }}
      onPointerUp={(e) => done(+(e.target as HTMLInputElement).value)}
      onKeyUp={(e) => done(+(e.target as HTMLInputElement).value)}
    /></label></p>
  );
}

/** A colour picker that previews while it moves and writes once when the picker closes (the native change). */
function LiveColor({ value, onLive, onCommit }: { value: string; onLive(c: string): void; onCommit(c: string): void }) {
  const ref = useRef<HTMLInputElement | null>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const h = () => commit.current(el.value);
    el.addEventListener('change', h);
    return () => el.removeEventListener('change', h);
  }, []);
  return <input ref={ref} type="color" defaultValue={value} onInput={(e) => onLive((e.target as HTMLInputElement).value)} />;
}
