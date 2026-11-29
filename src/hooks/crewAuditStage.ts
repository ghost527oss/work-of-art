// @node: F14.10
// @node: F13.5 (each chunk request carries a Repo Map built around that chunk's file, only with the code-lines consent)
// The Deep Audit stage of the crew run (3B-3, design 6.2, R16): at most 12 windows of key files go to the AI, one request each, and
// every finding is checked against the CURRENT practice copy before it is kept. It never proposes a patch and never changes a file or
// the History: it only adds "Possible (AI)" findings to the in-memory list (`state.audit.aiFindings`).
// The run controller calls `planAudit` and `runAuditChunks` and owns the clock, the waits, and the end of the stage. The AI's words
// (title, explanation, quote, limitations) are kept only inside the findings in memory; this module logs nothing and writes no note
// from them. Only counts and paths go to `crewRun.audit`.
import { AUDIT_LIMITS } from '../config/auditLimits';
import { auditSkipCounts, rankAuditChunks, type AuditChunk, type AuditInput } from '../engine/audit/auditRank';
import { buildAuditRequest } from '../engine/audit/auditRequest';
import { createAiFinding, mergeAiFindings, verifyAuditResponse } from '../engine/audit/auditVerify';
import { containsSecret } from '../engine/redact';
import { applyCorrections } from '../engine/understandingView';
import { offlineFindings } from '../engine/scanView';
import { setAiFindings } from '../store/auditSlice';
import { repoMapBuilderFor } from './repoMapForState';
import { addAiRequest, aiRequestRefusal, setAudit, type CrewAuditInfo, type CrewNoteKey, type CrewRunState } from '../store/crewRunState';
import type { Store, StudioState } from '../store/useStudioStore';
import type { AIRequest, AIResult, ApiError } from '../types/contracts';
import type { RateLimitedDecision } from './crewAiStage';
import type { SendInput } from './useAssistant';

function auditInputOf(state: StudioState, contentOf: (path: string) => string | undefined): AuditInput | null {
  const snap = state.snapshot;
  if (!snap) return null;
  const u = state.understanding;
  const effective = u.result ? applyCorrections(u.result, u.corrections) : [];
  const byPath = new Map(effective.map((f) => [f.path, f]));
  return {
    files: snap.files,
    contentOf,
    findings: offlineFindings(state),
    edges: u.result?.edges,
    labelsOf: (p) => byPath.get(p)?.labels,
    ignored: (p) => byPath.get(p)?.ignored === true,
  };
}

/** The audit chunks for the current project: the ranked windows of key files (paths and line numbers only). */
export function planAudit(state: StudioState, contentOf: (path: string) => string | undefined): AuditChunk[] {
  const input = auditInputOf(state, contentOf);
  return input ? rankAuditChunks(input) : [];
}

/** How many files the audit would not send because the practice copy holds a likely secret. A number only. */
export function auditWithheldCount(state: StudioState, contentOf: (path: string) => string | undefined): number {
  const input = auditInputOf(state, contentOf);
  return input ? auditSkipCounts(input).secret_content : 0;
}

/** What the stage needs from the controller. Everything else (timers, waiting, the end of the run) stays in the controller. */
export interface AuditStageCtx {
  readonly runId: string;
  readonly store: Store<StudioState>;
  readonly signal: AbortSignal;
  newId(): string;
  /** False once the run was stopped or disposed. */
  alive(): boolean;
  /** The practice copy of a file. */
  contentOf(path: string): string | undefined;
  /** The run's code-lines consent. The Repo Map is added only when this is true. Absent means false. */
  codeConsent?: boolean;
  /** Sends one queue-owned request (the assistant's `send`). */
  send(input: SendInput): string | null;
  /** The shared wait helper. `counters.waits` is this window's own wait count; the helper adds one when it returns `retry`. */
  rateLimited(error: ApiError, counters: { waits: number }): Promise<RateLimitedDecision>;
}

