// @node: F17.10
// Automation only on lit windows, with Stop and Complete per window (Q8, option a), driven through a REAL crew run
// controller: placing a skeleton starts a Review run for the lit windows; a window lit during a run waits and starts
// when it ends; Stop on one of two windows leaves the other running (its items are skipped, its waiting proposal is
// rejected); Stop on the last window stops the run (automation stays on); a stop from elsewhere turns automation off
// until the next placement; a finished window does not start again by itself; Complete shows "Complete, N left".
import { describe, expect, it } from 'vitest';
import { attachAreaCrew, itemWindowsIn, type AreaCrewActions } from '../src/hooks/useAreaCrew';
import { createCrewRunController, type CrewRunController } from '../src/hooks/useCrewRun';
import { areaBugCounts } from '../src/engine/areaBugs';
import { mergedFindings } from '../src/engine/scanView';
import { applyCorrections } from '../src/engine/understandingView';
import {
  INITIAL_AREA_CREW, completeArea, liveRunAreas, placedOn, prune, runEnded, stopArea, wantedAreas, windowStates, type AreaCrewState,
} from '../src/store/areaCrew';
import { assign, INITIAL_ASSIGN, sendBack, type AssignState, type SkeletonId } from '../src/store/crewAssign';
import { CREW_NOTES } from '../src/store/crewRunState';
import type { AreaId } from '../src/store/shellView';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import { runCommand } from '../src/store/workActions';
import { createFakeClock, drive, fakePreview, type FakeClock } from './helpers/clockHarness';
import { BAD_JS, LINK_HTML, PKG, SQL_JS, manyLinkPages, scannedState } from './helpers/crewWorld';

// ---- the pure rules ----------------------------------------------------------------------------------------------------

describe('the pure rules', () => {
  const s0 = INITIAL_AREA_CREW;
  it('wanted: lit windows that are not stopped, complete, or done, in window order', () => {
    const s = { ...s0, stopped: ['backend'], done: ['security'], completed: { api_data: { left: 1, scanRef: null } } } as AreaCrewState;
    expect(wantedAreas(['frontend', 'backend', 'api_data', 'security'], s)).toEqual(['frontend']);
  });
  it('placing on a window clears its stop, done and complete, and turns automation on', () => {
    const s = { ...s0, autoStart: false, stopped: ['frontend', 'backend'], done: ['frontend'], completed: { frontend: { left: 2, scanRef: null } } } as AreaCrewState;
    const n = placedOn(s, 'frontend');
    expect(n).toMatchObject({ autoStart: true, stopped: ['backend'], done: [], completed: {} });
    expect(placedOn(s0, 'frontend')).toBe(s0);
  });
  it('a window with no skeleton left forgets stopped, done and pending (a completed window keeps its line)', () => {
    const s = { ...s0, stopped: ['frontend'], done: ['backend'], pending: ['security'], completed: { frontend: { left: 0, scanRef: null } } } as AreaCrewState;
    expect(prune(s, [])).toMatchObject({ stopped: [], done: [], pending: [], completed: { frontend: { left: 0, scanRef: null } } });
    expect(prune(s0, [])).toBe(s0);
  });
  it('the run\'s live windows drop the stopped ones; a finished run marks them done; an outside stop turns automation off', () => {
    const s = stopArea({ ...s0, runAreas: ['frontend', 'backend'], runId: 'r1', pending: ['backend'] }, 'frontend');
    expect(liveRunAreas(s)).toEqual(['backend']);
    expect(runEnded(s, 'finished', false)).toMatchObject({ done: ['backend'], runAreas: null, runId: null, autoStart: true });
    expect(runEnded(s, 'stopped', false).autoStart).toBe(false);
    expect(runEnded(s, 'stopped', true).autoStart).toBe(true);
    expect(runEnded(s, 'gone', false).autoStart).toBe(true);
  });
  it('window lines: complete with what is left, stopped, pending', () => {
    let s = completeArea(s0, 'api_data', { left: 3, scanRef: null });
    s = stopArea(s, 'backend');
    s = { ...s, pending: ['security'] };
    expect(windowStates(s, null, () => null)).toEqual({ api_data: { complete: true, left: 3 }, backend: 'stopped', security: 'pending' });
  });
});

