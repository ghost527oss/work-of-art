// @node: F14.9
// The AI stage of the crew run, with the real store, the real crew run controller, and the real assistant controller.
// Only the provider (the `requestAssistant` service), the clock, and the Sandbox hooks are fakes.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_LIVE } from '../src/config/aiLive';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { AssistantError } from '../src/engine/aiAssistant';
import { makeAiEligible } from '../src/engine/crewEligibility';
import { visualMeasuredLine } from '../src/engine/visualMeasured';
import type { Finding } from '../src/engine/scanFindingTypes';
import { AI_FIX_INSTRUCTION, createAiStageHandler, type OnRateLimited } from '../src/hooks/crewAiStage';
import { createAssistantController } from '../src/hooks/useAssistant';
import { createCrewRunController, DEFAULT_STAGE_HANDLERS, type CrewRunController, type StageHandler } from '../src/hooks/useCrewRun';
import { CREW_NOTES, summaryLines } from '../src/store/crewRunState';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import { buildRecord } from '../src/store/workStorage';
import { runCommand } from '../src/store/workActions';
import type { AIRequest, AIResult } from '../src/types/contracts';
import { aiFound, recipeVisual } from './helpers/runFixtures';
import { patchResult } from './helpers/aiHarness';
import { createFakeClock, drive, fakePreview, tick } from './helpers/clockHarness';
import { PKG, SENT, SQL_JS, practiceOf, reseedAiAtStart, scannedState, withLayout } from './helpers/crewWorld';

// ---- fixtures ---------------------------------------------------------------------------------------------------------

const GOOD_LINE = "db.query('SELECT * FROM t WHERE id = ?', [id]);";
const GOOD = [{ start_line: 2, end_line: 2, new_text: GOOD_LINE }];
/** Changes only the comment, so the problem is still found after it. */
const STILL = [{ start_line: 3, end_line: 3, new_text: '// tried' }];
const FIXED_SQL = SQL_JS.replace("db.query('SELECT * FROM t WHERE id = ' + id);", GOOD_LINE);

const AI_SUMMARY = 'SENTINEL_AI_SUMMARY_one';
const AI_QUESTION = 'SENTINEL_AI_QUESTION_two';
const AI_DIFF_TEXT = 'SENTINEL_AI_DIFFTEXT_three';
const AI_RISK = 'SENTINEL_AI_RISK_four';
const AI_TITLE = 'SENTINEL_AI_TITLE_five';
const AI_NOTE = 'SENTINEL_AI_NOTE_six';
const AI_QUOTE = 'SENTINEL_AI_QUOTE_seven';
const AI_SENTINELS = [AI_SUMMARY, AI_QUESTION, AI_DIFF_TEXT, AI_RISK, AI_TITLE, AI_NOTE, AI_QUOTE, SENT];

const SQL_FILES = { 'server/db.js': SQL_JS, 'package.json': PKG };
const TWO_SQL = { 'server/db.js': SQL_JS, 'server/db2.js': SQL_JS, 'package.json': PKG };
const APP = 'const a = 1;\nfoo(a);\n// plain\n';
const PAGE = '<!doctype html>\n<html>\n<body>\n<h1>Shop</h1>\n<p>Hi</p>\n</body>\n</html>\n';

type Script = (request: AIRequest, n: number) => AIResult | Error | Promise<AIResult>;

const good = (req: AIRequest, edits = GOOD, over: Partial<AIResult> = {}): AIResult => patchResult(req, edits, over);
const goodWithSummary = (req: AIRequest, edits = GOOD): AIResult => {
  const r = good(req, edits);
  const resp = r.response as Extract<AIResult['response'], { type: 'patch_proposal' }>;
  return { ...r, response: { ...resp, summary: AI_SUMMARY, risks: [AI_RISK], tests: [AI_QUESTION] } };
};
const notAPatch = (req: AIRequest): AIResult => ({ requestId: req.requestId, mode: 'live', response: { type: 'clarification', questions: [AI_QUESTION] }, meta: { tier: 'heavy', provider: 'groq', model: 'm', lighter: false, attempts: [] } });
const limited = (retryAfterSeconds = 7) => new AssistantError('rate_limited', 'The free AI is busy.', undefined, { retryAfterSeconds, limit: 'minute' });

interface Opts {
  files?: Record<string, string>;
  over?: Parameters<typeof scannedState>[1];
  script: Script;
  live?: boolean;
  consent?: boolean;
  acceptNotice?: boolean;
  /** Eligibility the QUEUE uses. Default: the real one. */
  queueEligible?: Parameters<typeof createCrewRunController>[0] extends infer D ? (D extends { aiEligible?: infer E } ? E : never) : never;
  /** Eligibility the stage re-checks with. Default: the real one; `null` means none. */
  stageEligible?: ((f: Finding) => ReturnType<ReturnType<typeof makeAiEligible>>) | null;
  onRateLimited?: OnRateLimited;
  preview?: Parameters<typeof fakePreview>[0];
  wrap?: (inner: StageHandler) => StageHandler;
  /** Called with the store before the run starts. */
  prepare?: (store: Store<StudioState>) => void;
}

async function world(o: Opts) {
  const raw = createStore(await scannedState(o.files ?? SQL_FILES, o.over ?? {}));
  if (o.over?.aiFindings) reseedAiAtStart(raw, o.over.aiFindings);
  o.prepare?.(raw);
  const clock = createFakeClock();
  const preview = fakePreview(o.preview ?? {});
  const requests: AIRequest[] = [];
  let reqSeq = 0;
  const assistantCtl = createAssistantController(raw, {
    async requestAssistant(request) {
      requests.push(request);
      const r = await o.script(request, requests.length);
      if (r instanceof Error) throw r;
      return r;
    },
    now: () => clock.now(),
    newId: () => `req-${++reqSeq}`,
    fetchStatus: async () => ({ kind: 'live', ready: true, providers: [] }),
  });
  const actions = assistantCtl.actions;
  await actions.refreshStatus!();
  const ui = actions.ui!;
  if (o.acceptNotice !== false) ui.subscribe(() => { if (ui.getState().noticeOpen) queueMicrotask(() => actions.acceptNotice!()); });
  const globalHandled: string[] = [];
  actions.setResultHandler!(() => { globalHandled.push('global'); });
  const real = makeAiEligible(() => raw.getState(), () => raw.getState().crewRun?.measure.done === true);
  const handlerBase = createAiStageHandler({
    assistant: actions,
    ...(o.stageEligible === null ? {} : { eligible: o.stageEligible ?? real }),
    ...(o.onRateLimited ? { onRateLimited: o.onRateLimited } : {}),
  });
  const handler = o.wrap ? o.wrap(handlerBase) : handlerBase;
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl: CrewRunController = createCrewRunController({
    store: raw, clock, newId, preview, selfEditing: () => false, cancelAI: () => actions.cancel(),
    aiLive: () => o.live ?? true,
    aiEligible: o.queueEligible ?? real,
    stageHandlers: { recipe: DEFAULT_STAGE_HANDLERS.recipe, ai: handler },
  });
  const st = () => raw.getState();
  const cctx = () => ({ now: clock.now(), mode: 'automation' as const, newId });
  return {
    raw, clock, ctl, preview, requests, actions, assistantCtl, globalHandled, st,
    start: (opts: Parameters<CrewRunController['start']>[0] = {}) => ctl.start({ codeConsent: o.consent ?? true, ...opts }),
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, cctx()).state),
    reject: () => raw.update((s) => runCommand(s, { name: 'reject' }, cctx()).state),
    waitProposal: () => drive(clock, () => st().work.proposal !== null),
    finished: () => drive(clock, () => st().crewRun?.status === 'finished' || st().crewRun?.status === 'stopped'),
    item: (path: string) => st().crewRun!.items.find((i) => i.path === path)!,
    dispose: () => { ctl.dispose(); assistantCtl.dispose(); },
  };
}
type World = Awaited<ReturnType<typeof world>>;

