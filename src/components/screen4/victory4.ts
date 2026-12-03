// @node: F17.13
// The Screen 4 victory for one window (design 13.2), as a plain object (no React, no three.js) so tests can drive it
// with fake timers, and so React StrictMode's second mount cannot cut it short:
//   - start(area): Complete on the window, or arriving from a Screen 5 victory. The skeletons on that window play the
//     victory in the 3D scene (step out, stand, jump down onto its own bottom slot, so nobody lands on another) and
//     each is sent back to the bottom as it lands;
//   - with no scene yet (it starts a moment after Screen 4 mounts) it waits up to 2.5 s for one; without 3D (the scene
//     effect says so), with reduced motion, or if the scene never answers (6 s), every skeleton is sent back at once;
//   - a skeleton moved to another window while it waited is left out;
//   - a scene that ends (lost context, the screen leaving) sends back everything still running;
//   - a skeleton the user moved to another window meanwhile is left where it is.
// While a window's victory runs, its sill keeps showing its spiders (the scene kills them as the skeletons land), even
// though the window is already complete (`spidersShown`).
import { crewAssignActions, assignStore } from '../../hooks/useCrewAssign';
import { onWindow, type SkeletonId } from '../../store/crewAssign';
import { BOTTOM_SLOTS } from './crewSlots';
import type { CompletedWindow } from '../../store/areaCrew';
import type { AreaId } from '../../store/shellView';

export const VICTORY4_WAIT_SCENE_MS = 2500;
export const VICTORY4_SAFETY_MS = 6000;

export interface Victory4Scene {
  /** Skeleton indices (0 to 3) in jump order, and the picture x each lands on (its own bottom slot). */
  victory(area: AreaId, skeletons: readonly number[], landX: readonly number[]): void;
}

export interface Victory4Deps {
  skeletonsOn(area: AreaId): readonly SkeletonId[];
  placeOf(id: SkeletonId): AreaId | null;
  sendBack(id: SkeletonId): void;
  reduced(): boolean;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
}

interface Running { ids: SkeletonId[]; played: boolean; timer: unknown }

export interface Victory4 {
  start(area: AreaId): void;
  /** The 3D scene started (or ended: null). */
  attach(scene: Victory4Scene | null): void;
  /** Screen 4 showed: a scene may come (a new visit forgets that the last one had none). */
  shown(): void;
  /** There will be no 3D scene on this visit (no WebGL, no model, a lost context): victories end at once. */
  noScene(): void;
  /** The scene says skeleton `index` (0 to 3) landed. */
  landed(index: number): void;
  /** Windows whose victory is running now. */
  running(): readonly AreaId[];
  /** Tests: forget everything (timers cleared). */
  reset(): void;
}

export function createVictory4(d: Victory4Deps): Victory4 {
  const runs = new Map<AreaId, Running>();
  let scene: Victory4Scene | null = null;
  let sceneless = false;
  const clear = (r: Running) => { if (r.timer !== null) { d.clearTimer(r.timer); r.timer = null; } };
  const back = (area: AreaId, id: SkeletonId) => { if (d.placeOf(id) === area) d.sendBack(id); };
  const finish = (area: AreaId) => {
    const r = runs.get(area);
    if (!r) return;
    clear(r);
    runs.delete(area);
    for (const id of r.ids) back(area, id);
  };
  const play = (area: AreaId, r: Running) => {
    if (!scene || r.played) return;
    // A skeleton moved to another window while it waited for the scene is not part of this victory.
    r.ids = r.ids.filter((id) => d.placeOf(id) === area);
    if (r.ids.length === 0) { clear(r); runs.delete(area); return; }
    r.played = true;
    clear(r);
    r.timer = d.setTimer(() => finish(area), VICTORY4_SAFETY_MS);
    scene.victory(area, r.ids.map((id) => id - 1), r.ids.map((id) => BOTTOM_SLOTS[id]));
  };
  return {
    start(area) {
      if (runs.has(area)) return;
      const ids = [...d.skeletonsOn(area)].sort((a, b) => a - b);
      if (ids.length === 0) return;
      const r: Running = { ids, played: false, timer: null };
      runs.set(area, r);
      if (d.reduced() || (!scene && sceneless)) { finish(area); return; }
      if (scene) play(area, r);
      else r.timer = d.setTimer(() => finish(area), VICTORY4_WAIT_SCENE_MS);
    },
    attach(next) {
      scene = next;
      if (next) sceneless = false;
      if (next) for (const [area, r] of [...runs]) play(area, r);
      else for (const area of [...runs.keys()]) finish(area);
    },
    landed(index) {
      const id = (index + 1) as SkeletonId;
      for (const [area, r] of runs) {
        const k = r.ids.indexOf(id);
        if (k < 0) continue;
        r.ids.splice(k, 1);
        back(area, id);
        if (r.ids.length === 0) { clear(r); runs.delete(area); }
        return;
      }
    },
    shown() { sceneless = false; },
    noScene() {
      sceneless = true;
      if (!scene) for (const area of [...runs.keys()]) finish(area);
    },
    running: () => [...runs.keys()],
    reset() { for (const r of runs.values()) clear(r); runs.clear(); scene = null; sceneless = false; },
  };
}

/** The app's one Screen 4 victory (the assignment store and the browser's timers). */
export const victory4: Victory4 = createVictory4({
  skeletonsOn: (area) => onWindow(assignStore.getState(), area),
  placeOf: (id) => assignStore.getState().place[id],
  // Sending one back ends any pick; a pick of another skeleton survives it.
  sendBack: (id) => {
    const picked = assignStore.getState().picked;
    crewAssignActions.sendBack(id);
    if (picked !== null && picked !== id && assignStore.getState().picked === null) crewAssignActions.pick(picked);
  },
  reduced: () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
});

/**
 * Pure (design 13.3, Q6): the spiders each sill shows. A completed window shows none while its scan is the one it was
 * completed on, except while its victory runs (the scene kills them then). The same object when nothing changes.
 */
export function spidersShown(
  counts: Record<AreaId, number>,
  completed: Partial<Record<AreaId, CompletedWindow>>,
  scanResult: object | null,
  holding: readonly AreaId[],
): Record<AreaId, number> {
  let out: Record<AreaId, number> | null = null;
  for (const a of Object.keys(completed) as AreaId[]) {
    const c = completed[a];
    if (!c || c.scanRef !== scanResult || holding.includes(a) || (counts[a] ?? 0) === 0) continue;
    out ??= { ...counts };
    out[a] = 0;
  }
  return out ?? counts;
}
