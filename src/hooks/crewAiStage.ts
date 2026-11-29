// @node: F14.9
// @node: F13.7 (a Design upgrade item sends its fixed instruction and a template id; the server adds the template text)
// The AI stage of the crew run (3B-3, design 6.5, R7): one single-file AI fix per item, for static findings, visual findings, and
// AI-found bugs. It is a StageHandler: the run controller calls it with a StageContext and it returns the item's outcome.
// What it does for one item: re-check the start conditions, then up to 3 tries in all for the finding (earlier AI Chat tries count):
// send ONE queue-owned request, judge the answer with the same checks AI Chat uses, queue the patch as the one waiting proposal,
// and hand it to `ctx.settleProposal` (Review waits for Approve; Autopilot applies, re-checks, and may undo; an AI-found bug always
// waits for Approve). The AI has no way to approve, reject, undo, stop, or change the mode: this module only reads its answer as a patch.
// Rate limits do NOT use a try. They go to the `onRateLimited` seam (task A10 plugs the wait there); the default skips the item.
// Privacy: the Log, the notes, and storage get fixed phrases, paths, and counts only. No AI answer text, title, explanation, quote, or diff
// is ever written by this module. (An AI-found bug's title reaches only the request's instruction, which is data and is never logged.)
import { AI_LIVE } from '../config/aiLive';
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { reverifyAiFinding } from '../engine/audit/auditVerify';
import { checkAIProposal } from '../engine/aiProposal';
import { GUIDED_REASONS, originOf, type AiEligibility, type CrewItem } from '../engine/crewQueue';
import type { Finding } from '../engine/scanFindingTypes';
import { DESIGN_INSTRUCTION, isDesignFinding, templateIdOfDesignItem } from '../engine/designTarget';
import { practiceContent } from '../engine/practiceScript';
import { visualMeasuredLine } from '../engine/visualMeasured';
import { AI_FOUND_SKILL_ID, scanSkillById } from '../skillbook';
import { queueAIProposal } from '../store/aiProposalActions';
import { aiCountAttempt } from '../store/aiSlice';
import { RECHECK_WIDTHS } from '../store/autoApply';
import { setAiFindings } from '../store/auditSlice';
import { addAiRequest, aiRequestRefusal, bumpItem, reopenUndone, setItemLine, type CrewNoteKey, type CrewRunState } from '../store/crewRunState';
import { withLog } from '../store/useStudioStore';
import { findCrewFinding } from '../store/workActions';
import type { Proposal } from '../store/workSlice';
import type { AIRequest, AIResult, ApiError } from '../types/contracts';
import type { StageContext, StageHandler, StageOutcome } from './useCrewRun';
import type { SendInput } from './useAssistant';

/** The fixed sentence every AI fix request carries (R7.3). */
export const AI_FIX_INSTRUCTION = 'Fix this problem with the smallest possible change in this one file.';

/** How long a cleaned AI title may be inside the instruction of an AI-found bug's request. */
export const AI_TITLE_MAX_CHARS = 80;

/** What the stage needs from the assistant: only `send`. The controller of `useAssistant` has it. */
export interface AiStageAssistant { send(input: SendInput): string | null }

/** What the seam decides after a rate limit. `retry` makes another request without using a try; `skip` skips the item; `quota` ends the AI items for the run (A10 pauses the run). */
export type RateLimitedDecision = 'retry' | 'skip' | 'quota';

/**
 * THE SEAM FOR TASK A10. Called when a live request failed with a rate limit. The error carries only `retryAfterSeconds` (0 to 86,400)
 * and `limit` (minute, day, unknown), never provider text. An implementation may wait (using `ctx.sleep` and the clock) and then return
 * `retry`. The default skips the item with "The free AI stayed busy.".
 */
export type OnRateLimited = (error: ApiError, item: CrewItem, ctx: StageContext) => RateLimitedDecision | Promise<RateLimitedDecision>;
export const defaultOnRateLimited: OnRateLimited = () => 'skip';

export interface AiStageDeps {
  assistant: AiStageAssistant;
  /** Re-checks eligibility right before a request (the file may have changed since the queue was built). Optional. */
  eligible?: (f: Finding) => AiEligibility;
  /** Default: skip. See `OnRateLimited`. */
  onRateLimited?: OnRateLimited;
}

