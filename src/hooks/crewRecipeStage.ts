// @node: F14.9
// The recipe stage of the crew run (3B-3, design 6.4, R3): free visual fixes (the 3B-1 recipes) for measured findings. It is a
// StageHandler: the run controller calls it with a StageContext and it returns the item's outcome.
// What it does for one item: re-check the start conditions (static look-only page, scripts off, a finished check at 375, 768, and
// 1024 px for the current content), then, in Review, wait for the user's Apply or Not now (the item is `waiting`); in Autopilot, apply
// at once. "Apply" is the 3B-1 recipe controller's `start`: it applies the change through `applyUserEdit` (stamped with the run id),
// waits for the Sandbox's three-width re-measure, and keeps the change only if the problem is gone and nothing new appeared, else
// undoes it. That rule is UNCHANGED; this module only starts it and reads its end state. If the Sandbox closes or changes mode while
// the recipe is active, the recipe is undone and the remaining recipe items are skipped. Stop undoes an unfinished recipe too.
// One recipe at a time: the loop works on one item at a time and each item makes (and disposes) its own recipe controller.
// Privacy: item notes come only from CREW_NOTES. The recipe controller's plain reason is mapped to a fixed phrase and never copied.
import { type PreviewInfo, crewInfoStore, onSandboxGone, waitForStore } from '../edit/previewHandle';
import type { Finding } from '../engine/scanFindingTypes';
import { findCrewFinding } from '../store/workActions';
import { AUTO_APPLY_LOG, AUTOPILOT_OFF_LINE, undoRecipeEntry } from '../store/autoApply';
import { countAutoApplied, markItem, setRechecked, type CrewNoteKey, type CrewRunState } from '../store/crewRunState';
import { setRecipeState } from '../store/previewActions';
import { withLog, type Store } from '../store/useStudioStore';
import { createRecipeController, FULL_WIDTHS, offerFor, WHY, type RecipeController } from './useRecipe';
import type { StageContext, StageHandler, StageOutcome } from './useCrewRun';

export interface RecipeStageDeps {
  /** The page info the recipe needs. Default: the Sandbox panel's own (`crewInfoStore`), empty when the panel is not mounted. */
  info?: Store<PreviewInfo>;
  /** Calls `fn` when the Sandbox panel goes away. Default: `onSandboxGone` of the preview handle. Returns the remover. */
  onSandboxGone?(fn: () => void): () => void;
  /** Builds the recipe controller for one item (a test seam). Default: the 3B-1 controller bound to the run's store and clock. */
  makeController?(ctx: StageContext, info: Store<PreviewInfo>): RecipeController;
}

const HTML_PAGE = /\.html?$/i;
const stopped = (): StageOutcome => ({ status: 'skipped', note: 'skippedStopped' });
const skip = (note: CrewNoteKey): StageOutcome => ({ status: 'skipped', note });

/** The plain reason of an undone recipe, mapped to the run's own fixed phrase. Anything else gets the generic "could not be re-checked". */
function undoneNote(message: string | undefined): CrewNoteKey {
  const m = message ?? '';
  if (m.includes(WHY.still)) return 'undoneStill';
  if (m.includes(WHY.newer)) return 'undoneLayout';
  if (m.includes(WHY.unfinished) || m.includes(WHY.slow)) return 'undoneTimeout';
  return 'failedRecheck';
}

const fullCheck = (s: { preview: { layout: { status: string; widths: number[] } } }): boolean =>
  s.preview.layout.status === 'done' && FULL_WIDTHS.every((w) => s.preview.layout.widths.includes(w));

