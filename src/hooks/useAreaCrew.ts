// @node: F17.10
// Automation only on lit windows (E1), with Stop and Complete per window (Q8, option a). Mounted once in App.
//   - When no run is active, the scan is done, and lit windows are wanted, it starts ONE Review run limited to them
//     (`areas`), with `areasNow` reading which of them are still wanted before every item.
//   - A window lit while a run is active waits ("Waiting for the current run") and starts when that run ends.
//   - Stop on one window: that window is stopped. If it was the run's last window, the run stops (the harness's plain
//     Stop). Otherwise the run skips that window's remaining items as it reaches them, and if its current item belongs
//     only to that window and waits for Approve or Apply, that item is rejected so the other windows go on.
//   - Complete on one window: Stop on it, then "Complete, N left" (the Screen 4 victory comes with F17.13).
// Runs it starts get no code-lines consent (that tick lives in the Run panel and is never saved), so no code goes to
// the AI from Screen 4. Other starts (the stop command's `start crew`, the Run panel) go through `start` to get the same
// windows. Exported with injected parts for tests; the app calls useAreaCrew().
import { useEffect, useSyncExternalStore } from 'react';
import { areaBugCounts, windowsOfFindings } from '../engine/areaBugs';
import { isDesignItemId } from '../engine/designTarget';
import { crewStartState, mergedFindings } from '../engine/scanView';
import { applyCorrections } from '../engine/understandingView';
import {
  completeArea, INITIAL_AREA_CREW, liveRunAreas, placedOn, prune, runEnded, runOver, setPending, stopArea, wantedAreas, type AreaCrewState,
} from '../store/areaCrew';
import { litAreas, type AssignState, type SkeletonId } from '../store/crewAssign';
import { currentItem } from '../store/crewRunState';
import type { AreaId } from '../store/shellView';
import { createStore, studioStore, type StudioState, type Store } from '../store/useStudioStore';
import { assignStore, setRunAreasSource } from './useCrewAssign';
import { layoutStore } from './useLayout';
import type { ActionResult, StartOptions, StopOptions } from './useCrewRun';

export const areaCrewStore: Store<AreaCrewState> = createStore<AreaCrewState>(INITIAL_AREA_CREW);

export function useAreaCrewState<T>(select: (s: AreaCrewState) => T): T {
  return useSyncExternalStore(areaCrewStore.subscribe, () => select(areaCrewStore.getState()), () => select(areaCrewStore.getState()));
}

export interface AreaCrewDeps {
  studio: Store<StudioState>;
  assign: Store<AssignState>;
  areaCrew: Store<AreaCrewState>;
  crew: {
    start(opts?: StartOptions): Promise<ActionResult>;
    stop(opts?: StopOptions): void;
    rejectRecipe(itemId: string): ActionResult;
    /** The recipe item that waits for Apply, or null. */
    recipeWaiting(): string | null;
  };
  harness: { stop(): void; run(name: 'reject'): void };
  /** The Edit panel is open (the run cannot start then); `watch` re-checks when it changes. */
  selfEditing?(): boolean;
  watch?(fn: () => void): () => void;
  log?(message: string): void;
}

/** What Stop on one window did: stopped only that window (the run goes on), stopped the run, or no run was involved. */
export type StopWindowResult = 'window' | 'run' | 'none';

export interface AreaCrewActions {
  /**
   * Starts a run limited to the lit windows. `forArea` (Screen 5's own Start) also makes that window live again (not
   * stopped, done, or complete). A resumed run gets the same windows. With no window lit, the run is as asked.
   */
  start(opts?: StartOptions, forArea?: AreaId): Promise<ActionResult>;
  stopWindow(area: AreaId): StopWindowResult;
  completeWindow(area: AreaId): StopWindowResult;
}

const NOT_READY: ActionResult = { ok: false, reason: 'The crew is not ready.' };
export const AREA_CREW_REASONS = {
  allStopped: 'Every window with a skeleton is stopped or complete. Place a skeleton on a window again, or start from its Screen 5.',
} as const;

/** The live actions (set while the app is mounted). Screen 4, Screen 5 and the harness bridge call these. */
export const areaCrewActions: AreaCrewActions = {
  start: () => Promise.resolve(NOT_READY),
  stopWindow: () => 'none',
  completeWindow: () => 'none',
};

function filesOf(s: StudioState) {
  return s.understanding.result ? applyCorrections(s.understanding.result, s.understanding.corrections) : [];
}

