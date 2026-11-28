// @node: F14.5
import { describe, expect, it } from 'vitest';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { buildCrewQueue, type ItemStatus } from '../src/engine/crewQueue';
import {
  addAiRequest, advance, aiRequestRefusal, bumpItem, buildSummary, clearWait, countAutoApplied, CREW_NOTES, currentItem, finishRun, isCrewNote,
  itemMoveAllowed, markItem, modeRefusal, setAudit, setMeasure, setMode, setQueue, setRechecked, setStatus, setWait, startCrewRunState,
  stopRunState, summaryLines, type CrewRunState,
} from '../src/store/crewRunState';
import { initialState, reset } from '../src/store/useStudioStore';
import { autoFix, fixtureFindings, ineligible, makeCtx, manyAuto, manyStatic, recipeVisual, SENTINELS, SENTINEL_AI_TITLE, staticAi } from './helpers/runFixtures';

const queue = (findings = fixtureFindings(), ctx = makeCtx()) => buildCrewQueue({ findings, ctx });
function fresh(over: Parameters<typeof startCrewRunState>[0] extends infer T ? Partial<T> : never = {}): CrewRunState {
  const q = queue();
  return startCrewRunState({ runId: 'run-1', status: 'running', items: q.items, guided: q.guided, leftOut: q.leftOut, queueNotes: q.notes, ...over });
}
const snapshotOf = (s: CrewRunState) => JSON.stringify(s);
const ALL: ItemStatus[] = ['queued', 'working', 'waiting', 'kept', 'undone', 'rejected', 'skipped', 'failed'];

describe('start', () => {
  it('starts in Review, never in Autopilot, and in measuring unless told otherwise', () => {
    const s = startCrewRunState({ runId: 'r' });
    expect(s).toMatchObject({ runId: 'r', mode: 'review', autopilotCapReached: false, status: 'measuring', index: 0, autoApplied: 0, aiRequests: 0, auditRequests: 0, waitSecondsUsed: 0, resumeAt: null, summary: null });
    expect(s.items).toEqual([]);
    expect(s.measure).toEqual({ done: false, widths: [], note: CREW_NOTES.measureNotRun });
  });

  it('setQueue freezes the queue into the state once, before any item starts', () => {
    const q = queue();
    const s = setQueue(startCrewRunState({ runId: 'r' }), q);
    expect(s.items).toBe(q.items);
    expect(s.guided).toBe(q.guided);
    expect(s.leftOut).toBe(q.leftOut);
    expect(s.knownIds).toEqual([...q.items.map((i) => i.id), ...q.guided.map((g) => g.id)]);
    expect(setQueue(s, buildCrewQueue({ findings: [], ctx: makeCtx() }))).toBe(s);
  });

  it('setQueue is refused once the run is over', () => {
    const s = stopRunState(startCrewRunState({ runId: 'r' }));
    expect(setQueue(s, queue())).toBe(s);
  });
});

