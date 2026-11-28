// @node: F4.5
// @node: F14.7 (autoApproveProposal and undoEntryForRun)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { ACTIONS, parseCommand, type ActionName } from '../src/engine/commands';
import { AI_ACTION_NAMES } from '../src/types/contracts';
import { practiceContent } from '../src/engine/practiceScript';
import {
  addChatReply, applyUserEdit, autoApproveProposal, clearWork, enterSelfEditing, restoreWork, runCommand, tickRun, undoEntryForRun, undoRun, type Mode, type WorkCtx, type WorkEffect,
} from '../src/store/workActions';
import { initialState, type StudioState } from '../src/store/useStudioStore';
import { createProposal, finishQueueRun, startQueueRun, stopRun, workProblems } from '../src/store/workSlice';
import type { RepoSnapshot } from '../src/types/contracts';
import { analyzeProject } from '../src/engine/analyzeProject';
import { hashText } from '../src/engine/diffApply';
import { scanProject } from '../src/engine/scanProject';
import { buildLineDiff } from '../src/edit/textDiff';
import { idleScan } from '../src/store/scanSlice';
import { startCrewRunState, type CrewRunStatus } from '../src/store/crewRunState';
import { understandingDone } from '../src/store/understandingSlice';
import { buildRecord } from '../src/store/workStorage';
import { snapshotOf } from './helpers/analyzeFixture';

let idN = 0;
const ctx = (mode: Mode = 'automation', now = 1000): WorkCtx => ({ now, mode, newId: () => `id-${++idN}` });
const snapshot: RepoSnapshot = buildSampleSnapshot('fullstack-api', 1);
const withSnap = (): StudioState => ({ ...initialState(), experience: 'studio', snapshot });

function cmd(s: StudioState, text: string, mode: Mode = 'automation'): { state: StudioState; effects: WorkEffect[]; reply: string } {
  const p = parseCommand(text);
  if (p.kind !== 'command') throw new Error('not a command: ' + text);
  const r = runCommand(s, { name: p.name, arg: p.arg }, ctx(mode));
  const chat = r.state.work.chat;
  return { ...r, reply: chat[chat.length - 1]?.reply ?? '' };
}
function tick(s: StudioState): StudioState {
  const run = s.work.run!;
  return tickRun(s, run.id, run.position, ctx());
}
const statuses = (s: StudioState, from = 0) => s.log.slice(from).map((e) => e.status);
const msgs = (s: StudioState) => s.log.map((e) => e.message);

/** Same object except for one extra chat line. */
function onlyChatAdded(before: StudioState, after: StudioState): boolean {
  return (
    after.work.chat.length === Math.min(20, before.work.chat.length + 1) &&
    after.log === before.log && after.work.run === before.work.run && after.work.proposal === before.work.proposal &&
    after.work.applied === before.work.applied && after.work.undone === before.work.undone && after.snapshot === before.snapshot
  );
}

describe('refusals (requirements table)', () => {
  it('no snapshot', () => {
    const s = initialState();
    for (const n of ['start', 'pause', 'resume', 'step', 'approve', 'reject', 'undo', 'redo', 'reset']) {
      const r = cmd(s, n);
      expect(r.reply).toBe('Load a repository first.');
      expect(onlyChatAdded(s, r.state)).toBe(true);
      expect(r.effects).toEqual([]);
    }
  });
  it('idle run', () => {
    const s = withSnap();
    const expectations: Array<[string, string]> = [
      ['pause', 'No run is active.'], ['resume', 'No run is active.'], ['step', 'No run is active.'], ['stop', 'Nothing to stop.'],
      ['approve', 'No proposal is waiting.'], ['reject', 'No proposal is waiting.'], ['undo', 'Nothing to undo.'], ['redo', 'Nothing to redo.'],
    ];
    for (const [c, reply] of expectations) {
      const r = cmd(s, c);
      expect(r.reply).toBe(reply);
      expect(onlyChatAdded(s, r.state)).toBe(true);
    }
  });
  it('start while active, and in self-editing mode', () => {
    const s = cmd(withSnap(), 'start').state;
    expect(cmd(s, 'start').reply).toBe('A run is already active. Type stop first.');
    expect(cmd(withSnap(), 'start', 'self_editing').reply).toBe('Close the Edit panel first.');
    const p = cmd(s, 'pause').state;
    expect(cmd(p, 'resume', 'self_editing').reply).toBe('Close the Edit panel first.');
    expect(cmd(p, 'step', 'self_editing').reply).toBe('Close the Edit panel first.');
  });
  it('start without a suitable file', () => {
    const empty = { ...withSnap(), snapshot: { ...snapshot, files: [] } };
    expect(cmd(empty, 'start').reply).toBe('No suitable file for a practice change. It needs a fully loaded text file under 20 KB with no secrets.');
  });
  it('step while running or waiting, undo/redo while running or waiting', () => {
    const run = cmd(withSnap(), 'start').state;
    expect(cmd(run, 'step').reply).toBe('Pause the run first.');
    expect(cmd(run, 'undo').reply).toBe('Pause the run first.');
    expect(cmd(run, 'redo').reply).toBe('Pause the run first.');
    let w = tick(tick(tick(tick(run))));
    expect(w.work.proposal).not.toBeNull();
    expect(cmd(w, 'step').reply).toBe('Decide the waiting proposal first.');
    expect(cmd(w, 'undo').reply).toBe('Decide the waiting proposal first.');
    expect(cmd(w, 'redo').reply).toBe('Decide the waiting proposal first.');
    w = cmd(w, 'pause').state;
    expect(cmd(w, 'pause').reply).toBe('Already paused.');
    expect(cmd(run, 'resume').reply).toBe('Already running.');
  });
  it('resume while awaiting decision', () => {
    let w = tick(tick(tick(tick(cmd(withSnap(), 'start').state))));
    w = cmd(w, 'pause').state;
    const r = cmd(w, 'resume');
    expect(r.reply).toBe('The run continues after you approve or reject.');
    expect(r.state.work.run).toMatchObject({ status: 'awaiting_decision', autoAdvance: true });
  });
  it('open shows the panel and refuses nothing else', () => {
    expect(cmd(withSnap(), 'open edit').effects).toEqual([{ type: 'open_panel', panel: 'edit' }]);
    expect(cmd(withSnap(), 'open chat').effects).toEqual([{ type: 'open_panel', panel: 'ai' }]);
    expect(cmd(withSnap(), 'open journal').effects).toEqual([{ type: 'open_panel', panel: 'journal' }]);
  });
  it('help and status only add a chat line', () => {
    const s = withSnap();
    const h = cmd(s, 'help');
    expect(h.reply.split('\n')).toHaveLength(13);
    expect(onlyChatAdded(s, h.state)).toBe(true);
    const st = cmd(s, 'status');
    expect(st.reply).toContain('Mode: Automation');
    expect(st.reply).toContain('no run');
    expect(cmd(s, 'status', 'self_editing').reply).toContain('Mode: Self-editing');
  });
});

