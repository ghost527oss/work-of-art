// @node: F14.7 (3B-2 F13.7: a Design upgrade is judged by "nothing got worse", with no target problem of its own)
// @node: F14.9 (undoRecipeEntry: the recipe stage's own undo of its newest entry)
// Autopilot's one change (3B-3, design 7): apply the waiting proposal through the Approve code, re-scan, re-measure when it
// applies, then keep the change or undo it. Every outside thing (the Sandbox measure, the clock, ids, timers) is injected, so the
// run controller (A8) and the tests pass fakes. It never throws, never leaves a half-done change, and the AI has no way in:
// only the app's own controller calls it.
// Privacy: the Log gets fixed phrases, paths, and numbers only. No file text, quote, or AI text.
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import type { CrewItem, RecheckState } from '../engine/crewQueue';
import { decideKeep, visualKeysOf, visualTargetIn, visualValuesOf, type FileFinding, type KeepItem, type KeepReason } from '../engine/runVerify';
import { mergedFindings } from '../engine/scanView';
import { DESIGN_SKILL_ID } from '../skillbook/scanSkills';
import { problemKey } from '../preview/recipes';
import { countAutoApplied, markItem, setRechecked, CREW_NOTES, type CrewNoteKey, type CrewRunState } from './crewRunState';
import { withLog, type Store, type StudioState } from './useStudioStore';
import { autoApproveProposal, undoEntryForRun, type UndoEntryCode } from './workActions';

/** The three preview widths of a re-measure (the 3B-1 check). */
export const RECHECK_WIDTHS: readonly number[] = [375, 768, 1024];

export interface MeasureOutcome {
  status: 'done' | 'timeout' | 'unavailable';
  /** The problem keys of the measured layout (see `visualKeysOf`), or null when nothing was measured. */
  visualKeys: Set<string> | null;
  /** The measured size of each problem (see `visualValuesOf`), when known. Used only to judge a Design upgrade. */
  visualValues?: ReadonlyMap<string, number> | null;
}

export interface AutoApplyDeps {
  /** Re-measures the preview at these widths. May reject; a rejection counts as "could not be measured". */
  measure(widths: number[]): Promise<MeasureOutcome>;
  /** Is the Sandbox measurable right now? */
  canMeasure(): boolean;
  now(): number;
  /** New ids for History entries (the same source the Approve command uses). */
  newId(): string;
  /** Time allowed for the re-measure. Default: CREW_RUN_LIMITS.recheckTimeoutMs. */
  timeoutMs?: number;
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(handle: unknown): void;
  /**
   * True once the run was stopped. A re-measure that was cut short by Stop counts as timed out: the change is undone (if it is still the
   * newest entry), so Stop never leaves a change nobody re-checked (A14 review fix 5).
   */
  aborted?(): boolean;
}

export interface AutoApplyInput {
  store: Store<StudioState>;
  deps: AutoApplyDeps;
  item: CrewItem;
  /** When given, the waiting proposal must have this id. */
  proposalId?: string;
}

/**
 * - `kept`: applied and re-checked; the item is marked `kept` and counted.
 * - `undone`: applied, failed the re-check, undone; the item is marked `undone`.
 * - `skipped`: nothing was applied or changed; `text` is the plain reason. The item is left for the controller to mark.
 * - `stop`: the run must stop with `text` (a change could not be undone, or something unexpected happened).
 */
export interface AutoApplyResult {
  kind: 'kept' | 'undone' | 'skipped' | 'stop';
  text: string;
  rechecked: RecheckState;
  /** True when this change was the one that reached the Autopilot cap (the mode is now Review). */
  capReached?: boolean;
}

const STOP_NOTE: Record<UndoEntryCode, CrewNoteKey> = {
  no_snapshot: 'stopUndoRefused', nothing: 'stopUndoRefused', proposal: 'stopUndoRefused', pause_first: 'stopUndoRefused',
  not_newest: 'stopNotNewest', hash: 'stopFileChanged',
};

const UNDONE_NOTE: Record<KeepReason, CrewNoteKey> = {
  still_found: 'undoneStill', new_problem: 'undoneNew', new_layout: 'undoneLayout', worse_width: 'undoneWorse', timeout: 'undoneTimeout',
  no_longer_found: 'undoneStill', review_required: 'undoneStill',
};

export const AUTO_APPLY_LOG = {
  kept: 'crew_item_kept',
  undone: 'crew_item_undone',
  autopilotOff: 'crew_autopilot_off',
  stopped: 'crew_item_stopped',
} as const;
export const AUTOPILOT_OFF_LINE = 'Autopilot reached its change limit; the run continues in Review.';

/**
 * The recipe stage's undo of ITS OWN newest entry (the recipe controller's `undoEntry` service). It is `undoEntryForRun`: only the
 * newest entry with this id, with the single Undo's checks; a refusal returns the same state and changes nothing.
 */
export function undoRecipeEntry(state: StudioState, entryId: string, ctx: { now: number; mode: 'self_editing' | 'automation'; newId: () => string }): StudioState {
  const r = undoEntryForRun(state, entryId, ctx);
  return r.ok ? r.state : state;
}

