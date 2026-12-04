// @node: F14.8 (3B-2 F13.7: the optional Design upgrade item of a run)
// @node: F14.9 (StageContext.aiLive and codeConsent; the hook's default AI stage handler and eligibility)
// @node: F14.9 (recipe stage seams: StageContext.awaitDecision, ownChanges, halt; applyRecipe and rejectRecipe; ui.recipeWaiting)
// @node: F14.10 (Deep Audit stage, wait and resume on a rate limit, paused_quota and Continue, a bounded loop)
// @node: F14.11 (the run bookmark: saved after each item and each wait, cleared when the run ends; Resume run through `resumeFrom`)
// The crew run controller (3B-3, design 6): auto-measure at Start, the free-fix stage, Review, Autopilot, Stop, and dispose.
// It owns the loop over the frozen queue and every timer, store subscription, and abort handle it makes. Everything outside
// (the store, the clock, ids, the Sandbox hooks, the file text, the recipe and AI stages, live or mock AI) is injected, so tests
// pass fakes and a fake clock. A9 and A10 fill `stageHandlers` (recipe, AI) and the real predicates; this file never changes for them.
// Privacy: the Log gets fixed phrases, paths, run ids, and counts only. No file text, quote, diff, question, or AI text.
// Only this controller applies a change. The AI has no way to approve, reject, undo, stop, or switch the mode.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { crewPreview, previewHandle, waitForStore, type CrewPreviewHooks, type StoreWait } from '../edit/previewHandle';
import { buildCrewQueue, GUIDED_REASONS, type AiEligibility, type CrewItem } from '../engine/crewQueue';
import type { AuditChunk } from '../engine/audit/auditRank';
import { planWait } from '../engine/waitPlan';
import { practiceContent } from '../engine/practiceScript';
import { decideKeep, visualKeysOf, visualValuesOf, type KeepReason } from '../engine/runVerify';
import type { Finding } from '../engine/scanFindingTypes';
import { crewStartState, mergedFindings } from '../engine/scanView';
import { findingsInAreas, windowsOfFindings } from '../engine/areaBugs';
import { applyCorrections } from '../engine/understandingView';
import type { AreaId } from '../store/shellView';
import { isTemplateId, type TemplateId } from '../config/knowledgeLimits';
import { DESIGN_NOTES, designFinding, designTarget, templateIdOfDesignItem } from '../engine/designTarget';
import { currentKeys, isHtmlOrCss, keepTargetOf, runAutoApply, scanFindingsOf, type AutoApplyDeps, type AutoApplyResult, type MeasureOutcome } from '../store/autoApply';
import {
  advance, bumpItem, clearWait, continueFromQuota, CREW_NOTES, currentItem, finishRun, markItem, modeRefusal, pauseForQuota, setAudit, setMeasure,
  setMode as setCrewMode, setQueue, setRechecked, setStatus, setWait, startCrewRunState, stopRunState, TERMINAL_ITEM,
  type CrewNoteKey, type CrewRunMode, type CrewRunState,
} from '../store/crewRunState';
import { buildBookmark, browserRunPort, type RunBookmarkPort } from '../store/runStorage';
import { orderByRemaining, restrictToRemaining, resumeNotes, type ResumeFrom } from '../store/runResume';
import { createStore, studioStore, useStudioStore, withLog, type Store, type StudioState } from '../store/useStudioStore';
import { crewProposalFor, proposeQueueFix, runCommand } from '../store/workActions';
import { clearAiFindings } from '../store/auditSlice';
import { decideProposal, finishQueueRun, isActive, startQueueRun, type HistoryEntry } from '../store/workSlice';
import { repoKeyOf } from '../store/workStorage';
import { makeAiEligible } from '../engine/crewEligibility';
import { makeRecipeAvailable } from '../engine/crewRecipes';
import { createAiStageHandler, type OnRateLimited, type RateLimitedDecision } from './crewAiStage';
import { auditWithheldCount, planAudit, runAuditChunks, type AuditStageCtx } from './crewAuditStage';
import { createRecipeStageHandler } from './crewRecipeStage';
import type { AssistantUiState, SendInput } from './useAssistant';
import { layoutStore } from './useLayout';
import type { ApiError } from '../types/contracts';

