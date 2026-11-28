// @node: F14.8
import { describe, expect, it, vi } from 'vitest';
import { CHECK_ALL_WIDTHS, createCrewHooks, previewContentKey, waitForStore } from '../src/edit/previewHandle';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { createCrewRunController, type CrewRunDepsInput } from '../src/hooks/useCrewRun';
import { beginLayout, finishLayout, setPreviewScripts, setPreviewStatus, stopLayout } from '../src/store/previewActions';
import { CREW_NOTES } from '../src/store/crewRunState';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import type { Finding } from '../src/engine/scanFindingTypes';
import { countingStore, createFakeClock, drive, fakePreview, tick } from './helpers/clockHarness';
import { BAD_JS, FULL, LINK_HTML, scannedState, withLayout } from './helpers/crewWorld';
import { recipeVisual } from './helpers/runFixtures';

const FILES = { 'app.js': BAD_JS, 'index.html': LINK_HTML };
const tap = (): Finding => recipeVisual('vis-1', { path: 'index.html', firstLine: 4, lastLine: 4 });

/** What the Sandbox panel does for "Check at all widths": the check runs, then finishes with these findings. */
const panelCheck = (store: Store<StudioState>, findings: Finding[] = [], widths: number[] = FULL): void => {
  store.update((s) => beginLayout(s, widths));
  store.update((s) => finishLayout(s, findings, 'k1', [], 1));
};

async function setup(opts: { state?: StudioState; deps?: CrewRunDepsInput } = {}) {
  const base = opts.state ?? (await scannedState(FILES));
  const raw = createStore(base);
  const store = countingStore(raw);
  const clock = createFakeClock();
  let n = 0;
  const ctl = (deps: CrewRunDepsInput) => createCrewRunController({ store, clock, newId: () => `m${++n}`, selfEditing: () => false, aiEligible: () => ({ ok: true }), ...opts.deps, ...deps });
  return { raw, store, clock, ctl };
}
const crew = (raw: Store<StudioState>) => raw.getState().crewRun!;
const measureNote = (raw: Store<StudioState>) => crew(raw).measure.note;