const everything = (w: World): string => JSON.stringify({ log: w.st().log, crew: w.st().crewRun, lines: w.st().crewRun?.summary ? summaryLines(w.st().crewRun!.summary!) : [] });
const noAiText = (w: World) => { const t = everything(w); for (const s of AI_SENTINELS) expect(t, s).not.toContain(s); };

// ---- a good patch ---------------------------------------------------------------------------------------------------------

describe('a good patch: Review and Autopilot', () => {
  it('Review: the patch waits for Approve, nothing is applied before it, and Approve keeps it (with the run id)', async () => {
    const w = await world({ script: (req) => good(req) });
    expect((await w.start()).ok).toBe(true);
    await w.waitProposal();
    expect(w.st().crewRun!.items.map((i) => [i.stage, i.origin])).toEqual([['ai', 'scan']]);
    const s = w.st();
    expect(s.work.proposal).toMatchObject({ source: 'ai', path: 'server/db.js', title: 'AI-proposed change to server/db.js' });
    expect(s.work.applied).toHaveLength(0);
    expect(practiceOf(s, 'server/db.js')).toBe(SQL_JS);
    expect(w.item('server/db.js').status).toBe('waiting');
    expect(w.item('server/db.js').note).toBe(CREW_NOTES.waitApprove);
    expect(s.ai.attempts).toEqual({ [w.item('server/db.js').id]: 1 });
    w.approve();
    await w.finished();
    const done = w.st();
    expect(practiceOf(done, 'server/db.js')).toBe(FIXED_SQL);
    expect(done.work.applied).toHaveLength(1);
    expect(done.work.applied[0]!.runId).toBe(done.crewRun!.runId);
    expect(w.item('server/db.js')).toMatchObject({ status: 'kept', tries: 1 });
    expect(w.requests).toHaveLength(1);
    expect(w.clock.pendingCount()).toBe(0);
    w.dispose();
  });

  it('Autopilot: the patch is applied by the app after its own checks and kept; the run counts it', async () => {
    const w = await world({ script: (req) => good(req) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    const s = w.st();
    expect(practiceOf(s, 'server/db.js')).toBe(FIXED_SQL);
    expect(w.item('server/db.js')).toMatchObject({ status: 'kept', tries: 1 });
    expect(s.crewRun!.autoApplied).toBe(1);
    expect(s.crewRun!.aiRequests).toBe(1);
    expect(s.work.applied[0]!.runId).toBe(s.crewRun!.runId);
    w.dispose();
  });

  it('Review: Reject changes nothing, finishes the item as rejected, and stops retrying (one request)', async () => {
    const w = await world({ script: (req) => good(req) });
    await w.start();
    await w.waitProposal();
    w.reject();
    await w.finished();
    expect(w.item('server/db.js').status).toBe('rejected');
    expect(w.requests).toHaveLength(1);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });
});

describe('the request', () => {
  it('is one suggest_change for one file, with the fixed instruction, the file window, the skill id, and nothing else', async () => {
    const w = await world({ script: (req) => good(req) });
    await w.start();
    await w.waitProposal();
    const req = w.requests[0]!;
    expect(req.taskType).toBe('suggest_change');
    expect(req.selectedPaths).toEqual(['server/db.js']);
    expect(req.instruction).toBe(AI_FIX_INSTRUCTION);
    expect(req.instruction).toBe('Fix this problem with the smallest possible change in this one file.');
    expect(req.skillId).toBe('scan.backend.sql-concat');
    expect(req.sourceContext).toHaveLength(1);
    expect(req.sourceContext![0]!.filePath).toBe('server/db.js');
    expect(req.sourceContext![0]!.content).toContain("db.query('SELECT * FROM t WHERE id = ' + id);");
    expect(req.measured).toBeUndefined();
    expect(req.connections).toBeUndefined();
    expect(Object.keys(req).sort()).toEqual(['instruction', 'repoMap', 'requestId', 'selectedPaths', 'skillId', 'sourceContext', 'taskType']);
    expect(JSON.stringify(req)).not.toMatch(/queueOwned|onResult|onError|onDiscard|bypassCache|findingId/);
    w.dispose();
  });

  it('never uses a saved answer: two identical tries both reach the provider', async () => {
    const w = await world({ script: (req) => notAPatch(req) });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(AI_LIVE.maxAttemptsPerFinding);
    expect(w.requests[0]!.instruction).toBe(w.requests[1]!.instruction);
    w.dispose();
  });

  it('the answer goes to the stage only: AI Chat\'s global hand-off never acts on it, and the answer still shows in the AI state', async () => {
    const w = await world({ script: (req) => good(req) });
    await w.start();
    await w.waitProposal();
    expect(w.globalHandled).toEqual([]);
    expect(w.st().ai.status).toBe('done');
    w.approve();
    await w.finished();
    w.dispose();
  });
});

// ---- tries -------------------------------------------------------------------------------------------------------------------

describe('tries: a bad answer counts one, three in all, never a fourth', () => {
  it('three bad answers: three requests, three tries, the item fails with the fixed note, no fourth request', async () => {
    const w = await world({ script: (req) => notAPatch(req) });
    await w.start();
    await w.finished();
    const it0 = w.item('server/db.js');
    expect(w.requests).toHaveLength(3);
    expect(it0).toMatchObject({ status: 'failed', note: CREW_NOTES.failedAnswer, tries: 3 });
    expect(w.st().ai.attempts).toEqual({ [it0.id]: 3 });
    expect(w.st().crewRun!.aiRequests).toBe(3);
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().work.proposal).toBeNull();
    await tick();
    w.clock.fireAll();
    await tick();
    expect(w.requests).toHaveLength(3);
    w.dispose();
  });

  it('a bad answer then a good one: the second request is the second try and the patch waits', async () => {
    const w = await world({ script: (req, n) => (n === 1 ? notAPatch(req) : good(req)) });
    await w.start();
    await w.waitProposal();
    expect(w.requests).toHaveLength(2);
    expect(w.st().ai.attempts).toEqual({ [w.item('server/db.js').id]: 2 });
    expect(w.item('server/db.js').tries).toBe(2);
    w.approve();
    await w.finished();
    expect(w.item('server/db.js').status).toBe('kept');
    w.dispose();
  });

  it('a patch for a different file, or an action answer, is a bad answer (one try each) and nothing is queued or run', async () => {
    const w = await world({
      script: (req, n) => (n === 1
        ? { requestId: req.requestId, mode: 'live', response: { type: 'action', action: 'approve', explanation: AI_SUMMARY } as never, meta: { tier: 'heavy', provider: 'groq', model: 'm', lighter: false, attempts: [] } }
        : { ...good(req), response: { ...(good(req).response as object), affectedPaths: ['other.js'] } as never }),
    });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(3);
    expect(w.item('server/db.js').status).toBe('failed');
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().crewRun!.mode).toBe('review');
    w.dispose();
  });

  it('the count includes earlier AI Chat tries: with 2 used, exactly ONE request is made; with 3 used, none', async () => {
    const two = await world({
      script: (req) => notAPatch(req),
      prepare: (store) => store.update((s) => ({ ...s, ai: { ...s.ai, attempts: { [s.scan.result!.findings.find((f) => f.skillId === 'scan.backend.sql-concat')!.id]: 2 } } })),
    });
    await two.start();
    await two.finished();
    expect(two.requests).toHaveLength(1);
    expect(two.item('server/db.js')).toMatchObject({ status: 'failed' });
    expect(Object.values(two.st().ai.attempts ?? {})).toEqual([3]);
    two.dispose();

    // The queue is told "eligible" and the stage has no eligibility check of its own: the stage's own attempts check is what stops it.
    const three = await world({
      script: (req) => notAPatch(req), queueEligible: () => ({ ok: true }), stageEligible: null,
      prepare: (store) => store.update((s) => ({ ...s, ai: { ...s.ai, attempts: { [s.scan.result!.findings.find((f) => f.skillId === 'scan.backend.sql-concat')!.id]: 3 } } })),
    });
    await three.start();
    await three.finished();
    expect(three.requests).toHaveLength(0);
    expect(three.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedAttempts });
    three.dispose();
  });

  it('the stage eligibility re-check: a finding that became ineligible is skipped with a fixed note and no request', async () => {
    const w = await world({ script: (req) => good(req), stageEligible: () => ({ ok: false, reason: 'SENTINEL_FREE_TEXT_reason' }) });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(0);
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedChecks });
    expect(everything(w)).not.toContain('SENTINEL_FREE_TEXT_reason');
    w.dispose();
  });
});

