// @node: F17.10
// Automation only on lit windows, with Stop and Complete per window (Q8, option a), driven through a REAL crew run
// controller. Phase 5 fix pass: nothing starts by itself. Placing a skeleton lights a window and opens an idle crew; a run
// starts only from an explicit Start (the Start/Stop icon), limited to the lit windows. A window lit during a run waits and
// joins on the next Start; Stop on one of two windows leaves the other running (its items are skipped, its waiting proposal is
// rejected); Stop on the last window stops the run; a finished window is not started again; Complete shows "Complete, N left".
import { describe, expect, it } from 'vitest';
import { AREA_CREW_REASONS, attachAreaCrew, itemWindowsIn, type AreaCrewActions } from '../src/hooks/useAreaCrew';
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

async function world(files: Record<string, string> = MULTI, extra: { editing?: () => boolean; watch?: (fn: () => void) => () => void } = {}): Promise<World> {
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
    ...(extra.editing ? { selfEditing: extra.editing } : {}),
    ...(extra.watch ? { watch: extra.watch } : {}),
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

/** The explicit Start (what the Start/Stop icon does): one Review run limited to the lit windows. */
async function startRun(w: World): Promise<void> {
  await w.actions.start({ mode: 'review' });
  await w.settle();
}

describe('placing lights a window; an explicit Start runs it, limited to the lit windows', () => {
  it('one skeleton on Frontend: a Review run for Frontend only', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    expect(w.st().crewRun).toBeNull(); // placing starts nothing
    await startRun(w);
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
    await startRun(w);
    await w.until(() => (w.st().crewRun?.items.length ?? 0) > 0);
    const first = w.st().crewRun!.runId;
    w.place(2, 'backend');
    await w.settle();
    expect(w.ac.getState().pending).toEqual(['backend']);
    expect(windowStates(w.ac.getState(), w.st().crewRun, itemWindowsIn(w.st())).backend).toBe('pending');
    await approveAll(w);
    await w.settle();
    // the first run is over and nothing starts by itself: Backend stays lit and wanted until the next Start
    expect(w.st().crewRun!.runId).toBe(first);
    expect(w.ac.getState()).toMatchObject({ runAreas: null, pending: [] });
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(1);
    await startRun(w);
    // a second run for Backend (here it has nothing left: the Frontend run already fixed the shared item)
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
  it('nothing starts by itself, before or after the scan is done', async () => {
    const w = await world();
    const done = w.st().scan;
    w.studio.update((s) => ({ ...s, scan: { ...s.scan, status: 'running' } }));
    w.place(1, 'frontend');
    await w.settle();
    expect(w.st().crewRun).toBeNull();
    w.studio.update((s) => ({ ...s, scan: done }));
    await w.settle();
    w.clock.fireAll(); await w.settle();
    expect(w.st().crewRun).toBeNull(); // the scan finishing is not a Start either
    await startRun(w);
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
    expect(w.st().crewRun).toBeNull();
    await startRun(w);
    expect(w.ac.getState().runAreas).toEqual(['frontend', 'backend']);
    expect(w.ac.getState().pending).toEqual([]);
    w.ctl.dispose(); w.detach();
  });
  it('one run for two windows, then Stop on one of them', async () => {
    const w = await world();
    // light both windows in one step, so the first run covers both
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 2, 'backend').state);
    await w.settle();
    await startRun(w);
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
    await startRun(w);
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
    await startRun(w);
    w.actions.stopWindow('frontend');
    await w.ended();
    await w.settle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.ac.getState()).toMatchObject({ stopped: ['frontend'], runAreas: null, autoStart: true });
    // Backend lit afterwards waits for the next Start
    w.place(2, 'backend');
    await w.settle();
    expect(w.ac.getState().runAreas).toBeNull();
    await startRun(w);
    expect(w.ac.getState().runAreas).toEqual(['backend']);
    w.ctl.dispose(); w.detach();
  });
  it('a stop from elsewhere (the Stop bar) turns automation off until a skeleton is placed again', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    await startRun(w);
    w.studio.update((s) => runCommand(s, { name: 'stop' }, { now: w.clock.now(), mode: 'automation', newId: () => 'x' }).state);
    await w.ended();
    await w.settle();
    expect(w.ac.getState().autoStart).toBe(false);
    const runs = w.st().log.filter((e) => e.action === 'crew_run_started').length;
    w.clock.fireAll(); await w.settle();
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(runs);
    w.place(2, 'frontend');
    await w.settle();
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(runs); // placing starts nothing
    await startRun(w);
    expect(w.st().log.filter((e) => e.action === 'crew_run_started').length).toBe(runs + 1);
    w.ctl.dispose(); w.detach();
  });
  it('the last skeleton on a running window cannot be sent back; once the window is stopped it can', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    await startRun(w);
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
    await startRun(w);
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

// ---- review fixes (F17.10) --------------------------------------------------------------------------------------------

describe('review fixes', () => {
  it('a start while a run is active is refused by the crew and leaves the running run\'s tracking alone', async () => {
    const w = await world();
    w.place(1, 'frontend');
    await w.settle();
    await startRun(w);
    const tracked = { ...w.ac.getState() };
    expect(tracked.runId).not.toBeNull();
    const res = await w.actions.start({ mode: 'review' });
    expect(res.ok).toBe(false);
    expect(w.ac.getState()).toMatchObject({ runAreas: tracked.runAreas, runId: tracked.runId });
    // Stop on the window still stops the run
    expect(w.actions.stopWindow('frontend')).toBe('run');
    await w.ended();
    expect(w.st().crewRun!.status).toBe('stopped');
    w.ctl.dispose(); w.detach();
  });
  it('Stop on a window whose item is being worked on: once that item waits for you, it is rejected and the other window goes on', async () => {
    const w = await world();
    // Press Stop at the very moment the first item starts working (before its proposal exists).
    let cur: { id: string } | null = null;
    let result: string | null = null;
    const off = w.studio.subscribe(() => {
      const c = w.st().crewRun;
      const item = c?.items[c.index];
      if (cur || !item || item.status !== 'working') return;
      cur = item;
      const win0 = itemWindowsIn(w.st());
      const only0 = (['backend', 'security'] as const).filter((a) => win0(item.id)!.has(a));
      if (only0.length === 1) result = w.actions.stopWindow(only0[0]!);
    });
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'backend').state, 2, 'security').state);
    await w.settle();
    void w.actions.start({ mode: 'review' });
    await w.until(() => cur !== null);
    off();
    expect(result).toBe('window');
    expect(w.st().work.proposal).toBeNull(); // nothing waited yet when Stop was pressed
    // the item reaches Approve later; the hook rejects it then, and the run moves on
    const id = cur!.id;
    const statusOf = () => w.st().crewRun!.items.find((i) => i.id === id)!.status;
    await w.until(() => statusOf() !== 'working' && statusOf() !== 'waiting');
    expect(statusOf()).toBe('rejected');
    await w.until(() => w.st().crewRun!.index > 0 || over(w));
    w.ctl.dispose(); w.detach();
  });
  it('sending back the skeleton of a stopped window never puts that window back into the run', async () => {
    const w = await world();
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 2, 'backend').state);
    await w.settle();
    await startRun(w);
    w.actions.stopWindow('frontend');
    expect(liveRunAreas(w.ac.getState())).toEqual(['backend']);
    w.back(1);
    await w.settle();
    expect(liveRunAreas(w.ac.getState())).toEqual(['backend']);
    expect(w.ac.getState().runAreas).toEqual(['backend']);
    w.ctl.dispose(); w.detach();
  });
  it('a resumed run goes through the area crew and is tracked (so Stop per window works after a resume)', async () => {
    const w = await world();
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 2, 'backend').state);
    await w.settle();
    await startRun(w);
    w.ctl.stop({ keepBookmark: true });
    await w.ended();
    await w.settle();
    const runId = w.st().crewRun!.runId;
    const res = await w.actions.start({ resumeFrom: { runId, remainingIds: w.st().crewRun!.items.map((i) => i.id) } as never });
    expect(res.ok).toBe(true);
    expect(w.ac.getState()).toMatchObject({ runAreas: ['frontend', 'backend'], runId });
    w.ctl.dispose(); w.detach();
  });
  it('an explicit start takes lit windows whose run finished; with every lit window stopped it is refused with a reason', async () => {
    const w = await world(manyLinkPages(1));
    w.place(1, 'frontend');
    await w.settle();
    await startRun(w);
    await approveAll(w);
    await w.settle();
    expect(w.ac.getState().done).toEqual(['frontend']);
    const again = await w.actions.start({ mode: 'review' });
    expect(again.ok).toBe(true);
    expect(w.ac.getState().runAreas).toEqual(['frontend']);
    w.actions.stopWindow('frontend');
    await w.ended();
    await w.settle();
    const refused = await w.actions.start({ mode: 'review' });
    expect(refused).toEqual({ ok: false, reason: AREA_CREW_REASONS.allStopped });
    // Screen 5's own Start for that window makes it live again
    const forArea = await w.actions.start({ mode: 'review' }, 'frontend');
    expect(forArea.ok).toBe(true);
    expect(w.ac.getState()).toMatchObject({ stopped: [], runAreas: ['frontend'] });
    w.ctl.dispose(); w.detach();
  });
  it('nothing starts by itself while the Edit panel is open, and closing it is not a Start', async () => {
    let editing = true;
    let notify: () => void = () => undefined;
    const w = await world(MULTI, { editing: () => editing, watch: (fn) => { notify = fn; return () => { notify = () => undefined; }; } });
    w.place(1, 'frontend');
    await w.settle();
    expect(w.st().crewRun).toBeNull();
    editing = false;
    notify();
    await w.settle();
    expect(w.st().crewRun).toBeNull();
    w.ctl.dispose(); w.detach();
  });
  it('after detach, placing a skeleton leaves nothing running', async () => {
    const w = await world();
    w.place(1, 'frontend');
    w.detach();
    await w.settle();
    expect(w.st().crewRun).toBeNull();
    w.ctl.dispose();
  });
  it('Stop results: "window" when others keep working, "run" when it was the last, "none" without a run', async () => {
    const w = await world();
    expect(w.actions.stopWindow('api_data')).toBe('none');
    w.assignS.setState(assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 2, 'backend').state);
    await w.settle();
    await startRun(w);
    expect(w.actions.stopWindow('frontend')).toBe('window');
    expect(w.actions.stopWindow('frontend')).toBe('none');
    expect(w.actions.stopWindow('backend')).toBe('run');
    w.ctl.dispose(); w.detach();
  });
});