export interface AuditStageResult {
  /** The windows that were not finished (the one that hit the daily limit and all after it). Empty when the audit is over. */
  remaining: AuditChunk[];
  /** The free daily limit was reached: the run goes on with what was found and pauses before the first AI item. */
  quotaHit: boolean;
  /** The first-live-request notice was not accepted. */
  declined: boolean;
  /** A fixed phrase about why the audit ended early (a CREW_NOTES key), if it did. */
  note?: CrewNoteKey;
}

type Attempt =
  | { kind: 'result'; result: AIResult }
  | { kind: 'rate_limited'; error: ApiError }
  | { kind: 'error' }
  | { kind: 'declined' }
  | { kind: 'replaced' }
  | { kind: 'cancelled' }
  | { kind: 'stopped' }
  | { kind: 'unsent' };

const crewOf = (ctx: AuditStageCtx): CrewRunState | null => {
  const c = ctx.store.getState().crewRun;
  return c && c.runId === ctx.runId ? c : null;
};
const crewUpdate = (ctx: AuditStageCtx, change: (c: CrewRunState) => CrewRunState): void =>
  ctx.store.update((s) => {
    const c = s.crewRun;
    if (!c || c.runId !== ctx.runId) return s;
    const n = change(c);
    return n === c ? s : { ...s, crewRun: n };
  });
const infoOf = (c: CrewRunState): CrewAuditInfo => c.audit ?? { enabled: true, chunksTotal: 0, chunksDone: 0, found: 0, dropped: 0, files: [] };
const addDone = (ctx: AuditStageCtx, extra: { found?: number; dropped?: number; path?: string }): void =>
  crewUpdate(ctx, (c) => {
    const a = infoOf(c);
    const files = extra.path !== undefined && !a.files.includes(extra.path) ? [...a.files, extra.path] : a.files;
    return setAudit(c, { ...a, enabled: true, chunksDone: a.chunksDone + 1, found: a.found + (extra.found ?? 0), dropped: a.dropped + (extra.dropped ?? 0), files });
  });

/** A request id the request schema accepts, from the controller's id source. */
const requestIdOf = (raw: string): string => {
  const clean = `audit-${raw}`.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 64);
  return clean.length > 0 ? clean : 'audit-1';
};

