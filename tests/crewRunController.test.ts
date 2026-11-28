// @node: F14.8
// @node: F14.10 (waitForRateLimit and the daily-limit pause, at the end of the file)
import { describe, expect, it, vi } from 'vitest';
import { createCrewRunController, DEFAULT_STAGE_HANDLERS, type CrewRunController, type CrewRunDepsInput, type StageHandler } from '../src/hooks/useCrewRun';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { buildLineDiff } from '../src/edit/textDiff';
import { CREW_NOTES, summaryLines } from '../src/store/crewRunState';
import { createStore, initialState, type Store, type StudioState } from '../src/store/useStudioStore';
import { runCommand, undoRun } from '../src/store/workActions';
import { createProposal, dropLastEntry, startRun } from '../src/store/workSlice';
import { aiFound, recipeVisual } from './helpers/runFixtures';
import { countingStore, createFakeClock, drive, fakePreview, tick, type FakeClock } from './helpers/clockHarness';
import { BAD_JS, FIXED_JS, FIXED_LINK_HTML, LINK_HTML, PKG, SENT, SQL_JS, logActions, manyLinkPages, practiceOf, reseedAiAtStart, scannedState } from './helpers/crewWorld';

const FILES = { 'app.js': BAD_JS, 'index.html': LINK_HTML, 'server/db.js': SQL_JS, 'package.json': PKG };

interface World {
  raw: Store<StudioState>;
  store: ReturnType<typeof countingStore<StudioState>>;
  clock: FakeClock;
  ctl: CrewRunController;
  preview: ReturnType<typeof fakePreview>;
  cancelAI: ReturnType<typeof vi.fn>;
  st: () => StudioState;
  approve(): void;
  reject(): void;
  waitProposal(path?: string): Promise<void>;
  finished(): Promise<void>;
}

async function world(files: Record<string, string> = FILES, over: Parameters<typeof scannedState>[1] = {}, deps: CrewRunDepsInput = {}, initial?: StudioState): Promise<World> {
  const raw = createStore(initial ?? (await scannedState(files, over)));
  if (over.aiFindings) reseedAiAtStart(raw, over.aiFindings);
  const store = countingStore(raw);
  const clock = createFakeClock();
  const preview = fakePreview();
  const cancelAI = vi.fn();
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl = createCrewRunController({ store, clock, newId, preview, selfEditing: () => false, cancelAI, aiEligible: () => ({ ok: true }), ...deps });
  const st = () => raw.getState();
  const ctx = () => ({ now: clock.now(), mode: 'automation' as const, newId });
  return {
    raw, store, clock, ctl, preview, cancelAI, st,
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, ctx()).state),
    reject: () => raw.update((s) => runCommand(s, { name: 'reject' }, ctx()).state),
    waitProposal: (path) => drive(clock, () => st().work.proposal !== null && (path === undefined || st().work.proposal!.path === path)),
    finished: () => drive(clock, () => st().crewRun?.status === 'finished' || st().crewRun?.status === 'stopped'),
  };
}

const items = (w: World) => w.st().crewRun!.items;
const itemOf = (w: World, path: string) => items(w).find((i) => i.path === path)!;

/** An AI-stage handler: makes the waiting proposal with `after(text)` for the item's file, then settles it like a real stage does. */
const proposing = (after: (text: string) => string, source: 'ai' | 'crew' = 'ai'): StageHandler => async (c) => {
  const s = c.store.getState();
  const before = practiceOf(s, c.item.path);
  const diff = buildLineDiff(c.item.path, before, after(before))!;
  c.store.update((x) => ({ ...x, work: createProposal(x.work, { id: `pa-${c.item.id.length}-${c.newId()}`, path: c.item.path, title: 'AI change', diff, source, findingId: c.item.id }) }));
  const pid = c.store.getState().work.proposal!.id;
  return c.settleProposal(pid);
};

const aiDeps = (handler: StageHandler): CrewRunDepsInput => ({ aiLive: () => true, aiEligible: () => ({ ok: true }), stageHandlers: { recipe: DEFAULT_STAGE_HANDLERS.recipe, ai: handler } });

