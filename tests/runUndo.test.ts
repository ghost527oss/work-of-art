// @node: F14.6
// The pure plan for "Undo this run": all or nothing, tail check, hash simulation, never a mutation, never file text in a reason.
import { describe, expect, it } from 'vitest';
import { applyUnifiedDiff, hashText } from '../src/engine/diffApply';
import { buildLineDiff } from '../src/edit/textDiff';
import { RUN_UNDO_REASONS, changedSinceRun, planRunUndo } from '../src/store/runUndo';
import { idleWork, type HistoryEntry, type WorkState } from '../src/store/workSlice';

const SENT = 'SENTINEL_FILE_TEXT_do_not_leak';

function entry(id: string, path: string, before: string, after: string, runId?: string): HistoryEntry {
  const diff = buildLineDiff(path, before, after);
  if (!diff) throw new Error('no diff');
  return { id, path, title: `change ${id}`, at: 1, diff, beforeHash: hashText(before), afterHash: hashText(after), ...(runId ? { runId } : {}) };
}
const work = (applied: HistoryEntry[], undone: HistoryEntry[] = []): WorkState => ({ ...idleWork(), applied, undone });
const contents = (m: Record<string, string>) => (p: string) => m[p];
const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
};

const A0 = 'one\ntwo\nthree\n';
const A1 = 'one\ntwo CHANGED\nthree\n';
const A2 = 'one\ntwo CHANGED\nthree\nfour\n';
const B0 = 'alpha\nbeta\n';
const B1 = 'alpha\nbeta 2\n';

describe('planRunUndo: success', () => {
  it('one file, a chain of two entries: newest first, texts step back', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const e2 = entry('e2', 'a.js', A1, A2, 'run-1');
    const plan = planRunUndo(work([e1, e2]), 'run-1', contents({ 'a.js': A2 }));
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.steps.map((s) => s.entry.id)).toEqual(['e2', 'e1']);
    expect(plan.steps.map((s) => [s.afterText, s.beforeText])).toEqual([[A2, A1], [A1, A0]]);
    expect(plan.steps.map((s) => s.path)).toEqual(['a.js', 'a.js']);
  });

  it('two files, interleaved entries', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const e2 = entry('e2', 'b.js', B0, B1, 'run-1');
    const plan = planRunUndo(work([e1, e2]), 'run-1', contents({ 'a.js': A1, 'b.js': B1 }));
    expect(plan.ok && plan.steps.map((s) => [s.path, s.beforeText])).toEqual([['b.js', B0], ['a.js', A0]]);
  });

  it('the same file twice with another file in between is simulated on the evolving text', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const e2 = entry('e2', 'b.js', B0, B1, 'run-1');
    const e3 = entry('e3', 'a.js', A1, A2, 'run-1');
    const plan = planRunUndo(work([e1, e2, e3]), 'run-1', contents({ 'a.js': A2, 'b.js': B1 }));
    expect(plan.ok && plan.steps.map((s) => s.entry.id)).toEqual(['e3', 'e2', 'e1']);
    expect(plan.ok && plan.steps[2]!.beforeText).toBe(A0);
  });

  it('entries from before the run stay where they are (the run is the tail)', () => {
    const user = entry('u1', 'a.js', A0, A1);
    const e2 = entry('e2', 'a.js', A1, A2, 'run-1');
    const plan = planRunUndo(work([user, e2]), 'run-1', contents({ 'a.js': A2 }));
    expect(plan.ok && plan.steps.map((s) => s.entry.id)).toEqual(['e2']);
  });

  it('entries already in the undone list are not touched', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const gone = entry('e2', 'a.js', A1, A2, 'run-1');
    const plan = planRunUndo(work([e1], [gone]), 'run-1', contents({ 'a.js': A1 }));
    expect(plan.ok && plan.steps.map((s) => s.entry.id)).toEqual(['e1']);
  });

  it('a run whose only entries are already undone has nothing to undo', () => {
    const gone = entry('e1', 'a.js', A0, A1, 'run-1');
    expect(planRunUndo(work([], [gone]), 'run-1', contents({ 'a.js': A0 }))).toEqual({ ok: false, reason: RUN_UNDO_REASONS.nothing });
  });
});

