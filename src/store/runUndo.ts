// @node: F14.6
// Pure plan for "Undo this run" (3B-3, design 9). Checks the WHOLE chain first and only then says yes, so nothing is ever
// half undone. It never changes the work state it is given. Reasons are fixed phrases plus a path: never file text.
// No React, no store, no network.
import { applyUnifiedDiff, hashText, reverseUnifiedDiff } from '../engine/diffApply';
import type { HistoryEntry, WorkState } from './workSlice';

export const RUN_UNDO_REASONS = {
  nothing: 'Nothing to undo for this run.',
  laterChanges: 'You made changes after the run. Undo those first.',
} as const;

/** One planned undo. `afterText` is the file after the entry's change (now). `beforeText` is the file once it is undone. */
export interface RunUndoStep {
  entry: HistoryEntry;
  path: string;
  beforeText: string;
  afterText: string;
}

export type RunUndoPlan = { ok: true; steps: RunUndoStep[] } | { ok: false; reason: string };

/** The reason for a path whose text no longer matches what the run left behind. */
export function changedSinceRun(path: string): string {
  return `${path} changed since the run.`;
}

/**
 * `contentOf(path)` gives the CURRENT practice copy of a file (all applied changes included), or undefined when it is not
 * available. Steps are listed newest first (the order they must be undone in). Entries already in `undone` are not touched.
 */
export function planRunUndo(work: WorkState, runId: string, contentOf: (path: string) => string | undefined): RunUndoPlan {
  const applied = work.applied;
  const mine = applied.filter((e) => e.runId === runId);
  if (mine.length === 0) return { ok: false, reason: RUN_UNDO_REASONS.nothing };
  // The run's entries must be exactly the newest ones, in order: anything newer belongs to someone else.
  const tail = applied.slice(applied.length - mine.length);
  if (tail.some((e, i) => e !== mine[i])) return { ok: false, reason: RUN_UNDO_REASONS.laterChanges };

  const texts = new Map<string, string>();
  const steps: RunUndoStep[] = [];
  for (let i = mine.length - 1; i >= 0; i--) {
    const entry = mine[i]!;
    const cur = texts.has(entry.path) ? texts.get(entry.path) : contentOf(entry.path);
    if (cur === undefined || hashText(cur) !== entry.afterHash) return { ok: false, reason: changedSinceRun(entry.path) };
    const back = reverseUnifiedDiff(entry.diff);
    const result = back === null ? undefined : applyUnifiedDiff(cur, back);
    if (!result || !result.ok || hashText(result.text) !== entry.beforeHash) return { ok: false, reason: changedSinceRun(entry.path) };
    steps.push({ entry, path: entry.path, beforeText: result.text, afterText: cur });
    texts.set(entry.path, result.text);
  }
  return { ok: true, steps };
}