describe('auto-measure at Start', () => {
  it('measures three widths itself when there is no finished check, then uses the measured findings', async () => {
    const t = await setup();
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: async () => { panelCheck(t.raw, [tap()]); return { status: 'done' }; } });
    const c = t.ctl({ preview, recipeAvailable: (f) => f.skillId === 'scan.frontend.tap-target' });
    await c.start();
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(1);
    expect(preview.calls.ensureMeasurable).toBe(0);
    expect(crew(t.raw).measure).toEqual({ done: true, widths: [375, 768, 1024], note: CREW_NOTES.measureOk });
    // the measured finding is in the queue as a recipe item (in this build step the recipe stage is skipped by its default handler)
    expect(crew(t.raw).items.map((i) => i.stage)).toEqual(['fix', 'fix', 'recipe']);
    expect(crew(t.raw).items[2]).toMatchObject({ origin: 'measured', status: 'queued' });
    expect(t.raw.getState().log.map((e) => e.action)).toContain('crew_run_measured');
    c.dispose();
  });

  it('does not measure again when the current content already has a finished check at all three widths', async () => {
    const state = withLayout(await scannedState(FILES), [tap()]);
    const t = await setup({ state });
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: async () => ({ status: 'done' }) });
    const c = t.ctl({ preview });
    await c.start();
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(0);
    expect(preview.calls.ensureMeasurable).toBe(0);
    expect(measureNote(t.raw)).toBe(CREW_NOTES.measureAlready);
    expect(crew(t.raw).measure.done).toBe(true);
    c.dispose();
  });

  it('a check at only one width does not count: the run measures all three', async () => {
    const state = withLayout(await scannedState(FILES), [], [768]);
    const t = await setup({ state });
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: async () => { panelCheck(t.raw); return { status: 'done' }; } });
    const c = t.ctl({ preview });
    await c.start();
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(1);
    expect(measureNote(t.raw)).toBe(CREW_NOTES.measureOk);
    c.dispose();
  });

  it('switches Run scripts to Look only when needed and says so, and never turns scripts on (real hooks, fake panel)', async () => {
    const base = await scannedState(FILES);
    const state: StudioState = { ...base, preview: { ...base.preview, scripts: true, status: 'ready' } };
    const t = await setup({ state });
    const scriptCalls: boolean[] = [];
    const hooks = createCrewHooks({
      store: t.raw,
      frameReady: () => true,
      startCheck: () => { panelCheck(t.raw, [tap()]); return true; },
      setScripts: (on) => {
        scriptCalls.push(on);
        t.raw.update((s) => setPreviewStatus(setPreviewScripts(s, on, 1), 'ready'));
      },
      timers: t.clock,
    });
    const c = t.ctl({ preview: hooks });
    await c.start();
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(scriptCalls).toEqual([false]);
    expect(t.raw.getState().preview.scripts).toBe(false);
    expect(measureNote(t.raw)).toBe(CREW_NOTES.measureScriptsOff);
    expect(crew(t.raw).measure.done).toBe(true);
    c.dispose();
    expect(scriptCalls).toEqual([false]);
  });

  it('a project with no previewable HTML skips the visual stages with a plain note, and the run still works', async () => {
    const base = await scannedState({ 'app.js': BAD_JS });
    // A partial earlier check left one measured finding behind; then the preview is a source or workbench preview: nothing static to measure.
    const measured = withLayout(base, [tap()], [768]);
    const state: StudioState = { ...measured, preview: { ...measured.preview, mode: 'source', entryPath: undefined } };
    const t = await setup({ state });
    const preview = fakePreview({ canMeasureNow: () => false, ensureMeasurable: async () => ({ ok: false, switchedToLookOnly: false }) });
    const c = t.ctl({ preview, recipeAvailable: () => true });
    await c.start();
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(0);
    expect(crew(t.raw).measure).toMatchObject({ done: false, note: CREW_NOTES.measureNoPage });
    // the visual item is skipped by the queue (not measurable), the free fix still runs
    const visual = crew(t.raw).items.find((i) => i.origin === 'measured')!;
    expect(visual).toMatchObject({ stage: 'recipe', status: 'skipped' });
    expect(t.raw.getState().work.proposal).toMatchObject({ path: 'app.js' });
    c.dispose();
  });

  it.each([
    ['unavailable', async () => ({ status: 'unavailable' as const }), CREW_NOTES.measureFailed],
    ['a thrown error', async (): Promise<{ status: 'done' }> => { throw new Error('SENTINEL_preview_error'); }, CREW_NOTES.measureFailed],
    ['a check that is done but left no three-width result', async () => ({ status: 'done' as const }), CREW_NOTES.measureFailed],
  ])('a failed measure (%s) is a plain note and the run goes on', async (_name, checkAll, note) => {
    const t = await setup();
    const preview = fakePreview({ canMeasureNow: () => true, checkAll });
    const c = t.ctl({ preview });
    await c.start();
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(crew(t.raw).measure).toMatchObject({ done: false, note });
    expect(crew(t.raw).status).toBe('running');
    expect(JSON.stringify(t.raw.getState().log)).not.toContain('SENTINEL_');
    c.dispose();
  });

  it('a measure that takes too long times out after measureTimeoutMs and the run goes on', async () => {
    const t = await setup();
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: () => new Promise(() => undefined) });
    const c = t.ctl({ preview });
    await c.start();
    await tick();
    await tick();
    expect(crew(t.raw).status).toBe('measuring');
    t.clock.advance(CREW_RUN_LIMITS.measureTimeoutMs - 1);
    await tick();
    expect(crew(t.raw).status).toBe('measuring');
    t.clock.advance(1);
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(crew(t.raw).measure).toMatchObject({ done: false, note: CREW_NOTES.measureTimeout });
    c.dispose();
  });

  it('never starts a measure while another layout check is running: it waits for the check to end', async () => {
    const base = await scannedState(FILES);
    const running: StudioState = beginLayout(base, [768]);
    expect(running.preview.layout.status).toBe('running');
    const t = await setup({ state: running });
    const seenRunning: boolean[] = [];
    const preview = fakePreview({
      canMeasureNow: () => t.raw.getState().preview.layout.status !== 'running',
      ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }),
      checkAll: async () => { seenRunning.push(t.raw.getState().preview.layout.status === 'running'); panelCheck(t.raw); return { status: 'done' }; },
    });
    const c = t.ctl({ preview });
    await c.start();
    for (let i = 0; i < 5; i++) { await tick(); t.clock.advance(1000); }
    expect(preview.calls.checkAll).toBe(0);
    expect(crew(t.raw).status).toBe('measuring');
    // the other check ends with one width only: now the run measures all three
    t.raw.update((s) => finishLayout(s, [], 'k0', [], 1));
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(1);
    expect(seenRunning).toEqual([false]);
    c.dispose();
  });

  it('when the other check turns out to cover all three widths, nothing more is measured', async () => {
    const running: StudioState = beginLayout(await scannedState(FILES), FULL);
    const t = await setup({ state: running });
    const preview = fakePreview({ canMeasureNow: () => false, ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }), checkAll: async () => ({ status: 'done' }) });
    const c = t.ctl({ preview });
    await c.start();
    await tick();
    t.raw.update((s) => finishLayout(s, [], 'k0', [], 1));
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(0);
    expect(measureNote(t.raw)).toBe(CREW_NOTES.measureOk);
    c.dispose();
  });

  it('a check that never ends is a timeout note and no second check is started', async () => {
    const running: StudioState = beginLayout(await scannedState(FILES), [768]);
    const t = await setup({ state: running });
    const preview = fakePreview({ canMeasureNow: () => false, ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }), checkAll: async () => ({ status: 'done' }) });
    const c = t.ctl({ preview });
    await c.start();
    await tick();
    t.clock.advance(CREW_RUN_LIMITS.measureTimeoutMs);
    await drive(t.clock, () => t.raw.getState().work.proposal !== null);
    expect(preview.calls.checkAll).toBe(0);
    expect(crew(t.raw).measure).toMatchObject({ done: false, note: CREW_NOTES.measureTimeout });
    c.dispose();
  });

  it('Stop while measuring leaves no timer and no subscription', async () => {
    const t = await setup();
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: () => new Promise(() => undefined) });
    const c = t.ctl({ preview });
    await c.start();
    await tick();
    expect(t.clock.pendingCount()).toBe(1);
    c.stop();
    expect(t.clock.pendingCount()).toBe(0);
    expect(t.store.subscribers()).toBe(0);
    expect(crew(t.raw).status).toBe('stopped');
    c.dispose();
  });
});

