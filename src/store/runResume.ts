// @node: F14.11
// Pure parts of "Resume run" (R17): should a saved bookmark be offered, refused, or ignored, and how the remaining ids map onto the
// fresh scan. No store, no storage, no React, no timers. Notes are fixed phrases and numbers only.
import { fillNote, RUN_CONSENT_LABEL } from '../engine/crewQueue';
import type { CrewItem, CrewQueue } from '../engine/crewQueue';
import type { Finding } from '../engine/scanFindingTypes';
import { isAiFoundId, RUN_REASONS, validateBookmark, type RunBookmark } from './runStorage';

export interface ResumeOffer {
  kind: 'offer';
  runId: string;
  /** Items left (ids saved in the bookmark). */
  left: number;
  resumeAt: number | null;
  deepAudit: boolean;
  codeConsent: boolean;
}
export type ResumeEvaluation = { kind: 'none' } | ResumeOffer | { kind: 'refused'; reason: string };

export interface EvaluateInput {
  bookmark: RunBookmark | null;
  repoKey: string;
  work: { applied: ReadonlyArray<{ afterHash: string }> };
  scanReady: boolean;
  now: number;
}

/**
 * `none` when nothing is saved, `offer` when the bookmark fits exactly what is loaded now, `refused` (with a fixed plain reason)
 * otherwise. The caller removes the bookmark on `refused`.
 */
export function evaluateResume(input: EvaluateInput): ResumeEvaluation {
  const b = input.bookmark;
  if (b === null) return { kind: 'none' };
  const v = validateBookmark(b, { repoKey: input.repoKey, work: input.work, scanReady: input.scanReady, now: input.now });
  if (!v.ok) return { kind: 'refused', reason: v.reason };
  if (b.remaining.length === 0) return { kind: 'refused', reason: RUN_REASONS.nothingLeft };
  return { kind: 'offer', runId: b.runId, left: b.remaining.length, resumeAt: b.resumeAt, deepAudit: b.deepAudit, codeConsent: b.codeConsent };
}

/** The plain line the Run panel shows with the offer. */
export function offerLine(left: number): string {
  return `A run was in progress: ${Math.max(0, Math.trunc(left))} items left.`;
}

/** Shown with the offer when the saved run had the code-lines tick on: the tick is never restored (A14 review fix 4). */
export const RESUME_CONSENT_HINT = `AI fixes need the '${RUN_CONSENT_LABEL}' tick again after a refresh.`;

/** Fixed notes a resumed run puts in its summary. `{n}` is a number. */
export const RESUME_NOTES = {
  lostAi: 'AI-found problems are lost on refresh; run Deep Audit again.',
  gone: '{n} findings from the earlier run are no longer found.',
  repeated: 'This run continues an earlier run. It restarted in Review and measured the Sandbox again.',
} as const;

/** The input of `resumeFrom` that the controller uses. */
export interface ResumeFrom {
  runId: string;
  remainingIds?: readonly string[];
  /** Epoch ms. In the past: start now. In the future: wait until then. */
  resumeAt?: number | null;
  /** The saved run had the Deep Audit on: its AI-found bugs are not saved, so the summary says they are lost on refresh. */
  deepAudit?: boolean;
}

export interface RestrictResult {
  findings: Finding[];
  /** Ids that were not found in the fresh scan (not AI-found). */
  vanished: number;
  /** Ids of AI-found bugs from the earlier run (they are not restored). */
  lostAi: number;
}

/** Keeps only the findings whose id was saved. A saved id with no finding is counted, not queued. */
export function restrictToRemaining(findings: readonly Finding[], remainingIds: readonly string[]): RestrictResult {
  const want = new Set(remainingIds);
  const have = new Set<string>();
  const kept: Finding[] = [];
  for (const f of findings) {
    if (!want.has(f.id) || have.has(f.id)) continue;
    have.add(f.id);
    kept.push(f);
  }
  let vanished = 0;
  let lostAi = 0;
  for (const id of want) {
    if (have.has(id)) continue;
    if (isAiFoundId(id)) lostAi++;
    else vanished++;
  }
  return { findings: kept, vanished, lostAi };
}

/** The queue with its items in the order the ids were saved (a stable order, so a resumed run keeps its place). */
export function orderByRemaining(queue: CrewQueue, remainingIds: readonly string[]): CrewQueue {
  const rank = new Map<string, number>();
  remainingIds.forEach((id, at) => { if (!rank.has(id)) rank.set(id, at); });
  const at = (i: CrewItem): number => rank.get(i.id) ?? Number.MAX_SAFE_INTEGER;
  const items = queue.items.map((item, position) => ({ item, position })).sort((a, b) => at(a.item) - at(b.item) || a.position - b.position).map((x) => x.item);
  return Object.freeze({ ...queue, items: Object.freeze(items) as readonly CrewItem[] });
}

/**
 * The fixed lines a resumed run adds to its queue notes (shown in the summary). The "lost on refresh" line appears when an AI-found id was
 * still in an old bookmark, or when the saved run had the Deep Audit on (`deepAudit`): the bookmark no longer holds AI-found ids at all.
 */
export function resumeNotes(r: Pick<RestrictResult, 'vanished' | 'lostAi'>, opts: { deepAudit?: boolean } = {}): string[] {
  const notes: string[] = [RESUME_NOTES.repeated];
  if (r.lostAi > 0 || opts.deepAudit === true) notes.push(RESUME_NOTES.lostAi);
  if (r.vanished > 0) notes.push(fillNote(RESUME_NOTES.gone, r.vanished));
  return notes;
}
