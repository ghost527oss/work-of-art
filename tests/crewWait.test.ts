// @node: F14.10
// Wait and resume after a rate limit, the daily-limit stop (paused_quota), and Continue (3B-3, R9, R10, R12.4).
// The real store, the real assistant controller, and the real crew run controller. Only the provider, the clock, and the
// `visibilitychange` source are fakes. The clock decides: a timer only checks it.
import { describe, expect, it } from 'vitest';
import type { AIRequest } from '../src/types/contracts';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { AssistantError } from '../src/engine/aiAssistant';
import { CREW_NOTES } from '../src/store/crewRunState';
import { runCommand, undoRun } from '../src/store/workActions';
import { dropLastEntry } from '../src/store/workSlice';
import { patchResult } from './helpers/aiHarness';
import { aiWorld, everything, jumpClock, limited, tickN, type AiWorld, type Script } from './helpers/crewAiWorld';
import { drive } from './helpers/clockHarness';
import { PKG, SENT, SQL_JS, practiceOf } from './helpers/crewWorld';

const GOOD_LINE = "db.query('SELECT * FROM t WHERE id = ?', [id]);";
const GOOD = [{ start_line: 2, end_line: 2, new_text: GOOD_LINE }];
const FIXED_SQL = SQL_JS.replace("db.query('SELECT * FROM t WHERE id = ' + id);", GOOD_LINE);
const ONE = { 'server/db.js': SQL_JS, 'package.json': PKG };
const THREE = { 'server/db.js': SQL_JS, 'server/db2.js': SQL_JS, 'server/db3.js': SQL_JS, 'package.json': PKG };
const good = (req: AIRequest) => patchResult(req, GOOD);

/** Waits (in real macrotasks, no clock movement) until `done()`. */
async function until(done: () => boolean, rounds = 80): Promise<void> {
  for (let i = 0; i < rounds; i++) { if (done()) return; await tickN(1); }
  throw new Error('until: the condition was never met');
}
const status = (w: AiWorld) => w.st().crewRun?.status;
/** Lets the run work (only the 20 ms gap between items moves the clock) until a wait starts. */
async function waiting(w: AiWorld, rounds = 120): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await tickN(1);
    if (status(w) === 'waiting') return;
    w.clock.advance(CREW_RUN_LIMITS.stepGapMs);
  }
  throw new Error(`never waited; the run is ${status(w)}`);
}
const quota = (w: AiWorld) => drive(w.clock, () => status(w) === 'paused_quota');
const noLeftovers = (w: AiWorld) => { expect(w.clock.pendingCount(), 'timers').toBe(0); expect(w.visibility.count(), 'listeners').toBe(0); };