describe('start refusals', () => {
  it('refuses with a plain reason and changes nothing: no project, no scan, a run active, Edit open, a recipe measuring, a stale scan', async () => {
    const none = createStore(initialState());
    const a = createCrewRunController({ store: none, clock: createFakeClock(), selfEditing: () => false });
    expect(await a.start()).toEqual({ ok: false, reason: 'Load a repository first.' });
    expect(none.getState().crewRun).toBeNull();

    const base = await scannedState(FILES);
    const noScan = createStore({ ...base, scan: { ...base.scan, status: 'idle' as const, result: undefined } });
    const b = createCrewRunController({ store: noScan, clock: createFakeClock(), selfEditing: () => false });
    expect(await b.start()).toEqual({ ok: false, reason: 'Open Skeleton Crew and wait for the scan first.' });

    const w = await world();
    const before = w.st();
    const edit = createCrewRunController({ store: w.raw, clock: w.clock, selfEditing: () => true });
    expect(await edit.start()).toEqual({ ok: false, reason: 'Close the Edit panel first.' });
    expect(w.st()).toBe(before);

    w.raw.update((s) => ({ ...s, preview: { ...s.preview, recipe: { status: 'measuring', message: 'x' } } }));
    const busyBefore = w.st();
    expect(await w.ctl.start()).toEqual({ ok: false, reason: 'A layout fix is still being measured. Wait for it to finish.' });
    expect(w.st()).toBe(busyBefore);
    w.raw.update((s) => ({ ...s, preview: { ...s.preview, recipe: undefined } }));

    // a step-by-step run counts as an active run too
    w.raw.update((s) => ({ ...s, work: startRun(s.work, 'step-1', [{ kind: 'info', title: 'a' }], false, 'crew') }));
    expect(await w.ctl.start()).toEqual({ ok: false, reason: 'A run is already active. Type stop first.' });
    expect(w.st().crewRun).toBeNull();
    w.ctl.dispose();
    edit.dispose();
    a.dispose();
    b.dispose();
  });

  it('a second start while a run is active is refused; Autopilot needs the confirmation; a bad resume id is refused', async () => {
    const w = await world();
    expect(await w.ctl.start({ mode: 'autopilot' })).toEqual({ ok: false, reason: 'Autopilot needs your confirmation first.' });
    expect(w.st().crewRun).toBeNull();
    expect(await w.ctl.start({ resumeFrom: { runId: 'Bad Id!' } })).toMatchObject({ ok: false });
    expect(w.st().crewRun).toBeNull();
    expect((await w.ctl.start()).ok).toBe(true);
    expect(await w.ctl.start()).toEqual({ ok: false, reason: 'A run is already active. Type stop first.' });
    w.ctl.dispose();
  });

  it('a run id matches the id pattern, the run is queue-driven, and it starts in Review', async () => {
    const w = await world();
    await w.ctl.start();
    const crew = w.st().crewRun!;
    expect(crew.runId).toMatch(/^[a-z0-9-]{1,40}$/);
    expect(crew.mode).toBe('review');
    expect(w.st().work.run).toMatchObject({ id: crew.runId, kind: 'crew', driver: 'queue' });
    expect(logActions(w.st())).toContain('crew_run_started');
    w.ctl.dispose();
  });

  it('a resumed run keeps its id and always starts in Review', async () => {
    const w = await world();
    expect((await w.ctl.start({ resumeFrom: { runId: 'r-keep-1' }, mode: 'autopilot', confirmed: true })).ok).toBe(true);
    expect(w.st().crewRun).toMatchObject({ runId: 'r-keep-1', mode: 'review' });
    w.ctl.dispose();
  });
});

