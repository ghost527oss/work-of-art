// @node: F14.5 (3B-2 F13.7: the Design upgrade item keeps its own note after Continue)
// @node: F14.7 (notes for Autopilot skips and stops)
// @node: F14.8 (notes for the controller: Review keeps, stops, and the default stage handlers)
// @node: F14.9 (notes for the AI stage; reopenUndone lets an undone AI try take its next try; notes for the recipe stage)
// @node: F14.12 (the consent notes name the Run panel's code-lines tick)
// @node: F14.10 (audit notes, pauseForQuota and continueFromQuota for the daily-limit stop)
// The in-memory state of one autonomous crew run (3B-3) and its pure transitions. Memory only: never saved, logged, or exported
// (the small bookmark of A11 is built from a few numbers and ids elsewhere). No React, no store, no timers, no network.
// Every transition returns the SAME object when it refuses, as workSlice does, and never changes the objects it was given
// (the queue's items are frozen). Notes can only be picked by KEY from CREW_NOTES, so no file text, quote, or AI text can enter.
import { AUDIT_LIMITS } from '../config/auditLimits';
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { DESIGN_SKILL_ID } from '../skillbook/scanSkills';
import { QUEUE_NOTES, RUN_CONSENT_LABEL, type CrewItem, type CrewQueue, type GuidedItem, type ItemStatus, type LeftOut, type RecheckState } from '../engine/crewQueue';

export type CrewRunMode = 'review' | 'autopilot';
export type CrewRunStatus = 'measuring' | 'auditing' | 'running' | 'waiting' | 'paused_quota' | 'stopped' | 'finished';

export interface CrewAuditInfo {
  readonly enabled: boolean;
  readonly chunksTotal: number;
  readonly chunksDone: number;
  /** AI-found bugs kept after the quote checks. */
  readonly found: number;
  /** Reports dropped because the quote was not on the line. A number only. */
  readonly dropped: number;
  /** Paths that were audited (paths only). */
  readonly files: readonly string[];
  /** A fixed phrase from CREW_NOTES about why the audit was skipped or cut short. Absent when it ran in full. */
  readonly note?: string;
  /** Files that were not sent because they hold a likely secret. A number only; absent when none. */
  readonly withheld?: number;
}

export interface CrewMeasure {
  readonly done: boolean;
  readonly widths: readonly number[];
  /** A fixed phrase from CREW_NOTES. */
  readonly note: string;
}

export interface SkippedReason { readonly reason: string; readonly count: number }

export interface SummaryCounts {
  readonly kept: number;
  readonly undone: number;
  readonly rejected: number;
  readonly skipped: number;
  readonly skippedReasons: readonly SkippedReason[];
  /** Items that never started because the free daily limit was reached. */
  readonly notTriedQuota: number;
  /** Items that never started because the run was stopped. */
  readonly notTried: number;
  readonly guided: number;
  readonly leftOut: number;
  /** Findings that appeared after the queue was frozen (not worked on). */
  readonly newSinceStart: number;
  /** Kept changes that were re-scanned but not re-measured. */
  readonly reScannedOnly: number;
  readonly measuredAt: readonly number[];
  readonly auditFiles: number;
  readonly auditFound: number;
  readonly auditDropped: number;
  /** A fixed phrase about a skipped or shortened Deep Audit, or null. */
  readonly auditNote: string | null;
  /** Files the Deep Audit did not send because they hold a likely secret. */
  readonly auditWithheld: number;
  readonly autoApplied: number;
  readonly autopilotCapReached: boolean;
}