export interface CrewClock {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

/** What a stage handler returns. `note` is a key of CREW_NOTES, so no free text can enter. */
export interface StageOutcome {
  status: 'kept' | 'undone' | 'rejected' | 'skipped' | 'failed';
  note: CrewNoteKey;
}

/** What the controller hands to a stage handler (the recipe stage of A9, the AI stage of A9 and A10). */
export interface StageContext {
  readonly runId: string;
  /** The item as it was when the stage started. Read the live one from `store` when you need its newest status. */
  readonly item: CrewItem;
  readonly store: Store<StudioState>;
  readonly clock: CrewClock;
  readonly preview: CrewPreviewHooks;
  /** Aborted when the run is stopped or the controller is disposed. */
  readonly signal: AbortSignal;
  /** The code-lines consent tick the caller passed to `start` (without it nothing goes to the AI). */
  readonly codeConsent: boolean;
  /** AI_MODE is live and the providers are ready, right now. */
  aiLive(): boolean;
  newId(): string;
  /** The run's mode right now. It can change while a stage works (the user may switch Autopilot on or off). */
  mode(): CrewRunMode;
  /** False once the run was stopped or disposed. A stage must stop starting new work then. */
  alive(): boolean;
  /** Waits on the controller's clock. Resolves `true` when the time passed and `false` when the run was stopped. */
  sleep(ms: number): Promise<boolean>;
  /**
   * After the stage made the ONE waiting proposal (`createProposal`): Review waits for Approve or Reject; Autopilot applies it with
   * the keep-or-undo check (never for an AI-found bug, which always waits for Approve). Marks the item and logs it.
   */
  settleProposal(proposalId: string): Promise<StageOutcome>;
  /**
   * Review's "Apply / Not now" wait for a recipe item: resolves `apply` (the user pressed Apply), `reject` (Not now), or `stop` (the run
   * was stopped or disposed). While it waits, `ui.recipeWaiting` holds the item id. Only one item can wait at a time.
   */
  awaitDecision(itemId: string): Promise<'apply' | 'reject' | 'stop'>;
  /**
   * While `true`, the run accepts exactly the History moves a recipe makes (one new entry stamped with this run, or the undo of the newest
   * one) as its own, instead of stopping for "your practice copy was changed outside the run". Set `false` when the recipe is finished.
   */
  ownChanges(on: boolean): void;
  /** Ends the run now with a fixed note (for a change that could not be undone). The caller must not touch the store after this. */
  halt(note: CrewNoteKey): void;
  /**
   * After a rate limit (429) for THIS item: plans the wait (`planWait`), shows the countdown, and waits on the controller's clock
   * (a timer only checks the clock; `visibilitychange` checks at once). Returns `retry` once the wait is over (no try was used),
   * `skip` (too many waits, or the run was stopped), or `quota` (the daily limit: the run will pause). Stop clears the timer and the listener.
   */
  waitForRateLimit(error: ApiError): Promise<RateLimitedDecision>;
}

/** A stage handler leaves the item finished (through `settleProposal`) or returns the outcome for the controller to apply. A throw marks the item failed. */
export type StageHandler = (ctx: StageContext) => Promise<StageOutcome | void>;
export interface StageHandlers { recipe: StageHandler; ai: StageHandler }

/** The handlers of this build step: every recipe and AI item is skipped with a fixed phrase. A9 replaces them. */
export const DEFAULT_STAGE_HANDLERS: StageHandlers = {
  recipe: async () => ({ status: 'skipped', note: 'skippedNotBuilt' }),
  ai: async () => ({ status: 'skipped', note: 'skippedNotBuilt' }),
};

/** The `visibilitychange` listener, injectable so tests can fire it. The default uses the real `document`. */
export interface VisibilityHook {
  add(listener: () => void): void;
  remove(listener: () => void): void;
}

/** The AI stage's rate-limit seam, wired to the controller's wait: the item waits, then tries again, skips, or the run pauses. */
export const waitingRateLimitSeam: OnRateLimited = (error, _item, ctx) => ctx.waitForRateLimit(error);

export interface CrewRunDeps {
  store: Store<StudioState>;
  clock: CrewClock;
  /** Wakes a wait up when the tab becomes visible. */
  visibility: VisibilityHook;
  /** Sends one queue-owned request for the Deep Audit (the assistant's `send`). Absent: the audit is skipped. */
  sendAI?: (input: SendInput) => string | null;
  newId(): string;
  /** The Sandbox hooks (A8 item 1). Default: the ones the mounted panel publishes. */
  preview: CrewPreviewHooks;
  /** The practice copy of a file (the content a fix is built against). */
  contentOf(path: string): string | undefined;
  /** A free recipe exists for this visual finding. A9 supplies the real one. */
  recipeAvailable(f: Finding): boolean;
  /** May this finding go to the AI (R7.1)? A reason must be one of GUIDED_REASONS. A9 supplies the real one. */
  aiEligible(f: Finding): AiEligibility;
  /** AI_MODE is live and the providers are ready. */
  aiLive(): boolean;
  /** The Edit panel is open. */
  selfEditing(): boolean;
  /** Cancels a pending AI request (the `cancel_ai` effect of Stop). */
  cancelAI(): void;
  stageHandlers: StageHandlers;
  /** The run bookmark (patchbay.run.v1): save, clear, load. The default does nothing; the hook passes the real one over the browser's storage. */
  bookmark: RunBookmarkPort;
  /** The key of the loaded repository (the same key as the saved work record), or null when none is loaded. */
  repoKey(): string | null;
}

export type CrewRunDepsInput = Partial<CrewRunDeps>;

export interface StartOptions {
  mode?: 'review' | 'autopilot';
  /** Needed with `mode: 'autopilot'`: the caller shows the confirmation sentence and passes `true` after the click. */
  confirmed?: boolean;
  /** The Deep Audit tick. The audit runs only in live mode with `codeConsent` (R16.1); otherwise it is skipped with a plain reason. */
  deepAudit?: boolean;
  /** The code-lines consent tick of 3A, read by the caller. Without it every AI item is skipped with a plain reason. */
  codeConsent?: boolean;
  /**
   * A11: continue an earlier run with the same run id. The run always starts in Review and measures again. With `remainingIds`
   * the queue is built from the fresh scan, only for those ids, in that order; an id that is gone is counted in the notes, and
   * AI-found bugs of the earlier run are not restored. `resumeAt` in the future makes the run wait until then.
   */
  resumeFrom?: ResumeFrom;
  /**
   * 3B-2: one optional Design upgrade item (a template id). It is the LAST item of the queue, counts as one of the AI items, needs live AI
   * and the code-lines consent, and is judged by the three-width re-measure like a visual fix. An unknown id is ignored.
   */
  design?: { templateId: string };
  /**
   * F17.10 (E1): work only on the findings of these Screen 4 windows (each finding counts in every window it belongs to,
   * as the window counts do). The Design upgrade item is kept only with `frontend`. `[]` is refused. A resumed run needs none.
   */
  areas?: readonly AreaId[];
  /**
   * F17.10 (Q8, option a): the windows still wanted, read before each item. An item none of whose windows is still wanted is
   * skipped ("Skipped: this window was stopped."), so Stop on one window leaves the others running. Only read with `areas`.
   */
  areasNow?: () => readonly AreaId[];
}

/** F17.10 (E2): Stop and Save keeps the run bookmark, so Resume run can offer the rest. */
export interface StopOptions { keepBookmark?: boolean }

export interface ActionResult { ok: boolean; reason?: string }

export interface CrewRunUi {
  /** A plain sentence about why the last run stopped, or null. */
  stopReason: string | null;
  deepAuditRequested: boolean;
  /** The id of the recipe item that waits for your Apply (Review), or null. */
  recipeWaiting: string | null;
}

export interface CrewRunController {
  start(opts?: StartOptions): Promise<ActionResult>;
  setMode(mode: CrewRunMode, opts?: { confirmed?: boolean }): ActionResult;
  /** Review: the user pressed **Apply** on the recipe item that waits (`ui.recipeWaiting`). */
  applyRecipe(itemId: string): ActionResult;
  /** Review: the user pressed **Not now** on the recipe item that waits. The item becomes `rejected` and nothing changes. */
  rejectRecipe(itemId: string): ActionResult;
  /** The **Continue** button after the daily limit (`crewRun.status === 'paused_quota'`): once per stop. Re-opens the AI items that were not tried. */
  continueAfterQuota(): ActionResult;
  stop(opts?: StopOptions): void;
  dispose(): void;
  getState(): { runId: string | null; active: boolean; stopReason: string | null; crew: CrewRunState | null };
  /** Resolves when the loop of the current run has ended (finished, stopped, or disposed). */
  idle(): Promise<void>;
  ui: Store<CrewRunUi>;
}

const RUN_ID = /^[a-z0-9-]{1,40}$/;
const FULL_WIDTHS = [375, 768, 1024];
let idSeq = 0;

function realVisibility(): VisibilityHook {
  return {
    add: (fn) => { if (typeof document !== 'undefined') document.addEventListener('visibilitychange', fn); },
    remove: (fn) => { if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', fn); },
  };
}

function realClock(): CrewClock {
  return { now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
}

/** Review keeps a visual change you approved; only the words come from the keep decision (fixed phrases, no undo). */
const KEPT_BY_YOU: Record<KeepReason, { note: CrewNoteKey; phrase: string }> = {
  no_longer_found: { note: 'keptByYouGone', phrase: 'no longer found' },
  still_found: { note: 'keptByYouStill', phrase: 'still found' },
  new_problem: { note: 'keptByYouNew', phrase: 'a new problem appeared' },
  new_layout: { note: 'keptByYouNew', phrase: 'a new layout problem appeared' },
  worse_width: { note: 'keptByYouNew', phrase: 'a new layout problem appeared' },
  timeout: { note: 'keptByYouTimeout', phrase: 'could not be re-measured in time' },
  review_required: { note: 'keptByYouTimeout', phrase: 'could not be re-measured in time' },
};

/** No bookmark: nothing is saved or cleared (the default for a controller made without storage). */
const NO_BOOKMARK: RunBookmarkPort = { save: () => ({ ok: true }), clear: () => undefined, load: () => null, present: () => false };

const noteKeyFor = (text: string, fallback: CrewNoteKey): CrewNoteKey => {
  for (const k of Object.keys(CREW_NOTES) as CrewNoteKey[]) if (CREW_NOTES[k] === text) return k;
  return fallback;
};

const newRunId = (raw: string): string => {
  const clean = `r-${raw.toLowerCase().replace(/[^a-z0-9-]/g, '-')}`.slice(0, 40);
  return RUN_ID.test(clean) ? clean : `r-${Date.now().toString(36)}`;
};

type Interrupt = { kind: 'stop' | 'external' | 'manual' | 'autostop' | 'undone' | 'error'; note: CrewNoteKey };

interface Seen { applied: HistoryEntry[]; undone: HistoryEntry[]; proposalId: string | null }

export function createCrewRunController(input: CrewRunDepsInput & { ui?: Store<CrewRunUi> } = {}): CrewRunController {
  const store = input.store ?? studioStore;
  const clock = input.clock ?? realClock();
  const deps: CrewRunDeps = {
    store,
    clock,
    visibility: input.visibility ?? realVisibility(),
    ...(input.sendAI ? { sendAI: input.sendAI } : {}),
    newId: input.newId ?? (() => `${Date.now().toString(36)}${(++idSeq).toString(36)}`),
    preview: input.preview ?? crewPreview,
    contentOf: input.contentOf ?? ((path) => { const s = store.getState(); return s.snapshot ? practiceContent(s.snapshot, s.work.applied, path) : undefined; }),
    recipeAvailable: input.recipeAvailable ?? (() => false),
    aiEligible: input.aiEligible ?? (() => ({ ok: false, reason: GUIDED_REASONS.noOneFileFix })),
    aiLive: input.aiLive ?? (() => false),
    selfEditing: input.selfEditing ?? (() => layoutStore.getState().openPanel === 'edit'),
    cancelAI: input.cancelAI ?? (() => undefined),
    stageHandlers: input.stageHandlers ?? DEFAULT_STAGE_HANDLERS,
    bookmark: input.bookmark ?? NO_BOOKMARK,
    repoKey: input.repoKey ?? (() => { const snap = store.getState().snapshot; return snap ? repoKeyOf(snap) : null; }),
  };
  const ui = input.ui ?? createStore<CrewRunUi>({ stopReason: null, deepAuditRequested: false, recipeWaiting: null });

  let disposed = false;
  let phase: 'idle' | 'running' | 'ended' = 'idle';
  let runId: string | null = null;
  let loop: Promise<void> = Promise.resolve();
  /** True while a loop (`drive` or `driveAfterContinue`) is working. A paused run (daily limit) has no loop. */
  let loopRunning = false;
  let interrupt: Interrupt | null = null;
  let finalized = false;
  let inAuto = false;
  let recipeOwn = false;
  let decision: { itemId: string; settle(value: 'apply' | 'reject' | 'stop'): void } | null = null;
  let abort = new AbortController();
  let codeConsent = false;
  /** F17.10: each queued finding's windows, and the windows still wanted (null: the run is not limited to windows). */
  let windowsOf: Map<string, ReadonlySet<AreaId>> | null = null;
  let areasNow: (() => readonly AreaId[]) | null = null;
  /** F17.10 (E2): this stop keeps the bookmark. */
  let keepOnStop = false;
  /** A stage hit the daily limit while it worked on an item: the loop pauses the run after the item. */
  let quotaRequested = false;
  /** The Deep Audit hit the daily limit: the run goes on with the free items and pauses before the first AI item. */
  let quotaPending = false;
  /** The first-live-request notice was not accepted during the audit: every AI item is skipped. */
  let noticeDeclined = false;
  /** Audit windows that were not finished (the daily limit cut the audit). Continue runs them first. */
  let pendingChunks: AuditChunk[] = [];
  /** The flags saved in the bookmark (never the mode). */
  let flagDeepAudit = false;
  /** "Run bookmark could not be saved." is logged once per run. */
  let bookmarkFailLogged = false;
  let unsub: (() => void) | null = null;
  let seen: Seen = { applied: [], undone: [], proposalId: null };
  let waiting: { proposalId: string; path: string } | null = null;
  const waits = new Set<StoreWait>();
  const sleepers = new Set<() => void>();
  const timers = new Set<unknown>();
  const autoTimers = new Map<unknown, () => void>();

  const ctx = () => ({ now: clock.now(), mode: 'automation' as const, newId: deps.newId });
  const log = (action: string, status: 'info' | 'applied' | 'verified' | 'undone' | 'rejected' | 'proposed' | 'failed', message: string, paths: string[] = []): void =>
    store.update((s) => ({ ...s, ...withLog(s, clock.now(), { action, status, message, affectedPaths: paths }) }));
  const ours = (s: StudioState): CrewRunState | null => (s.crewRun && s.crewRun.runId === runId ? s.crewRun : null);
  const updateCrew = (change: (c: CrewRunState) => CrewRunState): void =>
    store.update((s) => { const c = ours(s); if (!c) return s; const n = change(c); return n === c ? s : { ...s, crewRun: n }; });
  const mark = (id: string, status: CrewItem['status'], note: CrewNoteKey): void => updateCrew((c) => markItem(c, id, status, note));
  const itemNow = (id: string): CrewItem | undefined => ours(store.getState())?.items.find((i) => i.id === id);

  // ---- the run bookmark (R17) --------------------------------------------------------------------------------------------

  /**
   * Saves the bookmark: ids and numbers only, never the mode. Once the queue is frozen it is written after each finished item, at each
   * wait, and at each pause for the daily limit. A save that fails (blocked, full, too big, secret-like) is skipped: ONE Log line per run.
   */
  function saveBookmark(): void {
    if (finalized || disposed || runId === null) return;
    const s = store.getState();
    const crew = ours(s);
    if (!crew || crew.items.length === 0 || crew.status === 'stopped' || crew.status === 'finished') return;
    let ok = false;
    try {
      const key = deps.repoKey();
      if (key !== null) {
        ok = deps.bookmark.save(buildBookmark({ runId, repoKey: key, state: crew, work: s.work, now: clock.now(), flags: { deepAudit: flagDeepAudit, codeConsent } })).ok;
      } else {
        ok = true; // no repository: there is nothing to bookmark
      }
    } catch {
      ok = false;
    }
    if (!ok && !bookmarkFailLogged) {
      bookmarkFailLogged = true;
      log('crew_bookmark_failed', 'info', 'Run bookmark could not be saved.');
    }
  }

  function clearBookmark(): void {
    try { deps.bookmark.clear(); } catch { /* blocked */ }
  }

  // ---- interrupts, waits, and cleanup ------------------------------------------------------------------------------

  const interrupted = (): boolean => interrupt !== null || finalized || disposed;

  function cancelWaiters(): void {
    for (const w of [...waits]) w.cancel();
    waits.clear();
    for (const cancel of [...sleepers]) cancel();
    sleepers.clear();
    for (const t of [...timers]) clock.clearTimer(t);
    timers.clear();
    // An Autopilot re-check that is still measuring counts as timed out NOW (its timer is cleared and fired), so Stop does not wait for it:
    // the change is undone if it is still the newest entry, and nothing half done is left.
    for (const [h, fn] of [...autoTimers]) { clock.clearTimer(h); autoTimers.delete(h); fn(); }
  }

  function raise(kind: Interrupt['kind'], note: CrewNoteKey): void {
    if (interrupt) return;
    interrupt = { kind, note };
    ui.update((u) => ({ ...u, stopReason: CREW_NOTES[note] }));
    abort.abort();
    cancelWaiters();
    // A run that is paused for the daily limit has no loop to notice the interrupt, so the run is ended here (after the current update).
    if (!loopRunning && phase === 'running') void Promise.resolve().then(() => { if (!loopRunning) checkpoint(); });
  }

  function trackWait(w: StoreWait): StoreWait {
    waits.add(w);
    void w.promise.then(() => { waits.delete(w); });
    return w;
  }

  /** Waits on the controller's clock. `false` when the run was interrupted. */
  function sleep(ms: number): Promise<boolean> {
    if (interrupted()) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      let handle: unknown = null;
      const done = (value: boolean): void => {
        if (settled) return;
        settled = true;
        if (handle !== null) clock.clearTimer(handle);
        timers.delete(handle);
        sleepers.delete(cancel);
        resolve(value);
      };
      const cancel = (): void => done(false);
      handle = clock.setTimer(() => done(true), ms);
      timers.add(handle);
      sleepers.add(cancel);
    });
  }

  /** Review's Apply or Not now: waits until `applyRecipe`, `rejectRecipe`, or the end of the run. */
  function awaitDecision(itemId: string): Promise<'apply' | 'reject' | 'stop'> {
    if (interrupted()) return Promise.resolve('stop');
    return new Promise((resolve) => {
      let settled = false;
      function cancel(): void { settle('stop'); }
      function settle(value: 'apply' | 'reject' | 'stop'): void {
        if (settled) return;
        settled = true;
        sleepers.delete(cancel);
        if (decision?.settle === settle) decision = null;
        ui.update((u) => (u.recipeWaiting === null ? u : { ...u, recipeWaiting: null }));
        resolve(value);
      }
      sleepers.add(cancel);
      decision = { itemId, settle };
      ui.update((u) => ({ ...u, recipeWaiting: itemId }));
    });
  }

  function decide(itemId: string, value: 'apply' | 'reject'): ActionResult {
    if (disposed || !active() || interrupted()) return { ok: false, reason: CREW_NOTES.noCrewRun };
    const d = decision;
    if (!d || d.itemId !== itemId) return { ok: false, reason: CREW_NOTES.noRecipeWaiting };
    d.settle(value);
    return { ok: true };
  }

  function releaseSubscription(): void {
    unsub?.();
    unsub = null;
  }

  function releaseAll(): void {
    cancelWaiters();
    for (const t of [...timers]) clock.clearTimer(t);
    timers.clear();
    releaseSubscription();
  }

  // ---- watching the store (flags only: it never writes the store) -----------------------------------------------------

  /** Is this change of the History one the run expects: the user's Approve of the proposal the run made? */
  function expectedChange(prev: Seen, s: StudioState): boolean {
    const w = s.work;
    const last = w.applied[w.applied.length - 1];
    return waiting !== null && prev.proposalId === waiting.proposalId && w.proposal === null && w.undone.length === 0
      && w.applied.length === prev.applied.length + 1 && prev.applied.every((e, i) => w.applied[i] === e)
      && !!last && last.runId === runId && last.path === waiting.path;
  }

  /** While a recipe is active: one new entry stamped with this run, or the undo of the newest entry. Anything else is not the recipe's. */
  function recipeOwnChange(prev: Seen, w: StudioState['work']): boolean {
    const a = w.applied;
    const p = prev.applied;
    if (a.length === p.length + 1) {
      const last = a[a.length - 1];
      return p.every((e, i) => a[i] === e) && !!last && last.runId === runId;
    }
    if (a.length === p.length - 1) {
      return a.every((e, i) => p[i] === e) && w.undone.length === prev.undone.length + 1 && w.undone[w.undone.length - 1]?.id === p[p.length - 1]?.id;
    }
    return false;
  }

  /** Undo this run (the app's own button or `undo run`) made while the run is paused for the daily limit: newest entries moved to the redo list. */
  function ownRunUndo(prev: Seen, s: StudioState): boolean {
    const w = s.work;
    return ours(s)?.status === 'paused_quota' && w.applied.length < prev.applied.length && w.applied.every((e, i) => prev.applied[i] === e)
      && w.undone.length > prev.undone.length && s.log[s.log.length - 1]?.action === 'run_undone';
  }

  function onStore(): void {
    if (runId === null || finalized || interrupt) return;
    const s = store.getState();
    const run = s.work.run;
    if (!run || run.id !== runId || run.driver !== 'queue' || !isActive(run) || !ours(s)) {
      // Stopped by the Stop bar or the stop command, or the project was replaced or reset.
      raise('external', 'stopYou');
      return;
    }
    const w = s.work;
    if (w.applied !== seen.applied || w.undone !== seen.undone) {
      const prev = seen;
      seen = { applied: w.applied, undone: w.undone, proposalId: w.proposal?.id ?? null };
      if (!inAuto && !(recipeOwn && recipeOwnChange(prev, w)) && !expectedChange(prev, s)) {
        // The run's own "Undo this run" while paused for the daily limit is not "changed outside the run": the run is over, said plainly.
        if (ownRunUndo(prev, s)) raise('undone', 'runUndone');
        else raise('manual', 'stopManual');
        return;
      }
    }
    seen = { ...seen, proposalId: w.proposal?.id ?? null };
  }

  // ---- ending a run ---------------------------------------------------------------------------------------------------

  /** Ends the run as stopped. Safe to call twice. Uses the existing stop logic (rejects a waiting proposal, cancels the AI request). */
  function finalize(): void {
    if (finalized || runId === null || interrupt === null) return;
    // E2: Stop and Save writes the bookmark here, once any in-flight change has settled (an Autopilot keep or undo), so
    // it lists exactly what is left.
    if (keepOnStop) saveBookmark();
    finalized = true;
    const why = interrupt;
    releaseSubscription();
    cancelWaiters();
    if (!keepOnStop) clearBookmark(); // a stopped run is not resumable, unless it was Stop and Save (E2)
    let cancelAi = false;
    store.update((s0) => {
      let s = s0;
      const crew = ours(s);
      if (crew && why.kind !== 'autostop') {
        // The item being worked on (not one that never started) ends as skipped.
        const cur = currentItem(crew);
        if (cur && (cur.status === 'working' || cur.status === 'waiting')) s = { ...s, crewRun: markItem(crew, cur.id, 'skipped', 'skippedStopped') };
      }
      const run = s.work.run;
      if (run && run.id === runId && isActive(run)) {
        const r = runCommand(s, { name: 'stop' }, ctx());
        s = r.state;
        cancelAi = r.effects.some((e) => e.type === 'cancel_ai');
      }
      const c = ours(s);
      if (c) s = { ...s, crewRun: stopRunState(c, mergedFindings(s).map((f) => f.id)) };
      const message = keepOnStop ? `Run ${runId} stopped and saved.` : `Run ${runId} stopped. ${CREW_NOTES[why.note]}`;
      return { ...s, ...withLog(s, clock.now(), { action: 'crew_run_stopped', status: 'info', message }) };
    });
    if (cancelAi) deps.cancelAI();
    phase = 'ended';
    waiting = null;
  }

  function checkpoint(): boolean {
    if (finalized) return true;
    if (interrupt || disposed) {
      if (!interrupt) interrupt = { kind: 'stop', note: 'stopYou' };
      finalize();
      return true;
    }
    return false;
  }

  function finishNormally(): void {
    releaseSubscription();
    clearBookmark();
    store.update((s0) => {
      let s = s0;
      const c = ours(s);
      if (c) s = { ...s, crewRun: finishRun(c, mergedFindings(s).map((f) => f.id)) };
      s = { ...s, work: finishQueueRun(s.work) };
      const sum = ours(s)?.summary;
      const counts = sum ? `${sum.kept} kept, ${sum.undone} undone, ${sum.rejected} rejected, ${sum.skipped} skipped, ${sum.notTried + sum.notTriedQuota} not tried.` : '';
      return { ...s, ...withLog(s, clock.now(), { action: 'crew_run_finished', status: 'info', message: `Run ${runId} finished. ${counts}`.trim() }) };
    });
    phase = 'ended';
    waiting = null;
  }

  // ---- measuring (R18) --------------------------------------------------------------------------------------------------

  const fullyMeasured = (s: StudioState): boolean => {
    const l = s.preview.layout;
    return l.status === 'done' && FULL_WIDTHS.every((w) => l.widths.includes(w));
  };

  const withTimeout = <T,>(work: Promise<T>, ms: number, onTimeout: T, onError: T): Promise<T> =>
    new Promise<T>((resolve) => {
      let settled = false;
      let handle: unknown = null;
      const done = (v: T): void => { if (settled) return; settled = true; if (handle !== null) clock.clearTimer(handle); timers.delete(handle); resolve(v); };
      handle = clock.setTimer(() => done(onTimeout), ms);
      timers.add(handle);
      sleepers.add(() => done(onTimeout));
      void work.then(done, () => done(onError));
    });

  /** Measures the Sandbox at three widths when no finished check exists. Returns whether visual stages are available. */
  async function autoMeasure(): Promise<boolean> {
    const setNote = (done: boolean, note: CrewNoteKey): boolean => { updateCrew((c) => setMeasure(c, done, note)); return done; };
    if (fullyMeasured(store.getState())) return setNote(true, 'measureAlready');
    let switched = false;
    try {
      if (!deps.preview.canMeasureNow()) {
        const e = await deps.preview.ensureMeasurable();
        switched = e.switchedToLookOnly;
        if (interrupted()) return false;
        if (!e.ok) {
          const p = store.getState().preview;
          return setNote(false, p.mode !== 'static' || !p.entryPath ? 'measureNoPage' : 'measureFailed');
        }
      }
      // Never measure while another check is running: wait for it to finish, bounded.
      if (store.getState().preview.layout.status === 'running') {
        const idle = await trackWait(waitForStore(store, (s) => s.preview.layout.status !== 'running', { timeoutMs: CREW_RUN_LIMITS.measureTimeoutMs, timers: clock })).promise;
        if (interrupted()) return false;
        if (!idle) return setNote(false, 'measureTimeout');
        if (fullyMeasured(store.getState())) return setNote(true, switched ? 'measureScriptsOff' : 'measureOk');
      }
      const r = await withTimeout(deps.preview.checkAll(abort.signal), CREW_RUN_LIMITS.measureTimeoutMs, { status: 'timeout' as const }, { status: 'unavailable' as const });
      if (interrupted()) return false;
      if (r.status === 'timeout') return setNote(false, 'measureTimeout');
      if (r.status !== 'done' || !fullyMeasured(store.getState())) return setNote(false, 'measureFailed');
      return setNote(true, switched ? 'measureScriptsOff' : 'measureOk');
    } catch {
      return interrupted() ? false : setNote(false, 'measureFailed');
    }
  }

  // ---- one proposal: Review or Autopilot ----------------------------------------------------------------------------------

  /** Re-measure for Autopilot's keep-or-undo check: the same three-width check as the button. */
  async function measureForAuto(): Promise<MeasureOutcome> {
    const r = await deps.preview.checkAll(abort.signal);
    const l = store.getState().preview.layout;
    const ok = r.status === 'done' && l.status === 'done';
    return { status: r.status, visualKeys: ok ? visualKeysOf(l.findings) : null, visualValues: ok ? visualValuesOf(l.findings) : null };
  }

  async function applyAuto(item: CrewItem, proposalId: string): Promise<AutoApplyResult> {
    inAuto = true;
    try {
      const autoDeps: AutoApplyDeps = {
        measure: () => measureForAuto(),
        canMeasure: () => deps.preview.canMeasureNow(),
        now: () => clock.now(),
        newId: deps.newId,
        timeoutMs: CREW_RUN_LIMITS.recheckTimeoutMs,
        aborted: () => interrupted(),
        setTimer: (fn, ms) => { const h = clock.setTimer(fn, ms); autoTimers.set(h, fn); return h; },
        clearTimer: (h) => { autoTimers.delete(h); clock.clearTimer(h); },
      };
      return await runAutoApply({ store, deps: autoDeps, item, proposalId });
    } finally {
      inAuto = false;
    }
  }

  const skillCount = (s: StudioState, item: CrewItem): number => (s.scan.result?.findings ?? []).filter((f) => f.skillId === item.skillId && f.path === item.path).length;

  /** Drops the waiting proposal without applying it (the run skipped the item). */
  function dropProposal(proposalId: string, path: string): void {
    store.update((s) => {
      if (s.work.proposal?.id !== proposalId) return s;
      const work = decideProposal(s.work, 'reject');
      return { ...s, work, ...withLog({ ...s, work }, clock.now(), { action: 'proposal_rejected', status: 'rejected', message: 'rejected: skipped by the run', affectedPaths: [path] }) };
    });
  }

  function logSkipped(item: CrewItem, note: string): void {
    log('crew_item_skipped', 'info', `Skipped ${item.path}: ${note}`, [item.path]);
  }

  /** Review: the proposal waits for you. Returns what happened. */
  async function reviewWait(item: CrewItem, proposalId: string, why: CrewNoteKey): Promise<StageOutcome> {
    const s0 = store.getState();
    const proposal = s0.work.proposal;
    if (!proposal || proposal.id !== proposalId) return { status: 'skipped', note: 'proposalMismatch' };
    const appliedBefore = s0.work.applied;
    const before = skillCount(s0, item);
    // For a visual item the keep result comes from the three-width re-measure (R4.3). Captured before the change is applied.
    const visual = item.origin === 'measured';
    const proposalDiff = proposal.diff;
    const keepTarget = keepTargetOf(s0, item, proposal.findingId);
    const beforeKeys = visual ? currentKeys(s0) : null;
    const beforeFindings = scanFindingsOf(s0, proposal.path);
    waiting = { proposalId, path: proposal.path };
    seen = { applied: s0.work.applied, undone: s0.work.undone, proposalId };
    mark(item.id, 'waiting', why);
    const w = trackWait(waitForStore(store, (s) => s.work.proposal?.id !== proposalId || !isActive(s.work.run)));
    await w.promise;
    const s1 = store.getState();
    const path = waiting?.path ?? item.path;
    waiting = null;
    if (interrupted()) return { status: 'skipped', note: 'skippedStopped' };
    const last = s1.work.applied[s1.work.applied.length - 1];
    const approved = s1.work.applied.length === appliedBefore.length + 1 && !!last && last.path === path;
    mark(item.id, 'working', 'working');
    if (approved && item.origin === 'ai') {
      // An AI-found problem cannot be re-scanned: never "still found" or "no longer found".
      updateCrew((c) => markItem(c, item.id, 'kept', 'keptAiFound'));
      log('crew_item_kept', 'verified', `Kept the change to ${path} (you approved it). PatchBay cannot re-check an AI-found problem.`, [path]);
      return { status: 'kept', note: 'keptAiFound' };
    }
    if (approved && visual) {
      // The change stays: you decided. Only the words change with the re-measure.
      let note: CrewNoteKey = 'keptByYouNoMeasure';
      let rechecked: 'scanned' | 'measured' = 'scanned';
      let phrase = 'the layout could not be measured here';
      if (beforeKeys !== null && isHtmlOrCss(path) && deps.preview.canMeasureNow()) {
        // The change is already applied and kept (you decided). Like Autopilot's re-check, this wait finishes the item before a Stop ends the run
        // (Stop still cuts the measuring short at once), so the item is never left "skipped" with its change applied.
        inAuto = true;
        let r: MeasureOutcome;
        try {
          r = await withTimeout(measureForAuto(), CREW_RUN_LIMITS.recheckTimeoutMs, { status: 'timeout' as const, visualKeys: null }, { status: 'unavailable' as const, visualKeys: null });
        } finally {
          inAuto = false;
        }
        const now = store.getState();
        const measured = r.status === 'done' && r.visualKeys !== null && !interrupted();
        const scanOk = now.scan.status === 'done' && now.scan.result !== null;
        const d = decideKeep({
          item: keepTarget, diff: proposalDiff, kind: 'visual',
          before: { findingsInFile: beforeFindings, visualKeys: beforeKeys },
          after: { findingsInFile: scanFindingsOf(now, path), visualKeys: measured ? r.visualKeys : null, timedOut: !scanOk || !measured },
        });
        const words = KEPT_BY_YOU[d.reason];
        note = words.note;
        phrase = words.phrase;
        rechecked = measured ? 'measured' : 'scanned';
      }
      updateCrew((c) => setRechecked(markItem(c, item.id, 'kept', note), item.id, rechecked));
      log('crew_item_kept', 'verified', `Kept the change to ${path} (you approved it). Re-check: ${phrase}.`, [path]);
      return { status: 'kept', note };
    }
    if (approved) {
      // The re-scan result was already computed by Approve. Only "no longer found" or "still found", never "fixed".
      const gone = skillCount(s1, item) < before;
      const note: CrewNoteKey = gone ? 'keptNoLonger' : 'keptStill';
      updateCrew((c) => setRechecked(markItem(c, item.id, 'kept', note), item.id, 'scanned'));
      log('crew_item_kept', 'verified', `Kept the change to ${path} (you approved it). Re-check: ${gone ? 'no longer found' : 'still found'}.`, [path]);
      return { status: 'kept', note };
    }
    mark(item.id, 'rejected', 'rejected');
    log('crew_item_rejected', 'rejected', `Rejected the change to ${path}.`, [path]);
    return { status: 'rejected', note: 'rejected' };
  }

  async function settle(item: CrewItem, proposalId: string): Promise<StageOutcome> {
    const crew = ours(store.getState());
    if (crew && crew.mode === 'autopilot' && item.origin !== 'ai') {
      const fresh = itemNow(item.id) ?? item;
      const r = await applyAuto(fresh, proposalId);
      if (r.kind === 'kept' || r.kind === 'undone') return { status: r.kind, note: r.kind === 'kept' ? 'keptNoLonger' : 'undoneStill' };
      if (r.kind === 'stop') {
        raise('autostop', noteKeyFor(r.text, 'stopUnexpected'));
        return { status: 'skipped', note: 'skippedStopped' };
      }
      if (r.text !== CREW_NOTES.autopilotOff) {
        const note = noteKeyFor(r.text, 'skippedChecks');
        const path = store.getState().work.proposal?.path ?? item.path;
        dropProposal(proposalId, path);
        mark(item.id, 'skipped', note);
        logSkipped(item, CREW_NOTES[note]);
        return { status: 'skipped', note };
      }
      // Autopilot was switched off before the change was applied: the proposal waits for you.
    }
    return reviewWait(item, proposalId, item.origin === 'ai' ? 'aiFound' : 'waitApprove');
  }

  // ---- waiting after a rate limit (R9) ------------------------------------------------------------------------------------

  type WaitTarget = { itemId: string } | { counters: { waits: number } };

  /**
   * Plans the wait for a 429 and, when it is a wait, holds until the CLOCK says the time has come. A timer only checks the clock
   * (one timer per check, at most `countdownTickMs` long), so a sleeping tab or a clock jump resumes at the next check, and
   * `visibilitychange` checks at once. Stop or dispose clears the timer and the listener and returns `skip` (the stage then ends).
   * Waits happen before any change is applied, so nothing is half done. Shared by the AI stage (an item) and the audit (a window).
   */
  function rateLimitWait(err: ApiError, target: WaitTarget): Promise<RateLimitedDecision> {
    if (interrupted()) return Promise.resolve('skip');
    const crew = ours(store.getState());
    if (!crew) return Promise.resolve('skip');
    const forItem = 'itemId' in target;
    const waitsUsed = 'itemId' in target ? (itemNow(target.itemId)?.waits ?? 0) : target.counters.waits;
    const plan = planWait(
      { retryAfterSeconds: err.retryAfterSeconds, limit: err.limit },
      { waits: waitsUsed, runWaitSeconds: crew.waitSecondsUsed },
      clock.now(),
      CREW_RUN_LIMITS,
    );
    if (plan.kind === 'skip') return Promise.resolve('skip');
    if (plan.kind === 'quota') {
      if (forItem) quotaRequested = true;
      return Promise.resolve('quota');
    }
    return holdUntil(plan.resumeAt, plan.seconds, target, `The free AI is busy; retrying in ${plan.seconds} seconds.`);
  }

  /**
   * Holds until the CLOCK says `resumeAt` has come (see `rateLimitWait`). `countSeconds` is added to the run's wait total (0 for the
   * wait of a resumed run). `retry` when the time came; `skip` when the run was stopped or the wait could not start.
   */
  function holdUntil(resumeAt: number, countSeconds: number, target: WaitTarget, startMessage: string): Promise<RateLimitedDecision> {
    let started = false;
    updateCrew((c) => { const n = setWait(c, resumeAt, countSeconds); started = n !== c; return n; });
    if (!started) return Promise.resolve('skip');
    if ('itemId' in target) mark(target.itemId, 'waiting', 'waitBusy');
    log('crew_run_waiting', 'info', startMessage);
    saveBookmark();

    return new Promise<RateLimitedDecision>((resolve) => {
      let settled = false;
      let handle: unknown = null;
      const clearTick = (): void => {
        if (handle !== null) { clock.clearTimer(handle); timers.delete(handle); handle = null; }
      };
      const cleanup = (): void => {
        clearTick();
        deps.visibility.remove(onVisible);
        sleepers.delete(cancel);
      };
      const finish = (decision: RateLimitedDecision): void => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(decision);
      };
      function cancel(): void { finish('skip'); }
      function schedule(ms: number): void {
        clearTick();
        const h = clock.setTimer(() => { timers.delete(h); if (handle === h) handle = null; check(); }, ms);
        handle = h;
        timers.add(h);
      }
      // The decision uses ONLY the clock: `now() >= resumeAt`.
      function check(): void {
        if (settled) return;
        if (interrupted()) { finish('skip'); return; }
        const remaining = resumeAt - clock.now();
        if (remaining > 0) { schedule(Math.max(1, Math.min(CREW_RUN_LIMITS.countdownTickMs, remaining))); return; }
        updateCrew(clearWait);
        if ('itemId' in target) {
          mark(target.itemId, 'working', 'working');
          updateCrew((c) => bumpItem(c, target.itemId, 'waits'));
        } else {
          target.counters.waits++;
        }
        log('crew_run_resumed', 'info', 'The wait is over. Trying again.');
        finish('retry');
      }
      function onVisible(): void { check(); }
      sleepers.add(cancel);
      deps.visibility.add(onVisible);
      check();
    });
  }