// ---------------------------------------------------------------------------
// The Sandbox hooks (createCrewHooks): the same logic the panel publishes, driven with fakes.
// ---------------------------------------------------------------------------

async function hookRig(over: { scripts?: boolean; mode?: 'static' | 'source'; ready?: boolean; frame?: boolean; startOk?: boolean } = {}) {
  const base = await scannedState(FILES);
  const state: StudioState = { ...base, preview: { ...base.preview, mode: over.mode ?? 'static', scripts: over.scripts ?? false, status: over.ready === false ? 'idle' : 'ready' } };
  const raw = createStore(state);
  const store = countingStore(raw);
  const clock = createFakeClock();
  const started: number[][] = [];
  const scripts: boolean[] = [];
  let frame = over.frame ?? true;
  const hooks = createCrewHooks({
    store,
    frameReady: () => frame,
    startCheck: (w) => { started.push(w); if (over.startOk === false) return false; raw.update((s) => beginLayout(s, w)); return true; },
    setScripts: (on) => { scripts.push(on); raw.update((s) => setPreviewStatus(setPreviewScripts(s, on, 1), 'ready')); },
    timers: clock,
    waitMs: 5000,
  });
  return { raw, store, clock, hooks, started, scripts, setFrame: (v: boolean) => { frame = v; } };
}