export interface CrewRunState {
  readonly runId: string;
  readonly mode: CrewRunMode;
  /** True once Autopilot hit its cap. The mode is then `review` for good and Autopilot cannot be turned on again. */
  readonly autopilotCapReached: boolean;
  readonly status: CrewRunStatus;
  /** Where a `waiting` run goes back to. */
  readonly waitReturn: 'running' | 'auditing';
  readonly quotaHit: boolean;
  readonly audit: CrewAuditInfo | null;
  readonly items: readonly CrewItem[];
  readonly guided: readonly GuidedItem[];
  readonly leftOut: LeftOut;
  readonly queueNotes: readonly string[];
  /** Ids of every finding the run knew about when the queue was frozen (for "new since the run started"). */
  readonly knownIds: readonly string[];
  /** How many items are finished. The item at this index is the current one. */
  readonly index: number;
  readonly autoApplied: number;
  /** AI fix requests made (cap CREW_RUN_LIMITS.maxAiRequests). */
  readonly aiRequests: number;
  /** Deep Audit requests made (cap AUDIT_LIMITS.maxChunks). */
  readonly auditRequests: number;
  readonly waitSecondsUsed: number;
  /** Epoch ms the current wait ends, or null. */
  readonly resumeAt: number | null;
  readonly measure: CrewMeasure;
  readonly summary: SummaryCounts | null;
}

/** Every phrase a run state can show. Item and measure notes are picked from here by key. Never the word "fixed" or "valid". */
export const CREW_NOTES = {
  ...QUEUE_NOTES,
  working: 'Working on it.',
  waitApprove: 'Waiting for your Approve.',
  waitApply: 'Waiting for your Apply.',
  waitBusy: 'The free AI is busy. Waiting to try again.',
  keptNoLonger: 'Kept. The re-scan no longer finds the problem.',
  keptByYou: 'Kept: you approved it.',
  keptScanOnly: 'Kept. Re-scanned only, not re-measured.',
  keptMeasured: 'Kept. Re-scanned and re-measured at 375, 768, and 1024 px.',
  undoneStill: 'Undone: the problem was still found after the change.',
  undoneNew: 'Undone: a new problem appeared after the change.',
  undoneLayout: 'Undone: a new layout problem appeared after the change.',
  undoneWorse: 'Undone: the layout got worse at one width.',
  undoneTimeout: 'Undone: the change could not be re-checked in time.',
  rejected: 'Rejected by you. Nothing changed.',
  skippedChecks: 'Skipped: the safety checks did not pass. Nothing changed.',
  skippedNoFix: 'Skipped: a safe automatic fix could not be built here.',
  skippedBusy: 'The free AI stayed busy.',
  skippedSandbox: 'Skipped: the Sandbox closed or changed, so visual fixes stopped.',
  skippedAttempts: 'Skipped: this finding has already had 3 AI fix tries.',
  skippedStopped: 'Skipped: the run was stopped.',
  /** F17.10: Stop on one Screen 4 window; the run goes on for the other windows. */
  skippedWindowStopped: 'Skipped: this window was stopped.',
  failedAnswer: 'The AI answer could not be used.',
  failedNetwork: 'The AI could not be reached.',
  failedRecheck: 'This change could not be re-checked.',
  notTriedQuota: 'Not tried: daily free limit.',
  measureNotRun: 'The Sandbox has not been measured yet.',
  measureOk: 'The Sandbox was measured at 375, 768, and 1024 px.',
  measureScriptsOff: 'Scripts in the Sandbox were switched off for this run (Look only).',
  measureNoPage: 'No previewable HTML page was found, so visual fixes were skipped.',
  measureTimeout: 'Measuring took too long, so visual fixes were skipped.',
  measureFailed: 'Measuring failed, so visual fixes were skipped.',
  autopilotCap: 'Autopilot reached its change limit, so the run continues in Review.',
  autopilotEnded: 'The run is over, so Autopilot cannot be turned on.',
  autopilotOff: 'Autopilot is off, so this change waits for your Approve.',
  noCrewRun: 'No crew run is active, so nothing was applied.',
  notScanned: 'The project has not been scanned, so nothing was applied.',
  targetMissing: 'The finding is no longer in the latest check, so nothing was applied.',
  proposalMismatch: 'The waiting change is not for this item, so nothing was applied.',
  notMeasurable: 'The layout was not measured, so a visual change was not applied.',
  stopNotNewest: 'The run stopped: the change could not be undone because another change was made after it.',
  stopFileChanged: 'The run stopped: the change could not be undone because the file changed since.',
  stopUndoRefused: 'The run stopped: the change could not be undone.',
  stopUnexpected: 'The run stopped: the change could not be checked.',
  runOver: 'The run is over.',
  aiRequestCap: 'The run reached its limit of AI fix requests.',
  auditRequestCap: 'The run reached its limit of Deep Audit requests.',
  aiLineChanged: 'The line the AI pointed to has changed, so it was not tried.',
  keptStill: 'Kept by you. The re-scan still finds the problem.',
  keptByYouGone: 'Kept by you. Measured at 375, 768 and 1024 px: the layout problem is no longer found.',
  keptByYouStill: 'Kept by you. Measured at 375, 768 and 1024 px: the layout problem is still found.',
  keptByYouNew: 'Kept by you. Measured at 375, 768 and 1024 px: a new layout problem appeared.',
  keptByYouTimeout: 'Kept by you. Could not re-measure in time.',
  keptByYouNoMeasure: 'Kept by you. The layout could not be measured here, so it was not re-checked.',
  keptAiFound: 'Kept by you. PatchBay cannot re-check an AI-found problem, so please read the change yourself.',
  skippedNotBuilt: 'Not available in this build step.',
  failedUnexpected: 'This item could not be completed.',
  stopYou: 'The run was stopped. Changes that were kept stay.',
  runUndone: 'The run was undone.',
  stopManual: 'The run stopped: your practice copy was changed outside the run. Changes that were kept stay.',
  measureAlready: 'The Sandbox was already measured at 375, 768, and 1024 px.',
  recheckWords: 'Re-check results use the words "no longer found" and "still found".',
  skippedNotice: 'The AI notice was not accepted.',
  skippedAiBusy: 'Skipped: another AI request was already running.',
  skippedAiCancelled: 'Skipped: the AI request was cancelled.',
  noRecipeWaiting: 'No visual fix is waiting for your Apply.',
  auditSkipMock: 'AI is in practice (mock) mode, so the Deep Audit was skipped.',
  auditSkipConsent: `Tick '${RUN_CONSENT_LABEL}' in the Run panel to allow the Deep Audit.`,
  auditSkipUnavailable: 'The AI is not available here, so the Deep Audit was skipped.',
  auditSkipNoFiles: 'No file could be audited, so the Deep Audit was skipped.',
  auditSkipNotice: 'The AI notice was not accepted, so the Deep Audit was skipped.',
  auditSkipBusy: 'Another AI request was already running, so the Deep Audit was skipped.',
  auditQuota: 'The free daily AI limit was reached, so the Deep Audit stopped early.',
  auditBusy: 'The free AI stayed busy, so one audit window was skipped.',
  auditChunkSkipped: 'One audit window could not be checked and was skipped.',
  auditCapBugs: 'The Deep Audit kept its limit of possible bugs, so it stopped early.',
  quotaPaused: 'The free daily AI limit looks used up. The free fixes above were applied. Try again later or ask again tomorrow.',
  noQuotaPause: 'The run is not paused for the daily limit.',
} as const;

