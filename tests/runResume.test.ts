// @node: F14.11
// The run bookmark in a real run (saved after each item and each wait, cleared when the run ends) and "Resume run" after a refresh.
import { describe, expect, it } from 'vitest';
import { createCrewRunController, type CrewRunController, type CrewRunDepsInput } from '../src/hooks/useCrewRun';
import { createRunResumeController, type RunResumeController } from '../src/hooks/useRunResume';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import {
  RUN_KEY, RUN_REASONS, createRunBookmarkPort, loadRun, saveRun, type RunBookmark, type RunBookmarkPort,
} from '../src/store/runStorage';
import { RESUME_NOTES, evaluateResume, offerLine, orderByRemaining, restrictToRemaining, resumeNotes } from '../src/store/runResume';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import { runCommand, undoRun } from '../src/store/workActions';
import { dropLastEntry } from '../src/store/workSlice';
import { repoKeyOf } from '../src/store/workStorage';
import { buildCrewQueue } from '../src/engine/crewQueue';
import { makeCtx, staticAi } from './helpers/runFixtures';
import { createFakeClock, drive, fakePreview, tick, type FakeClock } from './helpers/clockHarness';
import { SENT, logActions, manyLinkPages, practiceOf, scannedState } from './helpers/crewWorld';
import { recordingStorage, throwingStorage } from './helpers/sessionFakes';
import { githubFixture, makePage, network, openSample, refresh, type Page } from './helpers/sessionHarness';

const HASH = 'a1b2c3d4';
const GOOD: RunBookmark = {
  version: 1, runId: 'r-old-1', repoKey: 'github:octo/shop@main', savedAt: 1_700_000_000_000, index: 1,
  remaining: ['scan.html.target-blank|index.html|12345678|1', 'scan.backend.sql-concat|server/db.js|87654321|1'],
  resumeAt: null, status: 'running', tail: { applied: 2, afterHash: HASH }, deepAudit: false, codeConsent: true,
};
const NOW = GOOD.savedAt + 1000;
const work = (n: number, hash = HASH) => ({ applied: Array.from({ length: n }, (_, i) => ({ afterHash: i === n - 1 ? hash : '00000000' })) });
const base = { bookmark: GOOD, repoKey: GOOD.repoKey, work: work(2), scanReady: true, now: NOW };

describe('evaluateResume', () => {
  it('none without a bookmark', () => expect(evaluateResume({ ...base, bookmark: null })).toEqual({ kind: 'none' }));
  it('a valid bookmark is an offer with the count, the retry time, and the saved flags', () => {
    expect(evaluateResume(base)).toEqual({ kind: 'offer', runId: 'r-old-1', left: 2, resumeAt: null, deepAudit: false, codeConsent: true });
    expect(evaluateResume({ ...base, bookmark: { ...GOOD, status: 'waiting', resumeAt: NOW + 5000, deepAudit: true } })).toMatchObject({ kind: 'offer', resumeAt: NOW + 5000, deepAudit: true });
    expect(offerLine(2)).toBe('A run was in progress: 2 items left.');
  });
  it('refused: another project, History changed (count and hash), damaged, no scan, nothing left', () => {
    expect(evaluateResume({ ...base, repoKey: 'github:octo/other@main' })).toEqual({ kind: 'refused', reason: 'The run was for a different project.' });
    const changed = { kind: 'refused', reason: 'Your saved changes are not the same as when the run was saved.' };
    expect(evaluateResume({ ...base, work: work(3) })).toEqual(changed);
    expect(evaluateResume({ ...base, work: work(2, 'deadbeef') })).toEqual(changed);
    expect(evaluateResume({ ...base, work: work(0) })).toEqual(changed);
    expect(evaluateResume({ ...base, bookmark: { ...GOOD, status: 'done' } as never })).toEqual({ kind: 'refused', reason: 'The saved run record was damaged.' });
    expect(evaluateResume({ ...base, scanReady: false })).toEqual({ kind: 'refused', reason: 'The project has not been scanned yet.' });
    expect(evaluateResume({ ...base, bookmark: { ...GOOD, remaining: [] } })).toEqual({ kind: 'refused', reason: RUN_REASONS.nothingLeft });
  });
});

