// @node: F14.13
// Privacy of the autonomous run (3B-3, R14): whole runs go end to end (browser request -> real API handler -> router -> fake provider ->
// parser -> browser checks) and sentinel values must appear NOWHERE they must not: the Log, run notes and summary, every browser storage
// write (all keys, including patchbay.run.v1), the saved work and session records, the exports, error messages, `aiFail`, and the HTTP
// response the browser got. Allowed places are exactly two: History diffs (as today) and the labelled FindingDetail (memory only).
// A positive control proves the scanner is not vacuous: it finds a sentinel when it IS in a place it scans, and in the allowed places.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FindingDetail } from '../src/components/FindingDetail';
import { CREW_NOTES } from '../src/store/crewRunState';
import { buildSessionRecord } from '../src/store/sessionRecord';
import { INITIAL_VIEW } from '../src/store/shellView';
import { withLog } from '../src/store/useStudioStore';
import { RUN_KEY } from '../src/store/runStorage';
import { tick } from './helpers/clockHarness';
import { diffsOf, e2eWorld, findLeaks, httpPlaces, leakPlaces, patchExportText, type E2EWorld } from './helpers/crewE2E';
import { PKG, SENT, SQL_JS, LINK_HTML } from './helpers/crewWorld';
import { KEY_SENTINELS, audit, createProviderServer, explanation, network, patch, rate, serverError, ok, type Outcome, type ProviderServer } from './helpers/fakeProviderServer';

// ---- sentinels ---------------------------------------------------------------------------------------------------------------

const S = {
  answer: 'SENTINEL_AI_ANSWER_text_7q',
  title: 'SENTINEL_AI_TITLE_audit_3k',
  explanation: 'SENTINEL_AI_EXPLAIN_audit_9z',
  limitation: 'SENTINEL_AI_LIMIT_audit_2w',
  patchSummary: 'SENTINEL_AI_PATCH_SUMMARY_5m',
  patchRisk: 'SENTINEL_AI_PATCH_RISK_8d',
  patchTest: 'SENTINEL_AI_PATCH_TEST_1c',
  question: 'SENTINEL_QUESTION_text_4v please explain this file',
  providerBody: 'SENTINEL_PROVIDER_BODY_error_6t',
  quoteLine: 'SENTINEL_QUOTE_LINE_x1',
  newText: 'SENTINEL_NEWTEXT_diff_2y',
} as const;
const KEYS = Object.values(KEY_SENTINELS);
/** AI text and keys and the question: never anywhere a Log, a summary, a storage value, an export, an error, or an HTTP answer can be. */
const NEVER = [S.answer, S.title, S.explanation, S.limitation, S.patchSummary, S.patchRisk, S.patchTest, S.question, S.providerBody, ...KEYS];

const DB = SQL_JS;
const DB2 = SQL_JS.replace(SENT, 'SENTINEL_FILE_TEXT_db2');
const APP = `const items = [1, 2, 3];\nfor (let i = 0; i <= items.length; i++) {\n  total += items[i];\n}\nconst ${S.quoteLine} = items.length;\n// SENTINEL_FILE_TEXT_app\n`;
const QUOTE = `${S.quoteLine} = items.length`;
const FILES = { 'server/db.js': DB, 'src/app.js': APP, 'index.html': LINK_HTML, 'package.json': PKG };
/** File text that may only be in History diffs (and the patch export): every source marker, and the quote line. */
const FILE_TEXT = [SENT, 'SENTINEL_FILE_TEXT_db2', 'SENTINEL_FILE_TEXT_app', S.quoteLine, 'db.query(', 'total += items[i];'];
const FIX_LINE = (path: string): string => (path.includes('app') ? 'for (let i = 0; i < items.length; i++) {' : `db.query('SELECT * FROM t WHERE id = ?', [id]); // ${S.newText}`);

interface Mode { suggest?: (path: string) => Outcome | undefined }