export type CrewNoteKey = keyof typeof CREW_NOTES;

const NOTE_VALUES: ReadonlySet<string> = new Set(Object.values(CREW_NOTES));
export const isCrewNote = (text: string): boolean => NOTE_VALUES.has(text);
const hasNoteKey = (key: string): key is CrewNoteKey => Object.prototype.hasOwnProperty.call(CREW_NOTES, key);

export const TERMINAL_ITEM: ReadonlySet<ItemStatus> = new Set<ItemStatus>(['kept', 'undone', 'rejected', 'skipped', 'failed']);
const ITEM_NEXT: Record<ItemStatus, readonly ItemStatus[]> = {
  queued: ['working', 'skipped'],
  working: ['kept', 'undone', 'rejected', 'skipped', 'failed', 'waiting'],
  waiting: ['working', 'skipped', 'failed'],
  kept: [], undone: [], rejected: [], skipped: [], failed: [],
};
/** Is `from` to `to` a legal item move? Terminal statuses never change. */
export const itemMoveAllowed = (from: ItemStatus, to: ItemStatus): boolean => ITEM_NEXT[from].includes(to);

const RUN_NEXT: Record<CrewRunStatus, readonly CrewRunStatus[]> = {
  measuring: ['auditing', 'running'],
  auditing: ['running', 'paused_quota'],
  running: ['paused_quota'],
  waiting: ['auditing', 'running', 'paused_quota'],
  paused_quota: ['auditing', 'running'],
  stopped: [], finished: [],
};
const isOver = (s: CrewRunState): boolean => s.status === 'stopped' || s.status === 'finished';