describe('Autopilot: a failed re-check is undone, counts one try, and tries again', () => {
  it('first patch leaves the problem found: undone; the second is good: kept; two requests and two tries', async () => {
    const w = await world({ script: (req, n) => good(req, n === 1 ? STILL : GOOD) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    const s = w.st();
    expect(w.requests).toHaveLength(2);
    expect(practiceOf(s, 'server/db.js')).toBe(FIXED_SQL);
    expect(w.item('server/db.js')).toMatchObject({ status: 'kept', tries: 2 });
    expect(s.ai.attempts).toEqual({ [w.item('server/db.js').id]: 2 });
    expect(s.crewRun!.autoApplied).toBe(1);
    expect(s.log.some((e) => e.action === 'crew_item_undone' || e.status === 'undone')).toBe(true);
    w.dispose();
  });

  it('three undone patches: the item ends undone, the file is the original, and there is no fourth request', async () => {
    const w = await world({ script: (req) => good(req, STILL) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    const s = w.st();
    expect(w.requests).toHaveLength(3);
    expect(practiceOf(s, 'server/db.js')).toBe(SQL_JS);
    expect(w.item('server/db.js')).toMatchObject({ status: 'undone', tries: 3 });
    expect(Object.values(s.ai.attempts ?? {})).toEqual([3]);
    expect(s.crewRun!.autoApplied).toBe(0);
    w.dispose();
  });

  it('an undone patch with no AI request left in the run ends undone and does not ask again', async () => {
    const w = await world({
      script: (req) => good(req, STILL),
      wrap: (inner) => async (ctx) => { ctx.store.update((s) => ({ ...s, crewRun: { ...s.crewRun!, aiRequests: CREW_RUN_LIMITS.maxAiRequests - 1 } })); return inner(ctx); },
    });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(w.requests).toHaveLength(1);
    expect(w.item('server/db.js').status).toBe('undone');
    w.dispose();
  });
});

// ---- rate limits (the A10 seam) ---------------------------------------------------------------------------------------------

describe('a rate limit does not use a try', () => {
  it('default: the item is skipped with "The free AI stayed busy.", no try is counted, one request', async () => {
    const w = await world({ script: () => limited() });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(1);
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: 'The free AI stayed busy.', tries: 0 });
    expect(CREW_NOTES.skippedBusy).toBe('The free AI stayed busy.');
    expect(w.st().ai.attempts).toBeUndefined();
    expect(w.st().ai.error).toMatchObject({ code: 'rate_limited', retryAfterSeconds: 7, limit: 'minute' });
    w.dispose();
  });

  it('the seam gets the error with its two wait values, the item, and the context; "retry" asks again without a try, then a good patch is try 1', async () => {
    const seen: Array<{ seconds: number | undefined; limit: string | undefined; path: string; run: string }> = [];
    const onRateLimited: OnRateLimited = (err, item, ctx) => { seen.push({ seconds: err.retryAfterSeconds, limit: err.limit, path: item.path, run: ctx.runId }); return 'retry'; };
    const w = await world({ script: (req, n) => (n === 1 ? limited(7) : good(req)), onRateLimited });
    await w.start();
    await w.waitProposal();
    expect(seen).toEqual([{ seconds: 7, limit: 'minute', path: 'server/db.js', run: w.st().crewRun!.runId }]);
    expect(w.requests).toHaveLength(2);
    expect(w.st().ai.attempts).toEqual({ [w.item('server/db.js').id]: 1 });
    expect(w.st().crewRun!.aiRequests).toBe(2);
    w.approve();
    await w.finished();
    expect(w.item('server/db.js').status).toBe('kept');
    w.dispose();
  });

  it('"quota" skips the item as "Not tried: daily free limit."; "skip" and a throwing seam skip as busy', async () => {
    const q = await world({ script: () => limited(), onRateLimited: () => 'quota' });
    await q.start(); await q.finished();
    expect(q.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.notTriedQuota });
    q.dispose();
    const t = await world({ script: () => limited(), onRateLimited: () => { throw new Error('boom'); } });
    await t.start(); await t.finished();
    expect(t.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedBusy });
    t.dispose();
  });

  it('a seam that always says "retry" cannot loop for ever: bounded requests, then skipped as busy, and no try is ever counted', async () => {
    const w = await world({ script: () => limited(), onRateLimited: () => 'retry' });
    await w.start();
    await w.finished();
    expect(w.requests.length).toBeLessThanOrEqual(CREW_RUN_LIMITS.maxWaitsPerItem + 1);
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedBusy, tries: 0 });
    expect(w.st().ai.attempts).toBeUndefined();
    w.dispose();
  });
});