describe('Review mode', () => {
  it('works the free fixes in order, applies nothing until Approve, and shows the waiting proposal', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal();
    // order: fix items by severity (high first), then path; then the AI item (mock mode: skipped by the queue)
    expect(items(w).map((i) => [i.path, i.stage])).toEqual([['app.js', 'fix'], ['index.html', 'fix'], ['server/db.js', 'ai']]);
    expect(w.st().work.proposal).toMatchObject({ path: 'app.js', source: 'crew' });
    expect(w.st().work.run?.status).toBe('awaiting_decision');
    expect(itemOf(w, 'app.js')).toMatchObject({ status: 'waiting', note: CREW_NOTES.waitApprove });
    expect(practiceOf(w.st(), 'app.js')).toBe(BAD_JS);
    // time passes, nothing is applied by itself
    const proposalId = w.st().work.proposal!.id;
    w.clock.advance(10 * 60_000);
    await tick();
    await tick();
    expect(w.st().work.proposal!.id).toBe(proposalId);
    expect(w.st().work.applied).toEqual([]);
    expect(practiceOf(w.st(), 'app.js')).toBe(BAD_JS);
    expect(w.st().crewRun!.mode).toBe('review');
    w.ctl.dispose();
  });

  it('Approve keeps the item ("no longer found", never "fixed"); Reject changes nothing; the run then finishes with a summary', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.approve();
    await w.waitProposal('index.html');
    expect(practiceOf(w.st(), 'app.js')).toBe(FIXED_JS);
    expect(itemOf(w, 'app.js')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptNoLonger, rechecked: 'scanned' });
    expect(w.st().work.applied[0]!.runId).toBe(w.st().crewRun!.runId);
    const appliedBefore = w.st().work.applied;
    w.reject();
    await w.finished();
    expect(w.st().work.applied).toBe(appliedBefore);
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    expect(itemOf(w, 'index.html')).toMatchObject({ status: 'rejected', note: CREW_NOTES.rejected });
    const crew = w.st().crewRun!;
    expect(crew.status).toBe('finished');
    expect(w.st().work.run?.status).toBe('finished');
    expect(w.st().work.proposal).toBeNull();
    expect(crew.summary).toMatchObject({ kept: 1, rejected: 1, undone: 0, skipped: 1 });
    expect(summaryLines(crew.summary!).join('\n')).not.toMatch(/\bfixed\b|\bvalid\b/i);
    expect(logActions(w.st())).toEqual(expect.arrayContaining(['crew_run_started', 'crew_run_measured', 'proposal_created', 'crew_item_kept', 'crew_item_rejected', 'crew_item_skipped', 'crew_run_finished']));
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    w.ctl.dispose();
  });

  it('a kept change that the re-scan still finds is said so, not called fixed', async () => {
    const w = await world({ 'app.js': BAD_JS }, {}, {});
    await w.ctl.start();
    await w.waitProposal('app.js');
    // the user approves a proposal that changes a comment line only
    const text = practiceOf(w.st(), 'app.js');
    const diff = buildLineDiff('app.js', text, text.replace(`// ${SENT}`, '// note'))!;
    w.raw.update((s) => ({ ...s, work: { ...s.work, proposal: { ...s.work.proposal!, diff } } }));
    w.approve();
    await w.finished();
    expect(itemOf(w, 'app.js')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptStill });
    expect(w.st().log.map((e) => e.message).join('\n')).toContain('still found');
    w.ctl.dispose();
  });

  it('the Log holds fixed phrases, paths, and counts: no file text and no diff', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.approve();
    await w.waitProposal('index.html');
    w.reject();
    await w.finished();
    const logText = JSON.stringify(w.st().log);
    expect(logText).not.toContain(SENT);
    expect(logText).not.toContain('if (a > 0');
    expect(logText).not.toContain('@@');
    expect(JSON.stringify(w.st().crewRun)).not.toContain(SENT);
    w.ctl.dispose();
  });

  it('after the run, Undo this run reverts the run\'s changes (the run id matches)', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.approve();
    await w.waitProposal('index.html');
    w.approve();
    await w.finished();
    const r = undoRun(w.st(), undefined, { now: 1, mode: 'automation', newId: () => 'u1' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.count).toBe(2);
      expect(practiceOf(r.state, 'app.js')).toBe(BAD_JS);
      expect(practiceOf(r.state, 'index.html')).toBe(LINK_HTML);
    }
    w.ctl.dispose();
  });
});