const NO_LEFT_OUT: LeftOut = Object.freeze({ total: 0, aiCap: 0, itemCap: 0 });

export interface StartCrewRunInput {
  runId: string;
  /** Default `review`. Autopilot is never the default. */
  mode?: CrewRunMode;
  status?: CrewRunStatus;
  items?: readonly CrewItem[];
  guided?: readonly GuidedItem[];
  leftOut?: LeftOut;
  queueNotes?: readonly string[];
  audit?: CrewAuditInfo | null;
  measure?: CrewMeasure;
  knownIds?: readonly string[];
}

/** A new run state. It starts in `measuring` unless told otherwise, with an empty queue until `setQueue`. */
export function startCrewRunState(input: StartCrewRunInput): CrewRunState {
  const items = input.items ?? [];
  const guided = input.guided ?? [];
  return {
    runId: input.runId,
    mode: input.mode ?? 'review',
    autopilotCapReached: false,
    status: input.status ?? 'measuring',
    waitReturn: 'running',
    quotaHit: false,
    audit: input.audit ?? null,
    items,
    guided,
    leftOut: input.leftOut ?? NO_LEFT_OUT,
    queueNotes: input.queueNotes ?? [],
    knownIds: input.knownIds ?? [...items.map((i) => i.id), ...guided.map((g) => g.id)],
    index: 0,
    autoApplied: 0,
    aiRequests: 0,
    auditRequests: 0,
    waitSecondsUsed: 0,
    resumeAt: null,
    measure: input.measure ?? { done: false, widths: [], note: CREW_NOTES.measureNotRun },
    summary: null,
  };
}

/** Freezes the queue into the state, once, before any item has started. `knownIds` are all finding ids seen at that moment. */
export function setQueue(s: CrewRunState, queue: CrewQueue, knownIds?: readonly string[]): CrewRunState {
  if (isOver(s) || s.items.length > 0 || s.index !== 0) return s;
  return {
    ...s,
    items: queue.items,
    guided: queue.guided,
    leftOut: queue.leftOut,
    queueNotes: queue.notes,
    knownIds: knownIds ?? [...queue.items.map((i) => i.id), ...queue.guided.map((g) => g.id)],
  };
}

export function setStatus(s: CrewRunState, status: CrewRunStatus): CrewRunState {
  if (s.status === status || !RUN_NEXT[s.status].includes(status)) return s;
  return { ...s, status, resumeAt: null, quotaHit: s.quotaHit || status === 'paused_quota' };
}

// ---- the daily-limit stop (R10) -------------------------------------------

/**
 * The run stops for the free daily limit. Only from `running` or `waiting`. Every AI item that has not started stays `queued` with
 * the note "Not tried: daily free limit." (the item the AI stage just skipped for that reason goes back to `queued`). Items that
 * are finished stay as they are. The summary is built now (with the not-tried counts) so the panel can show it.
 */
export function pauseForQuota(s: CrewRunState, laterIds: readonly string[] = []): CrewRunState {
  if (isOver(s) || (s.status !== 'running' && s.status !== 'waiting')) return s;
  const items = s.items.map((i, at) => {
    if (i.stage !== 'ai') return i;
    const justSkipped = at === s.index && i.status === 'skipped' && i.note === CREW_NOTES.notTriedQuota;
    return i.status === 'queued' || justSkipped ? Object.freeze({ ...i, status: 'queued' as const, note: CREW_NOTES.notTriedQuota }) : i;
  });
  const next: CrewRunState = { ...s, status: 'paused_quota', quotaHit: true, resumeAt: null, items: Object.freeze(items) as readonly CrewItem[] };
  return { ...next, summary: buildSummary(next, laterIds) };
}

/**
 * The user pressed Continue. Only from `paused_quota`, so a second press changes nothing (the same object comes back). The AI items
 * that were not tried become ready again, their waits and the run's wait total start from zero, and the run goes to `status`.
 */