describe('item transitions', () => {
  it('the legal table: queued to working or skipped; working to any end or waiting; waiting back; terminal never moves', () => {
    const legal: Record<ItemStatus, ItemStatus[]> = {
      queued: ['working', 'skipped'],
      working: ['kept', 'undone', 'rejected', 'skipped', 'failed', 'waiting'],
      waiting: ['working', 'skipped', 'failed'],
      kept: [], undone: [], rejected: [], skipped: [], failed: [],
    };
    for (const from of ALL) for (const to of ALL) expect(itemMoveAllowed(from, to), `${from} -> ${to}`).toBe(legal[from].includes(to));
  });

  it('markItem moves an item, sets a table note, and leaves the other items and the frozen queue alone', () => {
    const s = fresh();
    const before = s.items;
    const frozenFirst = before[0];
    const working = markItem(s, 'auto-1', 'working', 'working');
    expect(working.items[0]).toMatchObject({ id: 'auto-1', status: 'working', note: CREW_NOTES.working });
    expect(working.items.slice(1)).toEqual(before.slice(1));
    expect(before[0]).toBe(frozenFirst);
    expect(before[0]!.status).toBe('queued');
    expect(Object.isFrozen(working.items[0])).toBe(true);
    expect(Object.isFrozen(working.items)).toBe(true);
  });

  it('an illegal move returns the same object', () => {
    const s = fresh();
    expect(markItem(s, 'auto-1', 'kept', 'keptByYou')).toBe(s);
    expect(markItem(s, 'auto-1', 'queued', 'working')).toBe(s);
    expect(markItem(s, 'nope', 'working', 'working')).toBe(s);
  });

  it('a finished item never changes, whatever is tried', () => {
    let s = markItem(fresh(), 'auto-1', 'working', 'working');
    s = markItem(s, 'auto-1', 'kept', 'keptNoLonger');
    for (const to of ALL) expect(markItem(s, 'auto-1', to, 'working')).toBe(s);
    expect(bumpItem(s, 'auto-1', 'tries')).toBe(s);
  });

  it('waiting returns to working', () => {
    let s = markItem(fresh(), 'static-ai-1', 'working', 'working');
    s = markItem(s, 'static-ai-1', 'waiting', 'waitBusy');
    s = markItem(s, 'static-ai-1', 'working', 'working');
    expect(s.items.find((i) => i.id === 'static-ai-1')!.status).toBe('working');
  });

  it('a note must be a key of the table; anything else changes nothing', () => {
    const s = fresh();
    expect(markItem(s, 'auto-1', 'working', SENTINEL_AI_TITLE as never)).toBe(s);
    expect(markItem(s, 'auto-1', 'working', 'toString' as never)).toBe(s);
    expect(markItem(s, 'auto-1', 'working', '__proto__' as never)).toBe(s);
  });

  it('tries and waits count up on an unfinished item only', () => {
    let s = fresh();
    s = bumpItem(bumpItem(s, 'static-ai-1', 'tries'), 'static-ai-1', 'tries');
    s = bumpItem(s, 'static-ai-1', 'waits');
    expect(s.items.find((i) => i.id === 'static-ai-1')).toMatchObject({ tries: 2, waits: 1 });
    expect(bumpItem(s, 'missing', 'tries')).toBe(s);
  });

  it('the re-check state only moves forward and not on a queued item', () => {
    let s = markItem(fresh(), 'auto-1', 'working', 'working');
    expect(setRechecked(fresh(), 'auto-1', 'scanned')).toEqual(fresh());
    s = setRechecked(s, 'auto-1', 'scanned');
    expect(s.items[0]!.rechecked).toBe('scanned');
    expect(setRechecked(s, 'auto-1', 'none')).toBe(s);
    expect(setRechecked(setRechecked(s, 'auto-1', 'measured'), 'auto-1', 'scanned').items[0]!.rechecked).toBe('measured');
  });

  it('advance needs a finished current item, one step at a time, and stops at the end', () => {
    let s = fresh();
    expect(currentItem(s)!.id).toBe('auto-1');
    expect(advance(s)).toBe(s);
    s = markItem(markItem(s, 'auto-1', 'working', 'working'), 'auto-1', 'rejected', 'rejected');
    s = advance(s);
    expect(s.index).toBe(1);
    expect(currentItem(s)!.id).toBe('vis-recipe-1');
    expect(advance(s)).toBe(s);
    const all = startCrewRunState({ runId: 'r', status: 'running', items: [] });
    expect(advance(all)).toBe(all);
    expect(currentItem(all)).toBeUndefined();
  });

  it('an item that was skipped when the queue was built is finished and can be advanced past', () => {
    const q = queue(fixtureFindings(), makeCtx({ aiLive: false }));
    let s = startCrewRunState({ runId: 'r', status: 'running', items: q.items });
    for (let i = 0; i < 2; i++) s = advance(markItem(markItem(s, currentItem(s)!.id, 'working', 'working'), currentItem(s)!.id, 'kept', 'keptByYou'));
    expect(currentItem(s)).toMatchObject({ stage: 'ai', status: 'skipped' });
    expect(advance(s).index).toBe(3);
  });
});

describe('run status', () => {
  it('follows the legal table', () => {
    let s = startCrewRunState({ runId: 'r' });
    expect(setStatus(s, 'paused_quota')).toBe(s);
    s = setStatus(s, 'auditing');
    s = setStatus(s, 'running');
    expect(setStatus(s, 'measuring')).toBe(s);
    expect(setStatus(s, 'running')).toBe(s);
    s = setStatus(s, 'paused_quota');
    expect(s.quotaHit).toBe(true);
    s = setStatus(s, 'running');
    expect(s.status).toBe('running');
  });

  it('refuses to reach waiting, stopped, or finished through setStatus', () => {
    const s = fresh();
    for (const to of ['waiting', 'stopped', 'finished'] as const) expect(setStatus(s, to)).toBe(s);
  });

  it('stopped and finished are final', () => {
    for (const end of [finishRun(fresh()), stopRunState(fresh())]) {
      for (const to of ['measuring', 'auditing', 'running', 'paused_quota'] as const) expect(setStatus(end, to)).toBe(end);
      expect(finishRun(end)).toBe(end);
      expect(stopRunState(end)).toBe(end);
    }
  });
});