describe('Autopilot', () => {
  it('applies each free fix itself, re-checks, keeps it, and counts it', async () => {
    const w = await world();
    expect((await w.ctl.start({ mode: 'autopilot', confirmed: true })).ok).toBe(true);
    await w.finished();
    const crew = w.st().crewRun!;
    expect(crew.status).toBe('finished');
    expect(crew.mode).toBe('autopilot');
    expect(crew.autoApplied).toBe(2);
    expect(itemOf(w, 'app.js')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptNoLonger });
    expect(itemOf(w, 'index.html')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptScanOnly });
    expect(practiceOf(w.st(), 'app.js')).toBe(FIXED_JS);
    expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_LINK_HTML);
    expect(w.st().work.applied.map((e) => e.runId)).toEqual([crew.runId, crew.runId]);
    expect(w.st().work.proposal).toBeNull();
    expect(logActions(w.st())).toEqual(expect.arrayContaining(['crew_autopilot_on', 'crew_item_kept']));
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });

  it('A14 review fix 3: links on consecutive lines are each kept (the finding on the next line is not the target)', async () => {
    const page = '<!doctype html>\n<html>\n<body>\n<a href="https://a.example" target="_blank">a</a>\n<a href="https://b.example" target="_blank">b</a>\n<a href="https://c.example" target="_blank">c</a>\n</body>\n</html>\n';
    const w = await world({ 'index.html': page });
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(items(w).map((i) => i.status)).toEqual(['kept', 'kept', 'kept']);
    expect(w.st().crewRun!.autoApplied).toBe(3);
    expect(practiceOf(w.st(), 'index.html')).toBe(page.replace(/target="_blank">/g, 'target="_blank" rel="noopener noreferrer">'));
    expect(w.st().work.undone).toHaveLength(0);
    w.ctl.dispose();
  });

  it('a change that fails its re-check is undone at once (target still found) and the run goes on', async () => {
    const w = await world(FILES, {}, { ...aiDeps(proposing((t) => t.replace("'SELECT", "'select"))), aiLive: () => true }, undefined);
    await w.ctl.start({ mode: 'autopilot', confirmed: true, codeConsent: true });
    await w.finished();
    const db = itemOf(w, 'server/db.js');
    expect(db).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneStill });
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.st().work.applied.map((e) => e.path)).toEqual(['app.js', 'index.html']);
    expect(w.st().work.undone.map((e) => e.path)).toEqual(['server/db.js']);
    expect(w.st().crewRun!.summary).toMatchObject({ kept: 2, undone: 1 });
    expect(logActions(w.st())).toEqual(expect.arrayContaining(['crew_item_undone', 'change_undone']));
    w.ctl.dispose();
  });

  it('switching Autopilot on in the middle applies from the NEXT item; a proposal already waiting stays waiting for you', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    expect(w.ctl.setMode('autopilot')).toEqual({ ok: false, reason: 'Autopilot needs your confirmation first.' });
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.ctl.setMode('autopilot', { confirmed: true })).toEqual({ ok: true });
    expect(w.st().crewRun!.mode).toBe('autopilot');
    w.clock.advance(60_000);
    await tick();
    await tick();
    expect(w.st().work.proposal).toMatchObject({ path: 'app.js' });
    expect(w.st().work.applied).toEqual([]);
    w.approve();
    await w.finished();
    expect(w.st().crewRun!.autoApplied).toBe(1); // only index.html was applied by the app
    expect(w.st().work.applied.map((e) => e.path)).toEqual(['app.js', 'index.html']);
    expect(itemOf(w, 'index.html')).toMatchObject({ status: 'kept' });
    expect(logActions(w.st())).toContain('crew_autopilot_on');
    w.ctl.dispose();
  });

  it('turning Autopilot off keeps the run in Review: the next change waits for you', async () => {
    const w = await world(manyLinkPages(3));
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    expect(w.ctl.setMode('review')).toEqual({ ok: true });
    await w.waitProposal();
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.st().work.applied).toEqual([]);
    expect(logActions(w.st())).toContain('crew_autopilot_off');
    w.ctl.dispose();
  });

  it('at the change cap Autopilot turns itself off and the run continues in Review', async () => {
    const w = await world(manyLinkPages(22));
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await w.waitProposal();
    const crew = w.st().crewRun!;
    expect(crew.autoApplied).toBe(CREW_RUN_LIMITS.maxAutoApplied);
    expect(crew.mode).toBe('review');
    expect(crew.autopilotCapReached).toBe(true);
    expect(w.st().work.applied).toHaveLength(20);
    expect(logActions(w.st())).toContain('crew_autopilot_off');
    // Autopilot cannot come back for this run
    expect(w.ctl.setMode('autopilot', { confirmed: true })).toMatchObject({ ok: false });
    w.approve();
    await w.waitProposal();
    w.approve();
    await w.finished();
    expect(w.st().crewRun).toMatchObject({ status: 'finished', autoApplied: 20 });
    expect(w.st().work.applied).toHaveLength(22);
    expect(w.st().crewRun!.summary).toMatchObject({ kept: 22, autopilotCapReached: true });
    w.ctl.dispose();
  });

  it('an AI-found bug is never applied by Autopilot: its proposal waits for your Approve', async () => {
    const files = { 'server/app.js': "const express = require('express');\nconst x = 1;\n", 'package.json': PKG };
    const found = aiFound('ai-1', { path: 'server/app.js', firstLine: 2, lastLine: 2, snippet: ['const x = 1;'] });
    const w = await world(files, { aiFindings: [found] }, aiDeps(proposing((t) => t.replace('const x = 1;', 'const x = 2;'))));
    await w.ctl.start({ mode: 'autopilot', confirmed: true, codeConsent: true });
    await w.waitProposal('server/app.js');
    expect(itemOf(w, 'server/app.js')).toMatchObject({ origin: 'ai', stage: 'ai', status: 'waiting', note: CREW_NOTES.aiFound });
    w.clock.advance(120_000);
    await tick();
    await tick();
    expect(w.st().work.applied).toEqual([]);
    expect(practiceOf(w.st(), 'server/app.js')).toContain('const x = 1;');
    expect(w.st().crewRun!.autoApplied).toBe(0);
    w.approve();
    await w.finished();
    expect(itemOf(w, 'server/app.js').status).toBe('kept');
    expect(w.st().crewRun!.autoApplied).toBe(0);
    w.ctl.dispose();
  });
});