  // ---- the Deep Audit (R16) ---------------------------------------------------------------------------------------------------

  function auditCtx(): AuditStageCtx {
    return {
      runId: runId as string,
      store,
      signal: abort.signal,
      newId: deps.newId,
      alive: () => !interrupted(),
      contentOf: deps.contentOf,
      codeConsent,
      send: (input) => (deps.sendAI ? deps.sendAI(input) : 'The AI is not available.'),
      rateLimited: (err, counters) => rateLimitWait(err, { counters }),
    };
  }

  /** One pass over `chunks`. Remembers what was cut (quota) and what the notice decision was. */
  async function auditPass(chunks: readonly AuditChunk[]): Promise<void> {
    const r = await runAuditChunks(auditCtx(), chunks);
    if (interrupted()) return;
    pendingChunks = r.remaining;
    if (r.quotaHit) quotaPending = true;
    if (r.declined) noticeDeclined = true;
    if (r.note !== undefined) {
      const note = CREW_NOTES[r.note];
      updateCrew((c) => (c.audit ? setAudit(c, { ...c.audit, note }) : c));
    }
    const a = ours(store.getState())?.audit;
    if (a) {
      const tail = r.note !== undefined ? ` ${CREW_NOTES[r.note]}` : '';
      log('crew_audit_finished', 'info', `Deep Audit finished: ${a.chunksDone} of ${a.chunksTotal} windows, ${a.found} possible bugs kept, ${a.dropped} dropped.${tail}`, [...a.files]);
    }
  }