describe('Sandbox hooks: canMeasureNow', () => {
  it('is true only for a ready static look-only page with a frame and no check running', async () => {
    const r = await hookRig();
    expect(r.hooks.canMeasureNow()).toBe(true);
    r.raw.update((s) => beginLayout(s, [768]));
    expect(r.hooks.canMeasureNow()).toBe(false);
    r.raw.update((s) => stopLayout(s, 'x'));
    expect(r.hooks.canMeasureNow()).toBe(true);
    r.setFrame(false);
    expect(r.hooks.canMeasureNow()).toBe(false);
    r.setFrame(true);
    expect((await hookRig({ scripts: true })).hooks.canMeasureNow()).toBe(false);
    expect((await hookRig({ mode: 'source' })).hooks.canMeasureNow()).toBe(false);
    expect((await hookRig({ ready: false })).hooks.canMeasureNow()).toBe(false);
  });
});

describe('Sandbox hooks: ensureMeasurable', () => {
  it('switches Run scripts off (never on) and reports it', async () => {
    const r = await hookRig({ scripts: true });
    const out = await r.hooks.ensureMeasurable();
    expect(out).toEqual({ ok: true, switchedToLookOnly: true });
    expect(r.scripts).toEqual([false]);
    expect(r.raw.getState().preview.scripts).toBe(false);
    expect(r.store.subscribers()).toBe(0);
    expect(r.clock.pendingCount()).toBe(0);
  });
  it('changes nothing when scripts are already off', async () => {
    const r = await hookRig();
    expect(await r.hooks.ensureMeasurable()).toEqual({ ok: true, switchedToLookOnly: false });
    expect(r.scripts).toEqual([]);
  });
  it('is not ok for a source or workbench preview and does not change the mode or the scripts', async () => {
    const r = await hookRig({ mode: 'source' });
    expect(await r.hooks.ensureMeasurable()).toEqual({ ok: false, switchedToLookOnly: false });
    expect(r.scripts).toEqual([]);
    expect(r.raw.getState().preview.mode).toBe('source');
  });
  it('is not ok when the page never becomes ready (bounded wait, then a clean exit)', async () => {
    const r = await hookRig({ frame: false });
    const p = r.hooks.ensureMeasurable();
    await tick();
    expect(r.clock.pendingCount()).toBe(1);
    r.clock.advance(5000);
    expect(await p).toEqual({ ok: false, switchedToLookOnly: false });
    expect(r.clock.pendingCount()).toBe(0);
    expect(r.store.subscribers()).toBe(0);
  });
});