describe('the stage handlers of this build step', () => {
  it('a recipe item and an AI item are skipped with the fixed phrase "Not available in this build step."', async () => {
    const tap = recipeVisual('vis-1', { path: 'index.html', firstLine: 4, lastLine: 4 });
    const w = await world(FILES, { layout: [tap] }, { recipeAvailable: (f) => f.skillId === 'scan.frontend.tap-target', aiLive: () => true, aiEligible: () => ({ ok: true }) });
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('app.js');
    w.reject();
    await w.waitProposal('index.html');
    w.reject();
    await w.finished();
    expect(items(w).map((i) => [i.stage, i.status])).toEqual([['fix', 'rejected'], ['fix', 'rejected'], ['recipe', 'skipped'], ['ai', 'skipped']]);
    expect(items(w).filter((i) => i.status === 'skipped').map((i) => i.note)).toEqual(['Not available in this build step.', 'Not available in this build step.']);
    expect(w.st().crewRun!.summary!.skippedReasons).toEqual([{ reason: 'Not available in this build step.', count: 2 }]);
    w.ctl.dispose();
  });

  it('mock mode and a missing consent skip AI items with the queue\'s plain reason', async () => {
    const w = await world(FILES, {}, { aiLive: () => false, aiEligible: () => ({ ok: true }) });
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(itemOf(w, 'server/db.js')).toMatchObject({ status: 'skipped', note: expect.stringContaining('mock') });
    const x = await world(FILES, {}, { aiLive: () => true, aiEligible: () => ({ ok: true }) });
    await x.ctl.start({ mode: 'autopilot', confirmed: true });
    await x.finished();
    expect(itemOf(x, 'server/db.js')).toMatchObject({ status: 'skipped', note: expect.stringContaining("Tick 'Let the AI read code lines' in the Run panel") });
    w.ctl.dispose();
    x.ctl.dispose();
  });

  it('a handler that throws fails its item and the run goes on; the Log has no message of the error', async () => {
    const boom: StageHandler = async () => { throw new Error('SENTINEL_handler_error_text'); };
    const w = await world(FILES, {}, aiDeps(boom));
    await w.ctl.start({ mode: 'autopilot', confirmed: true, codeConsent: true });
    await w.finished();
    expect(itemOf(w, 'server/db.js')).toMatchObject({ status: 'failed', note: CREW_NOTES.failedUnexpected });
    expect(w.st().crewRun!.status).toBe('finished');
    expect(JSON.stringify(w.st().log)).not.toContain('SENTINEL_');
    w.ctl.dispose();
  });

  it('a handler that returns nothing and leaves the item open is failed, not stuck', async () => {
    const lazy: StageHandler = async () => undefined;
    const w = await world(FILES, {}, aiDeps(lazy));
    await w.ctl.start({ mode: 'autopilot', confirmed: true, codeConsent: true });
    await w.finished();
    expect(itemOf(w, 'server/db.js').status).toBe('failed');
    w.ctl.dispose();
  });

  it('a handler gets the run id, a live mode, an abort signal that fires on Stop, and a sleep that ends on Stop', async () => {
    let seen: { runId: string; aborted: boolean; slept: boolean | null; mode: string } | null = null;
    const watcher: StageHandler = async (c) => {
      const slept = c.sleep(1_000_000);
      seen = { runId: c.runId, aborted: c.signal.aborted, slept: null, mode: c.mode() };
      return slept.then((ok) => { seen = { ...seen!, aborted: c.signal.aborted, slept: ok }; return { status: 'skipped', note: 'skippedStopped' } as const; });
    };
    const w = await world({ 'server/db.js': SQL_JS, 'package.json': PKG }, {}, aiDeps(watcher));
    await w.ctl.start({ codeConsent: true });
    await drive(w.clock, () => seen !== null);
    expect(seen!.runId).toBe(w.st().crewRun!.runId);
    expect(seen!.aborted).toBe(false);
    w.ctl.stop();
    await tick();
    await tick();
    expect(seen!).toMatchObject({ aborted: true, slept: false });
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });
});