  /** Runs the audit stage at Start (R16.1): only with the tick, live AI, and the code-lines consent. Never throws. */
  async function auditStage(opts: StartOptions): Promise<void> {
    if (opts.deepAudit !== true) return;
    const skip = (note: CrewNoteKey): void => {
      updateCrew((c) => setAudit(c, { enabled: false, chunksTotal: 0, chunksDone: 0, found: 0, dropped: 0, files: [], note: CREW_NOTES[note] }));
      log('crew_audit_skipped', 'info', CREW_NOTES[note]);
    };
    if (!deps.aiLive()) return skip('auditSkipMock');
    if (!codeConsent) return skip('auditSkipConsent');
    if (!deps.sendAI) return skip('auditSkipUnavailable');
    const chunks = planAudit(store.getState(), deps.contentOf);
    const withheld = auditWithheldCount(store.getState(), deps.contentOf);
    if (chunks.length === 0) {
      skip('auditSkipNoFiles');
      if (withheld > 0) updateCrew((c) => (c.audit ? setAudit(c, { ...c.audit, withheld }) : c));
      return;
    }
    updateCrew((c) => setStatus(c, 'auditing'));
    updateCrew((c) => setAudit(c, { enabled: true, chunksTotal: chunks.length, chunksDone: 0, found: 0, dropped: 0, files: [], withheld }));
    log('crew_audit_started', 'info', `Deep Audit started: ${chunks.length} windows.`);
    await auditPass(chunks);
  }