describe('Sandbox hooks: checkAll', () => {
  it('starts the same three-width check as "Check at all widths" and resolves when the check is done', async () => {
    const r = await hookRig();
    const p = r.hooks.checkAll();
    await tick();
    expect(r.started).toEqual([[375, 768, 1024]]);
    expect([...CHECK_ALL_WIDTHS]).toEqual([375, 768, 1024]);
    expect(r.raw.getState().preview.layout.status).toBe('running');
    r.raw.update((s) => finishLayout(s, [], 'k1', [], 1));
    expect(await p).toEqual({ status: 'done' });
    expect(r.store.subscribers()).toBe(0);
    expect(r.clock.pendingCount()).toBe(0);
  });
  it('never starts while another check is running: it waits for it first', async () => {
    const r = await hookRig();
    r.raw.update((s) => beginLayout(s, [768]));
    const p = r.hooks.checkAll();
    await tick();
    await tick();
    expect(r.started).toEqual([]);
    r.raw.update((s) => finishLayout(s, [], 'k0', [], 1));
    await tick();
    await tick();
    expect(r.started).toEqual([[375, 768, 1024]]);
    r.raw.update((s) => finishLayout(s, [], 'k1', [], 1));
    expect(await p).toEqual({ status: 'done' });
  });
  // A14 review fix 5: Stop or dispose aborts every wait inside checkAll.
  it('an abort while the check is running ends the wait at once: no subscription, no timer, and the answer is "unavailable"', async () => {
    const r = await hookRig();
    const ac = new AbortController();
    const p = r.hooks.checkAll(ac.signal);
    await tick();
    expect(r.started).toHaveLength(1);
    expect(r.store.subscribers()).toBe(1);
    expect(r.clock.pendingCount()).toBe(1);
    const at = r.clock.now();
    ac.abort();
    expect(await p).toEqual({ status: 'unavailable' });
    expect(r.clock.now()).toBe(at);
    expect(r.store.subscribers()).toBe(0);
    expect(r.clock.pendingCount()).toBe(0);
  });
  it('an abort while it waits for another check never starts a check afterwards', async () => {
    const r = await hookRig();
    r.raw.update((s) => beginLayout(s, [768]));
    const ac = new AbortController();
    const p = r.hooks.checkAll(ac.signal);
    await tick();
    expect(r.store.subscribers()).toBe(1);
    ac.abort();
    expect(await p).toEqual({ status: 'unavailable' });
    expect(r.store.subscribers()).toBe(0);
    expect(r.clock.pendingCount()).toBe(0);
    // the other check ends later: nothing is started by the aborted call
    r.raw.update((s) => finishLayout(s, [], 'k0', [], 1));
    await tick();
    expect(r.started).toEqual([]);
  });
  it('an abort while it waits for the page to be ready is clean too, and an already aborted signal starts nothing', async () => {
    const r = await hookRig({ frame: false });
    const ac = new AbortController();
    const p = r.hooks.checkAll(ac.signal);
    await tick();
    expect(r.clock.pendingCount()).toBe(1);
    ac.abort();
    expect(await p).toEqual({ status: 'unavailable' });
    expect(r.clock.pendingCount()).toBe(0);
    expect(r.store.subscribers()).toBe(0);
    const ready = await hookRig();
    const done = new AbortController();
    done.abort();
    expect(await ready.hooks.checkAll(done.signal)).toEqual({ status: 'unavailable' });
    expect(ready.started).toEqual([]);
    expect(ready.store.subscribers()).toBe(0);
  });
  it('waitForStore: an aborted signal settles false and removes its subscription and timer', async () => {
    const raw = createStore(1);
    const store = countingStore(raw);
    const clock = createFakeClock();
    const ac = new AbortController();
    const w = waitForStore(store, (n) => n > 5, { timeoutMs: 1000, timers: clock, signal: ac.signal });
    expect(store.subscribers()).toBe(1);
    expect(clock.pendingCount()).toBe(1);
    ac.abort();
    expect(await w.promise).toBe(false);
    expect(store.subscribers()).toBe(0);
    expect(clock.pendingCount()).toBe(0);
    const late = new AbortController();
    late.abort();
    const never = waitForStore(store, (n) => n > 5, { timeoutMs: 1000, timers: clock, signal: late.signal });
    expect(await never.promise).toBe(false);
    expect(store.subscribers()).toBe(0);
    expect(clock.pendingCount()).toBe(0);
  });
  it('times out when a check never ends, without starting a second one', async () => {
    const r = await hookRig();
    r.raw.update((s) => beginLayout(s, [768]));
    const p = r.hooks.checkAll();
    await tick();
    r.clock.advance(5000);
    expect(await p).toEqual({ status: 'timeout' });
    expect(r.started).toEqual([]);
    expect(r.store.subscribers()).toBe(0);
    expect(r.clock.pendingCount()).toBe(0);
  });
  it('times out when its own check never ends', async () => {
    const r = await hookRig();
    const p = r.hooks.checkAll();
    await tick();
    r.clock.advance(5000);
    expect(await p).toEqual({ status: 'timeout' });
    expect(r.clock.pendingCount()).toBe(0);
  });
  it('is unavailable when no check can start, when scripts are on (it never turns them off by itself), or for a stopped check', async () => {
    const none = await hookRig({ startOk: false });
    expect(await none.hooks.checkAll()).toEqual({ status: 'unavailable' });
    const scripts = await hookRig({ scripts: true });
    expect(await scripts.hooks.checkAll()).toEqual({ status: 'unavailable' });
    expect(scripts.scripts).toEqual([]);
    expect(scripts.started).toEqual([]);
    const source = await hookRig({ mode: 'source' });
    expect(await source.hooks.checkAll()).toEqual({ status: 'unavailable' });
    const stopped = await hookRig();
    const p = stopped.hooks.checkAll();
    await tick();
    stopped.raw.update((s) => stopLayout(s, 'The layout check took too long and was stopped.'));
    expect(await p).toEqual({ status: 'unavailable' });
  });
  it('waits a bounded time for a page that is still loading, then starts', async () => {
    const r = await hookRig({ ready: false });
    const p = r.hooks.checkAll();
    await tick();
    expect(r.started).toEqual([]);
    r.raw.update((s) => setPreviewStatus(s, 'ready'));
    await tick();
    await tick();
    expect(r.started).toEqual([[375, 768, 1024]]);
    r.raw.update((s) => finishLayout(s, [], 'k1', [], 1));
    expect(await p).toEqual({ status: 'done' });
  });
});