export function createRecipeStageHandler(deps: RecipeStageDeps = {}): StageHandler {
  const info = deps.info ?? crewInfoStore;
  const watchGone = deps.onSandboxGone ?? onSandboxGone;
  /** `runId:runSeq` and the fixed note the rest of that run's recipe items are skipped with. */
  let skipRest: { key: string; note: CrewNoteKey } | null = null;

  const crewUpdate = (ctx: StageContext, change: (c: CrewRunState) => CrewRunState): void =>
    ctx.store.update((s) => {
      const c = s.crewRun;
      if (!c || c.runId !== ctx.runId) return s;
      const n = change(c);
      return n === c ? s : { ...s, crewRun: n };
    });

  /** Waits for `work`, but ends at once (with `'stop'`) when the run is stopped. Never throws. */
  function orStop<T>(ctx: StageContext, work: Promise<T>): Promise<T | 'stop'> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v: T | 'stop'): void => { if (done) return; done = true; ctx.signal.removeEventListener('abort', onAbort); resolve(v); };
      const onAbort = (): void => finish('stop');
      if (ctx.signal.aborted) return finish('stop');
      ctx.signal.addEventListener('abort', onAbort, { once: true });
      work.then(finish, () => finish('stop'));
    });
  }

  /** The conditions of the stage, checked when an item starts and again after Review's Apply. A fixed note, `'stopped'`, or null (all good). */
  async function preconditions(ctx: StageContext): Promise<CrewNoteKey | 'stopped' | null> {
    const pv = ctx.store.getState().preview;
    const i = info.getState();
    if (pv.mode !== 'static' || pv.scripts || pv.status !== 'ready' || !pv.entryPath || !HTML_PAGE.test(pv.entryPath) || !i.editable || !i.ready) return 'skippedSandbox';
    if (fullCheck(ctx.store.getState())) return null;
    // The page was measured at Start, but a change since then made the old result obsolete. One bounded re-measure, scripts never turned on.
    const r = await orStop(ctx, ctx.preview.checkAll(ctx.signal));
    if (r === 'stop' || !ctx.alive()) return 'stopped';
    return r.status === 'done' && fullCheck(ctx.store.getState()) ? null : 'skipNotMeasurable';
  }

  /** Finds the finding in the latest check and what its recipe would do now. A fixed note when there is none. */
  function target(ctx: StageContext): { finding: Finding } | { note: CrewNoteKey } {
    const state = ctx.store.getState();
    const f = findCrewFinding(state, ctx.item);
    if (!f) return { note: 'targetMissing' };
    const offer = offerFor(state, info.getState(), f, 'check');
    return offer.ok ? { finding: f } : { note: 'skippedNoFix' };
  }

  function makeController(ctx: StageContext): RecipeController {
    if (deps.makeController) return deps.makeController(ctx, info);
    return createRecipeController(ctx.store, info, {
      now: () => ctx.clock.now(),
      newId: ctx.newId,
      setTimer: (fn, ms) => ctx.clock.setTimer(fn, ms),
      clearTimer: (h) => ctx.clock.clearTimer(h),
      // A run in progress refuses the plain Undo command, so the recipe's own undo goes through the run's single-entry undo.
      undoEntry: undoRecipeEntry,
    });
  }

  /** Applies the recipe for `finding`, waits for its keep-or-undo end, and returns the item's outcome. */
  async function applyAndJudge(ctx: StageContext, finding: Finding, key: string): Promise<StageOutcome> {
    const controller = makeController(ctx);
    const hold: { offGone: (() => void) | null } = { offGone: null };
    const onAbort = (): void => controller.dispose(); // undoes an unfinished recipe before the run ends
    ctx.signal.addEventListener('abort', onAbort, { once: true });
    const autopilot = ctx.mode() === 'autopilot';
    try {
      ctx.ownChanges(true);
      // A finished state of an earlier recipe must not be mistaken for this one's end.
      ctx.store.update((s) => {
        const st = s.preview.recipe?.status;
        return st === 'kept' || st === 'undone' || st === 'refused' ? setRecipeState(s, undefined) : s;
      });
      const before = ctx.store.getState().work.applied.length;
      controller.actions.start(finding.id);
      // Refused before anything was applied (file changed, secret, too large, history full, or too complex): nothing changed.
      if (ctx.store.getState().work.applied.length === before) return skip('skippedChecks');

      const end = await new Promise<'ended' | 'gone' | 'stop'>((resolve) => {
        let settled = false;
        let wait: { cancel(): void } | null = null;
        const done = (v: 'ended' | 'gone' | 'stop'): void => {
          if (settled) return;
          settled = true;
          wait?.cancel();
          hold.offGone?.();
          ctx.signal.removeEventListener('abort', onStopped);
          resolve(v);
        };
        const onStopped = (): void => done('stop');
        const terminal = (s: ReturnType<typeof ctx.store.getState>): boolean => ['kept', 'undone', 'refused'].includes(s.preview.recipe?.status ?? '');
        const changed = (s: ReturnType<typeof ctx.store.getState>): boolean => s.preview.mode !== 'static' || s.preview.scripts;
        if (ctx.signal.aborted) return done('stop');
        ctx.signal.addEventListener('abort', onStopped, { once: true });
        hold.offGone = watchGone(() => done('gone'));
        // This waiter only watches the store and has no timer (the recipe's own 10 s timer ends a stuck check).
        const w = waitForStore(ctx.store, (s) => terminal(s) || changed(s), { timers: ctx.clock });
        wait = w;
        void w.promise.then((ok) => { if (ok) done(terminal(ctx.store.getState()) ? 'ended' : 'gone'); });
      });

      if (end === 'stop' || !ctx.alive()) return stopped();
      if (end === 'gone') {
        controller.dispose(); // the 3B-1 dispose undoes the recipe
        skipRest = { key, note: 'skippedSandbox' };
        return skip('skippedSandbox');
      }
      const recipe = ctx.store.getState().preview.recipe;
      if (recipe?.status === 'kept') {
        crewUpdate(ctx, (c) => setRechecked(c, ctx.item.id, 'measured'));
        if (autopilot) {
          let capReached = false;
          crewUpdate(ctx, (c) => { const n = countAutoApplied(c); capReached = n.autopilotCapReached && !c.autopilotCapReached; return n; });
          if (capReached) ctx.store.update((s) => ({ ...s, ...withLog(s, ctx.clock.now(), { action: AUTO_APPLY_LOG.autopilotOff, status: 'info', message: AUTOPILOT_OFF_LINE }) }));
        }
        return { status: 'kept', note: 'keptMeasured' };
      }
      if (recipe?.status === 'undone') {
        crewUpdate(ctx, (c) => setRechecked(c, ctx.item.id, 'measured'));
        return { status: 'undone', note: undoneNote(recipe.message) };
      }
      // Refused after the change was applied: the recipe could not undo it (another change came after it). The run must stop and say so.
      ctx.halt(recipe?.message?.includes('another change was made after it') ? 'stopNotNewest' : 'stopUndoRefused');
      return stopped();
    } finally {
      hold.offGone?.();
      ctx.signal.removeEventListener('abort', onAbort);
      ctx.ownChanges(false);
      controller.dispose();
    }
  }

  return async function recipeStage(ctx: StageContext): Promise<StageOutcome> {
    const key = `${ctx.runId}:${ctx.store.getState().work.runSeq}`;
    if (!ctx.alive()) return stopped();
    if (skipRest?.key === key) return skip(skipRest.note);
    const failStage = (note: CrewNoteKey): StageOutcome => { skipRest = { key, note }; return skip(note); };

    const pre = await preconditions(ctx);
    if (pre === 'stopped') return stopped();
    if (pre) return failStage(pre);
    const first = target(ctx);
    if ('note' in first) return skip(first.note);

    if (ctx.mode() !== 'autopilot') {
      // Review: the item waits for your Apply. Nothing changes until then.
      crewUpdate(ctx, (c) => markItem(c, ctx.item.id, 'waiting', 'waitApply'));
      const decision = await ctx.awaitDecision(ctx.item.id);
      if (decision === 'stop' || !ctx.alive()) return stopped();
      crewUpdate(ctx, (c) => markItem(c, ctx.item.id, 'working', 'working'));
      if (decision === 'reject') return { status: 'rejected', note: 'rejected' };
      // You may have waited a while: the same checks run again before anything is applied.
      const again = await preconditions(ctx);
      if (again === 'stopped') return stopped();
      if (again) return failStage(again);
      const now = target(ctx);
      if ('note' in now) return skip(now.note);
      return applyAndJudge(ctx, now.finding, key);
    }
    return applyAndJudge(ctx, first.finding, key);
  };
}