describe('planRunUndo: refusals', () => {
  it('nothing for this run', () => {
    const user = entry('u1', 'a.js', A0, A1);
    expect(planRunUndo(work([user]), 'run-1', contents({ 'a.js': A1 }))).toEqual({ ok: false, reason: 'Nothing to undo for this run.' });
    expect(planRunUndo(work([]), 'run-1', contents({}))).toEqual({ ok: false, reason: 'Nothing to undo for this run.' });
    const other = entry('o1', 'a.js', A0, A1, 'run-2');
    expect(planRunUndo(work([other]), 'run-1', contents({ 'a.js': A1 })).ok).toBe(false);
  });

  it('a later entry of yours', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const user = entry('u1', 'b.js', B0, B1);
    expect(planRunUndo(work([e1, user]), 'run-1', contents({ 'a.js': A1, 'b.js': B1 }))).toEqual({ ok: false, reason: 'You made changes after the run. Undo those first.' });
  });

  it('a later entry from another run', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const later = entry('l1', 'a.js', A1, A2, 'run-2');
    expect(planRunUndo(work([e1, later]), 'run-1', contents({ 'a.js': A2 }))).toEqual({ ok: false, reason: RUN_UNDO_REASONS.laterChanges });
    // the later run itself can still be undone
    expect(planRunUndo(work([e1, later]), 'run-2', contents({ 'a.js': A2 })).ok).toBe(true);
  });

  it('a user entry in the middle of the run refuses (the run entries are not the newest block)', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const user = entry('u1', 'b.js', B0, B1);
    const e3 = entry('e3', 'a.js', A1, A2, 'run-1');
    expect(planRunUndo(work([e1, user, e3]), 'run-1', contents({ 'a.js': A2, 'b.js': B1 }))).toEqual({ ok: false, reason: RUN_UNDO_REASONS.laterChanges });
  });

  it('a hash mismatch at the newest entry names the path', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    expect(planRunUndo(work([e1]), 'run-1', contents({ 'a.js': A1 + 'x\n' }))).toEqual({ ok: false, reason: 'a.js changed since the run.' });
  });

  it('a hash mismatch in the middle of the chain changes nothing (all or nothing)', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const e2 = entry('e2', 'b.js', B0, B1, 'run-1');
    // e1's result is not what the chain expects: a.js was edited outside History to something else with a different base.
    const bad = { ...e1, afterHash: hashText('something else\n') };
    const w = deepFreeze(work([bad, e2]));
    const plan = planRunUndo(w, 'run-1', contents({ 'a.js': A1, 'b.js': B1 }));
    expect(plan).toEqual({ ok: false, reason: changedSinceRun('a.js') });
  });

  it('a diff that no longer reverses to the recorded before-hash refuses', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const bad = { ...e1, beforeHash: hashText('not the original\n') };
    expect(planRunUndo(work([bad]), 'run-1', contents({ 'a.js': A1 }))).toEqual({ ok: false, reason: 'a.js changed since the run.' });
  });

  it('a missing file and an unreversible diff refuse', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    expect(planRunUndo(work([e1]), 'run-1', contents({}))).toEqual({ ok: false, reason: 'a.js changed since the run.' });
    expect(planRunUndo(work([{ ...e1, diff: 'garbage' }]), 'run-1', contents({ 'a.js': A1 }))).toEqual({ ok: false, reason: 'a.js changed since the run.' });
  });
});

describe('planRunUndo: purity and privacy', () => {
  it('never mutates its input (deep-frozen work state) and the steps really reverse the diffs', () => {
    const e1 = entry('e1', 'a.js', A0, A1, 'run-1');
    const e2 = entry('e2', 'b.js', B0, B1, 'run-1');
    const w = deepFreeze(work([e1, e2]));
    const snapshotBefore = JSON.stringify(w);
    const plan = planRunUndo(w, 'run-1', contents({ 'a.js': A1, 'b.js': B1 }));
    expect(plan.ok).toBe(true);
    expect(JSON.stringify(w)).toBe(snapshotBefore);
    if (plan.ok) for (const st of plan.steps) expect(applyUnifiedDiff(st.beforeText, st.entry.diff)).toEqual({ ok: true, text: st.afterText });
  });

  it('no reason ever holds file text, only a fixed phrase and a path', () => {
    const text = `secret line ${SENT}\nmore\n`;
    const changed = `secret line ${SENT} edited\nmore\n`;
    const e1 = entry('e1', 'src/app.js', text, changed, 'run-1');
    const reasons = [
      planRunUndo(work([e1]), 'run-1', contents({ 'src/app.js': changed + SENT })),
      planRunUndo(work([e1, entry('u', 'src/app.js', changed, text)]), 'run-1', contents({ 'src/app.js': text })),
      planRunUndo(work([]), 'run-1', contents({ 'src/app.js': text })),
    ].map((p) => (p.ok ? '' : p.reason));
    for (const r of reasons) expect(r).not.toContain(SENT);
    expect(reasons[0]).toBe('src/app.js changed since the run.');
  });
});