/** A provider that answers every task with sentinel-laden text; `mode.suggest` can hold back or fail the fix requests. */
function scriptedProvider(mode: Mode = {}): ProviderServer {
  const p = createProviderServer();
  p.script((c) => {
    if (c.task === 'audit') return audit(c.paths.includes('src/app.js') ? [{ path: 'src/app.js', line: 5, quote: QUOTE, title: S.title, explanation: S.explanation }] : [], [S.limitation]);
    if (c.task === 'suggest_change') {
      const path = c.paths[0]!;
      return mode.suggest?.(path) ?? patch(path, [{ start_line: 2, end_line: 2, new_text: FIX_LINE(path) }], { summary: S.patchSummary, risks: [S.patchRisk], tests: [S.patchTest] });
    }
    return explanation(S.answer);
  });
  return p;
}

const over = (w: E2EWorld): boolean => ['finished', 'stopped'].includes(w.st().crewRun?.status ?? '');

/** Approves every proposal and lets the clock run (waits included) until the run is over. */
async function approveAll(w: E2EWorld, hook?: (status: string | undefined) => void): Promise<void> {
  for (let i = 0; i < 1500 && !over(w); i++) {
    await tick();
    hook?.(w.st().crewRun?.status);
    if (w.st().work.proposal) w.approve();
    else w.clock.fireAll();
  }
  if (!over(w)) throw new Error(`the run never ended: ${w.st().crewRun?.status}`);
}

const ask = async (w: E2EWorld): Promise<string | null> => {
  const refused = w.actions.send({ snapshot: w.st().snapshot!, instruction: S.question, taskType: 'explain', selectedPaths: ['server/db.js'], includeContent: true } as never);
  for (let i = 0; i < 200 && !['done', 'failed'].includes(w.st().ai.status); i++) await tick();
  return refused;
};
const askQuestion = async (w: E2EWorld): Promise<void> => {
  expect(await ask(w)).toBeNull();
  expect(w.st().ai.status).toBe('done');
};

/** The full scan: nothing secret, no AI text, no question, and no file text in any place a leak could go. */
function expectClean(w: E2EWorld, extra: { fileTextAllowedInPatch?: boolean } = {}): void {
  const places = leakPlaces(w);
  expect(findLeaks(places, NEVER)).toEqual([]);
  // The HTTP answers to the browser: never a provider's error text, never a key (a good answer does carry the AI's own answer).
  expect(findLeaks(httpPlaces(w), [S.providerBody, ...KEYS])).toEqual([]);
  // File text and the quoted line: not in the Log, summary, storage (diffs blanked), the exports, or any HTTP answer.
  expect(findLeaks(places, [SENT, 'SENTINEL_FILE_TEXT_db2', 'SENTINEL_FILE_TEXT_app', S.quoteLine, S.newText])).toEqual([]);
  // The patch export holds the practice copy's diff on purpose, so it may hold file and patch text but never an AI summary or key.
  expect(findLeaks({ 'patch export': patchExportText(w) }, NEVER)).toEqual([]);
  void extra;
}

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); });
afterEach(() => vi.restoreAllMocks());

// ---- complete flows ------------------------------------------------------------------------------------------------------------