describe('a full practice run', () => {
  it('runs, proposes, approves, verifies, undoes, redoes, finishes', () => {
    const frozenSnap = JSON.stringify(snapshot);
    let s = cmd(withSnap(), 'start').state;
    expect(s.work.run?.status).toBe('running');
    expect(msgs(s).at(-1)).toContain('Practice run (no AI) started');
    const total = s.work.run!.steps.length;
    // steps 1-3 log in order with skills
    s = tick(s); s = tick(s);
    expect(msgs(s)).toContain('Step 1 of ' + total + ': Read the repository summary');
    expect(msgs(s)).toContain('Skill used: repo-overview (practice)');
    expect(msgs(s)).toContain('Skill used: coverage-check (practice)');
    expect(msgs(s).some((m) => /^Repository: \d+ paths indexed, \d+ files loaded\.$/.test(m))).toBe(true);
    expect(msgs(s).some((m) => m.startsWith('Coverage: '))).toBe(true);
    s = tick(s);
    expect(msgs(s)).toContain('Skill used: change-planner (practice)');
    // propose
    s = tick(s);
    expect(s.work.proposal).not.toBeNull();
    expect(s.work.run?.status).toBe('awaiting_decision');
    expect(statuses(s).at(-1)).toBe('proposed');
    const path = s.work.proposal!.path;
    const original = snapshot.files.find((f) => f.path === path)!.content!;
    // approve
    const before = s.log.length;
    const a = cmd(s, 'approve');
    s = a.state;
    expect(statuses(s, before)).toEqual(['approved', 'applied']);
    expect(s.work.applied).toHaveLength(1);
    expect(s.work.run?.status).toBe('running');
    const copy = practiceContent(s.snapshot!, s.work.applied, path)!;
    expect(copy.startsWith('// PRACTICE:') || copy.startsWith('# PRACTICE:') || copy.includes('PRACTICE:')).toBe(true);
    expect(copy.endsWith(original)).toBe(true);
    // verify
    s = tick(s);
    expect(statuses(s)).toContain('verified');
    // undo/redo while paused
    s = cmd(s, 'pause').state;
    s = cmd(s, 'undo').state;
    expect(statuses(s).at(-1)).toBe('undone');
    expect(practiceContent(s.snapshot!, s.work.applied, path)).toBe(original);
    expect(s.work.undone).toHaveLength(1);
    s = cmd(s, 'redo').state;
    expect(s.work.applied).toHaveLength(1);
    expect(practiceContent(s.snapshot!, s.work.applied, path)).toBe(copy);
    s = cmd(s, 'resume').state;
    const steps = s.work.run!.steps;
    while (s.work.run!.status === 'running') {
      s = tick(s);
      if (s.work.proposal) s = cmd(s, 'reject').state;
    }
    expect(s.work.run!.status).toBe('finished');
    expect(s.work.run!.position).toBe(steps.length);
    expect(msgs(s).at(-1)).toBe('Practice run finished.');
    expect(workProblems(s.work)).toEqual([]);
    expect(JSON.stringify(snapshot)).toBe(frozenSnap);
  });
  it('a rejected proposal adds no history and its verify step logs "nothing to verify"', () => {
    let s = tick(tick(tick(tick(cmd(withSnap(), 'start').state))));
    s = cmd(s, 'reject').state;
    expect(s.work.applied).toHaveLength(0);
    s = tick(s);
    expect(msgs(s).some((m) => m.startsWith('Nothing to verify for '))).toBe(true);
    expect(statuses(s)).not.toContain('verified');
  });
  it('step runs exactly one step when paused and a propose step moves to awaiting', () => {
    let s = cmd(cmd(withSnap(), 'start').state, 'pause').state;
    for (let n = 0; n < 3; n++) s = cmd(s, 'step').state;
    expect(s.work.run?.position).toBe(3);
    s = cmd(s, 'step').state;
    expect(s.work.run?.status).toBe('awaiting_decision');
  });
  it('stale ticks change nothing and a repeated tick runs the step once', () => {
    const s = cmd(withSnap(), 'start').state;
    const run = s.work.run!;
    expect(tickRun(s, 'old', 0, ctx())).toBe(s);
    expect(tickRun(s, run.id, 5, ctx())).toBe(s);
    const once = tickRun(s, run.id, 0, ctx());
    expect(tickRun(once, run.id, 0, ctx())).toBe(once);
    const paused = cmd(s, 'pause').state;
    expect(tickRun(paused, run.id, 0, ctx())).toBe(paused);
  });
  it('approve fails cleanly when the diff does not apply', () => {
    let s = tick(tick(tick(tick(cmd(withSnap(), 'start').state))));
    s = { ...s, work: { ...s.work, proposal: { ...s.work.proposal!, diff: '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-zzzz\n+y\n' } } };
    const r = cmd(s, 'approve');
    expect(r.state.work.applied).toHaveLength(0);
    expect(r.state.work.proposal).not.toBeNull();
    expect(statuses(r.state).at(-1)).toBe('failed');
  });
  it('undo refuses when the file changed since', () => {
    let s = tick(tick(tick(tick(cmd(withSnap(), 'start').state))));
    s = cmd(cmd(s, 'approve').state, 'pause').state;
    const e = s.work.applied[0]!;
    s = { ...s, work: { ...s.work, applied: [{ ...e, afterHash: 'deadbeef' }] } };
    const r = cmd(s, 'undo');
    expect(r.state.work.applied).toHaveLength(1);
    expect(statuses(r.state).at(-1)).toBe('failed');
    expect(msgs(r.state).at(-1)).toBe('failed: file changed since');
  });
});