describe('mode and the Autopilot cap', () => {
  it('Review to Autopilot and back', () => {
    let s = fresh();
    s = setMode(s, 'autopilot');
    expect(s.mode).toBe('autopilot');
    expect(setMode(s, 'autopilot')).toBe(s);
    expect(setMode(s, 'review').mode).toBe('review');
  });

  it('counts Autopilot changes only in Autopilot, and switches to Review at the cap for good', () => {
    const review = fresh();
    expect(countAutoApplied(review)).toBe(review);
    let s = setMode(fresh(), 'autopilot');
    for (let i = 1; i < CREW_RUN_LIMITS.maxAutoApplied; i++) {
      s = countAutoApplied(s);
      expect(s).toMatchObject({ autoApplied: i, mode: 'autopilot', autopilotCapReached: false });
    }
    s = countAutoApplied(s);
    expect(s).toMatchObject({ autoApplied: 20, mode: 'review', autopilotCapReached: true });
    expect(modeRefusal(s, 'autopilot')).toBe(CREW_NOTES.autopilotCap);
    expect(setMode(s, 'autopilot')).toBe(s);
    expect(modeRefusal(s, 'review')).toBeNull();
    expect(countAutoApplied(s)).toBe(s);
  });

  it('Autopilot cannot be turned on after the run is over', () => {
    const s = finishRun(fresh());
    expect(modeRefusal(s, 'autopilot')).toBe(CREW_NOTES.autopilotEnded);
    expect(setMode(s, 'autopilot')).toBe(s);
  });

  it('a custom cap works', () => {
    const s = countAutoApplied(setMode(fresh(), 'autopilot'), 1);
    expect(s).toMatchObject({ mode: 'review', autopilotCapReached: true });
  });
});

describe('wait and requests', () => {
  it('a wait stores a clock time and the seconds used, and clearing it goes back', () => {
    const s = setWait(fresh(), 1_700_000_007_000, 7);
    expect(s).toMatchObject({ status: 'waiting', resumeAt: 1_700_000_007_000, waitSecondsUsed: 7, waitReturn: 'running' });
    const back = clearWait(s);
    expect(back).toMatchObject({ status: 'running', resumeAt: null, waitSecondsUsed: 7 });
    expect(clearWait(back)).toBe(back);
  });

  it('a wait during the audit returns to the audit', () => {
    const a = setStatus(setStatus(startCrewRunState({ runId: 'r' }), 'running'), 'running');
    const audit = setStatus(startCrewRunState({ runId: 'r' }), 'auditing');
    expect(a.status).toBe('running');
    expect(clearWait(setWait(audit, 5000, 5)).status).toBe('auditing');
  });

  it('a wait is refused from other states and for bad numbers', () => {
    const s = fresh();
    expect(setWait(startCrewRunState({ runId: 'r' }), 1, 1).status).toBe('measuring');
    expect(setWait(s, Number.NaN, 5)).toBe(s);
    expect(setWait(s, 5, -1)).toBe(s);
    expect(setWait(s, 5, Infinity)).toBe(s);
    const w = setWait(s, 5, 5);
    expect(setWait(w, 9, 5)).toBe(w);
  });

  it('seconds add up across waits and leaving a wait through setStatus clears the clock time', () => {
    let s = setWait(fresh(), 1000, 5);
    s = setStatus(s, 'paused_quota');
    expect(s).toMatchObject({ status: 'paused_quota', resumeAt: null, waitSecondsUsed: 5, quotaHit: true });
    s = setWait(setStatus(s, 'running'), 2000, 10);
    expect(s.waitSecondsUsed).toBe(15);
  });

  it('counts AI fix requests up to 35 and audit requests up to 12', () => {
    let s = fresh();
    for (let i = 0; i < CREW_RUN_LIMITS.maxAiRequests; i++) s = addAiRequest(s, 'fix');
    expect(s.aiRequests).toBe(35);
    expect(aiRequestRefusal(s, 'fix')).toBe(CREW_NOTES.aiRequestCap);
    expect(addAiRequest(s, 'fix')).toBe(s);
    expect(aiRequestRefusal(s, 'audit')).toBeNull();
    for (let i = 0; i < AUDIT_LIMITS.maxChunks; i++) s = addAiRequest(s, 'audit');
    expect(s.auditRequests).toBe(12);
    expect(addAiRequest(s, 'audit')).toBe(s);
    expect(s.aiRequests).toBe(35);
  });

  it('measure and audit info are clamped, and only fixed notes are accepted', () => {
    let s = setMeasure(fresh(), true, 'measureOk');
    expect(s.measure).toEqual({ done: true, widths: [375, 768, 1024], note: CREW_NOTES.measureOk });
    expect(setMeasure(s, false, SENTINEL_AI_TITLE as never)).toBe(s);
    s = setAudit(s, { enabled: true, chunksTotal: 99, chunksDone: -3, found: 500, dropped: Number.NaN, files: Array.from({ length: 30 }, (_, i) => `f${i}.js`) });
    expect(s.audit).toMatchObject({ enabled: true, chunksTotal: 12, chunksDone: 0, found: 40, dropped: 0 });
    expect(s.audit!.files).toHaveLength(12);
  });
});

