// @node: F14.8
// @node: F14.9 (StageContext.aiLive and codeConsent; the hook's default AI stage handler and eligibility)
// @node: F14.9 (recipe stage seams: StageContext.awaitDecision, ownChanges, halt; applyRecipe and rejectRecipe; ui.recipeWaiting)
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
import { practiceContent } from '../engine/practiceScript';
import { visualKeysOf } from '../engine/runVerify';
import type { Finding } from '../engine/scanFindingTypes';
import { crewStartState, mergedFindings } from '../engine/scanView';
import { runAutoApply, type AutoApplyDeps, type AutoApplyResult, type MeasureOutcome } from '../store/autoApply';
import {
  advance, CREW_NOTES, currentItem, finishRun, markItem, modeRefusal, setMeasure, setMode as setCrewMode, setQueue, setRechecked, setStatus,
  startCrewRunState, stopRunState, TERMINAL_ITEM, type CrewNoteKey, type CrewRunMode, type CrewRunState,
} from '../store/crewRunState';
import { createStore, studioStore, useStudioStore, withLog, type Store, type StudioState } from '../store/useStudioStore';
import { crewProposalFor, proposeQueueFix, runCommand } from '../store/workActions';
import { decideProposal, finishQueueRun, isActive, startQueueRun, type HistoryEntry } from '../store/workSlice';
import { makeAiEligible } from '../engine/crewEligibility';
import { makeRecipeAvailable } from '../engine/crewRecipes';
import { createAiStageHandler } from './crewAiStage';
import { createRecipeStageHandler } from './crewRecipeStage';
import type { AssistantUiState, SendInput } from './useAssistant';
import { layoutStore } from './useLayout';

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
}

/** A stage handler leaves the item finished (through `settleProposal`) or returns the outcome for the controller to apply. A throw marks the item failed. */
export type StageHandler = (ctx: StageContext) => Promise<StageOutcome | void>;
export interface StageHandlers { recipe: StageHandler; ai: StageHandler }

/** The handlers of this build step: every recipe and AI item is skipped with a fixed phrase. A9 replaces them. */
export const DEFAULT_STAGE_HANDLERS: StageHandlers = {
  recipe: async () => ({ status: 'skipped', note: 'skippedNotBuilt' }),
  ai: async () => ({ status: 'skipped', note: 'skippedNotBuilt' }),
};

export interface CrewRunDeps {
  store: Store<StudioState>;
  clock: CrewClock;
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
}

export type CrewRunDepsInput = Partial<CrewRunDeps>;

export interface StartOptions {
  mode?: 'review' | 'autopilot';
  /** Needed with `mode: 'autopilot'`: the caller shows the confirmation sentence and passes `true` after the click. */
  confirmed?: boolean;
  /** Recorded only in A8. A10 runs the audit. */
  deepAudit?: boolean;
  /** The code-lines consent tick of 3A, read by the caller. Without it every AI item is skipped with a plain reason. */
  codeConsent?: boolean;
  /** A11: continue with the same run id. The run always starts in Review. */
  resumeFrom?: { runId: string };
}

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
  stop(): void;
  dispose(): void;
  getState(): { runId: string | null; active: boolean; stopReason: string | null; crew: CrewRunState | null };
  /** Resolves when the loop of the current run has ended (finished, stopped, or disposed). */
  idle(): Promise<void>;
  ui: Store<CrewRunUi>;
}

const RUN_ID = /^[a-z0-9-]{1,40}$/;
const FULL_WIDTHS = [375, 768, 1024];
let idSeq = 0;

