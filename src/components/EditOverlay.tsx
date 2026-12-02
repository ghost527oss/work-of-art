// @node: F8.7
// @node: F16.8 (free-form Lasso loop that lifts the element out, and a small chip row of tool icons beside it)
// The overlay above the preview in Edit mode: it takes the pointer (so no page code ever gets an event),
// draws dashed outlines, three handles for one element, and the lasso box. Black, white, and dashes only.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { previewHandle, previewInfoStore } from '../edit/previewHandle';
import { hitTest, lassoSelect, resizeFromHandle, type Handle, type Rect } from '../edit/geometry';
import { contentSize, elementAtPoint, readRects, scrollPreview } from '../edit/previewEditDom';
import { size as sizeDecl } from '../edit/styleModel';
import type { EditActions } from '../hooks/useEditPad';
import type { ElementEntry } from '../preview/previewDocument';
import type { EditTool } from '../store/editSlice';
import { loopSelect, type Pt } from '../edit/shapeModel';
import { editMenu, openEditMenu, type EditMenuId } from '../store/screen3Ui';
import { IconButton } from './screen3/IconButton';
import type { IconName } from './screen3/icons';

const CHIPS: ReadonlyArray<{ id: EditMenuId; icon: IconName; label: string }> = [
  { id: 'shape', icon: 'shape', label: 'Shape' },
  { id: 'fonts', icon: 'font', label: 'Fonts' },
  { id: 'colour', icon: 'drop', label: 'Colour' },
  { id: 'size', icon: 'resize', label: 'Size' },
];
const MAX_LOOP_POINTS = 4000;

export interface EditOverlayProps {
  selection: readonly string[];
  tool: EditTool;
  enabled: boolean;
  pad: EditActions;
}