// ---- the hook with a real controller ----------------------------------------------------------------------------------

const MULTI = { 'app.js': BAD_JS, 'index.html': LINK_HTML, 'server/db.js': SQL_JS, 'package.json': PKG };

interface World {
  studio: Store<StudioState>;
  assignS: Store<AssignState>;
  ac: Store<AreaCrewState>;
  clock: FakeClock;
  ctl: CrewRunController;
  actions: AreaCrewActions;
  detach(): void;
  st(): StudioState;
  place(id: SkeletonId, area: AreaId): void;
  back(id: SkeletonId): void;
  approve(): void;
  settle(): Promise<void>;
  until(fn: () => boolean): Promise<void>;
  ended(): Promise<void>;
}

async function world(files: Record<string, string> = MULTI): Promise<World> {
  const studio = createStore(await scannedState(files));
  const clock = createFakeClock();
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl = createCrewRunController({ store: studio, clock, newId, preview: fakePreview(), selfEditing: () => false });
  const assignS = createStore<AssignState>(INITIAL_ASSIGN);
  const logs: string[] = [];
  const ac = createStore<AreaCrewState>(INITIAL_AREA_CREW);
  const ctx = () => ({ now: clock.now(), mode: 'automation' as const, newId });
  const { actions, detach } = attachAreaCrew({
    studio, assign: assignS, areaCrew: ac,
    crew: { start: (o) => ctl.start(o), stop: (o) => ctl.stop(o), rejectRecipe: (id) => ctl.rejectRecipe(id), recipeWaiting: () => ctl.ui.getState().recipeWaiting },
    // The harness's Stop and reject: the same commands the Stop bar and the approval card send.
    log: (m) => logs.push(m),
    harness: { stop: () => studio.update((s) => runCommand(s, { name: 'stop' }, ctx()).state), run: (name) => studio.update((s) => runCommand(s, { name }, ctx()).state) },
  });
  const st = () => studio.getState();
  const settle = async () => { for (let k = 0; k < 5; k++) await Promise.resolve(); };
  return {
    studio, assignS, ac, clock, ctl, actions, detach, st, settle,
    place: (id, area) => assignS.setState(assign(assignS.getState(), id, area).state),
    back: (id) => assignS.setState(sendBack(assignS.getState(), id).state),
    approve: () => studio.update((s) => runCommand(s, { name: 'approve' }, ctx()).state),
    until: (fn) => drive(clock, fn),
    ended: () => drive(clock, () => st().crewRun?.status === 'finished' || st().crewRun?.status === 'stopped'),
  };
}

const filesOf = (s: StudioState) => (s.understanding.result ? applyCorrections(s.understanding.result, s.understanding.corrections) : []);
const over = (w: World) => w.st().crewRun?.status === 'finished' || w.st().crewRun?.status === 'stopped';

/** Approves every proposal of the current run until it ends. */
async function approveAll(w: World): Promise<void> {
  for (let k = 0; k < 30 && !over(w); k++) {
    await w.until(() => w.st().work.proposal !== null || over(w));
    if (w.st().work.proposal) w.approve();
  }
}