  // ---- the daily limit (R10) ----------------------------------------------------------------------------------------------------

  /** The run stops for the free daily limit: AI items that were not tried stay queued, the queue Run is set to `paused`. */
  function pauseQuota(): void {
    quotaRequested = false;
    quotaPending = false;
    store.update((s) => {
      const c = ours(s);
      if (!c) return s;
      const paused = pauseForQuota(c, mergedFindings(s).map((f) => f.id));
      if (paused === c) return s;
      const run = s.work.run;
      const work = run && run.id === runId && isActive(run) && run.status === 'running' ? { ...s.work, run: { ...run, status: 'paused' as const } } : s.work;
      const next: StudioState = { ...s, work, crewRun: paused };
      return { ...next, ...withLog(next, clock.now(), { action: 'crew_run_quota', status: 'info', message: `Run ${runId} paused for the free daily AI limit. ${paused.summary?.notTriedQuota ?? 0} AI items were not tried.` }) };
    });
    saveBookmark();
  }

  // ---- the stages -------------------------------------------------------------------------------------------------------

  async function doFix(item: CrewItem): Promise<StageOutcome> {
    let made: ReturnType<typeof proposeQueueFix> | null = null;
    store.update((s) => { made = proposeQueueFix(s, item, ctx()); return made.ok ? made.state : s; });
    const r = made as ReturnType<typeof proposeQueueFix> | null;
    if (!r || !r.ok) {
      const note: CrewNoteKey = r && r.code === 'no_finding' ? 'targetMissing' : 'skippedNoFix';
      mark(item.id, 'skipped', note);
      logSkipped(item, CREW_NOTES[note]);
      return { status: 'skipped', note };
    }
    return settle(item, r.proposalId);
  }