/** The windows one finding counts in (the same rule as the window counts). */
export function itemWindowsIn(s: StudioState): (id: string) => ReadonlySet<AreaId> | null {
  let map: Map<string, ReadonlySet<AreaId>> | null = null;
  return (id) => {
    map ??= windowsOfFindings(mergedFindings(s), filesOf(s));
    return map.get(id) ?? (isDesignItemId(id) ? new Set<AreaId>(['frontend']) : null);
  };
}

export function attachAreaCrew(deps: AreaCrewDeps): { actions: AreaCrewActions; detach(): void } {
  const { studio, assign, areaCrew, crew, harness } = deps;
  const selfEditing = deps.selfEditing ?? (() => false);
  let starting = false;
  let detached = false;
  /** The run is being stopped because its last window was stopped (automation stays on). */
  let stoppingByWindow = false;
  /** The wanted windows and scan result a start was last tried for (a refusal is not retried until one of them changes). */
  let tried: { key: string; result: unknown; editing: boolean } | null = null;
  let lastPlace = assign.getState().place;
  let syncing = false;
  let again = false;

  const put = (next: AreaCrewState) => { if (next !== areaCrew.getState()) areaCrew.setState(next); };
  const runActive = () => !runOver(studio.getState().crewRun);
  /** The current run is one this hook started (or is starting). */
  const ours = () => {
    const run = studio.getState().crewRun;
    const ac = areaCrew.getState();
    return !runOver(run) && (starting || (ac.runId !== null && run?.runId === ac.runId));
  };

  function sync(): void {
    if (detached) return;
    if (syncing) { again = true; return; }
    syncing = true;
    try {
      do {
        again = false;
        step();
      } while (again);
    } finally {
      syncing = false;
    }
  }

  function step(): void {
    const s = studio.getState();
    const a = assign.getState();
    let ac = areaCrew.getState();
    // A skeleton placed on a window: that window starts again.
    if (a.place !== lastPlace) {
      for (const id of [1, 2, 3, 4] as SkeletonId[]) {
        const to = a.place[id];
        if (to && to !== lastPlace[id]) { ac = placedOn(ac, to); tried = null; }
      }
      lastPlace = a.place;
    }
    const lit = litAreas(a);
    ac = prune(ac, lit);
    const run = s.crewRun;
    // The run this hook started has ended (or another one replaced it).
    if (ac.runId !== null && !starting && (!run || run.runId !== ac.runId || runOver(run))) {
      const status = run && run.runId === ac.runId ? (run.status === 'finished' ? 'finished' : 'stopped') : 'gone';
      ac = runEnded(ac, status, stoppingByWindow);
      stoppingByWindow = false;
      tried = null;
    }
    if (starting && run && !runOver(run) && ac.runId === null) ac = { ...ac, runId: run.runId };
    const wanted = wantedAreas(lit, ac);
    if (run && !runOver(run)) {
      // A run started elsewhere without windows covers every window.
      const mine = ac.runId === run.runId || starting;
      const covered = mine ? liveRunAreas(ac) : wanted;
      ac = setPending(ac, wanted.filter((w) => !covered.includes(w)));
      put(ac);
      // An item that belongs only to stopped windows and now waits for you (it may have been working when its window
      // was stopped) is rejected, so the other windows are not held up.
      if (mine && ac.stopped.length > 0) settleCurrent();
      return;
    }
    ac = setPending(ac, []);
    put(ac);
    if (starting || !ac.autoStart || wanted.length === 0) return;
    const editing = selfEditing();
    if (!crewStartState(s, editing).enabled) return;
    const key = wanted.join(',');
    if (tried && tried.key === key && tried.result === s.scan.result && tried.editing === editing) return;
    tried = { key, result: s.scan.result, editing };
    // Started one microtask later: this change may be the previous run's own last update, before its controller is free.
    starting = true;
    queueMicrotask(() => {
      starting = false;
      if (detached) return;
      const now = wantedAreas(litAreas(assign.getState()), areaCrew.getState());
      if (now.length > 0 && !runActive()) void startFor(now, { mode: 'review' });
      else sync();
    });
  }

  async function startFor(areas: AreaId[], opts: StartOptions): Promise<ActionResult> {
    starting = true;
    const before = areaCrew.getState();
    put({ ...before, runAreas: areas, runId: null });
    let res: ActionResult;
    try {
      res = await crew.start({ ...opts, areas, areasNow: () => liveRunAreas(areaCrew.getState()) });
    } catch (err) {
      res = { ok: false, reason: err instanceof Error ? err.message : 'The run could not start.' };
    }
    starting = false;
    const run = studio.getState().crewRun;
    if (res.ok && run) put({ ...areaCrew.getState(), runId: run.runId });
    else {
      // Refused: the tracking goes back to what it was (nothing of this start remains).
      put({ ...areaCrew.getState(), runAreas: before.runAreas, runId: before.runId });
      if (!res.ok) deps.log?.(`The crew did not start: ${res.reason ?? 'unknown reason'}`);
    }
    if (!detached) sync();
    return res;
  }

  /** The current item belongs only to stopped windows and waits for you: reject it so the run goes on. */
  function settleCurrent(): void {
    const s = studio.getState();
    const c = s.crewRun;
    if (!c || runOver(c)) return;
    const cur = currentItem(c);
    if (!cur || cur.status !== 'waiting') return;
    const mine = itemWindowsIn(s)(cur.id);
    // An item whose windows cannot be told is kept (the same rule as the run's own per-item check).
    if (!mine) return;
    const live = liveRunAreas(areaCrew.getState());
    if (live.some((w) => mine.has(w))) return;
    if (s.work.proposal && s.work.proposal.findingId === cur.id) harness.run('reject');
    else if (crew.recipeWaiting() === cur.id) crew.rejectRecipe(cur.id);
  }

  const actions: AreaCrewActions = {
    start(opts = {}, forArea) {
      // A run is already active: the crew says so; the tracking of the running run is left alone.
      if (runActive()) return crew.start(opts);
      if (forArea) put(placedOn(areaCrew.getState(), forArea));
      const lit = litAreas(assign.getState());
      const ac = areaCrew.getState();
      // An explicit start also takes windows whose run already finished (but never a stopped or complete one).
      const wanted = wantedAreas(lit, ac);
      const areas = wanted.length > 0 ? wanted : lit.filter((a) => !ac.stopped.includes(a) && !ac.completed[a]);
      if (areas.length > 0) return startFor(areas, opts);
      if (lit.length > 0) return Promise.resolve({ ok: false, reason: AREA_CREW_REASONS.allStopped });
      return crew.start(opts);
    },
    stopWindow(area) {
      const before = areaCrew.getState();
      const wasOurs = ours() && (before.runAreas?.includes(area) ?? false) && !before.stopped.includes(area);
      put(stopArea(before, area));
      let result: StopWindowResult = 'none';
      if (wasOurs) {
        if (liveRunAreas(areaCrew.getState()).length === 0) {
          stoppingByWindow = true;
          harness.stop();
          result = 'run';
        } else {
          settleCurrent();
          result = 'window';
        }
      }
      sync();
      return result;
    },
    completeWindow(area) {
      const result = actions.stopWindow(area);
      const s = studio.getState();
      const left = areaBugCounts(mergedFindings(s), filesOf(s))[area] ?? 0;
      put(completeArea(areaCrew.getState(), area, { left, scanRef: s.scan.result ?? null }));
      sync();
      return result;
    },
  };

  const offStudio = studio.subscribe(sync);
  const offAssign = assign.subscribe(sync);
  const offLayout = deps.watch?.(sync) ?? (() => undefined);
  sync();
  return {
    actions,
    detach() { detached = true; offStudio(); offAssign(); offLayout(); },
  };
}

/** Call once in App with the crew run's actions and the harness. */
export function useAreaCrew(crew: AreaCrewDeps['crew'], harness: AreaCrewDeps['harness']): void {
  useEffect(() => {
    const { actions, detach } = attachAreaCrew({
      studio: studioStore, assign: assignStore, areaCrew: areaCrewStore, crew, harness,
      selfEditing: () => layoutStore.getState().openPanel === 'edit',
      watch: (fn) => layoutStore.subscribe(fn),
      log: (m) => console.info(`[crew] ${m}`),
    });
    const prev = { ...areaCrewActions };
    Object.assign(areaCrewActions, actions);
    // The last skeleton on a window the run covers cannot be sent back (crewAssign's "Stop the run first").
    setRunAreasSource(() => (runOver(studioStore.getState().crewRun) ? [] : liveRunAreas(areaCrewStore.getState())));
    return () => {
      detach();
      Object.assign(areaCrewActions, prev);
      setRunAreasSource(() => []);
    };
  }, [crew, harness]);
}
