// @node: F16.16
// The full-length dotted divider between the Sandbox and the right panel. Drag it anywhere along its length: the
// two sides resize live (the page's CSS variable is changed directly on each animation frame, no re-render), and
// letting go near an edge folds that side away. The round handle stays visible on the edge so it can be dragged
// back. A click without a drag keeps the old behaviour (Wide / Narrow).
import { useRef } from 'react';
import { settleSplit, setSplit } from '../../store/screen3Ui';
import { IconButton } from './IconButton';

export interface SplitDividerProps {
  /** The frame whose width is shared (.s3-body). */
  frame: () => HTMLElement | null;
  split: number;
  label: string;
  hint: string;
  onClick(): void;
}

export function SplitDivider({ frame, split, label, hint, onClick }: SplitDividerProps) {
  const drag = useRef<{ id: number; x0: number; moved: boolean; raf: number; ratio: number } | null>(null);
  const apply = (body: HTMLElement, ratio: number) => body.style.setProperty('--s3-left', String(ratio));
  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    const body = frame();
    if (!body || e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, x0: e.clientX, moved: false, raf: 0, ratio: split };
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const body = frame();
    if (!d || !body) return;
    if (!d.moved && Math.abs(e.clientX - d.x0) < 3) return;
    if (!d.moved) { d.moved = true; body.classList.add('s3-dragging'); }
    const r = body.getBoundingClientRect();
    d.ratio = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    if (!d.raf) d.raf = requestAnimationFrame(() => { if (drag.current) { drag.current.raf = 0; apply(body, drag.current.ratio); } });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    const body = frame();
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    body?.classList.remove('s3-dragging');
    if (!d.moved) { onClick(); return; }
    const v = settleSplit(d.ratio);
    if (body) apply(body, v);
    setSplit(v);
  };
  const edge = split <= 0 ? ' at-left' : split >= 1 ? ' at-right' : '';
  return (
    <div
      className={`s3-divider${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(split * 100)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const v = settleSplit(split + (e.key === 'ArrowLeft' ? -0.05 : 0.05));
        const body = frame();
        if (body) apply(body, v);
        setSplit(v);
      }}
    >
      <IconButton icon="arrows" size="sm" className="s3-divider-handle" label={label} hint={hint} onClick={(e) => e.preventDefault()} />
    </div>
  );
}