describe('network and timeout errors', () => {
  it('the item fails with the fixed note, no try is counted, and there is one request', async () => {
    for (const code of ['timeout', 'upstream_failure'] as const) {
      const w = await world({ script: () => new AssistantError(code, `PROVIDER_TEXT_${code}`) });
      await w.start();
      await w.finished();
      expect(w.requests).toHaveLength(1);
      expect(w.item('server/db.js')).toMatchObject({ status: 'failed', note: CREW_NOTES.failedNetwork, tries: 0 });
      expect(w.st().ai.attempts).toBeUndefined();
      expect(everything(w)).not.toContain('PROVIDER_TEXT');
      w.dispose();
    }
  });
});

// ---- skips ----------------------------------------------------------------------------------------------------------------

describe('start conditions', () => {
  it('mock mode and missing consent: the queue skips every AI item with a fixed note; no request is made; free fixes still run', async () => {
    for (const [live, consent, note] of [[false, true, CREW_NOTES.skipMock], [true, false, CREW_NOTES.skipConsent]] as const) {
      const w = await world({ script: (req) => good(req), live, consent });
      await w.start();
      await w.finished();
      expect(w.requests).toHaveLength(0);
      expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note });
      w.dispose();
    }
  });

  it('the stage re-checks live mode and consent itself: a flip after the queue was built skips with the fixed note and sends nothing', async () => {
    const mock = await world({ script: (req) => good(req), wrap: (inner) => (ctx) => inner({ ...ctx, aiLive: () => false }) });
    await mock.start(); await mock.finished();
    expect(mock.requests).toHaveLength(0);
    expect(mock.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipMock });
    mock.dispose();
    const noConsent = await world({ script: (req) => good(req), wrap: (inner) => (ctx) => inner({ ...ctx, codeConsent: false }) });
    await noConsent.start(); await noConsent.finished();
    expect(noConsent.requests).toHaveLength(0);
    expect(noConsent.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipConsent });
    noConsent.dispose();
  });

  it('the 35-request cap: at the cap the item is skipped with the fixed note and nothing is sent; one below the cap allows exactly one', async () => {
    const set = (n: number) => (inner: StageHandler): StageHandler => async (ctx) => { ctx.store.update((s) => ({ ...s, crewRun: { ...s.crewRun!, aiRequests: n } })); return inner(ctx); };
    const full = await world({ script: (req) => good(req), wrap: set(CREW_RUN_LIMITS.maxAiRequests) });
    await full.start(); await full.finished();
    expect(full.requests).toHaveLength(0);
    expect(full.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.aiRequestCap });
    full.dispose();
    const one = await world({ script: (req) => notAPatch(req), wrap: set(CREW_RUN_LIMITS.maxAiRequests - 1) });
    await one.start(); await one.finished();
    expect(one.requests).toHaveLength(1);
    expect(one.st().crewRun!.aiRequests).toBe(CREW_RUN_LIMITS.maxAiRequests);
    expect(one.item('server/db.js').status).toBe('skipped');
    expect(one.item('server/db.js').note).toBe(CREW_NOTES.aiRequestCap);
    one.dispose();
  });

  it('an AI Chat request already in flight: the item is skipped with a fixed note and no second request starts', async () => {
    const w = await world({ script: (req) => good(req), prepare: (store) => store.update((s) => ({ ...s, ai: { ...s.ai, status: 'pending', requestId: 'chat-1' } })) });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(0);
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedAiBusy });
    w.dispose();
  });
});