describe('placing starts a run limited to the lit windows', () => {
  it('one skeleton on Frontend: a Review run for Frontend only', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    expect(w.st().crewRun).toMatchObject({ mode: 'review' });
    expect(w.ac.getState()).toMatchObject({ runAreas: ['frontend'], runId: w.st().crewRun!.runId });
    await w.until(() => (w.st().crewRun?.items.length ?? 0) > 0);
    const win = itemWindowsIn(w.st());
    for (const i of w.st().crewRun!.items) expect(win(i.id)!.has('frontend')).toBe(true);
    w.ctl.dispose(); w.detach();
  });
  it('a window lit during the run waits ("pending") and starts when the run ends; a finished window does not start again', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    await w.until(() => (w.st().crewRun?.items.length ?? 0) > 0);
    const first = w.st().crewRun!.runId;
    w.place(2, 'backend');
    await w.settle();
    expect(w.ac.getState().pending).toEqual(['backend']);
    expect(windowStates(w.ac.getState(), w.st().crewRun, itemWindowsIn(w.st())).backend).toBe('pending');
    await approveAll(w);
    await w.settle();
    // a second run started for Backend (here it has nothing left: the Frontend run already fixed the shared item)
    expect(w.st().crewRun!.runId).not.toBe(first);
    await approveAll(w);
    await w.settle();
    expect(w.ac.getState()).toMatchObject({ runAreas: null, pending: [], done: ['frontend', 'backend'] });
    const runs = w.st().log.filter((e) => e.action === 'crew_run_started').length;
    expect(runs).toBe(2);
    for (let k = 0; k < 5; k++) { w.clock.fireAll(); await w.settle(); }
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(runs); // no loop of runs
    w.ctl.dispose(); w.detach();
  });
  it('nothing starts before the scan is done; it starts once the scan is', async () => {
    const w = await world();
    const done = w.st().scan;
    w.studio.update((s) => ({ ...s, scan: { ...s.scan, status: 'running' } }));
    w.place(1, 'frontend');
    await w.settle();
    expect(w.st().crewRun).toBeNull();
    w.studio.update((s) => ({ ...s, scan: done }));
    await w.settle();
    expect(w.st().crewRun?.status).not.toBeUndefined();
    w.ctl.dispose(); w.detach();
  });
});