/** The result of ONE request, judged. `proposal` carries a patch that already passed `checkAIProposal` (nothing is queued yet). */
export type AiAttempt =
  | { kind: 'proposal'; proposal: Proposal }
  | { kind: 'bad' }
  | { kind: 'rate_limited'; error: ApiError }
  | { kind: 'error'; error: ApiError }
  | { kind: 'declined' }
  | { kind: 'replaced' }
  | { kind: 'cancelled' }
  | { kind: 'stopped' }
  | { kind: 'unsent' };

/** Keeps a title short and plain: letters, digits, spaces, and a few marks. It is data inside the instruction, never logged. */
export function cleanTitle(raw: string | undefined): string {
  const t = (raw ?? '').replace(/[^\p{L}\p{N} .,;:'()_/-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return t.length > AI_TITLE_MAX_CHARS ? t.slice(0, AI_TITLE_MAX_CHARS).trim() : t;
}

/** The instruction for a finding: the fixed sentence, plus (AI-found bugs only) the verified line and the cleaned AI title. */
export function instructionFor(f: Pick<Finding, 'id' | 'origin' | 'measure' | 'skillId' | 'firstLine' | 'aiTitle'>): string {
  if (isDesignFinding(f)) return DESIGN_INSTRUCTION;
  if (originOf(f) !== 'ai') return AI_FIX_INSTRUCTION;
  const title = cleanTitle(f.aiTitle);
  return title ? `${AI_FIX_INSTRUCTION} A possible bug was reported on line ${f.firstLine}: ${title}.` : `${AI_FIX_INSTRUCTION} A possible bug was reported on line ${f.firstLine}.`;
}

const stopped = (): StageOutcome => ({ status: 'skipped', note: 'skippedStopped' });
const skip = (note: CrewNoteKey): StageOutcome => ({ status: 'skipped', note });
const fail = (note: CrewNoteKey): StageOutcome => ({ status: 'failed', note });

/** Retries after a rate limit are bounded here too, so a seam that always says `retry` cannot loop for ever. */
const MAX_RATE_RETRIES = CREW_RUN_LIMITS.maxWaitsPerItem;

export function createAiStageHandler(deps: AiStageDeps): StageHandler {
  const onRateLimited = deps.onRateLimited ?? defaultOnRateLimited;
  /** `runId:runSeq` of the run whose first-live-request notice was not accepted. The rest of that run's AI items are skipped. */
  let declinedRun: string | null = null;

  const crewUpdate = (ctx: StageContext, change: (c: CrewRunState) => CrewRunState): void =>
    ctx.store.update((s) => {
      const c = s.crewRun;
      if (!c || c.runId !== ctx.runId) return s;
      const n = change(c);
      return n === c ? s : { ...s, crewRun: n };
    });
  const crewNow = (ctx: StageContext): CrewRunState | null => {
    const c = ctx.store.getState().crewRun;
    return c && c.runId === ctx.runId ? c : null;
  };
  const log = (ctx: StageContext, action: string, status: 'info' | 'failed', message: string, paths: string[]): void =>
    ctx.store.update((s) => ({ ...s, ...withLog(s, ctx.clock.now(), { action, status, message, affectedPaths: paths }) }));
  const attemptsOf = (ctx: StageContext, id: string): number => ctx.store.getState().ai.attempts?.[id] ?? 0;

  /** Sends ONE queue-owned request and waits for its single outcome. Never throws; settles when the run is stopped. */
  function requestOnce(ctx: StageContext, f: Finding): Promise<AiAttempt> {
    return new Promise<AiAttempt>((resolve) => {
      let done = false;
      const finish = (a: AiAttempt): void => {
        if (done) return;
        done = true;
        ctx.signal.removeEventListener('abort', onAbort);
        resolve(a);
      };
      const onAbort = (): void => finish({ kind: 'stopped' });
      if (ctx.signal.aborted) return finish({ kind: 'stopped' });
      ctx.signal.addEventListener('abort', onAbort, { once: true });
      const snapshot = ctx.store.getState().snapshot;
      if (!snapshot) return finish({ kind: 'unsent' });
      const visual = originOf(f) === 'measured';
      const measured = visual ? visualMeasuredLine(f) : null;
      // 3B-2: a Design upgrade names its template by id only. The server looks the template up; the browser never sends its text.
      const templateId = isDesignFinding(f) ? templateIdOfDesignItem(f.id) : null;
      const skillOk = f.skillId !== AI_FOUND_SKILL_ID && scanSkillById(f.skillId) !== undefined;
      const judge = (result: AIResult, request: AIRequest): AiAttempt => {
        const check = checkAIProposal(ctx.store.getState(), request, result, { findingId: f.id, newId: ctx.newId, queueOwned: true });
        return check.ok ? { kind: 'proposal', proposal: check.proposal } : { kind: 'bad' };
      };
      let message: string | null;
      try {
        message = deps.assistant.send({
          snapshot,
          instruction: instructionFor(f),
          taskType: 'suggest_change',
          selectedPaths: [f.path],
          includeContent: true,
          finding: { path: f.path, firstLine: f.firstLine, ...(skillOk ? { skillId: f.skillId } : {}) },
          findingId: f.id,
          ...(measured !== null ? { measured } : {}),
          ...(templateId !== null ? { templateId } : {}),
          bypassCache: true,
          queueOwned: true,
          onResult: (result, request) => finish(judge(result, request)),
          onError: (error) => finish(error.code === 'rate_limited' ? { kind: 'rate_limited', error } : { kind: 'error', error }),
          onDiscard: (why) => finish(why === 'notice' ? { kind: 'declined' } : why === 'replaced' ? { kind: 'replaced' } : { kind: 'cancelled' }),
        });
      } catch {
        message = 'The request could not be built.';
      }
      if (message !== null) finish({ kind: 'unsent' });
    });
  }

  /** True when the latest layout check covers all three widths. */
  const fullyMeasured = (s: { preview: { layout: { status: string; widths: number[] } } }): boolean =>
    s.preview.layout.status === 'done' && RECHECK_WIDTHS.every((w) => s.preview.layout.widths.includes(w));

  /**
   * A14 gate fix (@node: F14.9). A patch applied earlier in the run rebuilds the preview, and the Sandbox then keeps only a one-width
   * check, so a visual item is missing from the "latest check" and would be skipped. Measure at all widths again first (the same bounded
   * call the recipe stage uses; scripts are never turned on). Ends at once when the run is stopped.
   */
  async function remeasureForVisual(ctx: StageContext): Promise<void> {
    if (fullyMeasured(ctx.store.getState())) return;
    await new Promise<void>((resolve) => {
      const done = (): void => { ctx.signal.removeEventListener('abort', done); resolve(); };
      if (ctx.signal.aborted) return done();
      ctx.signal.addEventListener('abort', done, { once: true });
      let p: Promise<unknown>;
      try { p = ctx.preview.checkAll(ctx.signal); } catch { return done(); }
      p.then(done, done);
    });
  }

  return async function aiStage(ctx: StageContext): Promise<StageOutcome> {
    const item = ctx.item;
    const key = `${ctx.runId}:${ctx.store.getState().work.runSeq}`;
    let rateRetries = 0;
    let triedHere = 0;
    // Each pass either returns, uses one try, or retries after a rate limit (bounded). So the loop always ends.
    for (let pass = 0; pass < AI_LIVE.maxAttemptsPerFinding + MAX_RATE_RETRIES + 2; pass++) {
      if (!ctx.alive()) return stopped();
      if (declinedRun === key) return skip('skippedNotice');

      // ---- start conditions, re-checked every pass ------------------------------------------------------------------
      if (!ctx.aiLive()) return skip('skipMock');
      if (!ctx.codeConsent) return skip('skipConsent');
      if (item.origin === 'measured') {
        await remeasureForVisual(ctx);
        if (!ctx.alive()) return stopped();
      }
      const state = ctx.store.getState();
      const crew = crewNow(ctx);
      if (!crew) return skip('noCrewRun');
      let f = findCrewFinding(state, item);
      if (!f) return skip('targetMissing');
      // A14 review fix 2: an AI-found bug was verified once, when the audit ran. Check it again against the practice copy as it is now.
      if (originOf(f) === 'ai') {
        const content = state.snapshot ? practiceContent(state.snapshot, state.work.applied, f.path) : undefined;
        const again = content === undefined ? ({ kind: 'gone' } as const) : reverifyAiFinding(f, content);
        if (again.kind === 'gone') return skip('aiLineChanged');
        if (again.kind === 'moved') {
          const moved: Finding = { ...f, firstLine: again.line, lastLine: again.line };
          ctx.store.update((s) => ({ ...s, audit: setAiFindings(s.audit, s.audit.aiFindings.map((x) => (x.id === moved.id ? moved : x))) }));
          crewUpdate(ctx, (c) => setItemLine(c, item.id, again.line));
          f = moved;
        }
      }
      if (attemptsOf(ctx, f.id) >= AI_LIVE.maxAttemptsPerFinding) return triedHere > 0 ? fail('failedAnswer') : skip('skippedAttempts');
      if (deps.eligible) {
        const e = deps.eligible(f);
        if (!e.ok) return skip(e.reason === GUIDED_REASONS.attemptsUsed ? 'skippedAttempts' : 'skippedChecks');
      }
      if (aiRequestRefusal(crew, 'fix') !== null) return skip('aiRequestCap');
      if (state.ai.status === 'pending') return skip('skippedAiBusy');
      if (state.work.proposal !== null) return skip('proposalMismatch');

      // ---- one request ----------------------------------------------------------------------------------------------
      crewUpdate(ctx, (c) => addAiRequest(c, 'fix'));
      const attempt = await requestOnce(ctx, f);
      if (!ctx.alive() || attempt.kind === 'stopped') return stopped();

      switch (attempt.kind) {
        case 'declined':
          declinedRun = key;
          log(ctx, 'crew_ai_notice_declined', 'info', 'The AI notice was not accepted, so the AI items of this run were skipped.', []);
          return skip('skippedNotice');
        case 'replaced':
          // Another send (an AI Chat question) took the place of the held request. That is not a decline: only this item is skipped.
          return skip('skippedAiBusy');
        case 'cancelled':
          return skip('skippedAiCancelled');
        case 'unsent':
          return fail('failedAnswer');
        case 'error':
          // Network, timeout, or a provider failure: no try is used, and the same item is not tried again at once.
          return fail('failedNetwork');
        case 'rate_limited': {
          if (rateRetries >= MAX_RATE_RETRIES) return skip('skippedBusy');
          let decision: RateLimitedDecision;
          try { decision = await onRateLimited(attempt.error, item, ctx); } catch { decision = 'skip'; }
          if (!ctx.alive()) return stopped();
          if (decision === 'quota') return skip('notTriedQuota');
          if (decision !== 'retry') return skip('skippedBusy');
          rateRetries++;
          continue; // no try used
        }
        case 'bad': {
          triedHere++;
          crewUpdate(ctx, (c) => bumpItem(c, item.id, 'tries'));
          ctx.store.update((s) => ({ ...s, ai: aiCountAttempt(s.ai, f.id) }));
          log(ctx, 'crew_ai_try_failed', 'failed', `The AI answer for ${f.path} could not be used (try ${Math.min(attemptsOf(ctx, f.id), AI_LIVE.maxAttemptsPerFinding)} of ${AI_LIVE.maxAttemptsPerFinding}).`, [f.path]);
          continue;
        }
        case 'proposal': {
          triedHere++;
          const proposal = attempt.proposal;
          // Queue it as the one waiting proposal. This also counts the try (the same code AI Chat uses).
          ctx.store.update((s) => queueAIProposal(s, proposal, ctx.clock.now()));
          crewUpdate(ctx, (c) => bumpItem(c, item.id, 'tries'));
          if (ctx.store.getState().work.proposal?.id !== proposal.id) {
            ctx.store.update((s) => ({ ...s, ai: aiCountAttempt(s.ai, f.id) }));
            continue;
          }
          const outcome = await ctx.settleProposal(proposal.id);
          if (!ctx.alive()) return outcome;
          if (outcome.status !== 'undone') return outcome; // kept, rejected, skipped, or failed: the item is finished
          // Autopilot undid the change after its re-check failed. That try is already counted. Try again if tries and caps remain.
          const left = attemptsOf(ctx, f.id) < AI_LIVE.maxAttemptsPerFinding;
          const c2 = crewNow(ctx);
          if (!left || !c2 || aiRequestRefusal(c2, 'fix') !== null) return outcome;
          // A visual finding is gone from the latest check until the Sandbox measures again: with nothing to fix, the item stays undone.
          if (!findCrewFinding(ctx.store.getState(), item)) return outcome;
          crewUpdate(ctx, (c) => reopenUndone(c, item.id));
          continue;
        }
      }
    }
    return fail('failedAnswer');
  };
}