describe('the first-live-request notice', () => {
  it('a declined notice skips that item and every other AI item of the run with the same note, and sends nothing', async () => {
    const w = await world({ files: TWO_SQL, script: (req) => good(req), acceptNotice: false });
    const ui = w.actions.ui!;
    ui.subscribe(() => { if (ui.getState().noticeOpen) queueMicrotask(() => w.actions.discardHeld!()); });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(0);
    const ai = w.st().crewRun!.items.filter((i) => i.stage === 'ai');
    expect(ai).toHaveLength(2);
    for (const i of ai) expect(i).toMatchObject({ status: 'skipped', note: 'The AI notice was not accepted.' });
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().crewRun!.status).toBe('finished');
    w.dispose();
  });

  // A14 review fix 7: an AI Chat send that takes the place of the held request is not a decline.
  it('a chat question that replaces the held request skips only that item (busy note); the rest of the run is NOT marked "notice not accepted"', async () => {
    const w = await world({ files: TWO_SQL, script: (req) => (req.taskType === 'suggest_change' ? good(req) : good(req)), acceptNotice: false });
    const ui = w.actions.ui!;
    let opened = 0;
    ui.subscribe(() => {
      if (!ui.getState().noticeOpen) return;
      opened++;
      if (opened === 1) {
        // The user types a question in AI Chat while the notice for the crew request is open.
        queueMicrotask(() => { w.actions.send({ snapshot: w.st().snapshot!, instruction: 'What does this file do?', taskType: 'explain', selectedPaths: ['server/db.js'], includeContent: true } as never); });
      } else {
        queueMicrotask(() => w.actions.acceptNotice!());
      }
    });
    await w.start();
    for (let i = 0; i < 60 && w.st().crewRun?.status !== 'finished'; i++) {
      if (w.st().work.proposal) w.reject();
      await tick();
      w.clock.fireAll();
    }
    const ai = w.st().crewRun!.items.filter((i) => i.stage === 'ai');
    expect(w.st().crewRun!.status).toBe('finished');
    expect(ai).toHaveLength(2);
    expect(ai[0]).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedAiBusy });
    expect(ai[1]!.status).toBe('rejected'); // it was sent after the notice was accepted
    for (const i of ai) expect(i.note).not.toBe(CREW_NOTES.skippedNotice);
    expect(w.st().log.map((e) => e.action)).not.toContain('crew_ai_notice_declined');
    expect(w.st().crewRun!.status).toBe('finished');
    w.dispose();
  });

  it('the held request tells its owner "replaced" for a send, and "notice" for a decline', async () => {
    const w = await world({ files: TWO_SQL, script: (req) => good(req), acceptNotice: false });
    const whys: string[] = [];
    const base = { snapshot: w.st().snapshot!, instruction: 'x', taskType: 'explain' as const, selectedPaths: ['server/db.js'], includeContent: true };
    w.actions.send({ ...base, queueOwned: true, onDiscard: (why: string) => whys.push(why) } as never);
    expect(w.actions.ui!.getState().noticeOpen).toBe(true);
    w.actions.send({ ...base } as never);
    expect(whys).toEqual(['replaced']);
    // a queue-owned request held again, then the notice is declined
    w.actions.discardHeld!();
    w.actions.send({ ...base, queueOwned: true, onDiscard: (why: string) => whys.push(why) } as never);
    w.actions.discardHeld!();
    expect(whys).toEqual(['replaced', 'notice']);
    w.dispose();
  });

  it('a notice that is accepted sends the request once and the item goes on', async () => {
    const w = await world({ script: (req) => good(req) });
    await w.start();
    await w.waitProposal();
    expect(w.requests).toHaveLength(1);
    expect(w.actions.ui!.getState().noticeOpen).toBe(false);
    w.approve();
    await w.finished();
    w.dispose();
  });

  it('a decline in one run does not skip the AI items of the next run', async () => {
    const w = await world({ script: (req) => good(req), acceptNotice: false });
    const ui = w.actions.ui!;
    let decline = true;
    ui.subscribe(() => { if (ui.getState().noticeOpen) queueMicrotask(() => (decline ? w.actions.discardHeld!() : w.actions.acceptNotice!())); });
    await w.start(); await w.finished();
    expect(w.item('server/db.js').note).toBe('The AI notice was not accepted.');
    decline = false;
    await w.start();
    await w.waitProposal();
    expect(w.requests).toHaveLength(1);
    w.approve();
    await w.finished();
    expect(w.item('server/db.js').status).toBe('kept');
    w.dispose();
  });
});

describe('Stop', () => {
  it('Stop while a request is in flight ends the run, cancels the request, leaves no hanging stage, and changes nothing', async () => {
    const never = new Promise<AIResult>(() => undefined);
    const w = await world({ script: () => never });
    await w.start();
    await drive(w.clock, () => w.requests.length === 1);
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.item('server/db.js').status).toBe('skipped');
    expect(w.st().ai.status).not.toBe('pending');
    expect(w.clock.pendingCount()).toBe(0);
    w.dispose();
  });

  it('Stop while the notice is open ends the run and sends nothing', async () => {
    const w = await world({ script: (req) => good(req), acceptNotice: false });
    await w.start();
    await drive(w.clock, () => w.actions.ui!.getState().noticeOpen);
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.requests).toHaveLength(0);
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.actions.ui!.getState().noticeOpen).toBe(false);
    w.dispose();
  });

  it('a request cancelled by someone else (the AI panel) skips the item with a fixed note; the run goes on', async () => {
    const hold = new Promise<AIResult>(() => undefined);
    const w = await world({ script: () => hold });
    await w.start();
    await drive(w.clock, () => w.requests.length === 1);
    w.actions.cancel();
    await w.finished();
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedAiCancelled });
    expect(w.st().crewRun!.status).toBe('finished');
    w.dispose();
  });
});

// ---- visual findings -----------------------------------------------------------------------------------------------------------