describe('summary', () => {
  function worked(): CrewRunState {
    let s = fresh();
    const go = (id: string, to: ItemStatus, note: keyof typeof CREW_NOTES) => { s = markItem(markItem(s, id, 'working', 'working'), id, to, note); };
    go('auto-1', 'kept', 'keptNoLonger');
    s = setRechecked(s, 'auto-1', 'scanned');
    go('vis-recipe-1', 'undone', 'undoneWorse');
    go('static-ai-1', 'rejected', 'rejected');
    go('ai-found-1', 'skipped', 'skippedBusy');
    return s;
  }

  it('counts every kind', () => {
    const s = setMeasure(setAudit(worked(), { enabled: true, chunksTotal: 3, chunksDone: 3, found: 2, dropped: 4, files: ['a.js', 'b.js'] }), true, 'measureOk');
    const c = buildSummary(s, ['auto-1', 'brand-new-1', 'brand-new-1', 'inelig-1']);
    expect(c).toMatchObject({
      kept: 1, undone: 1, rejected: 1, skipped: 1, notTriedQuota: 0, notTried: 1, guided: 2, leftOut: 0, newSinceStart: 1, reScannedOnly: 1,
      measuredAt: [375, 768, 1024], auditFiles: 2, auditFound: 2, auditDropped: 4, autoApplied: 0, autopilotCapReached: false,
    });
    expect(c.skippedReasons).toEqual([{ reason: CREW_NOTES.skippedBusy, count: 1 }]);
  });

  it('groups skip reasons, biggest group first', () => {
    const q = queue([...manyStatic(3), recipeVisual()], makeCtx({ aiLive: false, measurable: false }));
    const s = startCrewRunState({ runId: 'r', status: 'running', items: q.items });
    expect(buildSummary(s).skippedReasons.map((r) => [r.reason, r.count])).toEqual([
      [CREW_NOTES.skipMock, 3],
      [CREW_NOTES.skipNotMeasurable, 1],
    ]);
  });

  it('unfinished items are "not tried (daily free limit)" after a quota stop, else "not tried"', () => {
    const q = queue([autoFix(), ...manyStatic(3)]);
    let s = startCrewRunState({ runId: 'r', status: 'running', items: q.items });
    s = markItem(markItem(s, 'auto-1', 'working', 'working'), 'auto-1', 'kept', 'keptNoLonger');
    const quota = setStatus(s, 'paused_quota');
    expect(buildSummary(quota)).toMatchObject({ kept: 1, notTriedQuota: 3, notTried: 0 });
    expect(buildSummary(finishRun(quota)).notTriedQuota).toBe(3);
    expect(buildSummary(stopRunState(s))).toMatchObject({ notTriedQuota: 0, notTried: 3 });
  });

  it('left-out and guided counts come from the queue', () => {
    const q = buildCrewQueue({ findings: [...manyAuto(62), ineligible()], ctx: makeCtx() });
    const s = startCrewRunState({ runId: 'r', status: 'running', items: q.items, guided: q.guided, leftOut: q.leftOut });
    expect(buildSummary(s)).toMatchObject({ leftOut: 2, guided: 1 });
  });

  it('finishRun and stopRunState set the summary once, clear the wait clock, and do not touch kept changes', () => {
    const s = setWait(worked(), 5000, 5);
    const stopped = stopRunState(s, ['x']);
    expect(stopped).toMatchObject({ status: 'stopped', resumeAt: null });
    expect(stopped.summary).toMatchObject({ kept: 1, newSinceStart: 1 });
    expect(stopped.items).toEqual(s.items);
    expect(finishRun(worked()).status).toBe('finished');
    expect(finishRun(worked()).summary).not.toBeNull();
  });

  it('the lines use "no longer found" / "still found" and never "fixed" or "valid"', () => {
    const s = finishRun(setMeasure(setAudit(worked(), { enabled: true, chunksTotal: 1, chunksDone: 1, found: 1, dropped: 2, files: ['a.js'] }), true, 'measureOk'));
    const lines = summaryLines(buildSummary(s, ['zz']));
    const text = lines.join('\n');
    expect(text).toContain('no longer found');
    expect(text).toContain('still found');
    expect(text).not.toMatch(/\b(fixed|valid)\b/i);
    expect(lines).toContain('Kept: 1.');
    expect(lines).toContain('Deep Audit: 1 files read, 1 possible bugs found, 2 dropped because the quote was not found.');
    expect(lines).toContain('New since the run started: 1.');
    expect(lines).toContain('Re-scanned only, not re-measured: 1.');
    expect(lines).toContain('Measured at 375, 768, 1024 px.');
  });

  it('adds the Autopilot cap line only when the cap was reached', () => {
    const base = summaryLines(buildSummary(fresh()));
    expect(base).not.toContain(CREW_NOTES.autopilotCap);
    const capped = countAutoApplied(setMode(fresh(), 'autopilot'), 1);
    expect(summaryLines(buildSummary(capped))).toContain(CREW_NOTES.autopilotCap);
  });
});

