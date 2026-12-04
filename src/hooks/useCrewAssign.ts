// @node: F17.6
// The app's one assignment store (where the Screen 4 skeletons stand), its actions, its selector hook, and the
// effect that loads the places for the loaded repository and saves them (300 ms after a change). Mounted once by
// the Studio shell, so the places survive Screen 3, 4 and 5 and a refresh. The pick is memory only.
import { useEffect, useSyncExternalStore } from 'react';
import { assign, cancelPick, INITIAL_ASSIGN, pick, sendBack, type AssignState, type SkeletonId } from '../store/crewAssign';
import { loadCrew4, saveCrew4 } from '../store/crewAssignStorage';
import { browserStorage, type KeyValueStorage } from '../store/layoutStorage';
import type { AreaId } from '../store/shellView';
import { createStore, studioStore, type Store, type StudioState } from '../store/useStudioStore';
import { repoKeyOf } from '../store/workStorage';

export const SAVE_DEBOUNCE_MS = 300;

export const assignStore: Store<AssignState> = createStore<AssignState>(INITIAL_ASSIGN);

export function useAssign<T>(select: (s: AssignState) => T): T {
  return useSyncExternalStore(assignStore.subscribe, () => select(assignStore.getState()), () => select(assignStore.getState()));
}

/** The areas the active crew run covers (F17.10 connects the real one). */
let runAreas: () => readonly AreaId[] = () => [];
export function setRunAreasSource(fn: () => readonly AreaId[]): void {
  runAreas = fn;
}

export const crewAssignActions = {
  /** Returns the refusal reason, or null. */
  assign(id: SkeletonId, area: AreaId): string | null {
    const r = assign(assignStore.getState(), id, area, runAreas());
    assignStore.setState(r.state);
    return r.reason;
  },
  sendBack(id: SkeletonId): string | null {
    const r = sendBack(assignStore.getState(), id, runAreas());
    assignStore.setState(r.state);
    return r.reason;
  },
  pick(id: SkeletonId): void { assignStore.update((s) => pick(s, id)); },
  cancelPick(): void { assignStore.update(cancelPick); },
};

const keyOf = (s: StudioState): string | null => (s.snapshot ? repoKeyOf(s.snapshot) : null);

/** Loads and saves the places. Exported with injected parts for tests; the app calls useCrewAssignPersistence(). */
export function attachCrewAssignPersistence(deps: {
  studio: Store<StudioState>;
  assign: Store<AssignState>;
  storage: KeyValueStorage | undefined;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(h: unknown): void;
}): () => void {
  let key = keyOf(deps.studio.getState());
  let timer: unknown = null;
  let loading = false;
  let lastPlace = deps.assign.getState().place;
  const load = () => {
    loading = true;
    deps.assign.setState(key ? loadCrew4(deps.storage, key) : INITIAL_ASSIGN);
    lastPlace = deps.assign.getState().place;
    loading = false;
  };
  load();
  const offStudio = deps.studio.subscribe(() => {
    const k = keyOf(deps.studio.getState());
    if (k === key) return;
    if (timer !== null) { deps.clearTimer(timer); timer = null; }
    key = k;
    load();
  });
  const offAssign = deps.assign.subscribe(() => {
    const place = deps.assign.getState().place;
    if (loading || place === lastPlace) return; // a pick alone is not saved
    lastPlace = place;
    if (!key) return;
    const k = key;
    if (timer !== null) deps.clearTimer(timer);
    timer = deps.setTimer(() => { timer = null; saveCrew4(deps.storage, k, deps.assign.getState()); }, SAVE_DEBOUNCE_MS);
  });
  return () => {
    if (timer !== null) deps.clearTimer(timer);
    offStudio();
    offAssign();
  };
}

/** Call once in the Studio shell. */
export function useCrewAssignPersistence(): void {
  useEffect(() => attachCrewAssignPersistence({
    studio: studioStore, assign: assignStore, storage: browserStorage(),
    setTimer: (fn, ms) => window.setTimeout(fn, ms), clearTimer: (h) => window.clearTimeout(h as number),
  }), []);
}