  function stageContext(item: CrewItem): StageContext {
    return {
      runId: runId as string, item, store, clock, preview: deps.preview, signal: abort.signal, newId: deps.newId,
      codeConsent,
      aiLive: () => deps.aiLive(),
      mode: () => ours(store.getState())?.mode ?? 'review',
      alive: () => !interrupted(),
      sleep,
      settleProposal: (proposalId) => settle(itemNow(item.id) ?? item, proposalId),
      awaitDecision,
      ownChanges: (on) => { recipeOwn = on && !interrupted(); },
      halt: (note) => raise('autostop', note),
      waitForRateLimit: (error) => rateLimitWait(error, { itemId: item.id }),
    };
  }

  /** F17.10: is at least one of this item's windows still wanted? Always true for a run not limited to windows. */
  function stillWanted(item: CrewItem): boolean {
    if (!windowsOf || !areasNow) return true;
    const mine = windowsOf.get(item.id);
    if (!mine) return true;
    let now: readonly AreaId[];
    try { now = areasNow(); } catch { return true; }
    return now.some((a) => mine.has(a));
  }

  async function runItem(first: CrewItem): Promise<void> {
    const item = itemNow(first.id) ?? first;
    if (item.status !== 'queued') {
      // The queue already decided: a mock-mode or missing-consent AI item, or a recipe item without a measured page.
      logSkipped(item, item.note);
      return;
    }
    if (item.stage === 'ai' && noticeDeclined) {
      // The notice was declined during the audit: the AI items of this run are skipped (the same words the AI stage uses).
      mark(item.id, 'skipped', 'skippedNotice');
      logSkipped(item, CREW_NOTES.skippedNotice);
      return;
    }
    if (!stillWanted(item)) {
      // F17.10: its window was stopped on Screen 4; the run goes on with the other windows.
      mark(item.id, 'skipped', 'skippedWindowStopped');
      logSkipped(item, CREW_NOTES.skippedWindowStopped);
      return;
    }
    mark(item.id, 'working', 'working');
    let outcome: StageOutcome | void;
    try {
      if (item.stage === 'fix') outcome = await doFix(item);
      else outcome = await deps.stageHandlers[item.stage](stageContext(item));
    } catch {
      outcome = { status: 'failed', note: 'failedUnexpected' };
    }
    const after = itemNow(item.id);
    if (!after || TERMINAL_ITEM.has(after.status) || interrupted()) return;
    // The stage left the item open: apply its outcome (or fail it) so the loop can go on.
    const o: StageOutcome = outcome ?? { status: 'failed', note: 'failedUnexpected' };
    if (after.status === 'waiting') mark(item.id, 'working', 'working');
    mark(item.id, o.status, o.note);
    if (o.status === 'skipped') logSkipped(item, CREW_NOTES[o.note]);
    else if (o.status === 'kept') log('crew_item_kept', 'verified', `Kept the change to ${item.path}.`, [item.path]);
    else if (o.status === 'rejected') log('crew_item_rejected', 'rejected', `Rejected the change to ${item.path}.`, [item.path]);
    else if (o.status === 'undone') log('crew_item_undone', 'undone', `Undid the change to ${item.path}.`, [item.path]);
    else log('crew_item_failed', 'failed', `${item.path}: ${CREW_NOTES[o.note]}`, [item.path]);
  }