describe('stop, reset, modes', () => {
  it('stop during awaiting_decision rejects the proposal, logs it, and cancels AI', () => {
    const s = tick(tick(tick(tick(cmd(withSnap(), 'start').state))));
    const r = cmd(s, 'stop');
    expect(r.state.work.run?.status).toBe('stopped');
    expect(r.state.work.proposal).toBeNull();
    expect(msgs(r.state)).toContain('rejected: run stopped');
    expect(r.effects).toEqual([{ type: 'cancel_ai' }]);
  });
  it('stop with a pending AI request and no run still cancels it', () => {
    const s: StudioState = { ...withSnap(), ai: { status: 'pending', requestId: 'q' } };
    const r = cmd(s, 'stop');
    expect(r.effects).toEqual([{ type: 'cancel_ai' }]);
    expect(r.state.work.run).toBeNull();
  });
  it('reset empties work and log, returns cancel_ai and clear_slot', () => {
    const s = tick(cmd(withSnap(), 'start').state);
    const r = cmd(s, 'reset');
    expect(r.effects).toEqual([{ type: 'cancel_ai' }, { type: 'clear_slot' }]);
    expect(r.state.work.run).toBeNull();
    expect(r.state.work.applied).toEqual([]);
    expect(r.state.log.map((e) => e.message)).toEqual(['Work reset.']);
  });
  it('enterSelfEditing pauses running and waiting runs only', () => {
    const run = cmd(withSnap(), 'start').state;
    const p = enterSelfEditing(run, ctx());
    expect(p.work.run).toMatchObject({ status: 'paused', autoAdvance: false });
    expect(msgs(p).at(-1)).toBe('Paused automatically because you opened Edit.');
    const wait = tick(tick(tick(tick(run))));
    const w = enterSelfEditing(wait, ctx());
    expect(w.work.run).toMatchObject({ status: 'awaiting_decision', autoAdvance: false });
    expect(enterSelfEditing(p, ctx())).toBe(p);
    expect(enterSelfEditing(withSnap(), ctx())).toEqual(withSnap());
    const idle = withSnap();
    expect(enterSelfEditing(idle, ctx())).toBe(idle);
  });
  it('clearWork and addChatReply', () => {
    const i = withSnap();
    expect(clearWork(i)).toBe(i);
    const c = addChatReply(i, 'x', 'y', false);
    expect(c.work.chat).toHaveLength(1);
    expect(clearWork(c).work.chat).toHaveLength(0);
  });
});