describe('a Review run with Deep Audit and AI fixes, a wait, and a question beforehand', () => {
  it('no sentinel reaches the Log, the run, the storage, the exports, the errors, or the HTTP answer', async () => {
    let busy = true;
    const p = scriptedProvider({ suggest: () => (busy ? rate({ retryAfter: '7', body: { error: { message: S.providerBody } } }) : undefined) });
    const w = await e2eWorld({ files: FILES, provider: p });
    await askQuestion(w);
    await w.start({ deepAudit: true });
    await approveAll(w, (status) => { if (status === 'waiting') busy = false; });

    // the run really did all of it
    const crew = w.st().crewRun!;
    expect(crew.status).toBe('finished');
    expect(crew.audit).toMatchObject({ enabled: true, found: 1, dropped: 0 });
    expect(w.logActions()).toEqual(expect.arrayContaining(['crew_audit_finished', 'crew_run_waiting', 'crew_run_resumed']));
    expect(w.st().work.applied.map((e) => e.path).sort()).toEqual(['index.html', 'server/db.js', 'src/app.js']);
    expect(w.st().work.applied.every((e) => e.runId === crew.runId)).toBe(true);
    // the 429 reached the browser as two numbers and nothing else (no provider text)
    const limited = w.bridge.responses.filter((r) => r.status === 429);
    expect(limited.length).toBeGreaterThan(0);
    for (const r of limited) expect(Object.keys(JSON.parse(r.text).error).sort()).toEqual(['code', 'limit', 'message', 'retryAfterSeconds']);

    w.saveWorkRecord();
    const session = buildSessionRecord({ state: w.st(), view: INITIAL_VIEW, restoreStatus: 'idle' });
    // the diffs are the one place this text lives (History keeps them as today)
    expect(findLeaks({ diffs: diffsOf(w.st()).join('\n') }, [S.newText])).not.toEqual([]);
    expectClean(w);
    expect(JSON.stringify(session ?? {})).not.toMatch(/SENTINEL/);
    w.dispose();
  }, 60_000);

  it('the saved work record holds the History, with the run id, and no AI text', async () => {
    const w = await e2eWorld({ files: FILES, provider: scriptedProvider() });
    await w.start({ deepAudit: true });
    await approveAll(w);
    expect(w.saveWorkRecord()).toBe(true);
    const text = w.storage.data.get('patchbay.work.v1')!;
    const rec = JSON.parse(text) as { applied: Array<{ runId?: string }> };
    expect(rec.applied.length).toBe(3);
    expect(rec.applied.every((e) => e.runId === w.st().crewRun!.runId)).toBe(true);
    for (const n of NEVER) expect(text).not.toContain(n);
    w.dispose();
  }, 60_000);
});

describe('an Autopilot run, a daily limit, Continue, and Undo this run', () => {
  it('nothing leaks from the quota stop, the bookmark in paused_quota, the Continue, or the undo', async () => {
    let daily = false;
    const p = scriptedProvider({ suggest: (path) => (daily && path === 'server/db2.js' ? rate({ retryAfter: '86000', body: { error: { message: `${S.providerBody} Quota exceeded for requests per day (RPD).` } } }) : undefined) });
    const w = await e2eWorld({ files: { ...FILES, 'server/db2.js': DB2 }, provider: p });
    await w.start({ mode: 'autopilot', confirmed: true });
    // the first AI item is applied by the app itself; then the daily limit arrives on the second
    daily = true;
    await w.reach(() => ['paused_quota', 'finished', 'stopped'].includes(w.st().crewRun?.status ?? ''));
    expect(w.st().crewRun!.status).toBe('paused_quota');
    const b = w.bookmark()!;
    expect(b.status).toBe('paused_quota');
    expect(JSON.stringify(b)).not.toMatch(/SENTINEL|db\.query|total/);
    expect(w.st().work.applied.length).toBeGreaterThanOrEqual(2);
    const limited = w.bridge.responses.filter((r) => r.status === 429);
    expect(limited.length).toBeGreaterThan(0);
    for (const r of limited) {
      expect(r.text).not.toContain(S.providerBody);
      expect(JSON.parse(r.text).error).toMatchObject({ limit: 'day' });
    }

    daily = false;
    expect(w.ctl.continueAfterQuota().ok).toBe(true);
    await w.ended();
    expect(w.st().crewRun!.status).toBe('finished');

    // Undo this run: everything the run did goes back, and the Log says so without any text
    w.command('undo', 'run');
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.logActions()).toContain('run_undone');
    expectClean(w);
    expect(w.hasBookmark()).toBe(false);
    w.dispose();
  }, 60_000);
});