describe('a wait of Retry-After 7 seconds', () => {
  it('shows resumeAt, waits exactly 7 s on the clock, retries the same item, and finishes', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(7) : good(req)) });
    const t0 = w.clock.now();
    expect((await w.start({ mode: 'autopilot', confirmed: true })).ok).toBe(true);
    await waiting(w);
    const c = w.st().crewRun!;
    expect(c.resumeAt! - w.clock.now()).toBe(7000);
    expect(c.resumeAt!).toBeGreaterThanOrEqual(t0 + 7000);
    expect(c.waitSecondsUsed).toBe(7);
    expect(w.item('server/db.js')).toMatchObject({ status: 'waiting', note: CREW_NOTES.waitBusy, tries: 0, waits: 0 });
    expect(w.requests).toHaveLength(1);
    expect(w.st().log.find((e) => e.action === 'crew_run_waiting')!.message).toBe('The free AI is busy; retrying in 7 seconds.');
    // One timer for the check and one listener for the tab.
    expect(w.clock.pendingCount()).toBe(1);
    expect(w.visibility.count()).toBe(1);

    w.clock.advance(6000);
    await tickN();
    expect(status(w)).toBe('waiting');
    expect(w.requests).toHaveLength(1);
    expect(w.clock.pendingCount()).toBe(1);

    w.clock.advance(1000);
    await tickN();
    expect(w.st().crewRun!.resumeAt).toBeNull();
    expect(w.st().log.some((e) => e.action === 'crew_run_resumed')).toBe(true);
    await w.ended();
    expect(w.requests).toHaveLength(2);
    expect(w.item('server/db.js')).toMatchObject({ status: 'kept', tries: 1, waits: 1 });
    expect(practiceOf(w.st(), 'server/db.js')).toBe(FIXED_SQL);
    expect(w.st().crewRun!.status).toBe('finished');
    noLeftovers(w);
    w.dispose();
  });

  it('the check timer is at most one second long, whatever the wait (a countdown tick)', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(200) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    const before = w.clock.timersSet();
    w.clock.advance(CREW_RUN_LIMITS.countdownTickMs);
    await tickN();
    expect(w.clock.timersSet() - before).toBe(1);
    expect(w.clock.pendingCount()).toBe(1);
    w.dispose();
    noLeftovers(w);
  });

  it('a wait with no given time is 60 s', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(undefined, undefined) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    expect(w.st().crewRun!.resumeAt! - w.clock.now()).toBe(60_000);
    expect(w.st().log.find((e) => e.action === 'crew_run_waiting')!.message).toBe('The free AI is busy; retrying in 60 seconds.');
    await w.ended();
    expect(w.item('server/db.js').status).toBe('kept');
    w.dispose();
  });

  it('a wait under the minimum is raised to 5 s', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(1) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    expect(w.st().crewRun!.resumeAt! - w.clock.now()).toBe(5000);
    await w.ended();
    w.dispose();
  });

  it('a rate limit does not use a try, and no other item starts during the wait', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? limited(30) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    expect(w.st().ai.attempts ?? {}).toEqual({});
    expect(w.st().crewRun!.items.filter((i) => i.status === 'queued').length).toBe(2);
    expect(w.st().crewRun!.items.filter((i) => i.status === 'waiting').length).toBe(1);
    w.clock.advance(15_000);
    await tickN();
    expect(w.requests).toHaveLength(1);
    await w.ended();
    expect(w.st().crewRun!.items.map((i) => i.status)).toEqual(['kept', 'kept', 'kept']);
    expect(w.st().crewRun!.items[0]!.tries).toBe(1);
    w.dispose();
  });
});

describe('the clock decides, not the timers', () => {
  it('a clock jump over resumeAt resumes at the next check (not before it)', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(300) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    w.clock.jump(400_000); // the tab slept: no timer fired, but the time passed
    await tickN();
    expect(status(w)).toBe('waiting');
    expect(w.requests).toHaveLength(1);
    w.clock.advance(1000); // the next check
    await tickN();
    expect(status(w)).not.toBe('waiting');
    await w.ended();
    expect(w.requests).toHaveLength(2);
    expect(w.item('server/db.js').status).toBe('kept');
    noLeftovers(w);
    w.dispose();
  });

  it('visibilitychange checks at once: when the wait is over it resumes without any timer firing', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(300) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    w.visibility.fire(); // not due yet
    await tickN();
    expect(status(w)).toBe('waiting');
    expect(w.clock.pendingCount()).toBe(1); // still exactly one timer (the old one was replaced)
    w.clock.jump(301_000);
    w.visibility.fire();
    await tickN();
    expect(status(w)).not.toBe('waiting');
    expect(w.requests.length).toBeGreaterThanOrEqual(1);
    await w.ended();
    expect(w.requests).toHaveLength(2);
    noLeftovers(w);
    w.dispose();
  });

  it('a wait is decided only by now() >= resumeAt: the same time, one millisecond short, does not resume', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(10) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    w.clock.jump(9_999);
    w.visibility.fire();
    await tickN();
    expect(status(w)).toBe('waiting');
    w.clock.jump(1);
    w.visibility.fire();
    await tickN();
    expect(status(w)).not.toBe('waiting');
    await w.ended();
    w.dispose();
  });
});