describe('restrictToRemaining, orderByRemaining, resumeNotes', () => {
  const findings = [staticAi('s-1', { path: 'src/a.js' }), staticAi('s-2', { path: 'src/b.js' }), staticAi('s-3', { path: 'src/c.js' })];
  it('keeps only the saved ids; an id that is gone is counted; an AI-found id is counted as lost', () => {
    const r = restrictToRemaining(findings, ['s-3', 's-1', 'gone-1', 'gone-2', 'scan.ai.possible-bug|src/x.js|12345678|1']);
    expect(r.findings.map((f) => f.id)).toEqual(['s-1', 's-3']);
    expect(r.vanished).toBe(2);
    expect(r.lostAi).toBe(1);
  });
  it('A14 review fix 8: the "lost on refresh" line comes from the saved Deep Audit flag now that no AI-found id is saved', () => {
    expect(resumeNotes({ vanished: 0, lostAi: 0 }, { deepAudit: true })).toEqual([RESUME_NOTES.repeated, RESUME_NOTES.lostAi]);
    expect(resumeNotes({ vanished: 0, lostAi: 0 }, { deepAudit: false })).toEqual([RESUME_NOTES.repeated]);
    expect(resumeNotes({ vanished: 1, lostAi: 0 }, { deepAudit: true })).toEqual([RESUME_NOTES.repeated, RESUME_NOTES.lostAi, '1 findings from the earlier run are no longer found.']);
  });
  it('orders the queue items by the saved order (stable for ids it does not know)', () => {
    const queue = buildCrewQueue({ findings, ctx: makeCtx() });
    expect(queue.items.map((i) => i.id)).toEqual(['s-1', 's-2', 's-3']);
    expect(orderByRemaining(queue, ['s-3', 's-1']).items.map((i) => i.id)).toEqual(['s-3', 's-1', 's-2']);
    expect(queue.items.map((i) => i.id)).toEqual(['s-1', 's-2', 's-3']);
  });
  it('the notes are fixed phrases and numbers', () => {
    expect(resumeNotes({ vanished: 0, lostAi: 0 })).toEqual([RESUME_NOTES.repeated]);
    expect(resumeNotes({ vanished: 2, lostAi: 1 })).toEqual([RESUME_NOTES.repeated, 'AI-found problems are lost on refresh; run Deep Audit again.', '2 findings from the earlier run are no longer found.']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// The controller with a real store and a recording storage

interface World {
  raw: Store<StudioState>;
  clock: FakeClock;
  ctl: CrewRunController;
  storage: ReturnType<typeof recordingStorage>;
  preview: ReturnType<typeof fakePreview>;
  st: () => StudioState;
  approve(): void;
  waitProposal(path?: string): Promise<void>;
  finished(): Promise<void>;
}

async function world(files: Record<string, string>, over: { port?: RunBookmarkPort; deps?: CrewRunDepsInput; storage?: ReturnType<typeof recordingStorage> } = {}): Promise<World> {
  const raw = createStore(await scannedState(files));
  const clock = createFakeClock();
  const preview = fakePreview();
  const storage = over.storage ?? recordingStorage();
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl = createCrewRunController({ store: raw, clock, newId, preview, selfEditing: () => false, bookmark: over.port ?? createRunBookmarkPort(storage), ...(over.deps ?? {}) });
  const st = () => raw.getState();
  return {
    raw, clock, ctl, storage, preview, st,
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, { now: clock.now(), mode: 'automation', newId }).state),
    waitProposal: (path) => drive(clock, () => st().work.proposal !== null && (path === undefined || st().work.proposal!.path === path)),
    finished: () => drive(clock, () => st().crewRun?.status === 'finished' || st().crewRun?.status === 'stopped'),
  };
}

const ids = (w: World) => w.st().crewRun!.items.map((i) => i.id);
const PAGES = manyLinkPages(4);
const stored = (w: { storage: ReturnType<typeof recordingStorage> }) => loadRun(w.storage);

describe('the controller saves the bookmark and clears it', () => {
  it('is saved once the queue is frozen, after every item, and cleared at the end', async () => {
    const w = await world(PAGES);
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('p000.html');
    const all = ids(w);
    expect(all.length).toBe(4);
    let b = stored(w)!;
    expect(b).toMatchObject({ runId: w.st().crewRun!.runId, repoKey: repoKeyOf(w.st().snapshot!), index: 0, status: 'running', resumeAt: null, tail: { applied: 0, afterHash: null }, deepAudit: false, codeConsent: true });
    expect(b.remaining).toEqual(all);
    w.approve();
    await w.waitProposal('p001.html');
    b = stored(w)!;
    expect(b.remaining).toEqual(all.slice(1));
    expect(b.index).toBe(1);
    expect(b.tail).toEqual({ applied: 1, afterHash: w.st().work.applied[0]!.afterHash });
    w.approve();
    await w.waitProposal('p002.html');
    expect(stored(w)!.remaining).toEqual(all.slice(2));
    w.approve();
    await w.waitProposal('p003.html');
    w.approve();
    await w.finished();
    expect(w.st().crewRun!.status).toBe('finished');
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    expect(w.storage.removals).toContain(RUN_KEY);
    // every value written was a valid bookmark of this run
    for (const x of w.storage.writes) expect(JSON.parse(x.value).runId).toBe(w.st().crewRun!.runId);
    w.ctl.dispose();
  });

  it('Stop clears it; so does dispose of a run that is still running; so does the stop command', async () => {
    const a = await world(PAGES);
    await a.ctl.start();
    await a.waitProposal();
    expect(stored(a)).not.toBeNull();
    a.ctl.stop();
    await a.finished();
    expect(a.st().crewRun!.status).toBe('stopped');
    expect(a.storage.data.has(RUN_KEY)).toBe(false);
    a.ctl.dispose();

    const b = await world(PAGES);
    await b.ctl.start();
    await b.waitProposal();
    expect(stored(b)).not.toBeNull();
    b.ctl.dispose();
    expect(b.storage.data.has(RUN_KEY)).toBe(false);

    const c = await world(PAGES);
    await c.ctl.start();
    await c.waitProposal();
    c.raw.update((s) => runCommand(s, { name: 'stop' }, { now: 1, mode: 'automation', newId: () => 'x' }).state);
    await c.finished();
    expect(c.st().crewRun!.status).toBe('stopped');
    expect(c.storage.data.has(RUN_KEY)).toBe(false);
    c.ctl.dispose();
  });

  it('a change you make outside the run ends the run and clears it', async () => {
    const w = await world(PAGES);
    await w.ctl.start();
    await w.waitProposal('p000.html');
    w.approve();
    await w.waitProposal('p001.html');
    expect(stored(w)).not.toBeNull();
    // a History change that is not the run's own move (the typed undo is refused while a queue run is active)
    w.raw.update((s) => ({ ...s, work: dropLastEntry(s.work) }));
    await w.finished();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    w.ctl.dispose();
  });

  it('Autopilot is never saved: no value written holds the mode', async () => {
    const w = await world(PAGES);
    expect((await w.ctl.start({ mode: 'autopilot', confirmed: true })).ok).toBe(true);
    await w.finished();
    expect(w.st().crewRun!.mode).toBe('autopilot');
    expect(w.st().crewRun!.autoApplied).toBeGreaterThan(0);
    expect(w.storage.writes.length).toBeGreaterThan(1);
    for (const x of w.storage.writes) {
      expect(x.value.toLowerCase()).not.toContain('autopilot');
      expect(x.value).not.toContain('"mode"');
      expect(x.value).not.toContain('review');
    }
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    w.ctl.dispose();
  });

  it('blocked storage: ONE Log line, and the run goes on and finishes', async () => {
    const w = await world(PAGES, { port: createRunBookmarkPort(throwingStorage) });
    await w.ctl.start();
    for (const p of ['p000.html', 'p001.html', 'p002.html', 'p003.html']) {
      await w.waitProposal(p);
      w.approve();
    }
    await w.finished();
    expect(w.st().crewRun!.status).toBe('finished');
    expect(w.st().crewRun!.summary!.kept).toBe(4);
    const failed = w.st().log.filter((e) => e.action === 'crew_bookmark_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0]!.message).toBe('Run bookmark could not be saved.');
    w.ctl.dispose();
  });

  it('a refused save (secret, too big) or a save that throws is handled the same way: one note, run continues', async () => {
    for (const port of [
      { save: () => ({ ok: false, reason: 'secret' as const }), clear: () => undefined, load: () => null, present: () => false },
      { save: () => ({ ok: false, reason: 'too_big' as const }), clear: () => undefined, load: () => null, present: () => false },
      { save: () => { throw new Error('boom'); }, clear: () => { throw new Error('boom'); }, load: () => null, present: () => false },
    ] as RunBookmarkPort[]) {
      const w = await world(PAGES, { port });
      await w.ctl.start();
      for (const p of ['p000.html', 'p001.html', 'p002.html', 'p003.html']) {
        await w.waitProposal(p);
        w.approve();
      }
      await w.finished();
      expect(w.st().crewRun!.summary!.kept).toBe(4);
      expect(w.st().log.filter((e) => e.action === 'crew_bookmark_failed')).toHaveLength(1);
      w.ctl.dispose();
    }
  });

  it('a controller made without a bookmark writes nothing and logs nothing about it', async () => {
    const raw = createStore(await scannedState(PAGES));
    const clock = createFakeClock();
    let n = 0;
    const ctl = createCrewRunController({ store: raw, clock, newId: () => `i${++n}`, preview: fakePreview(), selfEditing: () => false });
    await ctl.start();
    ctl.stop();
    await drive(clock, () => raw.getState().crewRun?.status === 'stopped');
    expect(logActions(raw.getState())).not.toContain('crew_bookmark_failed');
    ctl.dispose();
  });

  it('an item waiting for the free AI saves status "waiting" with the retry time; the daily limit saves "paused_quota"', async () => {
    const limited = { retryAfterSeconds: 30, limit: 'minute' as const };
    let calls = 0;
    const handler = async (c: Parameters<NonNullable<CrewRunDepsInput['stageHandlers']>['ai']>[0]) => {
      calls++;
      if (calls === 1) {
        const d = await c.waitForRateLimit({ code: 'rate_limited', message: 'busy', ...limited } as never);
        return d === 'retry' ? { status: 'skipped' as const, note: 'skippedBusy' as const } : { status: 'skipped' as const, note: 'skippedBusy' as const };
      }
      return { status: 'skipped' as const, note: 'skippedBusy' as const };
    };
    const w = await world({ 'server/db.js': `const express = require('express');\ndb.query('SELECT * FROM t WHERE id = ' + id);\n// ${SENT}\n`, 'package.json': '{"dependencies":{"express":"1"}}' }, {
      deps: { aiLive: () => true, aiEligible: () => ({ ok: true }), stageHandlers: { recipe: async () => ({ status: 'skipped', note: 'skippedNotBuilt' }), ai: handler } },
    });
    await w.ctl.start({ codeConsent: true });
    for (let i = 0; i < 50 && w.st().crewRun?.status !== 'waiting'; i++) await tick();
    expect(w.st().crewRun!.status).toBe('waiting');
    const during = stored(w)!;
    expect(during.status).toBe('waiting');
    expect(during.resumeAt).toBe(w.st().crewRun!.resumeAt);
    expect(during.remaining.length).toBe(1);
    w.clock.advance(31_000);
    await w.finished();
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    w.ctl.dispose();

    // the daily limit
    const q = await world({ 'server/db.js': `const express = require('express');\ndb.query('SELECT * FROM t WHERE id = ' + id);\n`, 'package.json': '{"dependencies":{"express":"1"}}' }, {
      deps: { aiLive: () => true, aiEligible: () => ({ ok: true }), stageHandlers: { recipe: async () => ({ status: 'skipped', note: 'skippedNotBuilt' }), ai: async (c) => { await c.waitForRateLimit({ code: 'rate_limited', message: 'busy', limit: 'day' } as never); return { status: 'skipped', note: 'notTriedQuota' }; } } },
    });
    await q.ctl.start({ codeConsent: true });
    await drive(q.clock, () => q.st().crewRun?.status === 'paused_quota');
    expect(stored(q)).toMatchObject({ status: 'paused_quota', resumeAt: null, codeConsent: true });
    expect(stored(q)!.remaining.length).toBe(1);
    q.ctl.stop();
    q.ctl.dispose();
    expect(q.storage.data.has(RUN_KEY)).toBe(false);
  });
});

describe('Resume run in the controller', () => {
  /** A bookmark for the same repository, for the items after the first `done` of a normal run. */
  async function saved(done: number, over: Partial<RunBookmark> = {}) {
    const w = await world(PAGES);
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal();
    const all = ids(w);
    w.ctl.stop();
    await w.finished();
    const bookmark: RunBookmark = { ...GOOD, runId: 'r-old-1', repoKey: repoKeyOf(w.st().snapshot!), remaining: all.slice(done), tail: { applied: 0, afterHash: null }, ...over };
    return { w, all, bookmark };
  }

  it('keeps the run id, starts in Review, works only the remaining ids, and measures again', async () => {
    const { w, all, bookmark } = await saved(2);
    const measuresBefore = w.preview.calls.canMeasureNow;
    expect((await w.ctl.start({ resumeFrom: { runId: bookmark.runId, remainingIds: bookmark.remaining, resumeAt: null }, mode: 'review', deepAudit: false, codeConsent: true })).ok).toBe(true);
    await w.waitProposal();
    const crew = w.st().crewRun!;
    expect(crew.runId).toBe('r-old-1');
    expect(crew.mode).toBe('review');
    expect(crew.items.map((i) => i.id)).toEqual(all.slice(2));
    expect(w.st().work.proposal!.path).toBe('p002.html');
    expect(w.st().work.run).toMatchObject({ id: 'r-old-1', driver: 'queue' });
    expect(w.preview.calls.canMeasureNow).toBeGreaterThan(measuresBefore);
    expect(crew.queueNotes).toContain(RESUME_NOTES.repeated);
    expect(stored(w)).toMatchObject({ runId: 'r-old-1', remaining: all.slice(2), status: 'running' });
    w.approve();
    await w.waitProposal('p003.html');
    expect(w.st().work.applied[0]!.runId).toBe('r-old-1');
    w.ctl.dispose();
  });

  it('never resumes in Autopilot, even if asked', async () => {
    const { w, bookmark } = await saved(2);
    await w.ctl.start({ resumeFrom: { runId: bookmark.runId, remainingIds: bookmark.remaining, resumeAt: null }, mode: 'autopilot', confirmed: true, codeConsent: true });
    await w.waitProposal();
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.st().work.applied).toHaveLength(0);
    w.ctl.dispose();
  });

  it('an id that is gone is counted, an AI-found id is reported as lost, and the queue holds only what exists now', async () => {
    const { w, all } = await saved(0);
    const remaining = [all[1]!, 'scan.ai.possible-bug|src/x.js|deadbeef|1', 'scan.html.gone|gone.html|12345678|1', 'scan.html.gone|gone2.html|12345678|1'];
    await w.ctl.start({ resumeFrom: { runId: 'r-old-2', remainingIds: remaining, resumeAt: null }, codeConsent: true });
    await w.waitProposal();
    const crew = w.st().crewRun!;
    expect(crew.items.map((i) => i.id)).toEqual([all[1]]);
    expect(crew.queueNotes).toContain(RESUME_NOTES.lostAi);
    expect(crew.queueNotes).toContain('2 findings from the earlier run are no longer found.');
    expect(crew.items.every((i) => i.origin !== 'ai')).toBe(true);
    expect(JSON.stringify(crew)).not.toContain(SENT);
    w.approve();
    await w.finished();
    expect(w.st().crewRun!.status).toBe('finished');
    w.ctl.dispose();
  });

  it('keeps the saved order', async () => {
    const { w, all } = await saved(0);
    const reversed = [all[3]!, all[2]!];
    await w.ctl.start({ resumeFrom: { runId: 'r-old-3', remainingIds: reversed, resumeAt: null }, codeConsent: true });
    await w.waitProposal();
    expect(w.st().crewRun!.items.map((i) => i.id)).toEqual(reversed);
    w.ctl.dispose();
  });

  it('a retry time in the past starts at once; one in the future waits until then (and no longer than one long wait)', async () => {
    const past = await saved(2);
    await past.w.ctl.start({ resumeFrom: { runId: 'r-old-1', remainingIds: past.bookmark.remaining, resumeAt: past.w.clock.now() - 5000 }, codeConsent: true });
    await past.w.waitProposal();
    expect(past.w.st().crewRun!.status).not.toBe('waiting');
    past.w.ctl.dispose();

    const fut = await saved(2);
    const at = fut.w.clock.now() + 30_000;
    await fut.w.ctl.start({ resumeFrom: { runId: 'r-old-1', remainingIds: fut.bookmark.remaining, resumeAt: at }, codeConsent: true });
    for (let i = 0; i < 60 && fut.w.st().crewRun?.status !== 'waiting'; i++) await tick();
    expect(fut.w.st().crewRun).toMatchObject({ status: 'waiting', resumeAt: at, waitSecondsUsed: 0 });
    expect(stored(fut.w)).toMatchObject({ status: 'waiting', resumeAt: at });
    expect(fut.w.st().work.proposal).toBeNull();
    fut.w.clock.advance(10_000);
    await tick();
    expect(fut.w.st().crewRun!.status).toBe('waiting');
    fut.w.clock.advance(21_000);
    await fut.w.waitProposal();
    expect(fut.w.st().crewRun!.status).toBe('running');
    fut.w.ctl.dispose();

    const far = await saved(2);
    await far.w.ctl.start({ resumeFrom: { runId: 'r-old-1', remainingIds: far.bookmark.remaining, resumeAt: far.w.clock.now() + 10 * 86_400_000 }, codeConsent: true });
    for (let i = 0; i < 60 && far.w.st().crewRun?.status !== 'waiting'; i++) await tick();
    expect(far.w.st().crewRun!.resumeAt).toBeLessThanOrEqual(far.w.clock.now() + CREW_RUN_LIMITS.longWaitSeconds * 1000);
    far.w.clock.advance(CREW_RUN_LIMITS.longWaitSeconds * 1000 + 1000);
    await far.w.waitProposal();
    far.w.ctl.dispose();
  });

  it('Stop during the wait of a resumed run leaves no timer and clears the bookmark', async () => {
    const { w, bookmark } = await saved(2);
    saveRun(w.storage, bookmark);
    await w.ctl.start({ resumeFrom: { runId: 'r-old-1', remainingIds: bookmark.remaining, resumeAt: w.clock.now() + 30_000 }, codeConsent: true });
    for (let i = 0; i < 60 && w.st().crewRun?.status !== 'waiting'; i++) await tick();
    expect(w.st().crewRun!.status).toBe('waiting');
    w.ctl.stop();
    await w.finished();
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    w.ctl.dispose();
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// A real refresh: the whole page again over the same storage

const FILES = manyLinkPages(4);

interface Session {
  p: Page;
  storage: ReturnType<typeof recordingStorage>;
  net: ReturnType<typeof network>;
  clock: FakeClock;
  ctl: CrewRunController;
  /** After this, the old page's controller can no longer write (its JavaScript is gone). */
  unload(): void;
  all: string[];
}

function gated(port: RunBookmarkPort, alive: { on: boolean }): RunBookmarkPort {
  return {
    save: (b) => (alive.on ? port.save(b) : { ok: true }),
    clear: () => { if (alive.on) port.clear(); },
    load: () => port.load(),
    present: () => port.present(),
  };
}

/** A repository page that is mid-run: two items approved, the third waiting. */
async function midRun(): Promise<Session> {
  const storage = recordingStorage();
  const net = network();
  net.repos.set('shop/vault', githubFixture('shop', 'vault', 'main', FILES));
  net.repos.set('shop/other', githubFixture('shop', 'other', 'main', manyLinkPages(1)));
  const p = makePage(storage, net);
  p.ingestion.actions.submitInput('https://github.com/shop/vault');
  await p.settle();
  p.mountSandbox();
  await p.settle();
  p.scan.actions.ensure();
  await p.settle();
  const clock = createFakeClock();
  const alive = { on: true };
  let n = 0;
  const ctl = createCrewRunController({ store: p.studio, clock, newId: () => `a${++n}`, preview: fakePreview(), selfEditing: () => false, bookmark: gated(createRunBookmarkPort(storage), alive) });
  expect((await ctl.start({ codeConsent: true })).ok).toBe(true);
  for (const path of ['p000.html', 'p001.html']) {
    await drive(clock, () => p.studio.getState().work.proposal?.path === path);
    p.harness.actions.run('approve');
  }
  await drive(clock, () => p.studio.getState().work.proposal?.path === 'p002.html');
  return { p, storage, net, clock, ctl, unload: () => { alive.on = false; }, all: p.studio.getState().crewRun!.items.map((i) => i.id) };
}

/** The new page after a refresh, with the resume controller attached (not yet scanned). */
async function reload(s: Session) {
  s.unload();
  const q = await refresh(s.p, s.storage, s.net);
  q.advance(5000);
  await q.settle();
  const clock = createFakeClock(1_700_000_100_000);
  let n = 0;
  const port = createRunBookmarkPort(s.storage);
  const preview = fakePreview();
  const ctl = createCrewRunController({ store: q.studio, clock, newId: () => `b${++n}`, preview, selfEditing: () => false, bookmark: port });
  const resume: RunResumeController = createRunResumeController({ studio: q.studio, session: q.session, bookmark: port, start: (o) => ctl.start(o), now: () => clock.now() });
  const off = resume.attach();
  const scan = async () => { q.scan.actions.ensure(); await q.settle(); };
  return { q, clock, ctl, resume, preview, scan, done: () => { off(); resume.dispose(); ctl.dispose(); q.dispose(); } };
}

describe('Resume run after a refresh', () => {
  it('offers the run only after the project and the scan are back; nothing starts by itself; Resume continues only what is left, with the same run id, in Review', async () => {
    const s = await midRun();
    const oldId = s.p.studio.getState().crewRun!.runId;
    expect(s.all.length).toBe(4);
    const saved = loadRun(s.storage)!;
    expect(saved).toMatchObject({ runId: oldId, index: 2, tail: { applied: 2 } });
    expect(saved.remaining).toEqual(s.all.slice(2));
    expect(s.p.studio.getState().work.applied.map((e) => e.runId)).toEqual([oldId, oldId]);

    const r = await reload(s);
    // restored History, no scan yet: no offer
    expect(r.q.studio.getState().work.applied).toHaveLength(2);
    expect(r.resume.ui.getState()).toEqual({ kind: 'none' });
    await r.scan();
    const offer = r.resume.ui.getState();
    expect(offer).toEqual({ kind: 'offer', runId: oldId, left: 2, resumeAt: null, deepAudit: false, codeConsent: true });
    // nothing started by itself
    r.clock.advance(60_000);
    await r.q.settle();
    expect(r.q.studio.getState().crewRun).toBeNull();
    expect(r.q.studio.getState().work.run === null || r.q.studio.getState().work.run!.driver !== 'queue').toBe(true);
    expect(r.q.studio.getState().work.proposal).toBeNull();
    expect(r.clock.pendingCount()).toBe(0);
    expect(r.preview.calls.checkAll + r.preview.calls.canMeasureNow).toBe(0);
    expect(loadRun(s.storage)).not.toBeNull();

    // the click
    expect((await r.resume.resume({ codeConsent: false })).ok).toBe(true);
    expect(r.resume.ui.getState()).toEqual({ kind: 'none' });
    await drive(r.clock, () => r.q.studio.getState().work.proposal !== null);
    let crew = r.q.studio.getState().crewRun!;
    expect(crew.runId).toBe(oldId);
    expect(crew.mode).toBe('review');
    expect(crew.items.map((i) => i.id)).toEqual(s.all.slice(2));
    expect(r.q.studio.getState().work.proposal!.path).toBe('p002.html');
    expect(r.preview.calls.canMeasureNow).toBeGreaterThan(0); // measured again
    expect(r.q.studio.getState().work.applied).toHaveLength(2); // nothing applied without Approve
    r.q.harness.actions.run('approve');
    await drive(r.clock, () => r.q.studio.getState().work.proposal?.path === 'p003.html');
    r.q.harness.actions.run('approve');
    await drive(r.clock, () => r.q.studio.getState().crewRun?.status === 'finished');
    crew = r.q.studio.getState().crewRun!;
    expect(crew.summary!.kept).toBe(2);
    expect(s.storage.data.has(RUN_KEY)).toBe(false);

    // Undo this run reverts the entries from before AND after the refresh
    const history = r.q.studio.getState().work.applied;
    expect(history).toHaveLength(4);
    expect(history.every((e) => e.runId === oldId)).toBe(true);
    const undone = undoRun(r.q.studio.getState(), undefined, { now: 1, mode: 'automation', newId: () => 'u1' });
    expect(undone.ok).toBe(true);
    if (undone.ok) {
      expect(undone.count).toBe(4);
      for (const path of Object.keys(FILES)) expect(practiceOf(undone.state, path)).toBe(FILES[path]);
    }
    r.done();
  }, 60_000);

  it('the offer is dismissed on request, and the bookmark is removed', async () => {
    const s = await midRun();
    const r = await reload(s);
    await r.scan();
    expect(r.resume.ui.getState().kind).toBe('offer');
    r.resume.dismiss();
    expect(r.resume.ui.getState()).toEqual({ kind: 'none' });
    expect(s.storage.data.has(RUN_KEY)).toBe(false);
    expect(r.q.studio.getState().crewRun).toBeNull();
    r.done();
  }, 60_000);

  it('a different project: refused with the plain reason, removed, shown once', async () => {
    const s = await midRun();
    s.p.sessionCtl.actions.backToStart();
    expect(s.storage.data.has(RUN_KEY)).toBe(true); // Back to Start leaves it
    const r = await reload(s);
    expect(r.q.studio.getState().experience).toBe('start');
    expect(s.storage.data.has(RUN_KEY)).toBe(true);
    r.q.ingestion.actions.submitInput('https://github.com/shop/other');
    await r.q.settle();
    r.q.mountSandbox();
    await r.scan();
    expect(r.resume.ui.getState()).toEqual({ kind: 'refused', reason: 'The run was for a different project.' });
    expect(s.storage.data.has(RUN_KEY)).toBe(false);
    r.resume.dismissNotice();
    expect(r.resume.ui.getState()).toEqual({ kind: 'none' });
    expect((await r.resume.resume({ codeConsent: false })).ok).toBe(false);
    r.done();
  }, 60_000);

  it('History changed: refused, removed, and nothing starts', async () => {
    const s = await midRun();
    s.storage.data.delete('patchbay.work.v1'); // the saved changes are gone
    const r = await reload(s);
    expect(r.q.studio.getState().work.applied).toHaveLength(0);
    await r.scan();
    expect(r.resume.ui.getState()).toEqual({ kind: 'refused', reason: 'Your saved changes are not the same as when the run was saved.' });
    expect(s.storage.data.has(RUN_KEY)).toBe(false);
    expect(r.q.studio.getState().crewRun).toBeNull();
    r.done();
  }, 60_000);

  it('a damaged or oversize record: refused as damaged and removed', async () => {
    for (const bad of ['{"version":1,"runId":', JSON.stringify({ ...GOOD, pad: 'p'.repeat(6000) })]) {
      const s = await midRun();
      s.storage.data.set(RUN_KEY, bad);
      const r = await reload(s);
      await r.scan();
      expect(r.resume.ui.getState()).toEqual({ kind: 'refused', reason: 'The saved run record was damaged.' });
      expect(s.storage.data.has(RUN_KEY)).toBe(false);
      r.done();
    }
  }, 60_000);

  it('Back to Start leaves the bookmark and the offer comes back with the project; Reset session removes it', async () => {
    const s = await midRun();
    const r = await reload(s);
    await r.scan();
    expect(r.resume.ui.getState().kind).toBe('offer');
    r.q.sessionCtl.actions.backToStart();
    expect(r.resume.ui.getState()).toEqual({ kind: 'none' });
    expect(s.storage.data.has(RUN_KEY)).toBe(true);
    await openSample(r.q, 'static-site'); // another project is not this run's
    r.q.sessionCtl.actions.resetSession();
    expect(s.storage.data.has(RUN_KEY)).toBe(false);
    expect(r.resume.ui.getState()).toEqual({ kind: 'none' });
    r.done();

    // Back to Start, then the same repository again: the offer returns
    const t = await midRun();
    const u = await reload(t);
    await u.scan();
    u.q.sessionCtl.actions.backToStart();
    u.q.ingestion.actions.submitInput('https://github.com/shop/vault');
    await u.q.settle();
    u.q.mountSandbox();
    await u.scan();
    expect(u.resume.ui.getState()).toMatchObject({ kind: 'offer', left: 2 });
    u.done();
  }, 60_000);

  it('A14 review fix 4: the saved consent is never reused: Resume passes the Run panel tick it is given', async () => {
    const s = await midRun();
    expect(loadRun(s.storage)!.codeConsent).toBe(true); // the saved run had the tick on
    const r = await reload(s);
    await r.scan();
    expect(r.resume.ui.getState()).toMatchObject({ kind: 'offer', codeConsent: true });
    const seen: Array<boolean | undefined> = [];
    const spy = createRunResumeController({ studio: r.q.studio, session: r.q.session, bookmark: createRunBookmarkPort(s.storage), start: async (o) => { seen.push(o.codeConsent); return { ok: false, reason: 'not started' }; }, now: () => r.clock.now() });
    const off = spy.attach();
    await spy.resume({ codeConsent: false });
    await spy.resume({ codeConsent: true });
    expect(seen).toEqual([false, true]);
    off();
    spy.dispose();
    r.done();
  }, 60_000);

  it('a start that is refused keeps the offer and the bookmark', async () => {
    const s = await midRun();
    const r = await reload(s);
    await r.scan();
    expect(r.resume.ui.getState().kind).toBe('offer');
    // Edit open: the run cannot start
    const blocked = createCrewRunController({ store: r.q.studio, clock: r.clock, newId: () => 'z', preview: fakePreview(), selfEditing: () => true, bookmark: createRunBookmarkPort(s.storage) });
    const gate = createRunResumeController({ studio: r.q.studio, session: r.q.session, bookmark: createRunBookmarkPort(s.storage), start: (o) => blocked.start(o), now: () => r.clock.now() });
    const off = gate.attach();
    expect(gate.ui.getState().kind).toBe('offer');
    expect(await gate.resume({ codeConsent: false })).toEqual({ ok: false, reason: 'Close the Edit panel first.' });
    expect(gate.ui.getState().kind).toBe('offer');
    expect(s.storage.data.has(RUN_KEY)).toBe(true);
    expect(r.q.studio.getState().crewRun).toBeNull();
    off();
    gate.dispose();
    blocked.dispose();
    r.done();
  }, 60_000);
});