export function continueFromQuota(s: CrewRunState, status: 'running' | 'auditing' = 'running'): CrewRunState {
  if (s.status !== 'paused_quota') return s;
  const items = s.items.map((i) => (
    i.stage === 'ai' && i.status === 'queued' && i.note === CREW_NOTES.notTriedQuota
      ? Object.freeze({ ...i, note: i.origin === 'ai' ? QUEUE_NOTES.aiFound : i.skillId === DESIGN_SKILL_ID ? QUEUE_NOTES.design : QUEUE_NOTES.ai, waits: 0 })
      : i
  ));
  return { ...s, status, quotaHit: false, resumeAt: null, waitSecondsUsed: 0, summary: null, items: Object.freeze(items) as readonly CrewItem[] };
}

// ---- mode ----------------------------------------------------------------

/** null = allowed. Once the Autopilot cap was reached, or the run is over, Autopilot cannot come back. */
export function modeRefusal(s: CrewRunState, mode: CrewRunMode): string | null {
  if (mode === 'autopilot') {
    if (s.autopilotCapReached) return CREW_NOTES.autopilotCap;
    if (isOver(s)) return CREW_NOTES.autopilotEnded;
  }
  return null;
}

export function setMode(s: CrewRunState, mode: CrewRunMode): CrewRunState {
  if (s.mode === mode || modeRefusal(s, mode) !== null) return s;
  return { ...s, mode };
}

/** Counts one change applied by Autopilot. At the cap the mode becomes `review` for good. */
export function countAutoApplied(s: CrewRunState, max: number = CREW_RUN_LIMITS.maxAutoApplied): CrewRunState {
  if (s.mode !== 'autopilot' || isOver(s)) return s;
  const autoApplied = s.autoApplied + 1;
  return autoApplied >= max ? { ...s, autoApplied, mode: 'review', autopilotCapReached: true } : { ...s, autoApplied };
}

// ---- items ---------------------------------------------------------------

function replaceItem(s: CrewRunState, id: string, change: (i: CrewItem) => CrewItem | null): CrewRunState {
  const at = s.items.findIndex((i) => i.id === id);
  if (at < 0 || isOver(s)) return s;
  const next = change(s.items[at]!);
  if (next === null) return s;
  const items = s.items.slice();
  items[at] = Object.freeze(next);
  return { ...s, items: Object.freeze(items) as readonly CrewItem[] };
}

/** Moves an item to the line its finding has now (an AI-found bug whose line shifted). Nothing else about the item changes. */
export function setItemLine(s: CrewRunState, id: string, line: number): CrewRunState {
  if (!Number.isInteger(line) || line < 1) return s;
  return replaceItem(s, id, (i) => (i.line === line ? null : { ...i, line }));
}

/** Moves an item along a legal path and sets its note (a CREW_NOTES key). Anything else changes nothing. */
export function markItem(s: CrewRunState, id: string, status: ItemStatus, note: CrewNoteKey): CrewRunState {
  if (!hasNoteKey(note)) return s;
  return replaceItem(s, id, (i) => (itemMoveAllowed(i.status, status) ? { ...i, status, note: CREW_NOTES[note] } : null));
}

/**
 * The AI stage only: an item that Autopilot undid may take its next AI try (`undone` to `working`). Refused (same object) for any other
 * status and once the run is over. Nothing else reopens a finished item.
 */
export function reopenUndone(s: CrewRunState, id: string): CrewRunState {
  return replaceItem(s, id, (i) => (i.status === 'undone' ? { ...i, status: 'working', note: CREW_NOTES.working } : null));
}

/** Counts one AI try (`tries`) or one wait (`waits`) on an item that is not finished. */
export function bumpItem(s: CrewRunState, id: string, counter: 'tries' | 'waits'): CrewRunState {
  return replaceItem(s, id, (i) => (TERMINAL_ITEM.has(i.status) ? null : { ...i, [counter]: i[counter] + 1 }));
}

const RECHECK_RANK: Record<RecheckState, number> = { none: 0, scanned: 1, measured: 2 };
/** Records how far the re-check went. It only moves forward. */
export function setRechecked(s: CrewRunState, id: string, rechecked: RecheckState): CrewRunState {
  return replaceItem(s, id, (i) => (i.status === 'queued' || RECHECK_RANK[rechecked] <= RECHECK_RANK[i.rechecked] ? null : { ...i, rechecked }));
}