function requestOnce(ctx: AuditStageCtx, request: AIRequest, path: string): Promise<Attempt> {
  return new Promise<Attempt>((resolve) => {
    let done = false;
    const finish = (a: Attempt): void => {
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
    let message: string | null;
    try {
      message = ctx.send({
        snapshot,
        instruction: request.instruction,
        taskType: 'audit',
        selectedPaths: [path],
        includeContent: true,
        requestId: request.requestId,
        bypassCache: true,
        queueOwned: true,
        prebuilt: request,
        onResult: (result) => finish({ kind: 'result', result }),
        onError: (error) => finish(error.code === 'rate_limited' ? { kind: 'rate_limited', error } : { kind: 'error' }),
        onDiscard: (why) => finish(why === 'notice' ? { kind: 'declined' } : why === 'replaced' ? { kind: 'replaced' } : { kind: 'cancelled' }),
      });
    } catch {
      message = 'The request could not be sent.';
    }
    if (message !== null) finish({ kind: 'unsent' });
  });
}

type ChunkEnd = 'done' | 'quota' | 'declined' | 'stop' | 'cap' | 'busy' | 'full';

/** The Repo Map for one chunk's file (that file is the focus), or undefined when no scan exists or the map is empty. Never throws. */
function mapFor(ctx: AuditStageCtx, path: string): string | undefined {
  try {
    const build = repoMapBuilderFor(ctx.store.getState(), ctx.contentOf);
    const made = build ? build([path]) : null;
    return made && made.text !== '' ? made.text : undefined;
  } catch {
    return undefined;
  }
}

/** One window: up to a few sends (rate limits only), then it is done. Never throws. */
async function auditOne(ctx: AuditStageCtx, chunk: AuditChunk): Promise<ChunkEnd> {
  const counters = { waits: 0 };
  // Every send counts toward the audit cap, so this loop ends at the latest when the cap is reached.
  for (let pass = 0; pass < AUDIT_LIMITS.maxChunks + 4; pass++) {
    if (!ctx.alive()) return 'stop';
    const state = ctx.store.getState();
    const crew = crewOf(ctx);
    if (!crew) return 'stop';
    if (aiRequestRefusal(crew, 'audit') !== null) return 'cap';
    if (state.audit.aiFindings.length >= AUDIT_LIMITS.maxAiBugs) return 'full';
    if (state.ai.status === 'pending') return 'busy';
    const content = ctx.contentOf(chunk.path);
    // Windows cut by the daily limit run later, on the practice copy as it is then: a file that now holds a likely secret is still never sent.
    const built = content === undefined || containsSecret(content) ? null : buildAuditRequest({ chunk, content, requestId: requestIdOf(ctx.newId()), repoMap: ctx.codeConsent === true ? mapFor(ctx, chunk.path) : undefined });
    if (!built || !built.ok) { addDone(ctx, {}); return 'done'; }

    crewUpdate(ctx, (c) => addAiRequest(c, 'audit'));
    const attempt = await requestOnce(ctx, built.request, chunk.path);
    if (!ctx.alive() || attempt.kind === 'stopped') return 'stop';

    switch (attempt.kind) {
      case 'declined':
        return 'declined';
      case 'replaced':
        // Another send took the place of the held request: not a decline. The audit ends with the same "busy" note as a request that is already running.
        return 'busy';
      case 'unsent':
      case 'error':
      case 'cancelled':
        addDone(ctx, {});
        return 'done';
      case 'rate_limited': {
        let decision: RateLimitedDecision;
        try { decision = await ctx.rateLimited(attempt.error, counters); } catch { decision = 'skip'; }
        if (!ctx.alive()) return 'stop';
        if (decision === 'quota') return 'quota';
        if (decision !== 'retry') { addDone(ctx, {}); return 'done'; }
        continue; // the same window again, after the wait
      }
      case 'result': {
        const response = attempt.result.response;
        const practice = ctx.contentOf(chunk.path);
        if (response.type !== 'audit_findings' || practice === undefined) { addDone(ctx, {}); return 'done'; }
        const checked = verifyAuditResponse({ path: chunk.path, practiceContent: practice, window: built.window, response, area: chunk.area });
        const before = ctx.store.getState().audit.aiFindings;
        const added = checked.kept.map((k, i) => createAiFinding(k, i));
        ctx.store.update((s) => ({ ...s, audit: setAiFindings(s.audit, mergeAiFindings(s.audit.aiFindings, added)) }));
        const kept = Math.max(0, ctx.store.getState().audit.aiFindings.length - before.length);
        addDone(ctx, { found: kept, dropped: checked.dropped, path: chunk.path });
        return 'done';
      }
    }
  }
  return 'done';
}

const END_NOTE: Partial<Record<ChunkEnd, CrewNoteKey>> = { quota: 'auditQuota', declined: 'auditSkipNotice', busy: 'auditSkipBusy', cap: 'auditRequestCap', full: 'auditCapBugs' };

/** Works through `chunks` in order. Stops at the first end that ends the whole audit. Never throws. */
export async function runAuditChunks(ctx: AuditStageCtx, chunks: readonly AuditChunk[]): Promise<AuditStageResult> {
  const remaining = [...chunks];
  while (remaining.length > 0) {
    if (!ctx.alive()) return { remaining, quotaHit: false, declined: false };
    let end: ChunkEnd;
    try { end = await auditOne(ctx, remaining[0]!); } catch { end = 'done'; }
    if (end === 'quota') return { remaining, quotaHit: true, declined: false, note: 'auditQuota' };
    if (end === 'stop') return { remaining, quotaHit: false, declined: false };
    if (end === 'done') { remaining.shift(); continue; }
    // declined, busy, cap, or full: the rest of the audit is not run.
    return { remaining: [], quotaHit: false, declined: end === 'declined', note: END_NOTE[end] as CrewNoteKey };
  }
  return { remaining: [], quotaHit: false, declined: false };
}