describe('a bookmark is saved, the page is refreshed, and the run is resumed', () => {
  it('the saved bookmark never holds a file line, a quote, AI text, or a key; Resume run starts only by click', async () => {
    let busy = true;
    const p = scriptedProvider({ suggest: () => (busy ? rate({ retryAfter: '30', body: { error: { message: S.providerBody } } }) : undefined) });
    const w = await e2eWorld({ files: FILES, provider: p });
    await w.start({ deepAudit: true });
    // free fix first, approve it, then the AI item waits on the busy provider
    await w.waitProposal();
    w.approve();
    await w.reach(() => w.st().crewRun?.status === 'waiting');
    const saved = w.bookmark()!;
    expect(saved).toMatchObject({ status: 'waiting', deepAudit: true, codeConsent: true });
    // A14 review fix 8: the run holds an AI-found item (the audit found one), and the saved record holds no id of it
    expect(w.st().crewRun!.items.some((i) => i.origin === 'ai')).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('scan.ai.possible-bug');
    expect(saved.remaining.every((id) => !id.startsWith('scan.ai.possible-bug'))).toBe(true);
    expect(saved.resumeAt).toBeGreaterThan(w.clock.now());
    const raw = w.storage.data.get(RUN_KEY)!;
    expect(raw).not.toMatch(/autopilot/i);
    for (const n of [...NEVER, ...FILE_TEXT]) expect(raw).not.toContain(n);
    const runId = w.st().crewRun!.runId;

    // refresh: the old page is gone; the new page offers Resume run but starts nothing by itself
    busy = false;
    w.unload();
    const r = w.reload();
    expect(r.resume.ui.getState()).toMatchObject({ kind: 'offer', runId });
    w.clock.advance(120_000);
    await tick();
    expect(w.st().crewRun).toBeNull();
    expect(w.provider.calls('suggest_change').length).toBeGreaterThan(0);
    const before = w.provider.log.length;
    await tick();
    expect(w.provider.log.length).toBe(before);

    expect((await r.resume.resume({ codeConsent: false })).ok).toBe(true);
    expect(w.st().crewRun!.runId).toBe(runId);
    expect(w.st().crewRun!.mode).toBe('review');
    await approveAll(w);
    expect(w.st().crewRun!.status).toBe('finished');
    expect(w.hasBookmark()).toBe(false);
    expectClean(w);
    r.done();
    w.dispose();
  }, 60_000);

  // A14 review fix 4: the saved consent is a hint only. After a refresh the Run panel's tick decides what may go to the AI.
  async function savedWithAiWaiting() {
    let busy = true;
    const p = scriptedProvider({ suggest: () => (busy ? rate({ retryAfter: '30', body: { error: { message: S.providerBody } } }) : undefined) });
    const w = await e2eWorld({ files: FILES, provider: p });
    await w.start({});
    await w.waitProposal();
    w.approve();
    await w.reach(() => w.st().crewRun?.status === 'waiting');
    expect(w.bookmark()).toMatchObject({ codeConsent: true });
    busy = false;
    w.unload();
    const r = w.reload();
    const before = w.provider.calls('suggest_change').length;
    return { w, r, before };
  }

  it('Resume with the tick off sends no code line to the AI: the AI items are skipped with the consent note', async () => {
    const { w, r, before } = await savedWithAiWaiting();
    expect((await r.resume.resume({ codeConsent: false })).ok).toBe(true);
    await approveAll(w);
    expect(w.provider.calls('suggest_change').length).toBe(before);
    expect(w.item('server/db.js')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipConsent });
    expectClean(w);
    r.done();
    w.dispose();
  }, 60_000);

  it('Resume with the tick on (given now, not read from the saved run) lets the AI item go out', async () => {
    const { w, r, before } = await savedWithAiWaiting();
    expect((await r.resume.resume({ codeConsent: true })).ok).toBe(true);
    await approveAll(w);
    expect(w.provider.calls('suggest_change').length).toBeGreaterThan(before);
    expectClean(w);
    r.done();
    w.dispose();
  }, 60_000);

  it('Stop clears the bookmark, and nothing about the stopped run is left in storage', async () => {
    const w = await e2eWorld({ files: FILES, provider: scriptedProvider() });
    await w.start({ deepAudit: true });
    await w.waitProposal();
    expect(w.hasBookmark()).toBe(true);
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.hasBookmark()).toBe(false);
    expectClean(w);
    w.dispose();
  }, 60_000);
});

