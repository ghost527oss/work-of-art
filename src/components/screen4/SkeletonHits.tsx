// @node: F17.6
// The four skeleton controls of Screen 4: one real <button> per skeleton ("Skeleton 1" to "Skeleton 4"), so drag,
// tap and keyboard all work and screen readers can reach them. Two looks:
//   - `tray` (no 3D, or before it is ready): a round skull button standing where the skeleton stands;
//   - `3d` (F17.9): a transparent button over the 3D skeleton; the scene moves it every frame through `hitsBridge`.
// Drag: pointer capture; more than 6 px of movement starts a drag; dropping over a window places the skeleton there,
// dropping elsewhere sends a sill skeleton back. Tap or click picks (then tap a window, or a skeleton already on that
// window's sill); Enter or Space picks too,
// and Delete or Backspace sends a sill skeleton back; Escape cancels the pick. No listener outlives its button.
import { useEffect, useRef, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { SKELETON_IDS, type AssignState, type SkeletonId } from '../../store/crewAssign';
import { areaLabel, type AreaId } from '../../store/shellView';
import { createStore, type Store } from '../../store/useStudioStore';
import { Icon } from '../screen3/icons';
import type { BgMap } from './bgMap';
import { homeOf, toPicture, windowAt } from './crewSlots';

export const DRAG_START_PX = 6;

/** The skeleton being dragged, in picture px (the 3D scene reads it every frame). */
export const dragStore: Store<{ id: SkeletonId; x: number; y: number } | null> = createStore<{ id: SkeletonId; x: number; y: number } | null>(null);

/** The 3D scene writes each skeleton's screen box here (F17.9). */
export const hitsBridge: { place: ((id: SkeletonId, box: { x: number; y: number; w: number; h: number } | null) => void) | null } = { place: null };

export interface SkeletonHitsProps {
  mode: 'tray' | '3d';
  assign: AssignState;
  map: BgMap;
  onPick(id: SkeletonId): void;
  onPlace(id: SkeletonId, area: AreaId): void;
  onSendBack(id: SkeletonId): void;
  onCancelPick(): void;
}

export function skeletonState(assign: AssignState, id: SkeletonId): string {
  if (assign.picked === id) return 'Picked: choose a window';
  const a = assign.place[id];
  return a ? `On ${areaLabel(a)}` : 'At the bottom';
}

/**
 * What a tap or click on skeleton `id` does. A skeleton on a sill covers its window's opening, so while ANOTHER
 * skeleton is picked, a tap on it places the picked one on that window (as a tap on the window would). Otherwise it
 * picks (or unpicks) this one.
 */
export function tapAction(assign: AssignState, id: SkeletonId): { kind: 'place'; id: SkeletonId; area: AreaId } | { kind: 'pick'; id: SkeletonId } {
  const picked = assign.picked;
  const area = assign.place[id];
  if (picked !== null && picked !== id && area) return { kind: 'place', id: picked, area };
  return { kind: 'pick', id };
}

export function SkeletonHits({ mode, assign, map, onPick, onPlace, onSendBack, onCancelPick }: SkeletonHitsProps) {
  const refs = useRef(new Map<SkeletonId, HTMLButtonElement>());
  const drag = useRef<{ id: SkeletonId; pointer: number; x0: number; y0: number; moving: boolean } | null>(null);
  /** A drag ends with a click on the same button; that click must not pick. */
  const afterDrag = useRef(false);
  const latest = useRef({ map, assign, onPick, onPlace, onSendBack, onCancelPick });
  latest.current = { map, assign, onPick, onPlace, onSendBack, onCancelPick };
  const dragging = useSyncExternalStore(dragStore.subscribe, dragStore.getState, dragStore.getState);

  // In 3D mode the scene positions the buttons directly (no React render per frame).
  useEffect(() => {
    if (mode !== '3d') return undefined;
    hitsBridge.place = (id, box) => {
      const el = refs.current.get(id);
      if (!el) return;
      if (!box) { el.style.visibility = 'hidden'; return; }
      el.style.visibility = 'visible';
      el.style.transform = `translate3d(${box.x.toFixed(1)}px, ${box.y.toFixed(1)}px, 0)`;
      el.style.width = `${box.w.toFixed(1)}px`;
      el.style.height = `${box.h.toFixed(1)}px`;
    };
    const els = refs.current;
    return () => {
      hitsBridge.place = null;
      // Back to the tray (3D failed or ended): drop the positions the scene wrote.
      for (const el of els.values()) { el.style.transform = ''; el.style.width = ''; el.style.height = ''; el.style.visibility = ''; }
    };
  }, [mode]);

  const down = (id: SkeletonId) => (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = { id, pointer: e.pointerId, x0: e.clientX, y0: e.clientY, moving: false };
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (!d.moving && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) <= DRAG_START_PX) return;
    d.moving = true;
    const p = toPicture(latest.current.map, e.clientX, e.clientY);
    dragStore.setState({ id: d.id, x: p.x, y: p.y });
  };
  const end = (cancelled: boolean) => (e: PointerEvent<HTMLButtonElement>) => {
    const d = drag.current;
    if (!d || d.pointer !== e.pointerId) return;
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    dragStore.setState(null);
    const { assign: a } = latest.current;
    if (!d.moving) return; // a tap: the click that follows picks
    if (cancelled) return; // no click follows a cancelled pointer
    afterDrag.current = true;
    const p = toPicture(latest.current.map, e.clientX, e.clientY);
    const area = windowAt(p.x, p.y);
    if (area) latest.current.onPlace(d.id, area);
    else if (a.place[d.id]) latest.current.onSendBack(d.id);
  };
  const key = (id: SkeletonId) => (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Delete' || e.key === 'Backspace') {
      if (latest.current.assign.place[id]) { e.preventDefault(); latest.current.onSendBack(id); }
    } else if (e.key === 'Escape' && latest.current.assign.picked !== null) {
      e.preventDefault();
      latest.current.onCancelPick();
    }
  };

  return (
    <div className={mode === 'tray' ? 's4-hits s4-hits--tray' : 's4-hits'}>
      {SKELETON_IDS.map((id) => {
        // While dragged, the tray button hangs under the pointer (its feet a little below it).
        const home = dragging?.id === id ? { x: dragging.x, y: dragging.y + 24 } : homeOf(assign, id);
        const style = (mode === 'tray' ? { '--fx': home.x, '--fy': home.y, ...(dragging?.id === id ? { transition: 'none' } : {}) } : {}) as CSSProperties;
        return (
          <button
            key={id}
            ref={(el) => { if (el) refs.current.set(id, el); else refs.current.delete(id); }}
            type="button"
            className="s4-skel"
            data-skeleton={id}
            data-area={assign.place[id] ?? undefined}
            data-picked={assign.picked === id ? 'true' : undefined}
            aria-label={`Skeleton ${id}`}
            aria-description={skeletonState(assign, id)}
            aria-pressed={assign.picked === id}
            style={style}
            onPointerDown={down(id)}
            onPointerMove={move}
            onPointerUp={end(false)}
            onPointerCancel={end(true)}
            onKeyDown={key(id)}
            onClick={() => {
              if (afterDrag.current) { afterDrag.current = false; return; }
              const t = tapAction(latest.current.assign, id);
              if (t.kind === 'place') latest.current.onPlace(t.id, t.area);
              else latest.current.onPick(t.id);
            }}
          >
            {mode === 'tray' && <Icon name="skull" size={26} />}
          </button>
        );
      })}
    </div>
  );
}