describe('Stop on one window (Q8 option a)', () => {
  it('two placements in the same moment: one run for both windows', async () => {
    const w = await world();
    w.place(1, 'frontend');
    w.place(2, 'backend');
    await w.settle();
    expect(w.ac.getState().runAreas).toEqual(['frontend', 'backend']);
    expect(w.ac.getState().pending).toEqual([]);
    w.ctl.dispose(); w.detach();
  });
  it('one run for two windows, then Stop on one of them', async () => {
    const w = await world();
    // light both windows in one step, so the first run covers both
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 2, 'backend').state);
    await w.settle();
    expect(w.ac.getState().runAreas).toEqual(['frontend', 'backend']);
    await w.until(() => (w.st().crewRun?.items.length ?? 0) > 0);
    const win = itemWindowsIn(w.st());
    w.actions.stopWindow('frontend');
    expect(w.st().crewRun!.status).not.toBe('stopped'); // the run goes on
    expect(w.ac.getState().stopped).toEqual(['frontend']);
    await approveAll(w);
    expect(w.st().crewRun!.status).toBe('finished');
    for (const i of w.st().crewRun!.items) {
      const mine = win(i.id)!;
      if (!mine.has('backend')) expect(['skipped', 'rejected']).toContain(i.status);
    }
    expect(w.st().crewRun!.items.some((i) => i.note === CREW_NOTES.skippedWindowStopped || i.status === 'rejected')).toBe(true);
    await w.settle();
    // Frontend stays stopped; Backend's run finished, so it is done; nothing restarts
    expect(w.ac.getState()).toMatchObject({ stopped: ['frontend'], done: ['backend'], runAreas: null, autoStart: true });
    w.ctl.dispose(); w.detach();
  });
  it('Stop on a window whose item waits for Approve rejects that item, so the other window is not held up', async () => {
    const w = await world();
    // Backend and Security: in this fixture each queued item counts in exactly one of the two.
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'backend').state, 2, 'security').state);
    await w.settle();
    await w.until(() => w.st().work.proposal !== null);
    const win = itemWindowsIn(w.st());
    const cur = w.st().crewRun!.items[w.st().crewRun!.index]!;
    const mine = (['backend', 'security'] as const).filter((a) => win(cur.id)!.has(a));
    expect(mine).toHaveLength(1);
    const stopped = mine[0]!;
    const other = stopped === 'backend' ? 'security' : 'backend';
    expect(windowStates(w.ac.getState(), w.st().crewRun, win)[stopped]).toBe('waiting');
    w.actions.stopWindow(stopped);
    expect(w.st().work.proposal).toBeNull();
    await w.until(() => w.st().crewRun!.items.find((i) => i.id === cur.id)!.status !== 'waiting');
    expect(w.st().crewRun!.items.find((i) => i.id === cur.id)!.status).toBe('rejected');
    // the other window's item comes next and gets its own proposal
    await w.until(() => w.st().work.proposal !== null || over(w));
    const next = w.st().crewRun!.items[w.st().crewRun!.index]!;
    expect(win(next.id)!.has(other)).toBe(true);
    expect(w.st().work.proposal?.findingId).toBe(next.id);
    w.ctl.dispose(); w.detach();
  });
  it('Stop on the run\'s last window stops the run; automation stays on for the next placement', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    w.actions.stopWindow('frontend');
    await w.ended();
    await w.settle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.ac.getState()).toMatchObject({ stopped: ['frontend'], runAreas: null, autoStart: true });
    // Backend lit afterwards starts at once
    w.place(2, 'backend');
    await w.settle();
    expect(w.ac.getState().runAreas).toEqual(['backend']);
    w.ctl.dispose(); w.detach();
  });
  it('a stop from elsewhere (the Stop bar) turns automation off until a skeleton is placed again', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    w.studio.update((s) => runCommand(s, { name: 'stop' }, { now: w.clock.now(), mode: 'automation', newId: () => 'x' }).state);
    await w.ended();
    await w.settle();
    expect(w.ac.getState().autoStart).toBe(false);
    const runs = w.st().log.filter((e) => e.action === 'crew_run_started').length;
    w.clock.fireAll(); await w.settle();
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(runs);
    w.place(2, 'frontend');
    await w.settle();
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(runs + 1);
    w.ctl.dispose(); w.detach();
  });
  it('the last skeleton on a running window cannot be sent back; once the window is stopped it can', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    const runAreas = () => (over(w) ? [] : liveRunAreas(w.ac.getState()));
    expect(sendBack(w.assignS.getState(), 1, runAreas()).reason).toBe('Stop the run first');
    w.actions.stopWindow('frontend');
    await w.ended();
    expect(sendBack(w.assignS.getState(), 1, runAreas()).reason).toBeNull();
    w.ctl.dispose(); w.detach();
  });
});

describe('Complete on one window', () => {
  it('stops that window and shows "Complete" with the bugs left', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    const left = areaBugCounts(mergedFindings(w.st()), filesOf(w.st())).frontend;
    w.actions.completeWindow('frontend');
    await w.ended();
    await w.settle();
    expect(w.ac.getState().completed.frontend).toEqual({ left, scanRef: w.st().scan.result });
    expect(windowStates(w.ac.getState(), w.st().crewRun, itemWindowsIn(w.st())).frontend).toEqual({ complete: true, left });
    // a completed window does not start again by itself
    w.clock.fireAll(); await w.settle();
    expect(w.ac.getState().runAreas).toBeNull();
    w.ctl.dispose(); w.detach();
  });
});

describe('start (the `start crew` command and the Run panel)', () => {
  it('with windows lit: limited to them; with none: the whole project, as before', async () => {
    const w = await world(manyLinkPages(2));
    expect((await w.actions.start({ mode: 'review' })).ok).toBe(true);
    expect(w.ac.getState().runAreas).toBeNull();
    w.ctl.stop();
    await w.ended();
    w.ctl.dispose(); w.detach();
  });
});