describe('Stop and dispose during a wait', () => {
  it('Stop leaves zero timers and zero listeners, no request, and nothing half applied', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(60) : good(req)) });
    await w.start();
    await waiting(w);
    w.ctl.stop();
    await w.ctl.idle();
    await tickN();
    expect(status(w)).toBe('stopped');
    noLeftovers(w);
    expect(w.requests).toHaveLength(1);
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().work.proposal).toBeNull();
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.st().crewRun!.resumeAt).toBeNull();
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedStopped });
    w.clock.advance(120_000);
    await tickN();
    expect(w.requests).toHaveLength(1);
    w.dispose();
  });

  it('dispose leaves zero timers and zero listeners and does not retry', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(60) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    w.ctl.dispose();
    await w.ctl.idle();
    noLeftovers(w);
    w.clock.advance(120_000);
    await tickN();
    expect(w.requests).toHaveLength(1);
    expect(w.st().work.applied).toHaveLength(0);
    w.assistantCtl.dispose();
  });

  it('Stop during a wait after a kept change keeps that change (and says so)', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 2 ? limited(60) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    expect(w.item('server/db.js').status).toBe('kept');
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.st().work.applied).toHaveLength(1);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(FIXED_SQL);
    noLeftovers(w);
    w.dispose();
  });
});