describe('waitForStore', () => {
  it('resolves at once when true, leaves no subscription or timer, and cancel resolves false', async () => {
    const store = countingStore(createStore({ n: 0 }));
    const clock = createFakeClock();
    const a = waitForStore(store, (s) => s.n === 0, { timeoutMs: 1000, timers: clock });
    expect(await a.promise).toBe(true);
    expect(store.subscribers()).toBe(0);
    expect(clock.pendingCount()).toBe(0);
    const b = waitForStore(store, (s) => s.n === 5, { timeoutMs: 1000, timers: clock });
    expect(store.subscribers()).toBe(1);
    expect(clock.pendingCount()).toBe(1);
    b.cancel();
    expect(await b.promise).toBe(false);
    expect(store.subscribers()).toBe(0);
    expect(clock.pendingCount()).toBe(0);
    const c = waitForStore(store, (s) => s.n === 5, { timeoutMs: 1000, timers: clock });
    store.setState({ n: 5 });
    expect(await c.promise).toBe(true);
    expect(clock.pendingCount()).toBe(0);
    const d = waitForStore(store, (s) => s.n === 6);
    expect(clock.pendingCount()).toBe(0);
    d.cancel();
    vi.useRealTimers();
  });
});


describe('Sandbox hooks: checkAll after a change made just now (A14 gate fix)', () => {
  it('waits until the panel has dropped the old result before it starts, so it never measures the page as it was', async () => {
    const r = await hookRig();
    // A finished three-width check stamped with the key of the content as it was; then a change is applied (the panel has not rendered yet).
    r.raw.update((s) => finishLayout(beginLayout(s, [375, 768, 1024]), [], 'old-key', [], 1));
    const p = r.hooks.checkAll();
    await tick();
    await tick();
    expect(r.started).toEqual([]);
    // The panel renders again and `markContent` drops the stale result.
    r.raw.update((s) => ({ ...s, preview: { ...s.preview, layout: { ...s.preview.layout, status: 'idle', contentKey: '', findings: [] } } }));
    await tick();
    await tick();
    expect(r.started).toEqual([[375, 768, 1024]]);
    r.raw.update((s) => finishLayout(s, [], 'k1', [], 1));
    expect(await p).toEqual({ status: 'done' });
    expect(r.store.subscribers()).toBe(0);
    expect(r.clock.pendingCount()).toBe(0);
  });

  it('does not wait when the finished result is for the current content, and a wait is bounded', async () => {
    const r = await hookRig();
    const s0 = r.raw.getState();
    const key = previewContentKey(s0.snapshot?.id, s0.work.applied.map((a) => a.id), s0.preview.entryPath);
    r.raw.update((s) => finishLayout(beginLayout(s, [375, 768, 1024]), [], key, [], 1));
    const p = r.hooks.checkAll();
    await tick();
    await tick();
    expect(r.started).toEqual([[375, 768, 1024]]);
    r.raw.update((s) => finishLayout(s, [], key, [], 1));
    expect(await p).toEqual({ status: 'done' });
    // A stale result that is never dropped: the wait ends at the bound and the check still goes on (it then reports what it finds).
    const r2 = await hookRig();
    r2.raw.update((s) => finishLayout(beginLayout(s, [375, 768, 1024]), [], 'old-key', [], 1));
    const p2 = r2.hooks.checkAll();
    await tick();
    expect(r2.started).toEqual([]);
    r2.clock.advance(5000);
    await tick();
    await tick();
    expect(r2.started).toEqual([[375, 768, 1024]]);
    r2.raw.update((s) => finishLayout(s, [], 'k1', [], 1));
    expect(await p2).toEqual({ status: 'done' });
  });
});