export const currentItem = (s: CrewRunState): CrewItem | undefined => s.items[s.index];

/** Moves to the next item. Only when the current item is finished (kept, undone, rejected, skipped, or failed). */
export function advance(s: CrewRunState): CrewRunState {
  const cur = s.items[s.index];
  if (isOver(s) || !cur || !TERMINAL_ITEM.has(cur.status)) return s;
  return { ...s, index: s.index + 1 };
}

// ---- wait, requests, measure, audit --------------------------------------

/** Starts a wait until `resumeAt` (an epoch ms clock time). Only from `running` or `auditing`. `seconds` is added to the run's wait total. */
export function setWait(s: CrewRunState, resumeAt: number, seconds: number): CrewRunState {
  if ((s.status !== 'running' && s.status !== 'auditing') || !Number.isFinite(resumeAt) || !Number.isFinite(seconds) || seconds < 0) return s;
  return { ...s, status: 'waiting', waitReturn: s.status, resumeAt: Math.trunc(resumeAt), waitSecondsUsed: s.waitSecondsUsed + Math.ceil(seconds) };
}

/** Ends a wait and goes back to what the run was doing. */
export function clearWait(s: CrewRunState): CrewRunState {
  if (s.status !== 'waiting') return s;
  return { ...s, status: s.waitReturn, resumeAt: null };
}

/** null = allowed. */
export function aiRequestRefusal(s: CrewRunState, kind: 'fix' | 'audit'): string | null {
  if (isOver(s)) return CREW_NOTES.runOver;
  if (kind === 'fix' && s.aiRequests >= CREW_RUN_LIMITS.maxAiRequests) return CREW_NOTES.aiRequestCap;
  if (kind === 'audit' && s.auditRequests >= AUDIT_LIMITS.maxChunks) return CREW_NOTES.auditRequestCap;
  return null;
}

/** Counts one AI request. Refused (same object) at the cap: 35 fix requests, 12 audit requests. */
export function addAiRequest(s: CrewRunState, kind: 'fix' | 'audit'): CrewRunState {
  if (aiRequestRefusal(s, kind) !== null) return s;
  return kind === 'fix' ? { ...s, aiRequests: s.aiRequests + 1 } : { ...s, auditRequests: s.auditRequests + 1 };
}

const WIDTHS = [375, 768, 1024];
export function setMeasure(s: CrewRunState, done: boolean, note: CrewNoteKey, widths: readonly number[] = done ? WIDTHS : []): CrewRunState {
  if (isOver(s) || !hasNoteKey(note)) return s;
  return { ...s, measure: { done, widths: widths.filter((w) => Number.isFinite(w)).map(Math.trunc).slice(0, 3), note: CREW_NOTES[note] } };
}

const count = (n: number, max = 1_000_000) => (Number.isFinite(n) ? Math.min(max, Math.max(0, Math.trunc(n))) : 0);
/** Replaces the audit progress. Numbers are clamped; `files` are paths only, at most one per audit chunk. */
export function setAudit(s: CrewRunState, audit: CrewAuditInfo | null): CrewRunState {
  if (isOver(s)) return s;
  if (audit === null) return s.audit === null ? s : { ...s, audit: null };
  return {
    ...s,
    audit: {
      enabled: audit.enabled === true,
      chunksTotal: count(audit.chunksTotal, AUDIT_LIMITS.maxChunks),
      chunksDone: count(audit.chunksDone, AUDIT_LIMITS.maxChunks),
      found: count(audit.found, AUDIT_LIMITS.maxAiBugs),
      dropped: count(audit.dropped),
      files: audit.files.slice(0, AUDIT_LIMITS.maxChunks),
      ...(audit.note !== undefined && NOTE_VALUES.has(audit.note) ? { note: audit.note } : {}),
      ...(audit.withheld !== undefined && count(audit.withheld) > 0 ? { withheld: count(audit.withheld) } : {}),
    },
  };
}

// ---- summary and the end of a run ----------------------------------------