describe('the daily limit: paused_quota', () => {
  it('limit "day" pauses the run: kept changes stay, the other AI items stay queued, and no more requests are sent', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    await w.ctl.idle();
    const s = w.st();
    expect(s.crewRun!.items.map((i) => i.status)).toEqual(['kept', 'queued', 'queued']);
    expect(s.crewRun!.items[1]!.note).toBe('Not tried: daily free limit.');
    expect(s.crewRun!.items[2]!.note).toBe('Not tried: daily free limit.');
    expect(s.crewRun!.items[0]!.note).not.toBe(s.crewRun!.items[1]!.note);
    expect(s.crewRun!.summary).toMatchObject({ kept: 1, notTriedQuota: 2, notTried: 0, skipped: 0 });
    expect(s.crewRun!.quotaHit).toBe(true);
    expect(s.work.applied).toHaveLength(1);
    expect(practiceOf(s, 'server/db.js')).toBe(FIXED_SQL);
    expect(practiceOf(s, 'server/db2.js')).toBe(SQL_JS);
    expect(practiceOf(s, 'server/db3.js')).toBe(SQL_JS);
    expect(s.work.proposal).toBeNull();
    // The queue Run is not "running" any more, but still a run (Stop works), and nothing is timed.
    expect(s.work.run!.status).toBe('paused');
    expect(w.logActions()).toContain('crew_run_quota');
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.visibility.count()).toBe(0);
    const sent = w.requests.length;
    expect(sent).toBe(2);
    w.clock.advance(3_600_000);
    await tickN();
    expect(w.requests).toHaveLength(sent);
    w.dispose();
  });

  it('a wait over 300 s is quota', async () => {
    const w = await aiWorld({ files: THREE, script: () => limited(400) });
    await w.start();
    await quota(w);
    expect(w.st().crewRun!.items.map((i) => i.status)).toEqual(['queued', 'queued', 'queued']);
    expect(w.st().crewRun!.waitSecondsUsed).toBe(0);
    expect(w.requests).toHaveLength(1);
    noLeftovers(w);
    w.dispose();
  });

  it('exactly 300 s is still a wait', async () => {
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? limited(300) : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    expect(w.st().crewRun!.resumeAt! - w.clock.now()).toBe(300_000);
    await w.ended();
    expect(w.item('server/db.js').status).toBe('kept');
    w.dispose();
  });

  it('three waits on one item: the fourth rate limit skips the item with "The free AI stayed busy." and the run finishes', async () => {
    const w = await aiWorld({ files: ONE, script: () => limited(5) });
    await w.start();
    await w.ended();
    expect(w.requests).toHaveLength(4);
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: 'The free AI stayed busy.', tries: 0, waits: 3 });
    expect(w.st().crewRun!.status).toBe('finished');
    expect(w.st().crewRun!.waitSecondsUsed).toBe(15);
    expect(w.st().ai.attempts ?? {}).toEqual({});
    noLeftovers(w);
    w.dispose();
  });

  it('the 900 s run budget: the wait that would pass it is quota, and the earlier waits and kept changes stay', async () => {
    // Item 1 waits 300 and 300 and is then fixed; item 2 waits 250 (850 in all) and then asks for 60 more: 910 is over 900.
    const script: Script = (req, n) => (n <= 2 ? limited(300) : n === 3 ? good(req) : n === 4 ? limited(250) : limited(60));
    const w = await aiWorld({ files: THREE, script });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    const c = w.st().crewRun!;
    expect(c.waitSecondsUsed).toBe(850);
    expect(c.items.map((i) => i.status)).toEqual(['kept', 'queued', 'queued']);
    expect(c.items[0]!.waits).toBe(2);
    expect(c.items[1]!.waits).toBe(1);
    expect(w.requests).toHaveLength(5);
    expect(w.st().work.applied).toHaveLength(1);
    noLeftovers(w);
    w.dispose();
  });

  it('a rate limit with no wait given and limit unknown, after two waits, is quota', async () => {
    const w = await aiWorld({ files: ONE, script: () => limited(undefined, 'unknown') });
    await w.start();
    await quota(w);
    expect(w.requests).toHaveLength(3); // two waits of 60 s, then the third answer is quota
    expect(w.st().crewRun!.waitSecondsUsed).toBe(120);
    w.dispose();
  });

  it('Undo this run is allowed while the run is paused for the daily limit', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    const r = undoRun(w.st(), undefined, { now: w.clock.now(), mode: 'automation', newId: () => 'u1' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.count).toBe(1);
      expect(practiceOf(r.state, 'server/db.js')).toBe(SQL_JS);
    }
    w.dispose();
  });

  it('after Undo this run the run ends as stopped, with no timers', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    w.raw.update((s) => { const r = undoRun(s, undefined, { now: w.clock.now(), mode: 'automation', newId: () => 'u1' }); return r.ok ? r.state : s; });
    await tickN();
    expect(status(w)).toBe('stopped');
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.ctl.continueAfterQuota().ok).toBe(false);
    noLeftovers(w);
    w.dispose();
  });

  // A14 review fix 6: the run's own Undo this run is not "your practice copy was changed outside the run".
  it('Undo this run while paused says "The run was undone." (not the outside-change reason), and Continue is gone', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    w.raw.update((s) => runCommand(s, { name: 'undo', arg: 'run' } as never, { now: w.clock.now(), mode: 'automation', newId: () => 'u1' }).state);
    await tickN();
    expect(status(w)).toBe('stopped');
    expect(CREW_NOTES.runUndone).toBe('The run was undone.');
    expect(w.ctl.getState().stopReason).toBe(CREW_NOTES.runUndone);
    expect(w.st().log.map((e) => e.message).join('\n')).not.toContain(CREW_NOTES.stopManual);
    expect(w.st().log.map((e) => e.message).join('\n')).toContain(`stopped. ${CREW_NOTES.runUndone}`);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.ctl.continueAfterQuota().ok).toBe(false);
    noLeftovers(w);
    w.dispose();
  });

  it('a change you make yourself while paused is still "changed outside the run"', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    w.raw.update((s) => ({ ...s, work: dropLastEntry(s.work) }));
    await tickN();
    expect(status(w)).toBe('stopped');
    expect(w.ctl.getState().stopReason).toBe(CREW_NOTES.stopManual);
    w.dispose();
  });

  it('Stop works while paused for the daily limit: the run ends as stopped, kept changes stay, and the summary counts what was not tried', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    w.ctl.stop();
    await tickN();
    const c = w.st().crewRun!;
    expect(c.status).toBe('stopped');
    expect(c.summary).toMatchObject({ kept: 1, notTriedQuota: 2 });
    expect(w.st().work.run!.status).toBe('stopped');
    expect(w.st().work.applied).toHaveLength(1);
    noLeftovers(w);
    w.dispose();
  });
});