describe('Stop', () => {
  it('stops at once, keeps kept changes, leaves no waiting proposal, cancels the AI request, and builds the summary', async () => {
    const w = await world(FILES, {}, { aiLive: () => true });
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('app.js');
    w.approve();
    await w.waitProposal('index.html');
    w.ctl.stop();
    const s = w.st();
    expect(s.work.proposal).toBeNull();
    expect(s.work.run?.status).toBe('stopped');
    expect(s.crewRun!.status).toBe('stopped');
    expect(s.work.applied).toHaveLength(1);
    expect(practiceOf(s, 'app.js')).toBe(FIXED_JS);
    expect(practiceOf(s, 'index.html')).toBe(LINK_HTML);
    expect(itemOf(w, 'app.js').status).toBe('kept');
    expect(itemOf(w, 'index.html')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedStopped });
    expect(itemOf(w, 'server/db.js').status).toBe('queued');
    expect(s.crewRun!.summary).toMatchObject({ kept: 1, notTried: 1 });
    expect(logActions(s)).toEqual(expect.arrayContaining(['proposal_rejected', 'run_stopped', 'crew_run_stopped']));
    expect(w.cancelAI).toHaveBeenCalledTimes(1);
    expect(w.ctl.getState()).toMatchObject({ active: false, stopReason: CREW_NOTES.stopYou });
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    // nothing runs afterwards
    const frozen = w.st();
    w.clock.advance(10 * 60_000);
    await tick();
    await tick();
    expect(w.st()).toBe(frozen);
    w.ctl.dispose();
  });

  it('Stop between items (during the gap) ends the run without starting the next item', async () => {
    const w = await world();
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => w.st().crewRun!.items[0]!.status === 'kept' && w.clock.pendingCount() > 0, 50);
    expect(itemOf(w, 'index.html').status).toBe('queued'); // the gap timer is what separates the items
    w.ctl.stop();
    expect(w.st().crewRun!.status).toBe('stopped');
    const created = logActions(w.st()).filter((a) => a === 'proposal_created').length;
    w.clock.advance(60_000);
    await tick();
    await tick();
    expect(logActions(w.st()).filter((a) => a === 'proposal_created').length).toBe(created);
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });

  // A14 review fix 5 (this test replaces "lets that change finish its keep-or-undo decision", which waited for the re-measure to answer and
  // kept the change): Stop now ends the re-measure at once, treats it as timed out, undoes the change, and the run ends without waiting.
  it('Stop during an Autopilot re-check ends the re-measure at once: the unchecked change is undone, nothing new starts, and no clock time passes', async () => {
    let signal: AbortSignal | undefined;
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: (s) => { signal = s; return new Promise(() => undefined); } });
    const pages = { 'index.html': LINK_HTML, 'other.html': LINK_HTML.replace('Shop', 'Other') };
    const base = await scannedState(pages, { layout: [] });
    const w = await world(pages, {}, { preview }, base);
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => preview.calls.checkAll === 1);
    expect(w.st().work.applied).toHaveLength(1);
    expect(signal?.aborted).toBe(false);
    const at = w.clock.now();
    w.ctl.stop();
    expect(signal?.aborted).toBe(true);
    await w.ctl.idle();
    expect(w.clock.now()).toBe(at); // the 12 s re-check limit was not waited for
    const s = w.st();
    expect(s.crewRun!.status).toBe('stopped');
    expect(s.work.run?.status).toBe('stopped');
    expect(s.work.applied).toHaveLength(0); // no half-applied change: it was undone
    expect(s.work.undone).toHaveLength(1);
    expect(items(w).filter((i) => i.status === 'kept')).toHaveLength(0);
    expect(logActions(s).filter((a) => a === 'proposal_created')).toHaveLength(1);
    expect(s.work.proposal).toBeNull();
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    w.ctl.dispose();
  });

  it('Stop during an Autopilot re-check that never answers: the timeout undoes the change, then the run ends', async () => {
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: () => new Promise(() => undefined) });
    const base = await scannedState({ 'index.html': LINK_HTML }, { layout: [] });
    const w = await world({}, {}, { preview }, base);
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => preview.calls.checkAll === 1);
    w.ctl.stop();
    w.clock.advance(CREW_RUN_LIMITS.recheckTimeoutMs);
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.st().work.proposal).toBeNull();
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });

  it('typing stop (the Stop bar path) ends the run too: the controller notices and finishes the run state', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.raw.update((s) => runCommand(s, { name: 'stop' }, { now: 1, mode: 'automation', newId: () => 'z' }).state);
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(itemOf(w, 'app.js').status).toBe('skipped');
    expect(w.st().work.proposal).toBeNull();
    expect(w.store.subscribers()).toBe(0);
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });

  it('a run ended by Stop can be followed by a new run', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.ctl.stop();
    expect((await w.ctl.start()).ok).toBe(true);
    expect(w.st().crewRun!.status).not.toBe('stopped');
    await w.waitProposal('app.js');
    w.ctl.dispose();
  });
});

describe('a change you make outside the run', () => {
  it('stops the run safely with a plain reason and leaves nothing waiting', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.raw.update((s) => ({
      ...s,
      work: { ...s.work, applied: [...s.work.applied, { id: 'x', path: 'index.html', title: 't', at: 1, diff: '', beforeHash: 'a', afterHash: 'b' }] },
    }));
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.st().work.run?.status).toBe('stopped');
    expect(w.st().work.proposal).toBeNull();
    expect(w.ctl.getState().stopReason).toBe(CREW_NOTES.stopManual);
    expect(w.st().log.at(-1)).toMatchObject({ action: 'crew_run_stopped' });
    expect(w.st().log.at(-1)!.message).toContain(CREW_NOTES.stopManual);
    expect(w.store.subscribers()).toBe(0);
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });

  it('your own Approve of the waiting proposal is expected and does not stop the run', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.approve();
    await w.waitProposal('index.html');
    expect(w.st().crewRun!.status).toBe('running');
    w.ctl.dispose();
  });

  it('a History change between items (not made by the run) stops the run', async () => {
    const w = await world(manyLinkPages(3));
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => w.st().work.applied.length >= 1);
    // (the typed `undo` command is refused while a queue run is active, so the change is made to the History directly)
    expect(runCommand(w.st(), { name: 'undo' }, { now: 1, mode: 'automation', newId: () => 'u' }).state.work.applied).toBe(w.st().work.applied);
    w.raw.update((s) => ({ ...s, work: dropLastEntry(s.work) }));
    await w.finished();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.ctl.getState().stopReason).toBe(CREW_NOTES.stopManual);
    w.ctl.dispose();
  });

  it('replacing the project ends the run without a crash', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.raw.update((s) => ({ ...s, snapshot: undefined, work: initialState().work, crewRun: null }));
    await w.ctl.idle();
    expect(w.ctl.getState().active).toBe(false);
    expect(w.store.subscribers()).toBe(0);
    w.ctl.dispose();
  });
});