/** The target of a keep-or-undo decision. The queue is frozen, so a line can be out of date after an earlier change: the live finding knows where the target is now. */
export function keepTargetOf(state: StudioState, item: CrewItem, findingId: string | undefined): KeepItem {
  const live = mergedFindings(state).find((f) => f.id === (findingId ?? item.id))
    ?? mergedFindings(state).find((f) => f.skillId === item.skillId && f.path === item.path && f.firstLine === item.line);
  return {
    origin: item.origin, skillId: item.skillId, path: live?.path ?? item.path, line: live?.firstLine ?? item.line,
    ...(item.origin === 'measured' && live ? { problemKey: problemKey(live) } : {}),
  };
}

export const isHtmlOrCss = (path: string): boolean => /\.(?:html?|css)$/i.test(path);

function log(store: Store<StudioState>, now: number, action: string, status: 'verified' | 'undone' | 'info' | 'failed', message: string, paths: string[] = []): void {
  store.update((s) => ({ ...s, ...withLog(s, now, { action, status, message, affectedPaths: paths }) }));
}

/** Changes the run state only while it is still the run this call started in. */
function updateCrew(store: Store<StudioState>, runId: string, change: (c: CrewRunState) => CrewRunState): void {
  store.update((s) => (s.crewRun && s.crewRun.runId === runId ? { ...s, crewRun: change(s.crewRun) } : s));
}

/** The offline scan findings of one file, by skill and line. */
export function scanFindingsOf(state: StudioState, path: string): FileFinding[] {
  return (state.scan.result?.findings ?? []).filter((f) => f.path === path).map((f) => ({ skillId: f.skillId, firstLine: f.firstLine }));
}

/** The measured keys of the latest finished three-width check, or null. */
export function currentKeys(state: StudioState): Set<string> | null {
  const l = state.preview.layout;
  return l.status === 'done' && RECHECK_WIDTHS.every((w) => l.widths.includes(w)) ? visualKeysOf(l.findings) : null;
}

/** The measured sizes of the latest finished three-width check, or null. */
export function currentValues(state: StudioState): ReadonlyMap<string, number> | null {
  const l = state.preview.layout;
  return l.status === 'done' && RECHECK_WIDTHS.every((w) => l.widths.includes(w)) ? visualValuesOf(l.findings) : null;
}

/** Waits for the re-measure, but never longer than `timeoutMs`. A rejection or a timeout is "not measured". Clears its timer. */
async function measureWithTimeout(deps: AutoApplyDeps): Promise<{ keys: Set<string>; values: ReadonlyMap<string, number> | null } | null> {
  const set = deps.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clear = deps.clearTimer ?? ((h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>));
  const limit = deps.timeoutMs ?? CREW_RUN_LIMITS.recheckTimeoutMs;
  let handle: unknown;
  try {
    const timeout = new Promise<null>((resolve) => { handle = set(() => resolve(null), limit); });
    const measured = (async (): Promise<{ keys: Set<string>; values: ReadonlyMap<string, number> | null } | null> => {
      try {
        const r = await deps.measure(RECHECK_WIDTHS.slice());
        return r && r.status === 'done' && r.visualKeys instanceof Set ? { keys: r.visualKeys, values: r.visualValues ?? null } : null;
      } catch {
        return null;
      }
    })();
    return await Promise.race([measured, timeout]);
  } finally {
    clear(handle);
  }
}

const skipped = (text: string): AutoApplyResult => ({ kind: 'skipped', text, rechecked: 'none' });

/** Applies the waiting proposal for `item`, re-checks it, and keeps or undoes it. Never throws. */
export async function runAutoApply(input: AutoApplyInput): Promise<AutoApplyResult> {
  const progress: { entryId?: string; decided: boolean } = { decided: false };
  try {
    return await apply(input, progress);
  } catch {
    // Never leave a change behind without a decision: undo it if it is still the newest, then stop the run.
    try {
      if (progress.entryId !== undefined && !progress.decided) {
        const u = undoEntryForRun(input.store.getState(), progress.entryId, { now: input.deps.now(), mode: 'automation', newId: input.deps.newId });
        if (u.ok) input.store.setState(u.state);
      }
    } catch { /* the run stops either way */ }
    return { kind: 'stop', text: CREW_NOTES.stopUnexpected, rechecked: 'none' };
  }
}

