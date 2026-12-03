// @node: F17.10
// Automation only on lit windows: the memory-only state of which Screen 4 windows the crew works on, and the pure rules
// that read it. Nothing here is saved (the skeleton places are, in crewAssign.ts; a refresh starts the windows afresh).
//   - wanted: lit windows that are not stopped, not complete, and whose run has not already finished;
//   - the run's windows: the ones it started with, minus the ones stopped since (Stop on one window, Q8 option a);
//   - pending: wanted windows the current run does not cover (they start when it ends);
//   - autoStart: off after a stop from outside Screen 4 (Run panel, Stop bar, the stop command) until the next placement.
import { currentItem, type CrewRunState } from './crewRunState';
import type { AreaId } from './shellView';
import type { WindowState } from '../components/screen4/windowModel';

export interface CompletedWindow {
  /** Bugs still found in that window when it was completed. */
  left: number;
  /** The scan result it was completed on (a new scan makes the window live again in F17.13). */
  scanRef: object | null;
}

export interface AreaCrewState {
  stopped: readonly AreaId[];
  completed: Partial<Record<AreaId, CompletedWindow>>;
  /** Windows whose run finished: they do not start again until a skeleton is placed on them again. */
  done: readonly AreaId[];
  pending: readonly AreaId[];
  autoStart: boolean;
  /** The windows the run that Screen 4 started covers, and its id (null: no such run). */
  runAreas: readonly AreaId[] | null;
  runId: string | null;
}

export const INITIAL_AREA_CREW: AreaCrewState = { stopped: [], completed: {}, done: [], pending: [], autoStart: true, runAreas: null, runId: null };

const without = (list: readonly AreaId[], a: AreaId): readonly AreaId[] => (list.includes(a) ? list.filter((x) => x !== a) : list);
const withArea = (list: readonly AreaId[], a: AreaId): readonly AreaId[] => (list.includes(a) ? list : [...list, a]);
const same = (a: readonly AreaId[], b: readonly AreaId[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export function runOver(c: CrewRunState | null): boolean {
  return !c || c.status === 'stopped' || c.status === 'finished';
}

/** Lit windows the crew should work on now, in window order. */
export function wantedAreas(lit: readonly AreaId[], s: AreaCrewState): AreaId[] {
  return lit.filter((a) => !s.stopped.includes(a) && !s.completed[a] && !s.done.includes(a));
}

/** The windows the current Screen 4 run still works on. */
export function liveRunAreas(s: AreaCrewState): AreaId[] {
  return s.runAreas ? s.runAreas.filter((a) => !s.stopped.includes(a)) : [];
}

/** A skeleton was placed on `area`: the window starts again (not stopped, not done, not complete), and automation is on. */
export function placedOn(s: AreaCrewState, area: AreaId): AreaCrewState {
  const next = { ...s, stopped: without(s.stopped, area), done: without(s.done, area), autoStart: true };
  if (s.completed[area]) {
    const completed = { ...s.completed };
    delete completed[area];
    return { ...next, completed };
  }
  return next.stopped === s.stopped && next.done === s.done && s.autoStart ? s : next;
}

/**
 * Windows that lost their last skeleton forget being stopped, done or pending (a completed window keeps its line), and
 * leave the current run for good: a window with no skeleton is never worked on again by that run.
 */
export function prune(s: AreaCrewState, lit: readonly AreaId[]): AreaCrewState {
  const keep = (l: readonly AreaId[]) => (l.every((a) => lit.includes(a)) ? l : l.filter((a) => lit.includes(a)));
  const stopped = keep(s.stopped);
  const done = keep(s.done);
  const pending = keep(s.pending);
  const runAreas = s.runAreas ? keep(s.runAreas) : null;
  return stopped === s.stopped && done === s.done && pending === s.pending && runAreas === s.runAreas ? s : { ...s, stopped, done, pending, runAreas };
}

/** Stop on one window: it is stopped and no longer pending. */
export function stopArea(s: AreaCrewState, area: AreaId): AreaCrewState {
  const stopped = withArea(s.stopped, area);
  const pending = without(s.pending, area);
  return stopped === s.stopped && pending === s.pending ? s : { ...s, stopped, pending };
}

/** Complete on one window (after its stop): it shows "Complete" and how many bugs are left. */
export function completeArea(s: AreaCrewState, area: AreaId, w: CompletedWindow): AreaCrewState {
  return { ...s, completed: { ...s.completed, [area]: w } };
}

/** The run Screen 4 started has ended: a finished run marks its windows done; a stop from outside turns automation off. */
export function runEnded(s: AreaCrewState, status: 'finished' | 'stopped' | 'gone', byWindow: boolean): AreaCrewState {
  const live = liveRunAreas(s);
  const done = status === 'finished' ? live.reduce(withArea, s.done) : s.done;
  return { ...s, done, runAreas: null, runId: null, autoStart: status === 'stopped' && !byWindow ? false : s.autoStart };
}

export function setPending(s: AreaCrewState, pending: readonly AreaId[]): AreaCrewState {
  return same(s.pending, pending) ? s : { ...s, pending };
}

/**
 * The extra line of each window on Screen 4: complete, stopped, waiting for the current run, or waiting for you (the run's
 * current item belongs to this window and waits for Approve or Apply). `itemWindows` tells which windows a finding counts in.
 */
export function windowStates(s: AreaCrewState, crew: CrewRunState | null, itemWindows: (id: string) => ReadonlySet<AreaId> | null): Partial<Record<AreaId, WindowState>> {
  const out: Partial<Record<AreaId, WindowState>> = {};
  const cur = crew && !runOver(crew) ? currentItem(crew) : undefined;
  const curWindows = cur && cur.status === 'waiting' ? itemWindows(cur.id) : null;
  for (const a of ['frontend', 'backend', 'api_data', 'security'] as const) {
    const done = s.completed[a];
    if (done) out[a] = { complete: true, left: done.left };
    else if (s.stopped.includes(a)) out[a] = 'stopped';
    else if (s.pending.includes(a)) out[a] = 'pending';
    else if (curWindows?.has(a) && liveRunAreas(s).includes(a)) out[a] = 'waiting';
  }
  return out;
}