export function EditOverlay({ selection, tool, enabled, pad }: EditOverlayProps) {
  const info = useSyncExternalStore(previewInfoStore.subscribe, previewInfoStore.getState, previewInfoStore.getState);
  const elements: readonly ElementEntry[] = info.elements;
  const buildId = info.buildId;
  const frame = previewHandle.frame;
  const [rects, setRects] = useState<Rect[]>([]);
  const [lasso, setLasso] = useState<Pt[] | null>(null);
  const drag = useRef<{ handle: Handle; rect: Rect; x: number; y: number; px: number; py: number; last?: { width?: number; height?: number }; frame: number | null } | null>(null);
  const known = useRef(new Map<number, string>());
  known.current = new Map(elements.filter((e) => e.key).map((e) => [e.id, e.key!]));

  useEffect(() => {
    const doc = frame?.contentDocument;
    if (!doc || !enabled) { setRects([]); return undefined; }
    const ids = selection.map((k) => elements.find((e) => e.key === k)?.id).filter((x): x is number => x !== undefined);
    const update = () => setRects(readRects(doc, ids));
    update();
    const win = doc.defaultView;
    win?.addEventListener('scroll', update);
    return () => win?.removeEventListener('scroll', update);
  }, [frame, elements, selection, buildId, enabled]);

  // A rebuild or unmount during a drag cancels it and removes the live size.
  useEffect(() => () => { const d = drag.current; if (d?.frame) cancelAnimationFrame(d.frame); if (d) pad.cancelLive(['width', 'height']); drag.current = null; }, [buildId, pad]);

  if (!enabled || !frame) return null;
  // Always the frame's CURRENT document (it is replaced on every rebuild).
  const docNow = () => previewHandle.frame?.contentDocument ?? null;
  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const r = (previewHandle.frame ?? frame).getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const single = rects.length === 1 ? rects[0]! : null;

  return (
    <div
      className="edit-overlay"
      role="application"
      aria-label="Edit overlay: click to select an element, drag to draw a lasso"
      onPointerDown={(e) => {
        const doc = docNow();
        if (!doc) return;
        const p = local(e);
        (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
        if (tool === 'lasso') { setLasso([p]); return; }
        if (tool === 'background') {
          // The page body is not an element of the table, so Background selects the outermost elements (the page's top level).
          const all = readRects(doc, [...known.current.keys()]);
          const top = all.filter((r) => r.parentId === undefined).map((r) => known.current.get(r.id)!).filter(Boolean);
          pad.select(top);
          return;
        }
        const id = elementAtPoint(doc, p.x, p.y, new Set(known.current.keys())) ?? hitTest(readRects(doc, [...known.current.keys()]), p.x, p.y);
        const key = id !== undefined ? known.current.get(id) : undefined;
        if (!key) { if (!e.shiftKey) pad.clear(); return; }
        pad.select([key], e.shiftKey ? 'toggle' : 'replace');
      }}
      onPointerMove={(e) => {
        const p = local(e);
        if (lasso) {
          const last = lasso[lasso.length - 1]!;
          if (lasso.length < MAX_LOOP_POINTS && Math.hypot(p.x - last.x, p.y - last.y) >= 3) setLasso([...lasso, p]);
          return;
        }
        const d = drag.current;
        if (!d) return;
        d.px = p.x;
        d.py = p.y;
        if (d.frame !== null) return;
        d.frame = requestAnimationFrame(() => {
          if (!drag.current) return;
          drag.current.frame = null;
          const next = resizeFromHandle(d.rect, d.handle, d.px - d.x, d.py - d.y);
          drag.current.last = next;
          const decls = [next.width !== undefined ? sizeDecl('width', next.width, 'px') : null, next.height !== undefined ? sizeDecl('height', next.height, 'px') : null]
            .flatMap((r) => (r && r.ok ? [r.decl] : []));
          pad.live(decls);
        });
      }}
      onPointerUp={() => {
        const doc = docNow();
        if (lasso && doc) {
          const xs = lasso.map((q) => q.x);
          const ys = lasso.map((q) => q.y);
          const box = { left: Math.min(...xs), top: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
          const all = readRects(doc, [...known.current.keys()]);
          // A drawn loop selects what it goes around; a short straight drag falls back to the box.
          let ids = lasso.length >= 6 ? loopSelect(all, lasso).slice(0, 20) : [];
          if (ids.length === 0) ids = lassoSelect(all, box).ids;
          const keys = ids.map((id) => known.current.get(id)!).filter(Boolean);
          pad.select(keys);
          const one = ids.length === 1 ? all.find((r) => r.id === ids[0]) : undefined;
          editMenu.update((st) => ({ ...st, loop: one && keys[0] && lasso.length >= 3 ? { points: lasso, key: keys[0], box: { left: one.left, top: one.top, width: one.width, height: one.height } } : null }));
          setLasso(null);
          return;
        }
        const d = drag.current;
        drag.current = null;
        if (d?.frame) cancelAnimationFrame(d.frame);
        if (d?.last) {
          const decls = [d.last.width !== undefined ? sizeDecl('width', d.last.width, 'px') : null, d.last.height !== undefined ? sizeDecl('height', d.last.height, 'px') : null]
            .flatMap((r) => (r && r.ok ? [r.decl] : []));
          pad.commit(decls);
        }
      }}
      onPointerCancel={() => { const d = drag.current; drag.current = null; if (d?.frame) cancelAnimationFrame(d.frame); pad.cancelLive(['width', 'height']); setLasso(null); }}
      onWheel={(e) => { const doc = docNow(); if (doc?.defaultView) scrollPreview(doc.defaultView, e.deltaX, e.deltaY); }}
    >
      {rects.map((r) => <div key={r.id} className={tool === 'lasso' ? 'edit-outline is-lifted' : 'edit-outline'} style={{ left: r.left, top: r.top, width: r.width, height: r.height }} />)}
      {single && tool !== 'background' && (
        <div className="s3-chips" style={{ left: Math.max(4, single.left + single.width + 8), top: Math.max(4, single.top) }}>
          {CHIPS.map((c) => (
            <IconButton key={c.id} icon={c.icon} label={c.label} size="sm" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => openEditMenu(c.id, e.currentTarget)} />
          ))}
        </div>
      )}
      {single && (['right', 'bottom', 'corner'] as Handle[]).map((h) => (
        <div
          key={h}
          className={`edit-handle edit-handle-${h}`}
          aria-label={`Resize from the ${h === 'corner' ? 'corner' : `${h} edge`}`}
          style={{ left: h === 'bottom' ? single.left + single.width / 2 - 6 : single.left + single.width - 6, top: h === 'right' ? single.top + single.height / 2 - 6 : single.top + single.height - 6 }}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget.parentElement as HTMLElement).setPointerCapture?.(e.pointerId);
            const p = local(e);
            // Start from the content-box size, which is what width/height set (no jump by padding or border).
            const doc = docNow();
            const cs = doc ? contentSize(doc, single.id) : null;
            const rect = cs ? { ...single, width: cs.width, height: cs.height } : single;
            drag.current = { handle: h, rect, x: p.x, y: p.y, px: p.x, py: p.y, frame: null };
          }}
        />
      ))}
      {lasso && (
        <svg className="edit-lasso-path" aria-hidden="true">
          <polyline points={lasso.map((q) => `${q.x},${q.y}`).join(' ')} />
        </svg>
      )}
    </div>
  );
}