describe('notes come only from the fixed table', () => {
  it('no phrase in the table says "fixed" or "valid"', () => {
    for (const v of Object.values(CREW_NOTES)) expect(v).not.toMatch(/\b(fixed|valid)\b/i);
  });

  it('after a whole worked run every item note, the measure note, and every summary line holds no sentinel', () => {
    const findings = [...fixtureFindings(), ...manyStatic(5)];
    const q = buildCrewQueue({ findings, ctx: makeCtx() });
    let s = startCrewRunState({ runId: 'r', status: 'running', items: q.items, guided: q.guided, leftOut: q.leftOut, queueNotes: q.notes });
    s = setMeasure(s, false, 'measureFailed');
    for (const i of q.items) {
      s = markItem(s, i.id, 'working', 'working');
      s = markItem(s, i.id, 'failed', 'failedAnswer');
      s = advance(s);
    }
    s = finishRun(s, findings.map((f) => f.id));
    for (const item of s.items) expect(isCrewNote(item.note)).toBe(true);
    expect(isCrewNote(s.measure.note)).toBe(true);
    const everything = JSON.stringify([s, summaryLines(s.summary!)]);
    for (const sentinel of SENTINELS) expect(everything).not.toContain(sentinel);
  });

  it('the state keeps no finding text at all (only ids, paths, skills, numbers, and table phrases)', () => {
    const s = fresh();
    const text = JSON.stringify(s);
    for (const sentinel of SENTINELS) expect(text).not.toContain(sentinel);
    expect(Object.keys(s.items[0]!).sort()).toEqual(['area', 'id', 'line', 'note', 'origin', 'path', 'rechecked', 'skillId', 'stage', 'status', 'tries', 'waits']);
  });
});

describe('purity', () => {
  it('no transition changes the state it was given', () => {
    const s = setMode(fresh(), 'autopilot');
    const before = snapshotOf(s);
    const items = s.items;
    markItem(s, 'auto-1', 'working', 'working');
    bumpItem(s, 'auto-1', 'tries');
    setRechecked(markItem(s, 'auto-1', 'working', 'working'), 'auto-1', 'scanned');
    advance(s);
    countAutoApplied(s);
    setWait(s, 5, 5);
    addAiRequest(s, 'fix');
    setMeasure(s, true, 'measureOk');
    setAudit(s, { enabled: true, chunksTotal: 1, chunksDone: 0, found: 0, dropped: 0, files: [] });
    finishRun(s);
    stopRunState(s);
    expect(snapshotOf(s)).toBe(before);
    expect(s.items).toBe(items);
    expect(items.every((i) => Object.isFrozen(i))).toBe(true);
  });

  it('a staticAi item queued twice in two runs is independent', () => {
    const q = queue([staticAi()]);
    const a = markItem(startCrewRunState({ runId: 'a', status: 'running', items: q.items }), 'static-ai-1', 'working', 'working');
    const b = startCrewRunState({ runId: 'b', status: 'running', items: q.items });
    expect(a.items[0]!.status).toBe('working');
    expect(b.items[0]!.status).toBe('queued');
  });
});

describe('studio store wiring', () => {
  it('the initial state has no crew run and reset clears one', () => {
    const s = initialState();
    expect(s.crewRun).toBeNull();
    const withRun = { ...s, crewRun: startCrewRunState({ runId: 'r' }) };
    expect(reset(withRun).crewRun).toBeNull();
  });
});