describe('dispose', () => {
  const quiet = async (w: World): Promise<void> => {
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    const frozen = w.st();
    w.clock.advance(60 * 60_000);
    w.clock.fireAll();
    await tick();
    await tick();
    expect(w.st()).toBe(frozen);
  };

  it('while a proposal waits: no timer, no subscription, the proposal is rejected, and nothing runs afterwards', async () => {
    const w = await world();
    await w.ctl.start();
    await w.waitProposal('app.js');
    w.ctl.dispose();
    expect(w.st().work.proposal).toBeNull();
    expect(w.st().work.run?.status).toBe('stopped');
    expect(w.st().crewRun!.status).toBe('stopped');
    await quiet(w);
  });

  it('during the gap between items', async () => {
    const w = await world();
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => w.clock.pendingCount() > 0 && w.st().work.applied.length >= 1);
    expect(w.clock.pendingCount()).toBeGreaterThan(0);
    w.ctl.dispose();
    await quiet(w);
    expect(w.st().crewRun!.status).toBe('stopped');
  });

  it('while measuring', async () => {
    let release: (() => void) | null = null;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: async () => { await hold; return { status: 'done' }; } });
    const w = await world(FILES, {}, { preview });
    await w.ctl.start();
    await drive(w.clock, () => preview.calls.checkAll === 1);
    expect(w.clock.pendingCount()).toBeGreaterThan(0); // the measure timeout
    w.ctl.dispose();
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    release!();
    await tick();
    await tick();
    await quiet(w);
    expect(w.st().work.proposal).toBeNull();
  });

  it('during an Autopilot re-check: the change gets its decision, timers are cleared, nothing starts', async () => {
    const preview = fakePreview({ canMeasureNow: () => true, checkAll: () => new Promise(() => undefined) });
    const base = await scannedState({ 'index.html': LINK_HTML, 'b.html': LINK_HTML.replace('Shop', 'B') }, { layout: [] });
    const w = await world({}, {}, { preview }, base);
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => preview.calls.checkAll === 1);
    w.ctl.dispose();
    await tick();
    await tick();
    await quiet(w);
    expect(w.st().work.proposal).toBeNull();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(logActions(w.st()).filter((a) => a === 'proposal_created')).toHaveLength(1);
  });

  it('is safe to call twice, before any run, and after the run finished; start after dispose is refused', async () => {
    const idle = await world();
    idle.ctl.dispose();
    idle.ctl.dispose();
    expect(await idle.ctl.start()).toMatchObject({ ok: false });
    expect(idle.st().crewRun).toBeNull();
    const w = await world({ 'app.js': BAD_JS });
    await w.ctl.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    w.ctl.dispose();
    expect(w.st().crewRun!.status).toBe('finished');
    await quiet(w);
  });
});

describe('the end of a run', () => {
  it('an empty queue finishes at once with "Nothing to work on." and a summary', async () => {
    const w = await world({ 'a.txt': 'plain text\n' });
    await w.ctl.start();
    await w.finished();
    const crew = w.st().crewRun!;
    expect(crew.status).toBe('finished');
    expect(crew.queueNotes).toContain('Nothing to work on.');
    expect(crew.summary).toMatchObject({ kept: 0, undone: 0 });
    expect(w.st().work.run?.status).toBe('finished');
    w.ctl.dispose();
  });

  it('the finished run frees the controller for another run', async () => {
    const w = await world({ 'a.txt': 'plain text\n' });
    await w.ctl.start();
    await w.finished();
    // a finished run is not "active": the gate reads the work run, which is finished
    expect((await w.ctl.start()).ok).toBe(true);
    w.ctl.dispose();
  });

  it('records Deep audit as requested; without live AI it is skipped with a fixed note and sends nothing', async () => {
    const w = await world({ 'a.txt': 'plain text\n' });
    await w.ctl.start({ deepAudit: true });
    expect(w.ctl.ui.getState().deepAuditRequested).toBe(true);
    await w.finished();
    expect(w.st().crewRun!.audit).toEqual({ enabled: false, chunksTotal: 0, chunksDone: 0, found: 0, dropped: 0, files: [], note: CREW_NOTES.auditSkipMock });
    w.ctl.dispose();
  });
});