  // ---- the loop ---------------------------------------------------------------------------------------------------------

  /** Works through the frozen queue from the current item. Ends the run, or pauses it for the daily limit. */
  async function runQueue(): Promise<void> {
    for (;;) {
      if (checkpoint()) return;
      const crew = ours(store.getState());
      const item = crew ? currentItem(crew) : undefined;
      if (!item) break;
      // The audit hit the daily limit: nothing more goes to the AI. The run pauses before the first AI item that would be sent.
      if (item.stage === 'ai' && item.status === 'queued' && quotaPending && !noticeDeclined && stillWanted(item)) { pauseQuota(); return; }
      await runItem(item);
      if (checkpoint()) return;
      if (quotaRequested) { pauseQuota(); return; }
      updateCrew(advance);
      saveBookmark();
      if (!(await sleep(CREW_RUN_LIMITS.stepGapMs))) { checkpoint(); return; }
    }
    if (checkpoint()) return;
    finishNormally();
  }

  /** Runs one loop and keeps `loopRunning` true while it works. */
  function tracked(run: () => Promise<void>): Promise<void> {
    loopRunning = true;
    return run().finally(() => { loopRunning = false; });
  }

  /** The Design upgrade's stand-in finding for the current project, or null when no one file fits (the queue then says so in one line). */
  function designFor(templateId: TemplateId, state: StudioState): ReturnType<typeof designFinding> | null {
    const snapshot = state.snapshot;
    if (!snapshot) return null;
    const u = state.understanding;
    const edges = u.result ? u.result.edges : [];
    const target = designTarget({ entryPath: state.preview.entryPath, files: snapshot.files, edges, contentOf: deps.contentOf });
    return target.ok ? designFinding(templateId, target.path, deps.contentOf(target.path)) : null;
  }

  async function drive(opts: StartOptions): Promise<void> {
    try {
      const measurable = await autoMeasure();
      if (checkpoint()) return;
      await auditStage(opts);
      if (checkpoint()) return;
      const state = store.getState();
      const findings = mergedFindings(state);
      // F17.10 (E1): only the findings of the chosen windows (the known ids below stay every finding).
      const files = state.understanding.result ? applyCorrections(state.understanding.result, state.understanding.corrections) : [];
      const scoped = opts.areas ? findingsInAreas(findings, opts.areas, files) : findings;
      windowsOf = opts.areas ? windowsOfFindings(scoped, files) : null;
      const resumeIds = opts.resumeFrom?.remainingIds;
      // 3B-2: the optional Design upgrade item. A resumed run takes it from the saved ids (only a known template id is ever accepted).
      const templateFor: TemplateId | null = opts.design && isTemplateId(opts.design.templateId)
        ? opts.design.templateId
        : (resumeIds?.map((id) => templateIdOfDesignItem(id)).find((t): t is TemplateId => t !== null) ?? null);
      // A run limited to windows keeps the Design upgrade only with the Frontend window.
      const wantedTemplate = opts.areas && !opts.areas.includes('frontend') ? null : templateFor;
      const designItem = wantedTemplate !== null ? designFor(wantedTemplate, state) : null;
      if (designItem && windowsOf) windowsOf.set(designItem.id, new Set<AreaId>(['frontend']));
      const allFindings = designItem ? [...scoped, designItem] : scoped;
      const restricted = resumeIds ? restrictToRemaining(allFindings, resumeIds) : null;
      const built0 = buildCrewQueue({
        findings: restricted ? restricted.findings : allFindings,
        ctx: {
          aiLive: deps.aiLive(),
          codeConsent: opts.codeConsent === true,
          measurable,
          recipeAvailable: deps.recipeAvailable,
          autoFixAvailable: (f) => crewProposalFor(state, f, deps.contentOf(f.path)) !== null,
          aiEligible: deps.aiEligible,
        },
      });
      const built = wantedTemplate !== null && designItem === null ? { ...built0, notes: Object.freeze([...built0.notes, DESIGN_NOTES.noTarget]) } : built0;
      // A resumed run keeps the saved order and adds its fixed notes (no AI text is restored; ids that are gone are only counted).
      const queue = restricted && resumeIds ? { ...orderByRemaining(built, resumeIds), notes: Object.freeze([...built.notes, ...resumeNotes(restricted, { deepAudit: opts.resumeFrom?.deepAudit === true })]) } : built;
      updateCrew((c) => setStatus(setQueue(c, queue, findings.map((f) => f.id)), 'running'));
      const measure = ours(store.getState())?.measure.note ?? CREW_NOTES.measureNotRun;
      log('crew_run_measured', 'info', `${measure} Queue: ${queue.items.length} items, ${queue.guided.length} guided, ${queue.leftOut.total} left out.`);
      saveBookmark();
      // A saved retry time in the future: wait until then on the same clock machinery (never longer than one long wait).
      const resumeAt = opts.resumeFrom?.resumeAt;
      if (typeof resumeAt === 'number' && resumeAt > clock.now() && queue.items.length > 0) {
        const until = Math.min(resumeAt, clock.now() + CREW_RUN_LIMITS.longWaitSeconds * 1000);
        await holdUntil(until, 0, { counters: { waits: 0 } }, 'The earlier run was waiting for the free AI. Waiting until its retry time.');
        if (checkpoint()) return;
        saveBookmark();
      }
      await runQueue();
    } catch {
      raise('error', 'stopUnexpected');
      checkpoint();
    }
  }

  /** After Continue: the audit windows that were cut run first (their findings are listed, not queued), then the AI items. */
  async function driveAfterContinue(auditFirst: boolean): Promise<void> {
    try {
      if (auditFirst) {
        const chunks = pendingChunks;
        log('crew_audit_started', 'info', `Deep Audit continued: ${chunks.length} windows.`);
        await auditPass(chunks);
        if (checkpoint()) return;
        updateCrew((c) => setStatus(c, 'running'));
      }
      await runQueue();
    } catch {
      raise('error', 'stopUnexpected');
      checkpoint();
    }
  }

  // ---- the public API ---------------------------------------------------------------------------------------------------

  function active(): boolean {
    return phase === 'running';
  }