describe('errors: the provider body, a hostile 200, and a lost connection stay out of messages, aiFail, and the HTTP answer', () => {
  const cases: Array<[string, Outcome]> = [
    ['a 5xx with a body', serverError(503, `{"error":"${S.providerBody}"}`)],
    ['a 401 with a body', { kind: 'http', status: 401, text: S.providerBody }],
    ['a 200 that is not an answer', ok(`${S.providerBody} not json at all`)],
    ['a connection that fails', network()],
    ['a 429 with a body and no wait', rate({ body: `${S.providerBody} please wait` })],
  ];
  it.each(cases)('%s', async (_name, outcome) => {
    const p = scriptedProvider({ suggest: () => outcome });
    p.script((c) => (c.task === 'suggest_change' ? outcome : undefined));
    const w = await e2eWorld({ files: { 'server/db.js': DB, 'package.json': PKG }, provider: p });
    await askQuestion(w);
    await w.start();
    await w.reach(() => ['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? ''), 400).catch(() => undefined);
    for (let i = 0; i < 400 && !['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? ''); i++) { await tick(); w.clock.fireAll(); }
    // the failure really happened: the provider was asked, nothing was applied, and the run ended in a safe state
    expect(p.calls('suggest_change').length).toBeGreaterThan(0);
    expect(w.st().work.applied).toHaveLength(0);
    expect(['finished', 'stopped', 'paused_quota']).toContain(w.st().crewRun!.status);
    expect(w.item('server/db.js').status).not.toBe('kept');
    const places = leakPlaces(w);
    expect(findLeaks(places, [...NEVER.filter((n) => n !== S.answer), S.providerBody])).toEqual([]);
    expect(findLeaks(httpPlaces(w), [S.providerBody, ...KEYS])).toEqual([]);
    expect(JSON.stringify(w.st().ai.error ?? {})).not.toContain(S.providerBody);
    w.dispose();
  }, 60_000);

  it('the provider body is also absent when a plain AI Chat request fails', async () => {
    const p = createProviderServer();
    p.fallback(() => serverError(500, S.providerBody));
    const w = await e2eWorld({ files: FILES, provider: p });
    expect(await ask(w)).toBeNull();
    expect(w.st().ai.status).toBe('failed');
    expect(findLeaks({ ...leakPlaces(w), ...httpPlaces(w) }, [S.providerBody, S.question, ...KEYS])).toEqual([]);
    expect(w.st().ai.error?.message).toBeTruthy();
    w.dispose();
  });
});

// ---- the code-lines consent -----------------------------------------------------------------------------------------------------

describe('the code-lines consent', () => {
  it('with the tick OFF no source text is in any provider request; AI items and the audit are skipped; free fixes still run', async () => {
    const p = scriptedProvider();
    const w = await e2eWorld({ files: FILES, provider: p });
    await w.start({ deepAudit: true, codeConsent: false });
    await approveAll(w);
    expect(p.log).toHaveLength(0);
    expect(w.bridge.requests).toHaveLength(0);
    expect(p.sentText()).toBe('');
    const crew = w.st().crewRun!;
    expect(crew.audit?.enabled === false || crew.audit === null).toBe(true);
    expect(crew.items.filter((i) => i.stage === 'ai').every((i) => i.status === 'skipped')).toBe(true);
    expect(w.st().work.applied.map((e) => e.path)).toEqual(['index.html']);
    expect(w.st().audit.aiFindings).toHaveLength(0);
    w.dispose();
  }, 60_000);

  it('with the tick ON the same run sends code lines (control), redacted and one file per request, and never more than the window', async () => {
    const p = scriptedProvider();
    const w = await e2eWorld({ files: FILES, provider: p });
    await w.start({ deepAudit: true });
    await approveAll(w);
    expect(p.log.length).toBeGreaterThan(0);
    expect(p.sentText()).toContain('SENTINEL_FILE_TEXT');
    for (const r of w.bridge.requests) expect(r.selectedPaths.length).toBe(1);
    for (const c of p.log) for (const k of KEYS) expect(c.user + c.system).not.toContain(k);
    w.dispose();
  }, 60_000);

  it('a secret-looking line in a file is redacted before it reaches the provider', async () => {
    const GHP = 'ghp_' + 'Z1y2X3w4V5u6T7s8R9q0P1o2N3m4L5k6J7i8';
    const p = scriptedProvider();
    const w = await e2eWorld({ files: { 'server/db.js': `${DB}const token = "${GHP}";\n`, 'package.json': PKG }, provider: p });
    await w.start({ deepAudit: true });
    await approveAll(w);
    expect(p.sentText()).not.toContain(GHP);
    expect(findLeaks(leakPlaces(w), [GHP])).toEqual([]);
    w.dispose();
  }, 60_000);
});

// ---- the scanner is not vacuous ---------------------------------------------------------------------------------------------------

describe('positive control: the scanner finds a sentinel when it IS in a place it scans', () => {
  async function ran(): Promise<E2EWorld> {
    const w = await e2eWorld({ files: FILES, provider: scriptedProvider() });
    await w.start({ deepAudit: true });
    // Stop right after the audit so the AI-found finding is still in memory and the work record exists.
    await w.waitProposal();
    return w;
  }

  it('finds a sentinel planted in the Log', async () => {
    const w = await ran();
    expect(findLeaks(leakPlaces(w), [S.title])).toEqual([]);
    w.raw.update((s) => ({ ...s, ...withLog(s, 1, { action: 'planted', status: 'info', message: `x ${S.title} y` }) }));
    expect(findLeaks(leakPlaces(w), [S.title]).some((l) => l.startsWith('state:'))).toBe(true);
    // ... and in the exports, which are built from the same Log
    expect(findLeaks(leakPlaces(w), [S.title]).some((l) => l.startsWith('export log'))).toBe(true);
    w.ctl.stop();
    w.dispose();
  }, 60_000);

  it('finds a sentinel planted in storage (the bookmark key and a work record)', async () => {
    const w = await ran();
    expect(findLeaks(leakPlaces(w), [S.explanation])).toEqual([]);
    w.storage.setItem(RUN_KEY, JSON.stringify({ planted: S.explanation }));
    w.storage.setItem('patchbay.work.v1', JSON.stringify({ applied: [{ title: S.explanation, diff: 'd' }], undone: [], proposal: null }));
    const hits = findLeaks(leakPlaces(w), [S.explanation]);
    expect(hits.some((l) => l.includes(RUN_KEY))).toBe(true);
    expect(hits.some((l) => l.includes('patchbay.work.v1'))).toBe(true);
    w.ctl.stop();
    w.dispose();
  }, 60_000);

  it('finds a sentinel in an HTTP answer to the browser', async () => {
    const w = await ran();
    expect(findLeaks(httpPlaces(w), [S.providerBody])).toEqual([]);
    w.bridge.responses.push({ status: 429, headers: {}, text: JSON.stringify({ error: { message: S.providerBody } }) });
    expect(findLeaks(httpPlaces(w), [S.providerBody]).some((l) => l.startsWith('http response'))).toBe(true);
    w.ctl.stop();
    w.dispose();
  }, 60_000);

  it('the allowed places DO hold the text: History diffs (patch text) and the labelled finding detail (AI title and note)', async () => {
    const w = await e2eWorld({ files: FILES, provider: scriptedProvider() });
    await w.start({ deepAudit: true });
    await approveAll(w);
    expect(findLeaks({ diffs: diffsOf(w.st()).join('\n') }, [S.newText, 'SENTINEL_FILE_TEXT'])).toHaveLength(2);
    expect(findLeaks({ patch: patchExportText(w) }, [S.newText])).toHaveLength(1);
    const f = w.st().audit.aiFindings[0]!;
    expect(f).toMatchObject({ origin: 'ai', aiTitle: S.title, aiNote: S.explanation });
    const html = renderToStaticMarkup(createElement(FindingDetail, { finding: f }));
    expect(html).toContain(`AI title: ${S.title}`);
    expect(html).toContain(`AI note: ${S.explanation}`);
    expect(html).toContain('Possible (AI)');
    // memory only: the AI-found finding is in no saved or exported place
    expect(findLeaks(leakPlaces(w), [S.title, S.explanation, S.limitation])).toEqual([]);
    w.dispose();
  }, 60_000);
});