describe('a visual finding', () => {
  const VIS: Finding = recipeVisual('vis-1', {
    path: 'index.html', firstLine: 4, lastLine: 4, skillId: 'scan.frontend.tap-target',
    measure: { kind: 'tap-target', value: 30, limit: 44, info: { tag: 'h1', col: '1' } }, extra: 'Too small to tap, measured at 375, 768, 1024 px wide previews',
  });
  // The other measured problem sits in a style file, so it is Guided (a one-file fix in the page cannot reach it) and is never queued.
  const OTHER: Finding = recipeVisual('vis-o', { path: 'style.css', firstLine: 1, lastLine: 1, skillId: 'scan.frontend.text-small', measure: { kind: 'text-small', value: 11, limit: 12, info: { tag: 'p', col: '1' } }, extra: 'Small, measured at 375 px wide preview' });
  const OTHER_WIDER: Finding = { ...OTHER, extra: 'Small, measured at 375, 768 px wide previews' };
  const EDIT = [{ start_line: 4, end_line: 4, new_text: '<h1 style="min-height:44px">Shop</h1>' }];
  const VIS_FILES = { 'index.html': PAGE, 'style.css': 'p { font-size: 11px; }\n' };
  const FIXED_PAGE = PAGE.replace('<h1>Shop</h1>', '<h1 style="min-height:44px">Shop</h1>');

  /** A fake Sandbox: `checkAll` puts the given findings in the layout, as a finished three-width check does. */
  const sandbox = (after: Finding[], store: () => Store<StudioState>) => ({
    canMeasureNow: () => true,
    checkAll: async () => { store().update((s) => withLayout(s, after)); return { status: 'done' as const }; },
  });

  it('sends the measured line and the file window, and nothing else new', async () => {
    let raw!: Store<StudioState>;
    const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview: sandbox([OTHER], () => raw), prepare: (s) => { raw = s; } });
    await w.start();
    await w.waitProposal();
    const req = w.requests[0]!;
    expect(req.measured).toBe(visualMeasuredLine(VIS));
    expect(req.measured).toBe('Measured problem: tap-target, 30 px against a minimum of 44 px, element <h1> at column 1, widths 375, 768 and 1024 px.');
    expect(req.selectedPaths).toEqual(['index.html']);
    expect(req.sourceContext).toHaveLength(1);
    expect(req.sourceContext![0]!.filePath).toBe('index.html');
    expect(req.sourceContext![0]!.content).toContain('<h1>Shop</h1>');
    expect(req.skillId).toBe('scan.frontend.tap-target');
    expect(req.instruction).toBe(AI_FIX_INSTRUCTION);
    expect(req.connections).toBeUndefined();
    expect(w.item('index.html')).toMatchObject({ stage: 'ai', origin: 'measured' });
    w.reject();
    await w.finished();
    w.dispose();
  });

  it('A14 gate fix: measures at all widths again first when an earlier change left only a one-width check', async () => {
    let raw!: Store<StudioState>;
    const w = await world({
      files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview: sandbox([VIS, OTHER], () => raw), prepare: (s) => { raw = s; },
      // What a patch to another file does in the real Sandbox: the preview is rebuilt and only a one-width check, without this finding, is left.
      wrap: (inner) => async (ctx) => { raw.update((s) => withLayout(s, [], [768])); return inner(ctx); },
    });
    await w.start();
    await w.waitProposal();
    expect(w.preview.calls.checkAll).toBe(1);
    expect(w.requests).toHaveLength(1);
    expect(w.requests[0]!.measured).toBe(visualMeasuredLine(VIS));
    w.reject();
    await w.finished();
    w.dispose();
  });

  it('Autopilot: a visual AI fix that clears the problem and adds none is kept and re-measured', async () => {
    let raw!: Store<StudioState>;
    const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview: sandbox([OTHER], () => raw), prepare: (s) => { raw = s; } });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_PAGE);
    expect(w.item('index.html')).toMatchObject({ status: 'kept', rechecked: 'measured' });
    expect(w.preview.calls.checkAll).toBe(1);
    w.dispose();
  });

  it('Autopilot: a visual AI fix that makes another problem worse at a width is undone; the file is back; the try is counted', async () => {
    let raw!: Store<StudioState>;
    const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview: sandbox([OTHER_WIDER], () => raw), prepare: (s) => { raw = s; } });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(practiceOf(w.st(), 'index.html')).toBe(PAGE);
    expect(w.item('index.html')).toMatchObject({ status: 'undone', rechecked: 'measured', tries: 1 });
    expect(w.st().crewRun!.autoApplied).toBe(0);
    expect(w.st().work.applied).toHaveLength(0);
    // The Sandbox shows the measured result of the undone change until it measures again, so the finding is not in the latest check:
    // there is nothing left to ask the AI about, and no further request is made.
    expect(w.requests).toHaveLength(1);
    expect(w.st().ai.attempts).toEqual({ 'vis-1': 1 });
    w.dispose();
  });

  it('Autopilot: when the Sandbox still shows the problem after the undo, the next try is made (three tries at most, never a fourth)', async () => {
    let raw!: Store<StudioState>;
    // Every re-measure shows the original problem plus a worse width, so each try is undone; the Sandbox keeps the problem listed.
    const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview: sandbox([VIS, OTHER_WIDER], () => raw), prepare: (s) => { raw = s; } });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(practiceOf(w.st(), 'index.html')).toBe(PAGE);
    expect(w.item('index.html')).toMatchObject({ status: 'undone', tries: AI_LIVE.maxAttemptsPerFinding });
    expect(w.requests).toHaveLength(AI_LIVE.maxAttemptsPerFinding);
    expect(Object.values(w.st().ai.attempts ?? {})).toEqual([AI_LIVE.maxAttemptsPerFinding]);
    w.dispose();
  });

  // A14 review fix 1: Review keeps what you approved, and says what the three-width re-measure shows (R4.3).
  describe('Review: the re-measure only changes the words', () => {
    const reviewed = async (after: Finding[] | 'never') => {
      let raw!: Store<StudioState>;
      const preview = after === 'never'
        ? { canMeasureNow: () => true, checkAll: () => new Promise<never>(() => undefined) }
        : sandbox(after, () => raw);
      const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview, prepare: (s) => { raw = s; } });
      await w.start();
      await w.waitProposal();
      w.approve();
      await w.finished();
      return w;
    };
    // The run's own keep line only (Approve writes its own 'Re-check' line, from the single-Approve code).
    const logText = (w: World) => w.st().log.filter((e) => e.action === 'crew_item_kept').map((e) => e.message).join('\n');

    it('no longer found at the three widths: kept, measured, and the change stays', async () => {
      const w = await reviewed([OTHER]);
      expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_PAGE);
      expect(w.item('index.html')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptByYouGone, rechecked: 'measured' });
      expect(CREW_NOTES.keptByYouGone).toBe('Kept by you. Measured at 375, 768 and 1024 px: the layout problem is no longer found.');
      expect(w.preview.calls.checkAll).toBe(1);
      expect(logText(w)).toContain('Re-check: no longer found.');
      expect(logText(w)).not.toContain('still found');
      w.dispose();
    });

    it('still found: kept anyway (you decided) with the "still found" words', async () => {
      const w = await reviewed([VIS, OTHER]);
      expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_PAGE);
      expect(w.st().work.applied).toHaveLength(1);
      expect(w.item('index.html')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptByYouStill, rechecked: 'measured' });
      expect(logText(w)).toContain('Re-check: still found.');
      w.dispose();
    });

    it('a new layout problem: kept anyway with the "new layout problem" words', async () => {
      const w = await reviewed([OTHER_WIDER]);
      expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_PAGE);
      expect(w.item('index.html')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptByYouNew });
      expect(CREW_NOTES.keptByYouNew).toBe('Kept by you. Measured at 375, 768 and 1024 px: a new layout problem appeared.');
      w.dispose();
    });

    it('A14 review fix 5: Stop during that re-measure ends it at once; the change you approved stays (you decided) and nothing is left running', async () => {
      let signal: AbortSignal | undefined;
      let raw!: Store<StudioState>;
      void raw;
      const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER] }, script: (req) => good(req, EDIT), preview: { canMeasureNow: () => true, checkAll: (s) => { signal = s; return new Promise(() => undefined); } }, prepare: (s) => { raw = s; } });
      await w.start();
      await w.waitProposal();
      w.approve();
      await drive(w.clock, () => signal !== undefined);
      const at = w.clock.now();
      w.ctl.stop();
      expect(signal!.aborted).toBe(true);
      await w.ctl.idle();
      expect(w.clock.now()).toBe(at);
      expect(w.st().crewRun!.status).toBe('stopped');
      expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_PAGE);
      expect(w.item('index.html')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptByYouTimeout });
      expect(w.clock.pendingCount()).toBe(0);
      w.dispose();
    });

    it('a re-measure that does not finish in time: kept, "Could not re-measure in time", the timer is gone', async () => {
      const w = await reviewed('never');
      expect(practiceOf(w.st(), 'index.html')).toBe(FIXED_PAGE);
      expect(w.item('index.html')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptByYouTimeout, rechecked: 'scanned' });
      expect(CREW_NOTES.keptByYouTimeout).toBe('Kept by you. Could not re-measure in time.');
      expect(w.clock.pendingCount()).toBe(0);
      w.dispose();
    });
  });

  it('a visual finding is not sent when the page was not measured: it is Guided and nothing is requested', async () => {
    const w = await world({ files: VIS_FILES, over: { layout: [VIS, OTHER], widths: [375] }, script: (req) => good(req, EDIT) });
    await w.start();
    await w.finished();
    expect(w.requests).toHaveLength(0);
    expect(w.st().crewRun!.items).toHaveLength(0);
    expect(w.st().crewRun!.guided.length).toBeGreaterThan(0);
    w.dispose();
  });
});