  const controller: CrewRunController = {
    ui,
    async start(opts = {}) {
      if (disposed) return { ok: false, reason: 'The run controller is not available.' };
      if (active()) return { ok: false, reason: 'A run is already active. Type stop first.' };
      const wantsAutopilot = opts.mode === 'autopilot';
      if (wantsAutopilot && opts.confirmed !== true) return { ok: false, reason: 'Autopilot needs your confirmation first.' };
      if (opts.resumeFrom && !RUN_ID.test(opts.resumeFrom.runId)) return { ok: false, reason: 'The saved run id is not valid.' };
      if (opts.areas && opts.areas.length === 0 && !opts.resumeFrom) return { ok: false, reason: 'Place a skeleton on a window first.' };
      const gate = crewStartState(store.getState(), deps.selfEditing());
      if (!gate.enabled) return { ok: false, reason: gate.reason ?? 'The run could not start.' };
      const id = opts.resumeFrom ? opts.resumeFrom.runId : newRunId(deps.newId());
      const mode: CrewRunMode = wantsAutopilot && !opts.resumeFrom ? 'autopilot' : 'review';
      let started = false;
      store.update((s) => {
        const work = startQueueRun(s.work, id, deps.selfEditing());
        if (work === s.work) return s;
        started = true;
        // AI-found bugs belong to one run: a new run starts with none (the audit runs again). A resumed run has none already (R17.2).
        const next: StudioState = { ...s, work, audit: opts.resumeFrom ? s.audit : clearAiFindings(s.audit), crewRun: startCrewRunState({ runId: id, mode, status: 'measuring' }) };
        return { ...next, ...withLog(next, clock.now(), { action: 'crew_run_started', status: 'info', message: `Run ${id} started in ${mode === 'autopilot' ? 'Autopilot' : 'Review'} mode.` }) };
      });
      if (!started) return { ok: false, reason: 'A run is already active. Type stop first.' };
      // A fresh run: reset the per-run flags and watch the store.
      runId = id;
      phase = 'running';
      interrupt = null;
      finalized = false;
      inAuto = false;
      recipeOwn = false;
      decision = null;
      waiting = null;
      abort = new AbortController();
      codeConsent = opts.codeConsent === true;
      flagDeepAudit = opts.deepAudit === true;
      bookmarkFailLogged = false;
      quotaRequested = false;
      quotaPending = false;
      noticeDeclined = false;
      pendingChunks = [];
      windowsOf = null;
      areasNow = opts.areas && opts.areasNow ? opts.areasNow : null;
      keepOnStop = false;
      const w = store.getState().work;
      seen = { applied: w.applied, undone: w.undone, proposalId: null };
      ui.setState({ stopReason: null, deepAuditRequested: opts.deepAudit === true, recipeWaiting: null });
      releaseSubscription();
      unsub = store.subscribe(onStore);
      if (mode === 'autopilot') log('crew_autopilot_on', 'info', 'Autopilot is on for this run.');
      loop = tracked(() => drive(opts));
      return { ok: true };
    },

    setMode(mode, opts = {}) {
      if (disposed || !active() || interrupted()) return { ok: false, reason: CREW_NOTES.noCrewRun };
      const crew = ours(store.getState());
      if (!crew) return { ok: false, reason: CREW_NOTES.noCrewRun };
      if (mode === crew.mode) return { ok: true };
      if (mode === 'autopilot') {
        if (opts.confirmed !== true) return { ok: false, reason: 'Autopilot needs your confirmation first.' };
        const refusal = modeRefusal(crew, mode);
        if (refusal) return { ok: false, reason: refusal };
      }
      updateCrew((c) => setCrewMode(c, mode));
      log(mode === 'autopilot' ? 'crew_autopilot_on' : 'crew_autopilot_off', 'info', mode === 'autopilot' ? 'Autopilot is on for this run.' : 'Autopilot is off. The run continues in Review.');
      return { ok: true };
    },

    applyRecipe: (itemId) => decide(itemId, 'apply'),
    rejectRecipe: (itemId) => decide(itemId, 'reject'),

    continueAfterQuota() {
      if (disposed || !active() || interrupted()) return { ok: false, reason: CREW_NOTES.noCrewRun };
      const crew = ours(store.getState());
      // Only a run that is paused for the daily limit: a second press finds the run already running and changes nothing.
      if (!crew || crew.status !== 'paused_quota') return { ok: false, reason: CREW_NOTES.noQuotaPause };
      const auditFirst = pendingChunks.length > 0 && deps.sendAI !== undefined && deps.aiLive();
      if (!auditFirst) pendingChunks = [];
      quotaRequested = false;
      quotaPending = false;
      store.update((s) => {
        const c = ours(s);
        if (!c) return s;
        const next = continueFromQuota(c, auditFirst ? 'auditing' : 'running');
        if (next === c) return s;
        const run = s.work.run;
        const work = run && run.id === runId && isActive(run) && run.status === 'paused' ? { ...s.work, run: { ...run, status: 'running' as const } } : s.work;
        const moved: StudioState = { ...s, work, crewRun: next };
        return { ...moved, ...withLog(moved, clock.now(), { action: 'crew_run_continued', status: 'info', message: `Run ${runId} continues after the free daily AI limit.` }) };
      });
      saveBookmark();
      loop = tracked(() => driveAfterContinue(auditFirst));
      return { ok: true };
    },

    stop(opts = {}) {
      // E2: the keep flag is honoured even when a stop is already on its way (the run ends at its next checkpoint).
      if (opts.keepBookmark === true && !disposed && active() && !finalized) keepOnStop = true;
      if (disposed || !active() || interrupted()) return;
      raise('stop', 'stopYou');
      // An in-flight Autopilot change finishes its keep-or-undo decision first; the loop then ends the run.
      if (!inAuto) finalize();
    },

    dispose() {
      if (disposed) return;
      const running = active() && !finalized;
      disposed = true;
      if (running) {
        raise('stop', 'stopYou');
        if (!inAuto) finalize();
      }
      releaseAll();
      abort.abort();
    },

    getState() {
      return { runId, active: active() && !finalized, stopReason: ui.getState().stopReason, crew: runId ? ours(store.getState()) : null };
    },

    idle: () => loop,
  };
  return controller;
}

// ---------------------------------------------------------------------------
// The React hook: ONE controller per mounted app. No UI here (A12 renders it).
// ---------------------------------------------------------------------------

export interface CrewRunActions {
  start(opts?: StartOptions): Promise<ActionResult>;
  setMode(mode: CrewRunMode, opts?: { confirmed?: boolean }): ActionResult;
  /** Review: Apply on the recipe item that waits (`ui.getState().recipeWaiting`). */
  applyRecipe(itemId: string): ActionResult;
  /** Review: Not now on the recipe item that waits. */
  rejectRecipe(itemId: string): ActionResult;
  /** The Continue button after the daily limit (`crewRun.status === 'paused_quota'`). */
  continueAfterQuota(): ActionResult;
  /** `{ keepBookmark: true }` is Stop and Save (F17.10, E2); plain stop clears the bookmark. */
  stop(opts?: StopOptions): void;
}

export interface UseCrewRunOptions {
  /** The assistant the app already has: its status tells live from mock, and `cancel` is the Stop effect. */
  assistant?: { ui?: Store<AssistantUiState>; cancel(): void; send?(input: SendInput): string | null };
  /** Overrides for the defaults below (tests pass fakes here). */
  deps?: CrewRunDepsInput;
}

const NOT_READY: ActionResult = { ok: false, reason: 'The run controller is not ready.' };

/** The sentence a crew AI send reports when the assistant cannot send at all. */
export const AI_UNAVAILABLE = 'The AI is not available.';

/**
 * Sends one queue-owned request through the assistant. `send` answers `null` when the request STARTED (or is held for the first
 * notice) and a message when it was refused, so `null` is the success value: it must never be replaced with a fallback (`??` would).
 * @node: F14.8
 */
export function sendThroughAssistant(assistant: { send?(input: SendInput): string | null } | undefined, input: SendInput): string | null {
  const send = assistant?.send;
  return typeof send === 'function' ? send.call(assistant, input) : AI_UNAVAILABLE;
}

export function useCrewRun(options: UseCrewRunOptions = {}): { actions: CrewRunActions; crewRun: CrewRunState | null; stopReason: string | null; ui: Store<CrewRunUi> } {
  const ref = useRef<CrewRunController | null>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const ui = useMemo(() => createStore<CrewRunUi>({ stopReason: null, deepAuditRequested: false, recipeWaiting: null }), []);
  const actions = useMemo<CrewRunActions>(() => ({
    start: (opts) => ref.current?.start(opts) ?? Promise.resolve(NOT_READY),
    setMode: (mode, opts) => ref.current?.setMode(mode, opts) ?? NOT_READY,
    applyRecipe: (itemId) => ref.current?.applyRecipe(itemId) ?? NOT_READY,
    rejectRecipe: (itemId) => ref.current?.rejectRecipe(itemId) ?? NOT_READY,
    continueAfterQuota: () => ref.current?.continueAfterQuota() ?? NOT_READY,
    stop: (opts) => ref.current?.stop(opts),
  }), []);
  useEffect(() => {
    const st = optionsRef.current.deps?.store ?? studioStore;
    // With an assistant that can send, the AI stage and its eligibility are real. Without one, AI items stay skipped (A8 behaviour).
    const canSend = typeof optionsRef.current.assistant?.send === 'function';
    const aiEligible = makeAiEligible(() => st.getState(), () => st.getState().crewRun?.measure.done === true);
    const c = createCrewRunController({
      ui,
      // The run bookmark goes to the browser's storage, but only through runStorage.ts.
      bookmark: browserRunPort(),
      aiLive: () => {
        const status = optionsRef.current.assistant?.ui?.getState().status;
        return status?.kind === 'live' && status.ready;
      },
      cancelAI: () => optionsRef.current.assistant?.cancel(),
      // The real recipe predicate needs the real Sandbox hooks; a test that passes its own `preview` keeps the plain default.
      ...(optionsRef.current.deps?.preview ? {} : { recipeAvailable: makeRecipeAvailable(() => st.getState(), () => previewHandle.recipeInfo?.() ?? null) }),
      ...(canSend ? { aiEligible, sendAI: (input: SendInput) => sendThroughAssistant(optionsRef.current.assistant, input) } : {}),
      stageHandlers: {
        ...DEFAULT_STAGE_HANDLERS,
        recipe: createRecipeStageHandler({}),
        ...(canSend ? { ai: createAiStageHandler({ assistant: { send: (input) => sendThroughAssistant(optionsRef.current.assistant, input) }, eligible: aiEligible, onRateLimited: waitingRateLimitSeam }) } : {}),
      },
      ...(optionsRef.current.deps ?? {}),
    });
    ref.current = c;
    return () => { c.dispose(); if (ref.current === c) ref.current = null; };
  }, [ui]);
  const crewRun = useStudioStore((s) => s.crewRun);
  const stopReason = useSyncExternalStore(ui.subscribe, () => ui.getState().stopReason, () => null);
  return { actions, crewRun, stopReason, ui };
}