function realClock(): CrewClock {
  return { now: () => Date.now(), setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
}

const noteKeyFor = (text: string, fallback: CrewNoteKey): CrewNoteKey => {
  for (const k of Object.keys(CREW_NOTES) as CrewNoteKey[]) if (CREW_NOTES[k] === text) return k;
  return fallback;
};

const newRunId = (raw: string): string => {
  const clean = `r-${raw.toLowerCase().replace(/[^a-z0-9-]/g, '-')}`.slice(0, 40);
  return RUN_ID.test(clean) ? clean : `r-${Date.now().toString(36)}`;
};

type Interrupt = { kind: 'stop' | 'external' | 'manual' | 'autostop' | 'error'; note: CrewNoteKey };

interface Seen { applied: HistoryEntry[]; undone: HistoryEntry[]; proposalId: string | null }

export function createCrewRunController(input: CrewRunDepsInput & { ui?: Store<CrewRunUi> } = {}): CrewRunController {
  const store = input.store ?? studioStore;
  const clock = input.clock ?? realClock();
  const deps: CrewRunDeps = {
    store,
    clock,
    newId: input.newId ?? (() => `${Date.now().toString(36)}${(++idSeq).toString(36)}`),
    preview: input.preview ?? crewPreview,
    contentOf: input.contentOf ?? ((path) => { const s = store.getState(); return s.snapshot ? practiceContent(s.snapshot, s.work.applied, path) : undefined; }),
    recipeAvailable: input.recipeAvailable ?? (() => false),
    aiEligible: input.aiEligible ?? (() => ({ ok: false, reason: GUIDED_REASONS.noOneFileFix })),
    aiLive: input.aiLive ?? (() => false),
    selfEditing: input.selfEditing ?? (() => layoutStore.getState().openPanel === 'edit'),
    cancelAI: input.cancelAI ?? (() => undefined),
    stageHandlers: input.stageHandlers ?? DEFAULT_STAGE_HANDLERS,
  };
  const ui = input.ui ?? createStore<CrewRunUi>({ stopReason: null, deepAuditRequested: false, recipeWaiting: null });

  let disposed = false;
  let phase: 'idle' | 'running' | 'ended' = 'idle';
  let runId: string | null = null;
  let loop: Promise<void> = Promise.resolve();
  let interrupt: Interrupt | null = null;
  let finalized = false;
  let inAuto = false;
  let recipeOwn = false;
  let decision: { itemId: string; settle(value: 'apply' | 'reject' | 'stop'): void } | null = null;
  let abort = new AbortController();
  let codeConsent = false;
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

  // ---- interrupts, waits, and cleanup ------------------------------------------------------------------------------

  const interrupted = (): boolean => interrupt !== null || finalized || disposed;

  function cancelWaiters(): void {
    for (const w of [...waits]) w.cancel();
    waits.clear();
    for (const cancel of [...sleepers]) cancel();
    sleepers.clear();
    for (const t of [...timers]) clock.clearTimer(t);
    timers.clear();
  }

  function raise(kind: Interrupt['kind'], note: CrewNoteKey): void {
    if (interrupt) return;
    interrupt = { kind, note };
    ui.update((u) => ({ ...u, stopReason: CREW_NOTES[note] }));
    abort.abort();
    cancelWaiters();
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
      if (!inAuto && !(recipeOwn && recipeOwnChange(prev, w)) && !expectedChange(prev, s)) { raise('manual', 'stopManual'); return; }
    }
    seen = { ...seen, proposalId: w.proposal?.id ?? null };
  }

  // ---- ending a run ---------------------------------------------------------------------------------------------------

  /** Ends the run as stopped. Safe to call twice. Uses the existing stop logic (rejects a waiting proposal, cancels the AI request). */
  function finalize(): void {
    if (finalized || runId === null || interrupt === null) return;
    finalized = true;
    const why = interrupt;
    releaseSubscription();
    cancelWaiters();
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
      return { ...s, ...withLog(s, clock.now(), { action: 'crew_run_stopped', status: 'info', message: `Run ${runId} stopped. ${CREW_NOTES[why.note]}` }) };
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
      const r = await withTimeout(deps.preview.checkAll(), CREW_RUN_LIMITS.measureTimeoutMs, { status: 'timeout' as const }, { status: 'unavailable' as const });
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
    const r = await deps.preview.checkAll();
    const l = store.getState().preview.layout;
    return { status: r.status, visualKeys: r.status === 'done' && l.status === 'done' ? visualKeysOf(l.findings) : null };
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
    };
  }

  async function runItem(first: CrewItem): Promise<void> {
    const item = itemNow(first.id) ?? first;
    if (item.status !== 'queued') {
      // The queue already decided: a mock-mode or missing-consent AI item, or a recipe item without a measured page.
      logSkipped(item, item.note);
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

  async function drive(opts: StartOptions): Promise<void> {
    try {
      const measurable = await autoMeasure();
      if (checkpoint()) return;
      const state = store.getState();
      const findings = mergedFindings(state);
      const queue = buildCrewQueue({
        findings,
        ctx: {
          aiLive: deps.aiLive(),
          codeConsent: opts.codeConsent === true,
          measurable,
          recipeAvailable: deps.recipeAvailable,
          autoFixAvailable: (f) => crewProposalFor(state, f, deps.contentOf(f.path)) !== null,
          aiEligible: deps.aiEligible,
        },
      });
      updateCrew((c) => setStatus(setQueue(c, queue, findings.map((f) => f.id)), 'running'));
      const measure = ours(store.getState())?.measure.note ?? CREW_NOTES.measureNotRun;
      log('crew_run_measured', 'info', `${measure} Queue: ${queue.items.length} items, ${queue.guided.length} guided, ${queue.leftOut.total} left out.`);
      for (;;) {
        if (checkpoint()) return;
        const crew = ours(store.getState());
        const item = crew ? currentItem(crew) : undefined;
        if (!item) break;
        await runItem(item);
        if (checkpoint()) return;
        updateCrew(advance);
        if (!(await sleep(CREW_RUN_LIMITS.stepGapMs))) { checkpoint(); return; }
      }
      if (checkpoint()) return;
      finishNormally();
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
      const gate = crewStartState(store.getState(), deps.selfEditing());
      if (!gate.enabled) return { ok: false, reason: gate.reason ?? 'The run could not start.' };
      const id = opts.resumeFrom ? opts.resumeFrom.runId : newRunId(deps.newId());
      const mode: CrewRunMode = wantsAutopilot && !opts.resumeFrom ? 'autopilot' : 'review';
      let started = false;
      store.update((s) => {
        const work = startQueueRun(s.work, id, deps.selfEditing());
        if (work === s.work) return s;
        started = true;
        const next: StudioState = { ...s, work, crewRun: startCrewRunState({ runId: id, mode, status: 'measuring' }) };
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
      const w = store.getState().work;
      seen = { applied: w.applied, undone: w.undone, proposalId: null };
      ui.setState({ stopReason: null, deepAuditRequested: opts.deepAudit === true, recipeWaiting: null });
      releaseSubscription();
      unsub = store.subscribe(onStore);
      if (mode === 'autopilot') log('crew_autopilot_on', 'info', 'Autopilot is on for this run.');
      loop = drive(opts);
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

    stop() {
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
        // An unfinished Autopilot re-check is treated as timed out, so its change is kept or undone now and nothing is left half done.
        for (const [h, fn] of [...autoTimers]) { clock.clearTimer(h); autoTimers.delete(h); fn(); }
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
  stop(): void;
}

export interface UseCrewRunOptions {
  /** The assistant the app already has: its status tells live from mock, and `cancel` is the Stop effect. */
  assistant?: { ui?: Store<AssistantUiState>; cancel(): void; send?(input: SendInput): string | null };
  /** Overrides for the defaults below (tests pass fakes here). */
  deps?: CrewRunDepsInput;
}

const NOT_READY: ActionResult = { ok: false, reason: 'The run controller is not ready.' };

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
    stop: () => ref.current?.stop(),
  }), []);
  useEffect(() => {
    const st = optionsRef.current.deps?.store ?? studioStore;
    // With an assistant that can send, the AI stage and its eligibility are real. Without one, AI items stay skipped (A8 behaviour).
    const canSend = typeof optionsRef.current.assistant?.send === 'function';
    const aiEligible = makeAiEligible(() => st.getState(), () => st.getState().crewRun?.measure.done === true);
    const c = createCrewRunController({
      ui,
      aiLive: () => {
        const status = optionsRef.current.assistant?.ui?.getState().status;
        return status?.kind === 'live' && status.ready;
      },
      cancelAI: () => optionsRef.current.assistant?.cancel(),
      // The real recipe predicate needs the real Sandbox hooks; a test that passes its own `preview` keeps the plain default.
      ...(optionsRef.current.deps?.preview ? {} : { recipeAvailable: makeRecipeAvailable(() => st.getState(), () => previewHandle.recipeInfo?.() ?? null) }),
      ...(canSend ? { aiEligible } : {}),
      stageHandlers: {
        ...DEFAULT_STAGE_HANDLERS,
        recipe: createRecipeStageHandler({}),
        ...(canSend ? { ai: createAiStageHandler({ assistant: { send: (input) => optionsRef.current.assistant?.send?.(input) ?? 'The AI is not available.' }, eligible: aiEligible }) } : {}),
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