describe('privacy', () => {
  it('log and chat never hold instruction sentinels, file content lines, secrets, or diff bodies', () => {
    const SENT = 'SENTINEL-INSTRUCTION-xyzzy';
    let s: StudioState = { ...withSnap(), ai: { status: 'idle', summary: { taskType: SENT, selectedCount: 1, includesContent: true } } };
    s = cmd(s, 'start').state;
    for (let n = 0; n < 4; n++) s = tick(s);
    s = cmd(s, 'approve').state;
    s = cmd(s, 'pause').state;
    s = cmd(s, 'undo').state; s = cmd(s, 'redo').state; s = cmd(s, 'status').state; s = cmd(s, 'help').state;
    const text = JSON.stringify([s.log, s.work.chat]);
    expect(text).not.toContain(SENT);
    expect(text).not.toMatch(/ghp_|@@ -|\+\+\+ b\/|--- a\//);
    for (const f of snapshot.files) {
      for (const line of (f.content ?? '').split('\n')) if (line.trim().length > 15) expect(text).not.toContain(line.trim());
    }
    expect(text).not.toContain('PRACTICE: example');
  });
});

describe('stays pure', () => {
  it('every command name is handled', () => {
    const names: ActionName[] = ['help', 'status', 'start', 'pause', 'resume', 'step', 'stop', 'approve', 'reject', 'undo', 'redo', 'open', 'reset'];
    for (const name of names) expect(() => runCommand(withSnap(), { name, arg: name === 'open' ? 'log' : undefined }, ctx())).not.toThrow();
  });
});

describe('verify is honest across runs (review finding)', () => {
  it('a change applied in run 1 does not make run 2 "verified" after a reject', () => {
    let s = tick(tick(tick(tick(cmd(withSnap(), 'start').state))));
    s = cmd(s, 'approve').state;
    s = cmd(cmd(s, 'stop').state, 'start').state;
    const before = s.log.length;
    for (let i = 0; i < 4; i++) s = tick(s);
    s = cmd(s, 'reject').state;
    s = tick(s);
    const lines = s.log.slice(before);
    expect(lines.some((e) => e.status === 'verified')).toBe(false);
    expect(lines.at(-1)!.message).toContain('no change was applied in this run');
  });
});

// ---------------------------------------------------------------------------
// @node: F14.6 (3B-3): runId stamping, run-aware merge, undoRun (all or nothing)
// ---------------------------------------------------------------------------

describe('run-level undo (F14.6)', () => {
  const SENT = 'SENTINEL_FILE_TEXT_run_undo';
  const BAD = 'const a = 1;\nif (a > 0 {\n  go();\n}\n';
  const FIXED = 'const a = 1;\nif (a > 0) {\n  go();\n}\n';
  const UTIL = 'export const util = 1;\nexport const other = 2;\n';
  const files = { 'app.js': BAD, 'util.js': UTIL };
  const rctx = (now = 5000): WorkCtx => ({ now, mode: 'automation', newId: () => `rid-${++idN}` });

  async function scannedBase(): Promise<StudioState> {
    const snap = snapshotOf(files);
    const analysis = await analyzeProject(snap, { yieldToMain: async () => undefined });
    const result = await scanProject({ snapshot: snap, analysis, corrections: {}, effective: (p) => practiceContent(snap, [], p) }, { yieldToMain: async () => undefined });
    return { ...initialState(), experience: 'studio', snapshot: snap, understanding: understandingDone(analysis, {}), scan: { ...idleScan(), status: 'done', runId: 1, snapshotId: snap.id, result } };
  }
  const text = (s: StudioState, path: string) => practiceContent(s.snapshot!, s.work.applied, path)!;
  const withQueue = (s: StudioState, runId = 'run-1'): StudioState => ({ ...s, work: startQueueRun(s.work, runId, false) });
  const withCrew = (s: StudioState, status: CrewRunStatus): StudioState => ({ ...s, crewRun: startCrewRunState({ runId: 'run-1', status }) });
  /** A proposal for one file, made the way the crew would, then decided with the real approve command. */
  function approveChange(s: StudioState, path: string, newText: string): StudioState {
    const diff = buildLineDiff(path, text(s, path), newText)!;
    const queued: StudioState = { ...s, work: createProposal(s.work, { id: `p-${++idN}`, path, title: `Fix ${path}`, diff, source: 'practice' }) };
    const r = runCommand(queued, { name: 'approve' }, rctx());
    expect(r.state.work.applied.length).toBe(s.work.applied.length + 1);
    return r.state;
  }
  function userEdit(s: StudioState, path: string, newText: string, editKey = 'edit:k1'): StudioState {
    const r = applyUserEdit(s, { path, baseHash: hashText(text(s, path)), newContent: newText, editKey, title: 'Style change' }, rctx());
    expect(r.recorded).toBe(true);
    return r.state;
  }

  describe('stamping and merging', () => {
    it('approve stamps the runId only while a queue-driven run is active', async () => {
      const base = await scannedBase();
      const inRun = approveChange(withQueue(base), 'app.js', FIXED);
      expect(inRun.work.applied[0]!.runId).toBe('run-1');
      // your own approve with no run at all (a hand-made proposal) carries none
      const own = approveChange({ ...base, work: { ...base.work, run: { id: 'p1', kind: 'practice', status: 'running', autoAdvance: false, position: 0, steps: [{ kind: 'info', title: 'x' }] } } }, 'app.js', FIXED);
      expect(own.work.applied[0]!.runId).toBeUndefined();
      expect('runId' in own.work.applied[0]!).toBe(false);
      // a finished queue run no longer stamps
      const done: StudioState = { ...inRun, work: finishQueueRun(inRun.work) };
      expect(done.work.run!.status).toBe('finished');
      expect(userEdit(done, 'util.js', UTIL + 'x\n').work.applied[1]!.runId).toBeUndefined();
    });

    it('the crew start path (steps, not a queue) stamps nothing', async () => {
      let s = cmd(await scannedBase(), 'start crew').state;
      while (!s.work.proposal) s = tick(s);
      s = cmd(s, 'approve').state;
      expect(s.work.applied).toHaveLength(1);
      expect(s.work.applied[0]!.runId).toBeUndefined();
    });

    it('applyUserEdit stamps from a queue run and not from your own edit', async () => {
      const base = await scannedBase();
      const mine = userEdit(base, 'util.js', UTIL + 'a\n');
      expect(mine.work.applied[0]!.runId).toBeUndefined();
      const run = userEdit(withQueue(base, 'run-7'), 'util.js', UTIL + 'a\n');
      expect(run.work.applied[0]!.runId).toBe('run-7');
    });

    it('a burst merges inside one run', async () => {
      let s = withQueue(await scannedBase());
      s = userEdit(s, 'util.js', UTIL + 'a\n');
      s = userEdit(s, 'util.js', UTIL + 'a\nb\n');
      expect(s.work.applied).toHaveLength(1);
      expect(s.work.applied[0]!.runId).toBe('run-1');
    });

    it('a burst never merges across runs, and never between a run and you', async () => {
      const base = await scannedBase();
      // you, then a run (same editKey, same path)
      let s = userEdit(base, 'util.js', UTIL + 'a\n');
      s = userEdit(withQueue(s), 'util.js', UTIL + 'a\nb\n');
      expect(s.work.applied.map((e) => e.runId)).toEqual([undefined, 'run-1']);
      // a run, then you (the run finished)
      let t = userEdit(withQueue(base), 'util.js', UTIL + 'a\n');
      t = { ...t, work: finishQueueRun(t.work) };
      t = userEdit(t, 'util.js', UTIL + 'a\nb\n');
      expect(t.work.applied.map((e) => e.runId)).toEqual(['run-1', undefined]);
      // run one, then run two
      let u = userEdit(withQueue(base, 'run-1'), 'util.js', UTIL + 'a\n');
      u = { ...u, work: stopRun(u.work) };
      u = userEdit(withQueue(u, 'run-2'), 'util.js', UTIL + 'a\nb\n');
      expect(u.work.applied.map((e) => e.runId)).toEqual(['run-1', 'run-2']);
      expect(text(u, 'util.js')).toBe(UTIL + 'a\nb\n');
    });
  });

  /** A finished run with two kept changes (a fix and a style change) on top of one of your own. */
  async function finishedRun(): Promise<StudioState> {
    let s = await scannedBase();
    s = userEdit(s, 'util.js', UTIL + '// mine\n', 'edit:mine');
    s = withQueue(s);
    s = approveChange(s, 'app.js', FIXED);
    s = userEdit(s, 'util.js', UTIL + '// mine\n' + SENT + '\n', 'edit:run');
    return { ...s, work: finishQueueRun(s.work), crewRun: startCrewRunState({ runId: 'run-1', status: 'finished' }) };
  }

  describe('undoRun', () => {
    it('reverts exactly the run entries in one update and redo works one at a time, oldest first', async () => {
      const s0 = await finishedRun();
      expect(s0.scan.result!.findings.some((f) => f.skillId === 'scan.frontend.js-syntax')).toBe(false);
      const logBefore = s0.log.length;
      const r = undoRun(s0, 'run-1', rctx());
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      const s = r.state;
      expect(r.count).toBe(2);
      expect(r.paths.sort()).toEqual(['app.js', 'util.js']);
      expect(s.work.applied.map((e) => e.runId)).toEqual([undefined]);
      expect(s.work.undone.map((e) => e.path)).toEqual(['util.js', 'app.js']); // pushed newest first, like two undos
      expect(text(s, 'app.js')).toBe(BAD);
      expect(text(s, 'util.js')).toBe(UTIL + '// mine\n');
      // findings re-scanned: the syntax finding is back
      expect(s.scan.result!.findings.some((f) => f.skillId === 'scan.frontend.js-syntax' && f.path === 'app.js')).toBe(true);
      // one Log line, counts and paths only
      expect(s.log).toHaveLength(logBefore + 1);
      const line = s.log.at(-1)!;
      expect(line).toMatchObject({ action: 'run_undone', status: 'undone', message: 'Undid 2 changes from run run-1.' });
      expect(line.affectedPaths.sort()).toEqual(['app.js', 'util.js']);
      expect(workProblems(s.work)).toEqual([]);
      // the closed edit key marks the entry as "was edited by you" for exports but never merges again
      expect(s.work.undone.find((e) => e.path === 'util.js')!.editKey).toBe('edit:run#u');
      // redo one at a time, oldest first
      const r1 = cmd(s, 'redo').state;
      expect(r1.work.applied.map((e) => e.path)).toEqual(['util.js', 'app.js']);
      expect(text(r1, 'app.js')).toBe(FIXED);
      expect(text(r1, 'util.js')).toBe(UTIL + '// mine\n');
      const r2 = cmd(r1, 'redo').state;
      expect(r2.work.applied.map((e) => e.runId)).toEqual([undefined, 'run-1', 'run-1']);
      expect(text(r2, 'util.js')).toBe(UTIL + '// mine\n' + SENT + '\n');
      expect(r2.work.undone).toEqual([]);
    });

    it('is atomic: a refusal changes nothing but one Log line', async () => {
      const s0 = await finishedRun();
      // something of yours after the run
      const s1 = userEdit(s0, 'util.js', text(s0, 'util.js') + 'later\n', 'edit:later');
      const before = JSON.stringify([s1.work, s1.scan]);
      const r = undoRun(s1, 'run-1', rctx());
      expect(r).toMatchObject({ ok: false, reason: 'You made changes after the run. Undo those first.' });
      expect(JSON.stringify([r.state.work, r.state.scan])).toBe(before);
      expect(r.state.work).toBe(s1.work);
      expect(r.state.log).toHaveLength(s1.log.length + 1);
      expect(r.state.log.at(-1)).toMatchObject({ action: 'run_undo_refused', message: 'You made changes after the run. Undo those first.' });
    });

    it('a hash mismatch refuses with the path and changes nothing', async () => {
      const s0 = await finishedRun();
      const fakeFile = s0.work.applied.map((e) => (e.path === 'util.js' && e.runId ? { ...e, afterHash: hashText('other') } : e));
      const s1 = { ...s0, work: { ...s0.work, applied: fakeFile } };
      const r = undoRun(s1, 'run-1', rctx());
      expect(r).toMatchObject({ ok: false, reason: 'util.js changed since the run.' });
      expect(r.state.work).toBe(s1.work);
    });

    it('nothing to undo, no repository, and the default run id', async () => {
      const base = await scannedBase();
      expect(undoRun(base, 'run-9', rctx())).toMatchObject({ ok: false, reason: 'Nothing to undo for this run.' });
      expect(undoRun(base, undefined, rctx())).toMatchObject({ ok: false, reason: 'Nothing to undo for this run.' });
      expect(undoRun(initialState(), 'run-1', rctx())).toMatchObject({ ok: false, reason: 'Load a repository first.' });
      const s = await finishedRun();
      const r = undoRun(s, undefined, rctx());
      expect(r.ok && r.count).toBe(2);
    });

    it('the run entries already in the redo list are not reverted twice', async () => {
      const s0 = await finishedRun();
      const one = cmd({ ...s0, work: { ...s0.work, run: null } }, 'undo').state; // you undo the newest run entry by hand
      expect(one.work.undone).toHaveLength(1);
      const r = undoRun(one, 'run-1', rctx());
      expect(r.ok && r.count).toBe(1);
      expect(r.ok && r.state.work.undone.map((e) => e.path)).toEqual(['util.js', 'app.js']);
      expect(r.ok && text(r.state, 'app.js')).toBe(BAD);
    });

    it('the Log and chat never hold file text, even when the diff does', async () => {
      const s0 = await finishedRun();
      expect(s0.work.applied.some((e) => e.diff.includes(SENT))).toBe(true);
      const ok = cmd(s0, 'undo run').state;
      const refused = cmd(ok, 'undo run').state;
      const text2 = JSON.stringify([ok.log, ok.work.chat, refused.log, refused.work.chat]);
      expect(text2).not.toContain(SENT);
      expect(text2).not.toMatch(/@@ -|\+\+\+ b\/|--- a\//);
      for (const f of snapshotOf(files).files) for (const line of (f.content ?? '').split('\n')) if (line.trim().length > 15) expect(text2).not.toContain(line.trim());
    });
  });

  describe('refusals and when it is allowed', () => {
    it('a waiting proposal', async () => {
      const s0 = await finishedRun();
      const run = startQueueRun({ ...s0.work, run: null }, 'run-2', false);
      const diff = buildLineDiff('util.js', text(s0, 'util.js'), text(s0, 'util.js') + 'z\n')!;
      const w = createProposal(run, { id: 'p', path: 'util.js', title: 't', diff, source: 'practice' });
      const s = { ...s0, work: w, crewRun: null };
      const r = undoRun(s, 'run-1', rctx());
      expect(r).toMatchObject({ ok: false, reason: 'Decide the waiting proposal first.' });
      expect(r.state.work).toBe(w);
    });

    it('a pending AI request', async () => {
      const s0 = await finishedRun();
      const s = { ...s0, ai: { ...s0.ai, status: 'pending' as const } };
      const r = undoRun(s, 'run-1', rctx());
      expect(r.ok).toBe(false);
      expect(r.state.work).toBe(s.work);
      expect(cmd(s, 'undo run').reply).toBe('Wait for the AI request to finish, or stop it first.');
    });

    it('a wait is active (crew run waiting)', async () => {
      const s0 = await finishedRun();
      const s = withCrew(s0, 'waiting');
      expect(undoRun(s, 'run-1', rctx())).toMatchObject({ ok: false, reason: 'The run is waiting for the free AI. Stop the run first.' });
      const active = withCrew({ ...s0, work: { ...s0.work, run: startQueueRun({ ...s0.work, run: null }, 'run-1', false).run } }, 'waiting');
      expect(undoRun(active, 'run-1', rctx()).ok).toBe(false);
    });

    for (const status of ['running', 'measuring', 'auditing'] as const) {
      it(`the run is still going (${status}): Stop the run first`, async () => {
        const s0 = await finishedRun();
        const live = startQueueRun({ ...s0.work, run: null }, 'run-1', false);
        const s = withCrew({ ...s0, work: { ...s0.work, run: live.run } }, status);
        const r = undoRun(s, 'run-1', rctx());
        expect(r).toMatchObject({ ok: false, reason: 'Stop the run first.' });
        expect(r.state.work).toBe(s.work);
      });
    }

    it('a queue run with no crew run state is treated as still going', async () => {
      const s0 = await finishedRun();
      const live = startQueueRun({ ...s0.work, run: null }, 'run-1', false);
      expect(undoRun({ ...s0, work: { ...s0.work, run: live.run }, crewRun: null }, 'run-1', rctx())).toMatchObject({ ok: false, reason: 'Stop the run first.' });
    });

    it('is allowed once the run finished, was stopped, or paused for the daily limit', async () => {
      const s0 = await finishedRun();
      expect(undoRun(s0, 'run-1', rctx()).ok).toBe(true);
      const stopped = { ...s0, work: { ...s0.work, run: stopRun(startQueueRun({ ...s0.work, run: null }, 'run-1', false)).run }, crewRun: startCrewRunState({ runId: 'run-1', status: 'stopped' }) };
      expect(undoRun(stopped, 'run-1', rctx()).ok).toBe(true);
      // paused for the daily limit: allowed even while the Run still counts as active
      const live = startQueueRun({ ...s0.work, run: null }, 'run-1', false);
      const quota = withCrew({ ...s0, work: { ...s0.work, run: live.run } }, 'paused_quota');
      expect(quota.work.run!.status).toBe('running');
      expect(undoRun(quota, 'run-1', rctx()).ok).toBe(true);
    });

    it('works with no Run and no crew run state at all', async () => {
      const s0 = await finishedRun();
      const s = { ...s0, work: { ...s0.work, run: null }, crewRun: null };
      const r = undoRun(s, undefined, rctx());
      expect(r.ok && r.count).toBe(2);
    });

    it('single undo and redo still refuse while a queue run is running (A5 behaviour kept)', async () => {
      const s = withQueue(await scannedBase());
      expect(cmd(s, 'undo').reply).toBe('Pause the run first.');
      expect(cmd(s, 'redo').reply).toBe('Pause the run first.');
    });
  });

  describe('the undo run command and restore', () => {
    it('undo run through runCommand', async () => {
      const s0 = await finishedRun();
      const r = cmd(s0, 'undo run');
      expect(r.reply).toBe('Undid 2 changes from the run.');
      expect(r.state.work.chat.at(-1)!.ok).toBe(true);
      expect(r.state.work.undone).toHaveLength(2);
      const again = cmd(r.state, 'undo run');
      expect(again.reply).toBe('Nothing to undo for this run.');
      expect(again.state.work.chat.at(-1)!.ok).toBe(false);
      expect(again.state.work.applied).toBe(r.state.work.applied);
      expect(cmd(initialState(), 'undo run').reply).toBe('Load a repository first.');
    });

    it('undo run picks the newest run found in History', async () => {
      let s = await scannedBase();
      s = approveChange(withQueue(s, 'run-1'), 'app.js', FIXED);
      s = { ...s, work: stopRun(s.work) };
      s = userEdit(withQueue(s, 'run-2'), 'util.js', UTIL + 'two\n', 'edit:two');
      s = { ...s, work: finishQueueRun(s.work) };
      const r = cmd(s, 'undo run').state;
      expect(r.work.applied.map((e) => e.runId)).toEqual(['run-1']);
      expect(r.work.undone.map((e) => e.runId)).toEqual(['run-2']);
      expect(cmd(r, 'undo run').state.work.applied).toEqual([]);
    });

    it('works after a refresh and restore: restored entries carry the runId', async () => {
      const s0 = await finishedRun();
      const record = buildRecord(s0, 9000)!;
      expect(record.applied.filter((e) => e.runId === 'run-1')).toHaveLength(2);
      const fresh = await scannedBase();
      const restored = restoreWork(fresh, JSON.parse(JSON.stringify(record)), rctx(), { restoreLog: false });
      expect(restored.work.applied.map((e) => e.runId)).toEqual([undefined, 'run-1', 'run-1']);
      expect(restored.work.run).toBeNull();
      expect(restored.crewRun).toBeNull();
      const r = cmd(restored, 'undo run');
      expect(r.reply).toBe('Undid 2 changes from the run.');
      expect(text(r.state, 'app.js')).toBe(BAD);
      expect(text(r.state, 'util.js')).toBe(UTIL + '// mine\n');
    });
  });
});

// ---------------------------------------------------------------------------
// @node: F14.7 (3B-3): the app's own Autopilot apply and undo
// ---------------------------------------------------------------------------

describe('autoApproveProposal and undoEntryForRun (F14.7)', () => {
  const BAD = 'const a = 1;\nif (a > 0 {\n  go();\n}\n';
  const FIXED = 'const a = 1;\nif (a > 0) {\n  go();\n}\n';
  const UTIL = 'export const util = 1;\n';
  const files = { 'app.js': BAD, 'util.js': UTIL };
  const fixed = (): WorkCtx => ({ now: 7000, mode: 'automation', newId: () => 'fixed-id' });

  async function scannedBase(): Promise<StudioState> {
    const snap = snapshotOf(files);
    const analysis = await analyzeProject(snap, { yieldToMain: async () => undefined });
    const result = await scanProject({ snapshot: snap, analysis, corrections: {}, effective: (p) => practiceContent(snap, [], p) }, { yieldToMain: async () => undefined });
    return { ...initialState(), experience: 'studio', snapshot: snap, understanding: understandingDone(analysis, {}), scan: { ...idleScan(), status: 'done', runId: 1, snapshotId: snap.id, result } };
  }
  const text = (s: StudioState, path: string) => practiceContent(s.snapshot!, s.work.applied, path)!;
  const inQueueRun = (s: StudioState): StudioState => ({ ...s, work: startQueueRun(s.work, 'run-1', false) });
  function withProposal(s: StudioState, path: string, newText: string, over: { diff?: string; source?: 'practice' | 'crew' | 'ai' } = {}): StudioState {
    const diff = over.diff ?? buildLineDiff(path, text(s, path), newText)!;
    return { ...s, work: createProposal(s.work, { id: `p-${++idN}`, path, title: `Fix ${path}`, diff, source: over.source ?? 'crew' }) };
  }

  describe('autoApproveProposal', () => {
    it('does what the Approve command does, with no chat line, and returns the new entry', async () => {
      const s = withProposal(inQueueRun(await scannedBase()), 'app.js', FIXED);
      const viaCommand = runCommand(s, { name: 'approve' }, fixed()).state;
      const r = autoApproveProposal(s, fixed());
      if (!r.ok) throw new Error(r.reason);
      expect(r.entryId).toBe('fixed-id');
      expect(r.path).toBe('app.js');
      expect(r.state.work.applied).toEqual(viaCommand.work.applied);
      expect(r.state.work.applied[0]!.runId).toBe('run-1');
      expect(r.state.work.run).toEqual(viaCommand.work.run);
      expect(r.state.work.proposal).toBeNull();
      expect(r.state.log).toEqual(viaCommand.log);
      expect(r.state.scan.result!.findings).toEqual(viaCommand.scan.result!.findings);
      expect(r.state.work.chat).toEqual(s.work.chat);
      expect(viaCommand.work.chat).toHaveLength(1);
      expect(text(r.state, 'app.js')).toBe(FIXED);
      expect(r.state.log.map((e) => e.action)).toEqual(['proposal_approved', 'change_applied']);
      expect(workProblems(r.state.work)).toEqual([]);
    });

    it('works while a queue run is running, and for a proposal made outside a run only when Approve would', async () => {
      const outside = withProposal({ ...(await scannedBase()), work: { ...(await scannedBase()).work, run: { id: 'p1', kind: 'practice', status: 'running', autoAdvance: false, position: 0, steps: [{ kind: 'info', title: 'x' }] } } }, 'app.js', FIXED);
      const r = autoApproveProposal(outside, fixed());
      expect(r.ok).toBe(true);
      if (r.ok) expect(r.state.work.applied[0]!.runId).toBeUndefined();
    });

    it('a refusal returns the plain reason and nothing else (the caller keeps its state)', async () => {
      const base = inQueueRun(await scannedBase());
      const frozen = JSON.stringify(base);
      expect(autoApproveProposal(initialState(), fixed())).toEqual({ ok: false, reason: 'Load a repository first.' });
      expect(autoApproveProposal(base, fixed())).toEqual({ ok: false, reason: 'No proposal is waiting.' });

      const stale = withProposal(base, 'app.js', FIXED, { diff: buildLineDiff('app.js', 'const a = 2;\n', 'const a = 3;\n')! });
      const sNow = JSON.stringify(stale);
      const r1 = autoApproveProposal(stale, fixed());
      expect(r1.ok).toBe(false);
      expect(!r1.ok && r1.reason).toMatch(/^The change could not be applied: /);
      expect(JSON.stringify(stale)).toBe(sNow);

      const full = withProposal({ ...base, work: { ...base.work, undone: Array.from({ length: 120 }, (_, i) => ({ id: `f${i}`, path: 'util.js', title: 't', at: 1, diff: '', beforeHash: 'a', afterHash: 'b' })) } }, 'app.js', FIXED);
      expect(autoApproveProposal(full, fixed())).toEqual({ ok: false, reason: 'History is full (120 changes). Reject this proposal or type reset.' });

      const secret = withProposal(base, 'util.js', UTIL + `const k = "${'AKIA' + 'ABCDEFGHIJKLMNOP'}";\n`);
      expect(autoApproveProposal(secret, fixed())).toEqual({ ok: false, reason: 'The change contains a likely secret, so it was not applied.' });

      const big = withProposal(base, 'util.js', UTIL + 'x'.repeat(4001) + '\n');
      expect(autoApproveProposal(big, fixed())).toEqual({ ok: false, reason: 'The change is too large for one reviewable diff.' });
      expect(JSON.stringify(base)).toBe(frozen);
    });

    it('an AI change that cannot be undone exactly is refused by the same check as Approve', async () => {
      const mixed = 'a\r\nb\nc\n';
      const snap = snapshotOf({ 'm.js': mixed });
      const s: StudioState = inQueueRun({ ...initialState(), experience: 'studio', snapshot: snap });
      const diff = '--- a/m.js\n+++ b/m.js\n@@ -1,3 +1,3 @@\n a\n-b\n+B\n c\n';
      const queued = { ...s, work: createProposal(s.work, { id: 'p-ai', path: 'm.js', title: 't', diff, source: 'ai' as const }) };
      const viaCommand = runCommand(queued, { name: 'approve' }, fixed());
      const r = autoApproveProposal(queued, fixed());
      expect(r.ok).toBe(viaCommand.state.work.applied.length === 1);
    });
  });

  describe('undoEntryForRun', () => {
    async function twoEntries(): Promise<{ s: StudioState; first: string; second: string }> {
      let s = withProposal(inQueueRun(await scannedBase()), 'app.js', FIXED);
      const a = autoApproveProposal(s, { now: 1, mode: 'automation', newId: () => 'e-one' });
      if (!a.ok) throw new Error(a.reason);
      s = withProposal(a.state, 'util.js', UTIL + '// two\n');
      const b = autoApproveProposal(s, { now: 2, mode: 'automation', newId: () => 'e-two' });
      if (!b.ok) throw new Error(b.reason);
      return { s: b.state, first: 'e-one', second: 'e-two' };
    }

    it('undoes the newest entry, skipping only the queue run\'s "Pause the run first", and the Undo command still refuses', async () => {
      const { s, second } = await twoEntries();
      expect(s.work.run!.status).toBe('running');
      expect(runCommand(s, { name: 'undo' }, fixed()).state.work.chat.at(-1)!.reply).toBe('Pause the run first.');
      const r = undoEntryForRun(s, second, fixed());
      if (!r.ok) throw new Error(r.text);
      expect(r.path).toBe('util.js');
      expect(r.state.work.applied.map((e) => e.id)).toEqual(['e-one']);
      expect(r.state.work.undone.map((e) => e.id)).toEqual(['e-two']);
      expect(r.state.work.run).toBe(s.work.run);
      expect(text(r.state, 'util.js')).toBe(UTIL);
      expect(r.state.log.at(-1)).toMatchObject({ action: 'change_undone', status: 'undone', message: 'Undid the change to util.js.', affectedPaths: ['util.js'] });
      expect(r.state.work.chat).toEqual(s.work.chat);
      expect(workProblems(r.state.work)).toEqual([]);
      // The entry can be redone with the ordinary Redo (the run is paused first, as always).
      const paused = { ...r.state, work: { ...r.state.work, run: { ...r.state.work.run!, status: 'paused' as const } } };
      expect(runCommand(paused, { name: 'redo' }, fixed()).state.work.applied.map((e) => e.id)).toEqual(['e-one', 'e-two']);
    });

    it('re-scans the file it undid', async () => {
      let s = withProposal(inQueueRun(await scannedBase()), 'app.js', FIXED);
      const a = autoApproveProposal(s, { now: 1, mode: 'automation', newId: () => 'e-one' });
      if (!a.ok) throw new Error(a.reason);
      expect(a.state.scan.result!.findings.some((f) => f.path === 'app.js' && f.skillId === 'scan.frontend.js-syntax')).toBe(false);
      const r = undoEntryForRun(a.state, 'e-one', fixed());
      if (!r.ok) throw new Error(r.text);
      expect(r.state.scan.result!.findings.some((f) => f.path === 'app.js' && f.skillId === 'scan.frontend.js-syntax')).toBe(true);
      s = r.state;
      expect(text(s, 'app.js')).toBe(BAD);
    });

    it('refuses with a code and plain text, and changes nothing', async () => {
      const { s, first, second } = await twoEntries();
      const frozen = JSON.stringify(s);
      expect(undoEntryForRun(s, first, fixed())).toEqual({ ok: false, reason: 'not_newest', text: 'The change is no longer the newest one, so it was not undone.' });
      expect(undoEntryForRun(s, 'nope', fixed())).toMatchObject({ ok: false, reason: 'not_newest' });
      expect(undoEntryForRun(initialState(), second, fixed())).toEqual({ ok: false, reason: 'no_snapshot', text: 'Load a repository first.' });
      expect(undoEntryForRun(inQueueRun(await scannedBase()), second, fixed())).toEqual({ ok: false, reason: 'nothing', text: 'Nothing to undo.' });
      const tampered: StudioState = { ...s, work: { ...s.work, applied: s.work.applied.map((e, i, all) => (i === all.length - 1 ? { ...e, afterHash: 'tampered' } : e)) } };
      expect(undoEntryForRun(tampered, second, fixed())).toEqual({ ok: false, reason: 'hash', text: 'The file changed since, so this could not be done.' });
      const waiting = withProposal(s, 'util.js', UTIL + '// three\n');
      expect(undoEntryForRun(waiting, second, fixed())).toEqual({ ok: false, reason: 'proposal', text: 'Decide the waiting proposal first.' });
      expect(JSON.stringify(s)).toBe(frozen);
    });

    it('does not skip "Pause the run first" for a run that is not queue-driven', async () => {
      const { s, second } = await twoEntries();
      const practice: StudioState = { ...s, work: { ...s.work, run: { ...s.work.run!, driver: undefined } } };
      expect(practice.work.run!.driver).toBeUndefined();
      expect(undoEntryForRun(practice, second, fixed())).toEqual({ ok: false, reason: 'pause_first', text: 'Pause the run first.' });
    });
  });

  describe('not reachable from commands or an AI answer', () => {
    it('no typed word reaches them', () => {
      for (const word of ['autoapprove', 'auto approve', 'auto-approve', 'autopilot', 'undo entry', 'undo newest', 'approve auto', 'approve run', 'autoApproveProposal', 'undoEntryForRun']) {
        const p = parseCommand(word);
        expect(p.kind === 'command' ? `${p.name} ${p.arg ?? ''}`.trim() : p.kind, word).not.toMatch(/^(autoapprove|autopilot)/);
        if (p.kind === 'command') expect(['approve', 'undo']).toContain(p.name);
      }
      // "approve" and "undo" mean the ordinary commands only: the one form of "undo" with an argument is "undo run".
      expect(parseCommand('approve auto')).toMatchObject({ kind: 'refused' });
      expect(parseCommand('undo entry')).toMatchObject({ kind: 'refused' });
      expect(ACTIONS.map((a) => a.name)).not.toContain('autoapprove');
    });

    it('the AI action list holds neither approve nor undo, and no source file the AI reaches names the two functions', () => {
      expect(AI_ACTION_NAMES).not.toContain('approve');
      expect(AI_ACTION_NAMES).not.toContain('undo');
      const walk = (dir: string, out: string[] = []): string[] => {
        for (const name of readdirSync(dir)) {
          const p = join(dir, name);
          if (statSync(p).isDirectory()) walk(p, out);
          else if (/\.(ts|tsx)$/.test(name)) out.push(p.replace(/\\/g, '/'));
        }
        return out;
      };
      const users = [...walk('src'), ...walk('api')].filter((p) => /\b(?:autoApproveProposal|undoEntryForRun)\b/.test(readFileSync(p, 'utf8')));
      expect(users.sort()).toEqual(['src/store/autoApply.ts', 'src/store/workActions.ts']);
      for (const p of ['src/engine/commands.ts', 'src/engine/aiActionPolicy.ts', 'src/types/contracts.ts', 'src/hooks/useAssistant.ts', 'src/hooks/useAIHandoff.ts', 'src/engine/aiProposal.ts']) {
        expect(readFileSync(p, 'utf8'), p).not.toMatch(/autoApproveProposal|undoEntryForRun/);
      }
    });
  });
});