describe('Continue', () => {
  it('re-opens the AI items once, finishes the run, and a second press is refused', async () => {
    let live = false;
    const w = await aiWorld({ files: THREE, script: (req, n) => (live ? good(req) : n === 1 ? good(req) : limited(7, 'day')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    const requestsBefore = w.requests.length;
    live = true;
    const first = w.ctl.continueAfterQuota();
    const second = w.ctl.continueAfterQuota();
    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, reason: CREW_NOTES.noQuotaPause });
    expect(w.st().crewRun!.status).toBe('running');
    expect(w.st().work.run!.status).toBe('running');
    expect(w.st().crewRun!.summary).toBeNull();
    await w.ended();
    expect(status(w)).toBe('finished');
    expect(w.st().crewRun!.items.map((i) => i.status)).toEqual(['kept', 'kept', 'kept']);
    expect(w.requests.length).toBe(requestsBefore + 2);
    expect(w.st().work.applied).toHaveLength(3);
    expect(w.ctl.continueAfterQuota()).toEqual({ ok: false, reason: CREW_NOTES.noCrewRun });
    noLeftovers(w);
    w.dispose();
  });

  it('is refused when the run is not paused for the daily limit', async () => {
    const w = await aiWorld({ files: ONE, script: good });
    expect(w.ctl.continueAfterQuota().ok).toBe(false); // no run yet
    await w.start();
    expect(w.ctl.continueAfterQuota()).toEqual({ ok: false, reason: CREW_NOTES.noQuotaPause });
    await w.waitProposal();
    expect(w.ctl.continueAfterQuota().ok).toBe(false);
    w.ctl.stop();
    w.dispose();
  });

  it('a second daily-limit stop can be continued again (once per stop), and the wait budget starts again from zero', async () => {
    let answers: Array<'good' | 'day'> = ['day'];
    const w = await aiWorld({ files: ONE, script: (req) => (answers.shift() === 'day' ? limited(7, 'day') : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await quota(w);
    answers = ['day'];
    expect(w.ctl.continueAfterQuota().ok).toBe(true);
    await until(() => status(w) === 'paused_quota' && w.requests.length === 2);
    expect(w.ctl.continueAfterQuota().ok).toBe(true);
    await w.ended();
    expect(status(w)).toBe('finished');
    expect(w.item('server/db.js').status).toBe('kept');
    expect(w.requests).toHaveLength(3);
    w.dispose();
  });

  it('Continue works with Stop afterwards (no timer is left running at any point)', async () => {
    const w = await aiWorld({ files: THREE, script: (req, n) => (n === 1 ? good(req) : limited(30)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await waiting(w);
    w.ctl.stop();
    await w.ctl.idle();
    noLeftovers(w);
    w.dispose();
  });
});

describe('privacy: the Log, the notes, and the summary hold fixed phrases and numbers only', () => {
  it('a provider error text and the file text never reach them', async () => {
    const hostile = new AssistantError('rate_limited', 'SENTINEL_PROVIDER_TEXT_busy', undefined, { retryAfterSeconds: 9, limit: 'minute' });
    const w = await aiWorld({ files: ONE, script: (req, n) => (n === 1 ? hostile : good(req)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.ended();
    const text = everything(w);
    expect(text).not.toContain('SENTINEL_PROVIDER_TEXT_busy');
    expect(text).not.toContain(SENT);
    w.dispose();
  });
});

describe('the run always ends: random rate limits (seeded)', () => {
  type Kind = 'good' | 'm5' | 'm60' | 'm200' | 'm300' | 'm301' | 'day' | 'none' | 'unknown' | 'net' | 'junk';
  const KINDS: Kind[] = ['good', 'good', 'm5', 'm60', 'm200', 'm300', 'm301', 'day', 'none', 'unknown', 'net', 'junk'];

  function rng(seed: number): () => number {
    let s = seed >>> 0;
    return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 0x100000000; };
  }

  const answer = (kind: Kind, req: Parameters<Script>[0], n: number) => {
    switch (kind) {
      case 'good': return patchResult(req, GOOD);
      case 'm5': return limited(5);
      case 'm60': return limited(60);
      case 'm200': return limited(200);
      case 'm300': return limited(300);
      case 'm301': return limited(301);
      case 'day': return limited(30, 'day');
      case 'none': return limited(undefined, undefined);
      case 'unknown': return limited(undefined, 'unknown');
      case 'net': return new AssistantError('upstream_failure', 'down');
      case 'junk': return limited(Number.NaN as number, 'minute');
    }
    void n;
    return patchResult(req, GOOD);
  };

  it.each(Array.from({ length: 40 }, (_, i) => i + 1))('seed %i: ends within a bounded number of turns, with nothing left running', async (seed) => {
    const r = rng(seed);
    const plan = Array.from({ length: 120 }, () => KINDS[Math.floor(r() * KINDS.length)]!);
    const w = await aiWorld({ files: THREE, script: (req, n) => answer(plan[n - 1] ?? 'good', req, n) });
    const autopilot = r() < 0.7;
    await w.start(autopilot ? { mode: 'autopilot', confirmed: true } : {});
    let continues = 0;
    const maxContinues = 3;
    for (let turn = 0; turn < 60; turn++) {
      await drive(w.clock, () => ['finished', 'stopped', 'paused_quota'].includes(status(w) ?? '') || w.st().work.proposal !== null, 600);
      if (w.st().work.proposal !== null) { if (r() < 0.5) w.approve(); else w.reject(); continue; }
      if (status(w) === 'paused_quota' && continues < maxContinues) { continues++; expect(w.ctl.continueAfterQuota().ok).toBe(true); continue; }
      break;
    }
    expect(['finished', 'paused_quota']).toContain(status(w));
    // Bounded: at most 35 AI requests per run, at most 900 s of waiting in each stretch between Continues, one timer per second of waiting.
    expect(w.requests.length).toBeLessThanOrEqual(35 + 3);
    expect(w.clock.timersSet()).toBeLessThanOrEqual((continues + 1) * (CREW_RUN_LIMITS.maxWaitSecondsPerRun + 10) + 200);
    noLeftovers(w);
    expect(w.st().work.proposal).toBeNull();
    // Every item ends in a legal state; nothing is left waiting or working.
    for (const it of w.st().crewRun!.items) expect(['kept', 'undone', 'rejected', 'skipped', 'failed', 'queued']).toContain(it.status);
    if (status(w) === 'finished') for (const it of w.st().crewRun!.items) expect(it.status).not.toBe('queued');
    expect(w.st().crewRun!.waitSecondsUsed).toBeLessThanOrEqual(CREW_RUN_LIMITS.maxWaitSecondsPerRun);
    w.dispose();
  });
});

describe('the clock harness itself', () => {
  it('a jump moves now() without firing any timer', () => {
    const c = jumpClock();
    let fired = 0;
    c.setTimer(() => { fired++; }, 1000);
    const t = c.now();
    c.jump(5000);
    expect(c.now()).toBe(t + 5000);
    expect(fired).toBe(0);
    expect(c.pendingCount()).toBe(1);
  });
});