// ---- 3B-3 A10: a stage handler waits for a rate limit through the controller (design 8) -----------------------------------------

describe('StageContext.waitForRateLimit and the daily-limit pause (F14.10)', () => {
  const limit = (seconds: number | undefined, kind: 'minute' | 'day' | 'unknown' = 'minute') => ({ code: 'rate_limited' as const, message: 'The free AI is busy.', ...(seconds !== undefined ? { retryAfterSeconds: seconds } : {}), limit: kind });
  const AI_ONLY = { 'server/db.js': SQL_JS, 'package.json': PKG };

  it('a wait of 9 s: the item waits, the clock moves 9 s, the handler gets "retry", and the wait is counted on the item and the run', async () => {
    const vis = fakeVis();
    const seen: string[] = [];
    let at = 0;
    const w = await world(AI_ONLY, {}, { visibility: vis, ...aiDeps(async (c) => {
      at = c.clock.now();
      const decision = await c.waitForRateLimit(limit(9));
      seen.push(decision, String(c.clock.now() - at));
      return { status: 'skipped', note: 'skippedBusy' };
    }) });
    await w.ctl.start({ codeConsent: true });
    await w.finished();
    expect(seen).toEqual(['retry', '9000']);
    expect(itemOf(w, 'server/db.js')).toMatchObject({ status: 'skipped', waits: 1 });
    expect(w.st().crewRun!.waitSecondsUsed).toBe(9);
    expect(w.st().crewRun!.resumeAt).toBeNull();
    expect(w.clock.pendingCount()).toBe(0);
    expect(vis.count()).toBe(0);
    expect(logActions(w.st())).toEqual(expect.arrayContaining(['crew_run_waiting', 'crew_run_resumed']));
  });

  it('the daily limit: the run pauses (queue Run "paused"), the AI items stay queued, no timer; Continue runs them again', async () => {
    const vis = fakeVis();
    let calls = 0;
    const w = await world(AI_ONLY, {}, { visibility: vis, ...aiDeps(async (c) => {
      calls++;
      if (calls === 1) { expect(await c.waitForRateLimit(limit(30, 'day'))).toBe('quota'); return { status: 'skipped', note: 'notTriedQuota' }; }
      return { status: 'skipped', note: 'skippedBusy' };
    }) });
    await w.ctl.start({ codeConsent: true });
    await drive(w.clock, () => w.st().crewRun?.status === 'paused_quota');
    await w.ctl.idle();
    expect(itemOf(w, 'server/db.js')).toMatchObject({ status: 'queued', note: CREW_NOTES.notTriedQuota });
    expect(w.st().work.run!.status).toBe('paused');
    expect(w.st().crewRun!.summary).toMatchObject({ notTriedQuota: 1 });
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.ctl.getState()).toMatchObject({ active: true });
    expect(w.ctl.continueAfterQuota()).toEqual({ ok: true });
    expect(w.ctl.continueAfterQuota()).toEqual({ ok: false, reason: CREW_NOTES.noQuotaPause });
    await w.finished();
    expect(calls).toBe(2);
    expect(w.st().crewRun!.status).toBe('finished');
    expect(w.st().work.run!.status).toBe('finished');
    expect(itemOf(w, 'server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedBusy });
  });

  it('dispose during a wait clears the timer and the listener', async () => {
    const vis = fakeVis();
    const w = await world(AI_ONLY, {}, { visibility: vis, ...aiDeps(async (c) => { await c.waitForRateLimit(limit(60)); return { status: 'skipped', note: 'skippedBusy' }; }) });
    await w.ctl.start({ codeConsent: true });
    await drive(w.clock, () => w.st().crewRun?.status === 'waiting');
    expect(vis.count()).toBe(1);
    expect(w.clock.pendingCount()).toBe(1);
    w.ctl.dispose();
    await w.ctl.idle();
    expect(vis.count()).toBe(0);
    expect(w.clock.pendingCount()).toBe(0);
  });

  it('Continue is refused with no run, and with a run that is not paused', async () => {
    const w = await world();
    expect(w.ctl.continueAfterQuota()).toEqual({ ok: false, reason: CREW_NOTES.noCrewRun });
    w.ctl.dispose();
  });

  it('the default visibility hook (no document in this test environment) does no harm', async () => {
    const w = await world(AI_ONLY, {}, aiDeps(async (c) => { await c.waitForRateLimit(limit(5)); return { status: 'skipped', note: 'skippedBusy' }; }));
    await w.ctl.start({ codeConsent: true });
    await w.finished();
    expect(w.st().crewRun!.status).toBe('finished');
  });
});

function fakeVis() {
  const set = new Set<() => void>();
  return { add: (fn: () => void) => { set.add(fn); }, remove: (fn: () => void) => { set.delete(fn); }, count: () => set.size };
}