/** The counts for the final summary. `laterIds` are the ids of findings found now; those the run did not know at the start count as new. */
export function buildSummary(s: CrewRunState, laterIds: readonly string[] = []): SummaryCounts {
  const by = (st: ItemStatus) => s.items.filter((i) => i.status === st).length;
  const unfinished = s.items.filter((i) => !TERMINAL_ITEM.has(i.status)).length;
  const reasons = new Map<string, number>();
  for (const i of s.items) if (i.status === 'skipped') reasons.set(i.note, (reasons.get(i.note) ?? 0) + 1);
  const skippedReasons = [...reasons.entries()].map(([reason, n]) => ({ reason, count: n })).sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0));
  const known = new Set(s.knownIds);
  return {
    kept: by('kept'),
    undone: by('undone'),
    rejected: by('rejected'),
    skipped: by('skipped'),
    skippedReasons,
    notTriedQuota: s.quotaHit ? unfinished : 0,
    notTried: s.quotaHit ? 0 : unfinished,
    guided: s.guided.length,
    leftOut: s.leftOut.total,
    newSinceStart: new Set(laterIds.filter((id) => !known.has(id))).size,
    reScannedOnly: s.items.filter((i) => i.status === 'kept' && i.rechecked === 'scanned').length,
    measuredAt: s.measure.done ? s.measure.widths : [],
    auditFiles: s.audit?.files.length ?? 0,
    auditFound: s.audit?.found ?? 0,
    auditDropped: s.audit?.dropped ?? 0,
    auditNote: s.audit?.note ?? null,
    auditWithheld: s.audit?.withheld ?? 0,
    autoApplied: s.autoApplied,
    autopilotCapReached: s.autopilotCapReached,
  };
}

/** Plain lines for the summary: fixed text and numbers only. Says "no longer found" and "still found", never "fixed" or "valid". */
export function summaryLines(c: SummaryCounts): string[] {
  const lines = [`Kept: ${c.kept}.`, `Undone: ${c.undone}.`, `Rejected: ${c.rejected}.`, `Skipped: ${c.skipped}.`];
  for (const r of c.skippedReasons) lines.push(`${r.reason} (${r.count})`);
  if (c.notTriedQuota > 0) lines.push(`Not tried (daily free limit): ${c.notTriedQuota}.`);
  if (c.notTried > 0) lines.push(`Not tried (the run was stopped): ${c.notTried}.`);
  lines.push(`Guided (not worked on): ${c.guided}.`);
  if (c.leftOut > 0) lines.push(`Left out by a limit: ${c.leftOut}.`);
  lines.push(`New since the run started: ${c.newSinceStart}.`);
  if (c.reScannedOnly > 0) lines.push(`Re-scanned only, not re-measured: ${c.reScannedOnly}.`);
  if (c.measuredAt.length > 0) lines.push(`Measured at ${c.measuredAt.join(', ')} px.`);
  if (c.auditFiles > 0 || c.auditFound > 0 || c.auditDropped > 0) {
    lines.push(`Deep Audit: ${c.auditFiles} files read, ${c.auditFound} possible bugs found, ${c.auditDropped} dropped because the quote was not found.`);
  }
  if (c.auditWithheld > 0) lines.push(`Deep Audit: ${c.auditWithheld} files were not sent because they hold a likely secret.`);
  if (c.auditNote !== null) lines.push(c.auditNote);
  if (c.autopilotCapReached) lines.push(CREW_NOTES.autopilotCap);
  lines.push(CREW_NOTES.recheckWords);
  return lines;
}

function end(s: CrewRunState, status: 'finished' | 'stopped', laterIds: readonly string[]): CrewRunState {
  if (isOver(s)) return s;
  const done: CrewRunState = { ...s, status, resumeAt: null };
  return { ...done, summary: buildSummary(done, laterIds) };
}

/** The run ended on its own. Builds the summary. */
export function finishRun(s: CrewRunState, laterIds: readonly string[] = []): CrewRunState {
  return end(s, 'finished', laterIds);
}

/** The user stopped the run. Builds the summary. Changes that already passed stay as they are. */
export function stopRunState(s: CrewRunState, laterIds: readonly string[] = []): CrewRunState {
  return end(s, 'stopped', laterIds);
}