// ---- AI-found bugs --------------------------------------------------------------------------------------------------------------

describe('an AI-found bug', () => {
  const FOUND = (over: Partial<Finding> = {}) => aiFound('ai-1', { path: 'app.js', firstLine: 2, lastLine: 2, aiTitle: 'Off by one <script>{x}', aiNote: AI_NOTE, snippet: ['foo(a);'], ...over });
  const EDIT = [{ start_line: 2, end_line: 2, new_text: 'foo(a + 1);' }];
  const files = { 'app.js': APP, 'package.json': PKG };

  it('the request carries the fixed sentence, the verified line, the cleaned title, no skill id, and the one file', async () => {
    const w = await world({ files, over: { aiFindings: [FOUND()] }, script: (req) => good(req, EDIT) });
    await w.start();
    await w.waitProposal();
    const req = w.requests[0]!;
    expect(req.instruction).toBe(`${AI_FIX_INSTRUCTION} A possible bug was reported on line 2: Off by one script x.`);
    expect(req.skillId).toBeUndefined();
    expect(req.selectedPaths).toEqual(['app.js']);
    expect(req.sourceContext).toHaveLength(1);
    expect(req.measured).toBeUndefined();
    expect(w.item('app.js')).toMatchObject({ stage: 'ai', origin: 'ai', status: 'waiting' });
    w.reject();
    await w.finished();
    w.dispose();
  });

  it('Autopilot never applies it: the patch waits for Approve, nothing is applied until then, and the run counts no auto change', async () => {
    const w = await world({ files, over: { aiFindings: [FOUND()] }, script: (req) => good(req, EDIT) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.waitProposal();
    for (let i = 0; i < 5; i++) { await tick(); w.clock.fireAll(); }
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().work.proposal).toMatchObject({ source: 'ai', path: 'app.js' });
    expect(w.item('app.js').status).toBe('waiting');
    expect(w.item('app.js').note).toBe(CREW_NOTES.aiFound);
    expect(w.st().crewRun!.autoApplied).toBe(0);
    w.approve();
    await w.finished();
    expect(practiceOf(w.st(), 'app.js')).toBe(APP.replace('foo(a);', 'foo(a + 1);'));
    expect(w.item('app.js').status).toBe('kept');
    expect(w.st().crewRun!.autoApplied).toBe(0);
    w.dispose();
  });

  it('A14 review fix 1: Review keeps it with the fixed "read the change yourself" words, never "still found" or "no longer found"', async () => {
    const w = await world({ files, over: { aiFindings: [FOUND()] }, script: (req) => good(req, EDIT) });
    await w.start();
    await w.waitProposal();
    w.approve();
    await w.finished();
    expect(w.item('app.js')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptAiFound, rechecked: 'none' });
    expect(CREW_NOTES.keptAiFound).toBe('Kept by you. PatchBay cannot re-check an AI-found problem, so please read the change yourself.');
    const log = w.st().log.filter((e) => e.action === 'crew_item_kept').map((e) => e.message).join('\n');
    expect(log).toContain('PatchBay cannot re-check an AI-found problem');
    expect(log).not.toMatch(/still found|no longer found/);
    expect(w.st().crewRun!.summary!.reScannedOnly).toBe(0);
    w.dispose();
  });

  // A14 review fix 2: the bug is checked again against the practice copy as it is when its turn comes.
  describe('checked again before its request', () => {
    const SHIFTED = 'const a = 1;\n// inserted by an earlier change\nfoo(a);\n// plain\n';
    /** Rewrites the file the way an earlier change in the run would have, after the queue was built and before this item's turn. */
    const changeFileFirst = (raw: () => Store<StudioState>, text: string) => (inner: StageHandler): StageHandler => async (ctx) => {
      raw().update((s) => ({ ...s, snapshot: { ...s.snapshot!, files: s.snapshot!.files.map((f) => (f.path === 'app.js' ? { ...f, content: text } : f)) } }));
      return inner(ctx);
    };
    const setup = async (text: string) => {
      let raw!: Store<StudioState>;
      const w = await world({ files, over: { aiFindings: [FOUND()] }, script: (req) => good(req, [{ start_line: 3, end_line: 3, new_text: 'foo(a + 1);' }]), prepare: (s) => { raw = s; }, wrap: changeFileFirst(() => raw, text) });
      return w;
    };

    it('a line that moved is found again: the request, the finding, and the item use the new line', async () => {
      const w = await setup(SHIFTED);
      await w.start();
      await w.waitProposal();
      expect(w.requests).toHaveLength(1);
      expect(w.requests[0]!.instruction).toBe(`${AI_FIX_INSTRUCTION} A possible bug was reported on line 3: Off by one script x.`);
      expect(w.requests[0]!.sourceContext![0]!.content).toContain('foo(a);');
      expect(w.st().audit.aiFindings[0]).toMatchObject({ firstLine: 3, lastLine: 3, id: FOUND().id });
      expect(w.item('app.js')).toMatchObject({ line: 3, status: 'waiting' });
      w.approve();
      await w.finished();
      expect(practiceOf(w.st(), 'app.js')).toBe(SHIFTED.replace('foo(a);', 'foo(a + 1);'));
      w.dispose();
    });

    it('a line that is gone is skipped with a fixed note and nothing is sent', async () => {
      const w = await setup('const a = 1;\nfoo(b);\n// plain\n');
      await w.start();
      await w.finished();
      expect(w.requests).toHaveLength(0);
      expect(w.item('app.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.aiLineChanged });
      expect(CREW_NOTES.aiLineChanged).toBe('The line the AI pointed to has changed, so it was not tried.');
      expect(w.st().ai.attempts ?? {}).toEqual({});
      w.dispose();
    });

    it('a line that now appears twice elsewhere is ambiguous and skipped', async () => {
      const w = await setup('foo(a);\nconst a = 1;\n// x\nfoo(a);\n');
      await w.start();
      await w.finished();
      expect(w.requests).toHaveLength(0);
      expect(w.item('app.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.aiLineChanged });
      w.dispose();
    });
  });

  it('a missing title still gives a valid instruction; a title of only symbols is dropped', async () => {
    for (const aiTitle of [undefined, '<<<>>>{}']) {
      const w = await world({ files, over: { aiFindings: [FOUND({ aiTitle })] }, script: (req) => good(req, EDIT) });
      await w.start();
      await w.waitProposal();
      expect(w.requests[0]!.instruction).toBe(`${AI_FIX_INSTRUCTION} A possible bug was reported on line 2.`);
      w.reject();
      await w.finished();
      w.dispose();
    }
  });
});

// ---- privacy and hostile answers --------------------------------------------------------------------------------------------------

describe('no AI text is written anywhere', () => {
  it('answer text, title, explanation, quote, and diff text never reach the Log, the notes, the summary, or the saved record', async () => {
    const hostile = (req: AIRequest): AIResult => goodWithSummary(req, [{ start_line: 2, end_line: 2, new_text: `${GOOD_LINE} // ${AI_DIFF_TEXT}` }]);
    const w = await world({
      // The verified line of an AI-found bug is the file's own line (it is checked again before a request), so the sentinel sits in the file's line.
      files: { 'app.js': APP.replace('foo(a);', `foo(a); // ${AI_QUOTE}`), 'package.json': PKG, 'server/db.js': SQL_JS },
      over: { aiFindings: [aiFound('ai-1', { path: 'app.js', firstLine: 2, lastLine: 2, aiTitle: AI_TITLE, aiNote: AI_NOTE, snippet: [`foo(a); // ${AI_QUOTE}`] })] },
      script: (req, n) => (req.selectedPaths[0] === 'app.js' ? (n % 2 === 0 ? notAPatch(req) : goodWithSummary(req, [{ start_line: 2, end_line: 2, new_text: `foo(a); // ${AI_DIFF_TEXT}` }])) : hostile(req)),
    });
    await w.start();
    await drive(w.clock, () => w.st().work.proposal !== null);
    for (let i = 0; i < 20 && w.st().crewRun?.status !== 'finished'; i++) {
      if (w.st().work.proposal) w.reject();
      await tick();
      w.clock.fireAll();
    }
    await w.finished();
    noAiText(w);
    const rec = JSON.stringify(buildRecord(w.st(), 1));
    for (const s of [AI_SUMMARY, AI_QUESTION, AI_RISK, AI_TITLE, AI_NOTE, AI_QUOTE]) expect(rec, s).not.toContain(s);
    // The answers did arrive (so the check above is not vacuous): the AI state shows the last one.
    expect(w.requests.length).toBeGreaterThan(1);
    w.dispose();
  });

  it('a kept AI patch: only the History diff holds the patch text; the Log and the summary hold none of it', async () => {
    const w = await world({ script: (req) => goodWithSummary(req, [{ start_line: 2, end_line: 2, new_text: `${GOOD_LINE} // ${AI_DIFF_TEXT}` }]) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await w.finished();
    expect(w.st().work.applied).toHaveLength(1);
    expect(w.st().work.applied[0]!.diff).toContain(AI_DIFF_TEXT);
    noAiText(w);
    w.dispose();
  });
});

describe('no answer field can set queueOwned or the mode', () => {
  it('extra fields on an answer (queueOwned, mode, autopilot, approve) change nothing', async () => {
    const w = await world({
      script: (req) => {
        const r = good(req);
        return { ...r, queueOwned: true, mode: 'live', autopilot: true, response: { ...(r.response as object), queueOwned: true, runMode: 'autopilot', autopilot: true, approve: true, mode: 'autopilot' } } as never;
      },
    });
    await w.start();
    await w.waitProposal();
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().work.proposal).not.toBeNull();
    expect(Object.keys(w.st().work.proposal!).sort()).toEqual(['byline', 'diff', 'findingId', 'id', 'path', 'source', 'title']);
    w.reject();
    await w.finished();
    expect(w.st().crewRun!.mode).toBe('review');
    w.dispose();
  });

  it('queueOwned exists only in the code-level send input: not in contracts, the validator, the prompt builder, the server, or any answer type', () => {
    const files: string[] = [];
    const walk = (dir: string): void => { for (const e of readdirSync(dir, { withFileTypes: true })) { const p = `${dir}/${e.name}`; if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name)) files.push(p); } };
    walk('src'); walk('api');
    const users = files.filter((f) => /queueOwned/.test(readFileSync(f, 'utf8'))).sort();
    expect(users).toEqual(['src/engine/aiProposal.ts', 'src/hooks/crewAiStage.ts', 'src/hooks/crewAuditStage.ts', 'src/hooks/useAssistant.ts']);
    for (const f of ['src/types/contracts.ts', 'src/engine/aiValidate.ts', 'src/engine/live/answerParser.ts', 'src/engine/live/promptBuilder.ts', 'api/assistant.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/queueOwned|autopilot/i);
    }
  });

  it('the stage never calls approve, reject, undo, stop, or the mode setter', () => {
    const src = readFileSync('src/hooks/crewAiStage.ts', 'utf8');
    expect(src).not.toMatch(/runCommand|decideProposal|setMode|undoEntry|autoApproveProposal|'approve'|'reject'|'undo'/);
  });

  it('the stage and the assistant hook do not import the live engine', () => {
    for (const f of ['src/hooks/crewAiStage.ts', 'src/engine/crewEligibility.ts', 'src/engine/visualMeasured.ts']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/engine\/live\//);
  });
});

describe('the run still finishes cleanly', () => {
  it('a mixed queue (two AI items, one bad then good, one rate-limited) ends finished with no timers, no pending request, and a plain summary', async () => {
    const w = await world({
      files: TWO_SQL,
      script: (req, n) => (n === 1 ? limited(3) : good(req)),
    });
    await w.start();
    await drive(w.clock, () => w.st().work.proposal !== null);
    w.approve();
    await w.finished();
    const s = w.st();
    expect(s.crewRun!.status).toBe('finished');
    expect(s.ai.status).not.toBe('pending');
    expect(s.work.proposal).toBeNull();
    expect(w.clock.pendingCount()).toBe(0);
    const statuses = s.crewRun!.items.map((i) => i.status).sort();
    expect(statuses).toEqual(['kept', 'skipped']);
    expect(everything(w)).not.toMatch(/\bfixed\b|\bvalid\b/i);
    w.dispose();
  });
});