async function apply({ store, deps, item, proposalId }: AutoApplyInput, progress: { entryId?: string; decided: boolean }): Promise<AutoApplyResult> {
  // ---- 1. Is this change allowed to be applied by the app? -------------------------------------------------------------
  if (item.origin === 'ai') return skipped(CREW_NOTES.aiFound);
  const state = store.getState();
  const crew = state.crewRun;
  if (!crew || crew.status === 'stopped' || crew.status === 'finished') return skipped(CREW_NOTES.noCrewRun);
  if (crew.mode !== 'autopilot') return skipped(CREW_NOTES.autopilotOff);
  const runId = crew.runId;
  const proposal = state.work.proposal;
  if (!proposal) return skipped('No proposal is waiting.');
  if (proposalId !== undefined && proposal.id !== proposalId) return skipped(CREW_NOTES.proposalMismatch);
  if (state.scan.status !== 'done' || !state.scan.result) return skipped(CREW_NOTES.notScanned);

  const kind = item.origin === 'measured' ? 'visual' : 'scan';
  const changedPath = proposal.path;
  const target = keepTargetOf(state, item, proposal.findingId);

  const wantsMeasure = isHtmlOrCss(changedPath) && deps.canMeasure();
  const beforeKeys = wantsMeasure ? currentKeys(state) : null;
  const beforeValues = wantsMeasure ? currentValues(state) : null;
  const beforeFindings = scanFindingsOf(state, changedPath);
  if (kind === 'scan') {
    if (target.path !== changedPath) return skipped(CREW_NOTES.proposalMismatch);
    if (!beforeFindings.some((f) => f.skillId === target.skillId && f.firstLine === target.line)) return skipped(CREW_NOTES.targetMissing);
  } else {
    if (beforeKeys === null) return skipped(CREW_NOTES.notMeasurable);
    // A Design upgrade has no problem of its own to look for: it is judged only by "nothing got worse at any width" (R9.8).
    if (item.skillId !== DESIGN_SKILL_ID && !visualTargetIn(beforeKeys, target)) return skipped(CREW_NOTES.targetMissing);
  }

  // ---- 2. Apply through the Approve code. A refusal changes nothing. ----------------------------------------------------
  const diff = proposal.diff;
  const approved = autoApproveProposal(state, { now: deps.now(), mode: 'automation', newId: deps.newId });
  if (!approved.ok) return skipped(approved.reason);
  store.setState(approved.state);
  progress.entryId = approved.entryId;
  updateCrew(store, runId, (c) => markItem(c, item.id, 'working', 'working'));

  // ---- 3. Re-scan happened inside Approve. Re-measure when it applies. -------------------------------------------------
  let afterKeys: Set<string> | null = null;
  let afterValues: ReadonlyMap<string, number> | null = null;
  if (wantsMeasure) {
    const r = await measureWithTimeout(deps);
    afterKeys = r ? r.keys : null;
    afterValues = r ? r.values : null;
  }
  const measured = afterKeys !== null;
  const cutShort = wantsMeasure && !measured && deps.aborted?.() === true;
  const rechecked: RecheckState = measured && (kind === 'visual' || beforeKeys !== null) ? 'measured' : 'scanned';

  // ---- 4. Decide. A scan that is gone, or a visual item that was not measured, is never kept. ---------------------------
  const now = store.getState();
  const scanOk = now.scan.status === 'done' && now.scan.result !== null;
  const decision = decideKeep({
    item: target,
    diff,
    kind,
    before: { findingsInFile: beforeFindings, visualKeys: beforeKeys, visualValues: beforeValues },
    after: { findingsInFile: scanFindingsOf(now, changedPath), visualKeys: afterKeys, visualValues: afterValues, timedOut: !scanOk || (kind === 'visual' && !measured) || cutShort },
  });
  progress.decided = true;

  const at = () => deps.now();
  if (decision.keep) {
    let capReached = false;
    const note: CrewNoteKey = rechecked === 'measured' ? 'keptMeasured' : isHtmlOrCss(changedPath) ? 'keptScanOnly' : 'keptNoLonger';
    updateCrew(store, runId, (c) => {
      const marked = countAutoApplied(setRechecked(markItem(c, item.id, 'kept', note), item.id, rechecked));
      capReached = marked.autopilotCapReached && !c.autopilotCapReached;
      return marked;
    });
    log(store, at(), AUTO_APPLY_LOG.kept, 'verified', `Kept the change to ${changedPath}. Re-check: ${decision.text}.`, [changedPath]);
    if (capReached) log(store, at(), AUTO_APPLY_LOG.autopilotOff, 'info', AUTOPILOT_OFF_LINE);
    return { kind: 'kept', text: decision.text, rechecked, ...(capReached ? { capReached: true } : {}) };
  }

  // ---- 5. Undo only that change, and only if it is still the newest. -------------------------------------------------
  const undo = undoEntryForRun(store.getState(), approved.entryId, { now: at(), mode: 'automation', newId: deps.newId });
  if (!undo.ok) {
    const text = CREW_NOTES[STOP_NOTE[undo.reason]];
    log(store, at(), AUTO_APPLY_LOG.stopped, 'failed', text, [changedPath]);
    return { kind: 'stop', text, rechecked };
  }
  store.setState(undo.state);
  updateCrew(store, runId, (c) => setRechecked(markItem(c, item.id, 'undone', UNDONE_NOTE[decision.reason]), item.id, rechecked));
  log(store, at(), AUTO_APPLY_LOG.undone, 'undone', `Undid the change to ${changedPath}. Re-check: ${decision.text}.`, [changedPath]);
  return { kind: 'undone', text: decision.text, rechecked };
}
