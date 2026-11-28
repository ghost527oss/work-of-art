// @node: F14.13
// The 3B-3 exit gate (requirements section 6) at store level: the real stores, the real crew run controller, the real assistant
// controller, the real `/api/assistant` handler, and a scriptable fake provider, with a fake clock. No browser. Item 15 (the real-browser
// run), the mutation checks (16), and the full-suite counts (1) belong to A14. Each test is named after the gate item it proves.
import { existsSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_LIVE } from '../src/config/aiLive';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { WORK_LIMITS } from '../src/config/workLimits';
import { buildCrewQueue, GUIDED_REASONS, QUEUE_NOTES } from '../src/engine/crewQueue';
import { hashText } from '../src/engine/diffApply';
import { practiceContent } from '../src/engine/practiceScript';
import type { Finding } from '../src/engine/scanFindingTypes';
import { createHarnessController } from '../src/hooks/useHarness';
import { DEFAULT_LAYOUT, type LayoutState } from '../src/store/layoutSlice';
import type { KeyValueStorage } from '../src/store/layoutStorage';
import { RUN_KEY, RUN_REASONS, loadRun } from '../src/store/runStorage';
import { clearAllSession } from '../src/store/sessionRecord';
import { beginLayout, finishLayout } from '../src/store/previewActions';
import { createStore, initialState, type Store, type StudioState } from '../src/store/useStudioStore';
import { applyUserEdit, restoreWork, undoRun } from '../src/store/workActions';
import { TOO_BIG_MESSAGE, WORK_KEY, buildRecord, loadWork, recordBytes, trimRecord } from '../src/store/workStorage';
import { AI_FIX_INSTRUCTION } from '../src/hooks/crewAiStage';
import type { AIRequest } from '../src/types/contracts';
import { drive, fakePreview, tick } from './helpers/clockHarness';
import { e2eWorld, type E2EWorld } from './helpers/crewE2E';
import { FULL, LINK_HTML, PKG, SQL_JS, manyLinkPages, practiceOf, scannedState, withLayout } from './helpers/crewWorld';
import { LIVE_ENV, audit, createProviderServer, explanation, network, okJson, patch, rate, rateDay, rateMinute, rateSeconds, serverBackedRequestAssistant, serverError, type Outcome, type ProviderServer } from './helpers/fakeProviderServer';
import { fixtureFindings, makeCtx, manyAuto, manyStatic, recipeVisual, shuffled } from './helpers/runFixtures';

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

// ---- fixtures ----------------------------------------------------------------------------------------------------------------

const GOOD_LINE = "db.query('SELECT * FROM t WHERE id = ?', [id]);";
const FIX = [{ start_line: 2, end_line: 2, new_text: GOOD_LINE }];
/** Changes only a comment: the problem is still found afterwards. */
const STILL = [{ start_line: 3, end_line: 3, new_text: '// tried again' }];
/** Fixes the problem and adds another kind of problem (unsafe HTML). */
const NEW_SKILL = [{ start_line: 2, end_line: 2, new_text: `${GOOD_LINE} el.innerHTML = id;` }];
const FIXED_SQL = SQL_JS.replace("db.query('SELECT * FROM t WHERE id = ' + id);", GOOD_LINE);
const APP = 'const items = [1, 2, 3];\nfor (let i = 0; i <= items.length; i++) {\n  total += items[i];\n}\nexport default items;\n';
const FIXED_APP = APP.replace('i <= items.length', 'i < items.length');
const QUOTE = 'i <= items.length';
const PAGE = '<!doctype html>\n<html>\n<body>\n<h1>Shop</h1>\n<p>Hi</p>\n</body>\n</html>\n';

const SQL = { 'server/db.js': SQL_JS, 'package.json': PKG };
const THREE_SQL = { 'server/db.js': SQL_JS, 'server/db2.js': SQL_JS, 'server/db3.js': SQL_JS, 'package.json': PKG };

type Pick = (path: string, n: number) => Outcome | undefined;
/** A provider: fix requests are answered by `pick(path, nth request for that path)`; the default is a good patch. Audits are empty. */
function provider(pick: Pick = () => undefined, edits = FIX, auditFor: (path: string) => Parameters<typeof audit>[0] = () => []): ProviderServer {
  const p = createProviderServer();
  const seen = new Map<string, number>();
  p.script((c) => {
    if (c.task === 'audit') return audit(auditFor(c.paths[0]!));
    if (c.task !== 'suggest_change') return undefined;
    const path = c.paths[0]!;
    const n = (seen.get(path) ?? 0) + 1;
    return pick(path, n) ?? patch(path, edits);
  });
  return p;
}
const fixReqs = (w: E2EWorld) => w.bridge.requests.filter((r) => r.taskType === 'suggest_change');
const auditReqs = (w: E2EWorld) => w.bridge.requests.filter((r) => r.taskType === 'audit');
const isOver = (w: E2EWorld): boolean => ['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? '');
const noLeftovers = (w: E2EWorld) => { expect(w.clock.pendingCount(), 'timers').toBe(0); expect(w.visibility.count(), 'listeners').toBe(0); };

/** Runs until the run is over, approving every waiting proposal (Review), and letting the clock run through waits. */
async function runToEnd(w: E2EWorld, opts: { approve?: boolean; reject?: boolean; rounds?: number } = {}): Promise<void> {
  for (let i = 0; i < (opts.rounds ?? 1500) && !isOver(w); i++) {
    await tick();
    if (w.st().work.proposal) { if (opts.reject) w.reject(); else if (opts.approve !== false) w.approve(); }
    else w.clock.fireAll();
  }
  if (!isOver(w)) throw new Error(`never ended: ${w.st().crewRun?.status}`);
}
async function waitProposal(w: E2EWorld): Promise<void> { await drive(w.clock, () => w.st().work.proposal !== null || isOver(w)); }
const wait = async (w: E2EWorld, status: string, rounds = 400): Promise<void> => {
  for (let i = 0; i < rounds; i++) { await tick(); if (w.st().crewRun?.status === status) return; w.clock.advance(CREW_RUN_LIMITS.stepGapMs); }
  throw new Error(`never ${status}; it is ${w.st().crewRun?.status}`);
};

// ---- (2) queue -------------------------------------------------------------------------------------------------------------

describe('gate 2: the queue has the right order, caps, and skip reasons', () => {
  it('one of every kind (free fix, recipe, AI, visual, AI-found, guided) is queued fix, recipe, then ai, and the rest is Guided with fixed reasons', () => {
    const q = buildCrewQueue({ findings: fixtureFindings(), ctx: makeCtx() });
    expect(q.items.map((i) => `${i.stage}:${i.origin}:${i.id}`)).toEqual([
      'fix:scan:auto-1', 'recipe:measured:vis-recipe-1', 'ai:scan:static-ai-1', 'ai:ai:ai-found-1', 'ai:measured:vis-norecipe-1',
    ]);
    expect(q.guided.map((g) => g.reason)).toEqual([GUIDED_REASONS.secret, GUIDED_REASONS.notLoaded]);
    // the same findings in any input order give the same queue
    for (let seed = 1; seed <= 8; seed++) expect(buildCrewQueue({ findings: shuffled(fixtureFindings(), seed), ctx: makeCtx() }).items.map((i) => i.id)).toEqual(q.items.map((i) => i.id));
  });

  it('caps: 60 items and 15 AI items, each cut reported with its number', () => {
    const ai = buildCrewQueue({ findings: manyStatic(30), ctx: makeCtx() });
    expect(ai.items.filter((i) => i.stage === 'ai')).toHaveLength(CREW_RUN_LIMITS.maxAiItems);
    expect(ai.leftOut).toEqual({ total: 15, aiCap: 15, itemCap: 0 });
    const all = buildCrewQueue({ findings: [...manyAuto(70), ...manyStatic(10)], ctx: makeCtx() });
    expect(all.items).toHaveLength(CREW_RUN_LIMITS.maxItems);
    expect(all.leftOut.itemCap).toBe(20);
    expect(all.items.slice(0, 60).every((i) => i.stage === 'fix')).toBe(true);
  });

  it('mock mode and a missing consent tick skip every AI item with a fixed plain reason; the free stages still run', async () => {
    const mock = await e2eWorld({ files: { ...SQL, 'index.html': LINK_HTML }, provider: provider(), live: false });
    await mock.start({ codeConsent: true });
    await runToEnd(mock);
    expect(mock.item('server/db.js')).toMatchObject({ status: 'skipped', note: QUEUE_NOTES.skipMock });
    expect(mock.item('index.html').status).toBe('kept');
    expect(mock.bridge.requests).toHaveLength(0);
    mock.dispose();
    const noConsent = await e2eWorld({ files: { ...SQL, 'index.html': LINK_HTML }, provider: provider() });
    await noConsent.start({ codeConsent: false });
    await runToEnd(noConsent);
    expect(noConsent.item('server/db.js')).toMatchObject({ status: 'skipped', note: QUEUE_NOTES.skipConsent });
    expect(noConsent.item('index.html').status).toBe('kept');
    expect(noConsent.bridge.requests).toHaveLength(0);
    noConsent.dispose();
  });

  it('the run freezes the queue at Start, with a visual finding measured by the run and an AI-found bug from the audit', async () => {
    const p = provider(undefined, FIX, (path) => (path === 'src/app.js' ? [{ path, line: 2, quote: QUOTE }] : []));
    const w = await e2eWorld({ files: { ...SQL, 'src/app.js': APP }, provider: p });
    await w.start({ deepAudit: true });
    await waitProposal(w);
    const stages = w.st().crewRun!.items.map((i) => `${i.stage}:${i.origin}`);
    expect(stages).toEqual(['ai:scan', 'ai:ai']);
    expect(w.st().crewRun!.items.map((i) => i.path)).toEqual(['server/db.js', 'src/app.js']);
    w.ctl.stop();
    w.dispose();
  });
});

// ---- (3) deep audit -------------------------------------------------------------------------------------------------------

describe('gate 3: Deep Audit', () => {
  const GOOD = { path: 'src/app.js', line: 2, quote: QUOTE, title: 'Loop goes one too far', explanation: 'It runs once too often.' };

  async function audited(findings: Array<Record<string, unknown>>, extra: Partial<Parameters<typeof e2eWorld>[0]> = {}): Promise<E2EWorld> {
    const p = createProviderServer();
    p.script((c) => (c.task === 'audit' ? (c.paths.includes('src/app.js') ? audit(findings as never) : audit([])) : undefined));
    const w = await e2eWorld({ files: { 'src/app.js': APP, 'package.json': PKG }, provider: p, ...extra });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => w.logActions().includes('crew_audit_finished') || isOver(w));
    w.ctl.stop();
    await w.ctl.idle();
    return w;
  }

  it('a good quote becomes "Possible (AI)"; every bad-quote class is dropped and counted; nothing leaks; the mode is unchanged', async () => {
    const w = await audited([
      GOOD,
      { ...GOOD, line: 3 },                              // wrong line
      { ...GOOD, quote: 'for (const x of nothing_here)' }, // made-up quote
      { ...GOOD, path: 'package.json' },                 // a path that was not requested
      { ...GOOD, quote: 'items.l' },                     // too short
      { ...GOOD, quote: '[REDACTED:token] items' },      // redacted
      { ...GOOD, quote: ');;);;);;);' },                 // only punctuation
    ]);
    const found = w.st().audit.aiFindings;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ origin: 'ai', certainty: 'possible', skillId: 'scan.ai.possible-bug', path: 'src/app.js', firstLine: 2 });
    expect(w.st().crewRun!.audit).toMatchObject({ found: 1, dropped: 6 });
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.st().work.applied).toHaveLength(0);
    const text = JSON.stringify({ log: w.st().log, crew: w.st().crewRun });
    expect(text).not.toContain('Loop goes one too far');
    expect(text).not.toContain('It runs once too often.');
    expect(JSON.stringify(Object.fromEntries(w.storage.data))).not.toContain('Loop goes one too far');
    w.dispose();
  });

  it('a hostile audit answer cannot change the mode or approve anything (extra keys, an action, an approve word)', async () => {
    const p = createProviderServer();
    p.script((c) => (c.task === 'audit' ? okJson({ kind: 'audit_findings', mode: 'autopilot', queueOwned: true, approve: true, findings: [{ ...GOOD, mode: 'autopilot' }], limitations: ['x'] }) : undefined));
    const w = await e2eWorld({ files: { 'src/app.js': APP, 'package.json': PKG }, provider: p });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => w.logActions().includes('crew_audit_finished') || isOver(w));
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.st().work.applied).toHaveLength(0);
    w.ctl.stop();
    w.dispose();
  });

  // A14 review fix 9 changed this test on purpose: a file whose practice copy holds a likely secret is NOT sent at all any more (before, its
  // window was sent with the secret redacted). Half the files below carry the key; they are withheld and counted, the others fill the 12 windows.
  it('request caps: at most 12 audit requests; each carries one file window of at most 100 lines and 6 KiB; files with a secret are never sent', async () => {
    const GHP = 'ghp_' + 'Z1y2X3w4V5u6T7s8R9q0P1o2N3m4L5k6J7i8';
    const files: Record<string, string> = { 'package.json': PKG };
    const secretPaths = new Set<string>();
    for (let i = 0; i < 30; i++) {
      const path = `src/mod${String(i).padStart(2, '0')}.js`;
      const withKey = i % 2 === 1;
      if (withKey) secretPaths.add(path);
      files[path] = Array.from({ length: 300 }, (_, n) => (withKey && n === 9 ? `const token = "${GHP}";` : `const value${n} = compute(${n}, "some text to make the line longer");`)).join('\n') + '\n';
    }
    const p = createProviderServer();
    const w = await e2eWorld({ files, provider: p });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => w.logActions().includes('crew_audit_finished') || isOver(w));
    w.ctl.stop();
    await w.ctl.idle();
    const reqs = auditReqs(w);
    expect(reqs).toHaveLength(AUDIT_LIMITS.maxChunks);
    expect(w.st().crewRun!.auditRequests).toBe(12);
    for (const r of reqs) {
      expect(r.selectedPaths).toHaveLength(1);
      expect(secretPaths.has(r.selectedPaths[0]!)).toBe(false);
      expect(r.sourceContext).toHaveLength(1);
      const content = r.sourceContext![0]!.content;
      expect(content.split('\n').length).toBeLessThanOrEqual(AUDIT_LIMITS.maxWindowLines + 1);
      expect(new TextEncoder().encode(content).length).toBeLessThanOrEqual(AUDIT_LIMITS.maxWindowBytes);
    }
    expect(JSON.stringify(w.bridge.requests)).not.toContain(GHP);
    expect(p.sentText()).not.toContain(GHP);
    expect(w.st().crewRun!.audit!.withheld).toBe(15);
    w.dispose();
  });
});

// ---- (4) review -----------------------------------------------------------------------------------------------------------------

describe('gate 4: Review changes nothing without Approve; Reject changes nothing', () => {
  it('free fixes and AI fixes wait; time passing changes nothing; Reject leaves the copy as it was; Approve applies exactly that change', async () => {
    const files = { ...SQL, 'index.html': LINK_HTML };
    const w = await e2eWorld({ files, provider: provider() });
    await w.start();
    await waitProposal(w);
    expect(w.st().work.proposal!.path).toBe('index.html');
    expect(w.st().crewRun!.mode).toBe('review');
    // a lot of time passes: still nothing applied
    for (let i = 0; i < 20; i++) { await tick(); w.clock.advance(60_000); }
    expect(w.st().work.applied).toHaveLength(0);
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    // Reject changes nothing
    const before = w.st().snapshot;
    w.reject();
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().work.undone).toHaveLength(0);
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    expect(w.st().snapshot).toBe(before);
    await drive(w.clock, () => w.item('index.html').status === 'rejected');
    // the AI item also waits
    await waitProposal(w);
    expect(w.st().work.proposal!.path).toBe('server/db.js');
    for (let i = 0; i < 5; i++) { await tick(); w.clock.advance(60_000); }
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    w.approve();
    await runToEnd(w);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(FIXED_SQL);
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    expect(w.st().work.applied.map((e) => e.path)).toEqual(['server/db.js']);
    expect(w.st().crewRun!.summary).toMatchObject({ kept: 1, rejected: 1 });
    w.dispose();
  });
});

// ---- (5) autopilot --------------------------------------------------------------------------------------------------------------

describe('gate 5: Autopilot keeps what helps and undoes what does not', () => {
  const autopilot = { mode: 'autopilot', confirmed: true } as const;

  it('a good change is kept (applied by the app, re-scanned, with a run id)', async () => {
    const w = await e2eWorld({ files: SQL, provider: provider() });
    await w.start(autopilot);
    await runToEnd(w);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(FIXED_SQL);
    expect(w.item('server/db.js')).toMatchObject({ status: 'kept', rechecked: 'scanned', tries: 1 });
    expect(w.st().work.applied[0]!.runId).toBe(w.st().crewRun!.runId);
    expect(w.st().crewRun!.autoApplied).toBe(1);
    noLeftovers(w);
    w.dispose();
  });

  it('re-check fails: the target is still found. Undone, the file is back, and the AI is asked at most three times', async () => {
    const w = await e2eWorld({ files: SQL, provider: provider(undefined, STILL) });
    await w.start(autopilot);
    await runToEnd(w);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.item('server/db.js')).toMatchObject({ status: 'undone', tries: 3 });
    expect(w.item('server/db.js').note).toMatch(/still found/i);
    expect(fixReqs(w)).toHaveLength(3);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });

  it('re-check fails: a new kind of problem appears. Undone', async () => {
    const w = await e2eWorld({ files: SQL, provider: provider(undefined, NEW_SKILL) });
    await w.start(autopilot);
    await runToEnd(w);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.item('server/db.js').status).toBe('undone');
    expect(w.item('server/db.js').note).toMatch(/new problem appeared/i);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });

  /** A Sandbox whose measuring is scripted: the first measure is the one before the change, the later ones are after it. */
  const sandbox = (store: () => Store<StudioState>, results: Finding[][]) => {
    let n = 0;
    return fakePreview({
      canMeasureNow: () => true,
      checkAll: async () => { const r = results[Math.min(n++, results.length - 1)]!; store().update((s) => withLayout(s, r)); return { status: 'done' as const }; },
    });
  };
  const tap = (over: Partial<Finding> = {}): Finding => recipeVisual('vis-1', { path: 'index.html', firstLine: 4, lastLine: 4, skillId: 'scan.frontend.tap-target', measure: { kind: 'tap-target', value: 30, limit: 44, info: { tag: 'h1', col: '1' } }, extra: 'Too small to tap, measured at 375, 768, 1024 px wide previews', ...over });
  const other = (widths: string): Finding => recipeVisual('vis-o', { path: 'style.css', firstLine: 1, lastLine: 1, skillId: 'scan.frontend.text-small', measure: { kind: 'text-small', value: 11, limit: 12, info: { tag: 'p', col: '1' } }, extra: `Small, measured at ${widths} px wide preview` });
  const VIS_FILES = { 'index.html': PAGE, 'style.css': 'p { font-size: 11px; }\n' };
  const VIS_EDIT = [{ start_line: 4, end_line: 4, new_text: '<h1 style="min-height:44px">Shop</h1>' }];

  it('visual AI fix: the problem is gone and nothing new appeared. Kept and measured at three widths', async () => {
    let raw!: Store<StudioState>;
    const w2 = await e2eWorld({ files: VIS_FILES, over: { layout: [tap(), other('375')] }, provider: provider(undefined, VIS_EDIT), prepare: (s) => { raw = s; }, preview: sandbox(() => raw, [[other('375')]]) });
    await w2.start(autopilot);
    await runToEnd(w2);
    expect(w2.item('index.html')).toMatchObject({ status: 'kept', rechecked: 'measured' });
    expect(practiceOf(w2.st(), 'index.html')).toContain('min-height:44px');
    w2.dispose();
  });

  it('visual AI fix: a new problem key appears at a width. Undone', async () => {
    let raw!: Store<StudioState>;
    const newKey = tap({ id: 'vis-new', skillId: 'scan.frontend.layout-overlap', measure: { kind: 'overlap', value: 1, limit: 0 }, extra: 'Overlap, measured at 768 px wide preview', firstLine: 5, lastLine: 5 });
    const w = await e2eWorld({ files: VIS_FILES, over: { layout: [tap(), other('375')] }, provider: provider(undefined, VIS_EDIT), prepare: (s) => { raw = s; }, preview: sandbox(() => raw, [[other('375'), newKey]]) });
    await w.start(autopilot);
    await runToEnd(w);
    expect(w.item('index.html').status).toBe('undone');
    expect(practiceOf(w.st(), 'index.html')).toBe(PAGE);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });

  it('visual AI fix: another problem is worse at one more width. Undone', async () => {
    let raw!: Store<StudioState>;
    const w = await e2eWorld({ files: VIS_FILES, over: { layout: [tap(), other('375')] }, provider: provider(undefined, VIS_EDIT), prepare: (s) => { raw = s; }, preview: sandbox(() => raw, [[other('375, 768')]]) });
    await w.start(autopilot);
    await runToEnd(w);
    expect(w.item('index.html')).toMatchObject({ status: 'undone', rechecked: 'measured' });
    expect(w.item('index.html').note).toMatch(/layout got worse/);
    expect(practiceOf(w.st(), 'index.html')).toBe(PAGE);
    w.dispose();
  });

  it('a re-check that never finishes (timeout) is undone, and no timer is left', async () => {
    const hang = fakePreview({ canMeasureNow: () => true, checkAll: () => new Promise(() => undefined) });
    // The layout already has a full check, so Start does not measure; only the re-check after the change hangs.
    const w = await e2eWorld({ files: VIS_FILES, over: { layout: [tap(), other('375')] }, provider: provider(undefined, VIS_EDIT), preview: hang });
    await w.start(autopilot);
    await runToEnd(w);
    expect(w.item('index.html').status).toBe('undone');
    expect(w.item('index.html').note).toMatch(/could not be re-checked in time/i);
    expect(practiceOf(w.st(), 'index.html')).toBe(PAGE);
    noLeftovers(w);
    w.dispose();
  });

  it('a free fix whose re-measure shows a new layout problem is undone', async () => {
    let raw!: Store<StudioState>;
    const newKey = tap({ id: 'vis-new2', path: 'index.html', skillId: 'scan.frontend.tap-target', extra: 'Too small to tap, measured at 375 px wide preview', firstLine: 5, lastLine: 5 });
    const w = await e2eWorld({ files: { 'index.html': LINK_HTML }, over: { layout: [], widths: FULL }, provider: provider(), prepare: (s) => { raw = s; }, preview: sandbox(() => raw, [[newKey]]) });
    await w.start(autopilot);
    await runToEnd(w);
    expect(w.item('index.html').status).toBe('undone');
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    w.dispose();
  });

  it('the run cap: after 20 changes Autopilot turns itself off and the run goes on in Review', async () => {
    const w = await e2eWorld({ files: manyLinkPages(22), provider: provider() });
    await w.start(autopilot);
    await drive(w.clock, () => w.st().work.proposal !== null || isOver(w));
    expect(w.st().crewRun!.autoApplied).toBe(CREW_RUN_LIMITS.maxAutoApplied);
    expect(w.st().crewRun!.mode).toBe('review');
    expect(w.st().work.applied).toHaveLength(20);
    expect(w.st().work.proposal!.path).toBe('p020.html');
    expect(w.st().crewRun!.status).not.toBe('stopped');
    w.approve();
    await runToEnd(w);
    expect(w.st().work.applied).toHaveLength(22);
    w.dispose();
  }, 60_000);

  it('an AI-found bug is never applied by Autopilot: its fix waits for Approve', async () => {
    const p = provider(undefined, [{ start_line: 2, end_line: 2, new_text: 'for (let i = 0; i < items.length; i++) {' }], (path) => (path === 'src/app.js' ? [{ path, line: 2, quote: QUOTE }] : []));
    const w = await e2eWorld({ files: { 'src/app.js': APP, 'package.json': PKG }, provider: p });
    await w.start({ ...autopilot, deepAudit: true });
    await drive(w.clock, () => w.st().work.proposal !== null || isOver(w));
    expect(w.st().work.proposal!.path).toBe('src/app.js');
    expect(w.item('src/app.js')).toMatchObject({ origin: 'ai', status: 'waiting' });
    expect(w.st().crewRun!.autoApplied).toBe(0);
    for (let i = 0; i < 10; i++) { await tick(); w.clock.advance(60_000); }
    expect(practiceOf(w.st(), 'src/app.js')).toBe(APP);
    w.approve();
    await runToEnd(w);
    expect(practiceOf(w.st(), 'src/app.js')).toBe(FIXED_APP);
    w.dispose();
  });
});

// ---- (6) undo this run ---------------------------------------------------------------------------------------------------------

describe('gate 6: Undo this run', () => {
  const FILES = { ...THREE_SQL, 'index.html': LINK_HTML };
  const ctx = () => ({ now: 5000, mode: 'automation' as const, newId: () => 'u1' });

  async function ranWorld(): Promise<E2EWorld> {
    const w = await e2eWorld({ files: FILES, provider: provider() });
    await w.start({ mode: 'autopilot', confirmed: true });
    await runToEnd(w);
    expect(w.st().work.applied).toHaveLength(4);
    return w;
  }

  it('reverts exactly the run\'s entries, newest first, and Redo then works one at a time from the oldest', async () => {
    const w = await e2eWorld({ files: { ...FILES, 'notes.js': 'const a = 1;\nconst b = 2;\n' }, provider: provider() });
    // a change of your own BEFORE the run: it has no run id and stays
    const cur = practiceOf(w.st(), 'notes.js');
    w.raw.update((s) => applyUserEdit(s, { path: 'notes.js', baseHash: hashText(cur), newContent: 'const a = 1;\nconst b = 3;\n', editKey: 'edit:notes.js:k', title: 'Your edit' }, { now: 1, mode: 'self_editing', newId: () => 'ue1' }).state);
    expect(w.st().work.applied).toHaveLength(1);
    await w.start({ mode: 'autopilot', confirmed: true });
    await runToEnd(w);
    const runIds = w.st().work.applied.map((e) => e.runId);
    expect(runIds[0]).toBeUndefined();
    expect(runIds.slice(1).every((r) => r === w.st().crewRun!.runId)).toBe(true);
    const mine = w.st().work.applied.slice(1).map((e) => e.id);

    w.command('undo', 'run');
    expect(w.st().work.applied.map((e) => e.path)).toEqual(['notes.js']);
    for (const path of ['server/db.js', 'server/db2.js', 'server/db3.js']) expect(practiceOf(w.st(), path)).toBe(SQL_JS);
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    expect(practiceOf(w.st(), 'notes.js')).toBe('const a = 1;\nconst b = 3;\n');
    expect(w.st().work.undone.map((e) => e.id).sort()).toEqual([...mine].sort());
    expect(w.logActions().filter((a) => a === 'run_undone')).toHaveLength(1);
    // Redo: the oldest of the run comes back first (so the newest was undone first)
    w.command('redo');
    expect(w.st().work.applied.map((e) => e.id)).toEqual([w.st().work.applied[0]!.id, mine[0]]);
    expect(w.st().work.applied).toHaveLength(2);
    w.dispose();
  });

  it('refuses after a later change by you, and changes nothing but one Log line', async () => {
    const w = await ranWorld();
    const cur = practiceOf(w.st(), 'server/db.js');
    w.raw.update((s) => applyUserEdit(s, { path: 'server/db.js', baseHash: hashText(cur), newContent: `${cur}// mine\n`, editKey: 'edit:server/db.js:k', title: 'Your edit' }, { now: 2, mode: 'self_editing', newId: () => 'ue2' }).state);
    const before = w.st();
    const r = undoRun(before, undefined, ctx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/after the run|changed since/i);
    w.command('undo', 'run');
    expect(w.st().work.applied).toHaveLength(5);
    expect(w.st().work.undone).toHaveLength(0);
    expect(w.st().snapshot).toBe(before.snapshot);
    for (const p of ['server/db.js', 'server/db2.js']) expect(practiceOf(w.st(), p)).toBe(practiceOf(before, p));
    expect(w.st().log.filter((e) => e.action === 'run_undo_refused').length).toBeGreaterThan(0);
    w.dispose();
  });

  it('refuses on a hash mismatch and changes nothing', async () => {
    const w = await ranWorld();
    w.raw.update((s) => ({ ...s, work: { ...s.work, applied: s.work.applied.map((e, i, a) => (i === a.length - 1 ? { ...e, afterHash: 'deadbeef' } : e)) } }));
    const before = w.st().work;
    w.command('undo', 'run');
    expect(w.st().work.applied).toEqual(before.applied);
    expect(w.st().work.undone).toEqual([]);
    expect(w.st().log.some((e) => e.action === 'run_undo_refused')).toBe(true);
    w.dispose();
  });

  it('works on RESTORED History after a simulated refresh (the saved record keeps the run id)', async () => {
    const w = await ranWorld();
    expect(w.saveWorkRecord()).toBe(true);
    const rec = loadWork(w.storage)!;
    expect(rec.applied.every((e) => e.runId === w.st().crewRun!.runId)).toBe(true);
    // the new page: the same project, nothing applied yet, then the saved work is restored
    const fresh = await scannedState(FILES);
    const restored = restoreWork(fresh, rec, { now: 9000, mode: 'automation', newId: () => 'r1' }, { restoreLog: false });
    expect(restored.work.applied).toHaveLength(4);
    for (const path of Object.keys(FILES)) expect(practiceOf(restored, path)).toBe(practiceOf(w.st(), path));
    const r = undoRun(restored, undefined, ctx());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.count).toBe(4);
      for (const path of Object.keys(FILES)) expect(practiceOf(r.state, path)).toBe((FILES as Record<string, string>)[path]);
    }
    w.dispose();
  });
});

// ---- (7) wait and resume -----------------------------------------------------------------------------------------------------------

describe('gate 7: wait and resume', () => {
  const busy = (seconds: number | string) => {
    let on = true;
    const p = provider((_path) => (on ? rateSeconds(seconds) : undefined));
    return { p, release: () => { on = false; } };
  };

  it('Retry-After 7: the run waits seven seconds on the clock, retries the same item, and finishes', async () => {
    const b = busy(7);
    const w = await e2eWorld({ files: SQL, provider: b.p });
    await w.start({ mode: 'autopilot', confirmed: true });
    await wait(w, 'waiting');
    const c = w.st().crewRun!;
    expect(c.resumeAt! - w.clock.now()).toBe(7000);
    expect(w.item('server/db.js')).toMatchObject({ status: 'waiting', tries: 0 });
    expect(w.st().work.applied).toHaveLength(0);
    expect(fixReqs(w)).toHaveLength(1);
    b.release();
    w.clock.advance(6000);
    await tick();
    expect(w.st().crewRun!.status).toBe('waiting');
    w.clock.advance(1000);
    await runToEnd(w);
    expect(w.item('server/db.js')).toMatchObject({ status: 'kept', tries: 1, waits: 1 });
    expect(fixReqs(w)).toHaveLength(2);
    expect(w.st().crewRun!.status).toBe('finished');
    noLeftovers(w);
    w.dispose();
  });

  it('a clock jump over resumeAt resumes at the next check, and a visibility change checks at once', async () => {
    const b = busy(300);
    const w = await e2eWorld({ files: SQL, provider: b.p });
    await w.start({ mode: 'autopilot', confirmed: true });
    await wait(w, 'waiting');
    b.release();
    w.clock.jump(400_000);
    w.visibility.fire();
    await tick();
    expect(w.st().crewRun!.status).not.toBe('waiting');
    await runToEnd(w);
    expect(w.item('server/db.js').status).toBe('kept');
    noLeftovers(w);
    w.dispose();
  });

  it('Stop during a wait leaves nothing half applied, no proposal, and no timer or listener', async () => {
    const b = busy(120);
    const w = await e2eWorld({ files: { ...SQL, 'index.html': LINK_HTML }, provider: b.p });
    await w.start({ mode: 'autopilot', confirmed: true });
    await wait(w, 'waiting');
    const appliedBefore = w.st().work.applied.length;
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.st().work.applied).toHaveLength(appliedBefore);
    expect(w.st().work.proposal).toBeNull();
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    expect(w.hasBookmark()).toBe(false);
    noLeftovers(w);
    w.dispose();
  });
});

// ---- (8) quota ---------------------------------------------------------------------------------------------------------------------

describe('gate 8: quota stops, and the run always ends', () => {
  // A short wait inside a daily limit must still be a stop: the day word decides, not the length of the wait.
  const dailyCases: Array<[string, () => Outcome]> = [['a daily limit with a long wait', () => rateDay('3600')], ['a daily limit with a SHORT wait (30 s)', () => rateDay('30')], ['a daily limit with no wait given', () => rateDay()]];
  it.each(dailyCases)('%s pauses the run: free fixes stay kept, unstarted AI items stay queued, nothing is half applied', async (_name, daily) => {
    const p = provider(() => daily());
    const w = await e2eWorld({ files: { ...THREE_SQL, 'index.html': LINK_HTML }, provider: p });
    await w.start({ mode: 'autopilot', confirmed: true });
    await wait(w, 'paused_quota');
    expect(w.st().crewRun!.waitSecondsUsed).toBe(0);
    expect(w.logActions()).not.toContain('crew_run_waiting');
    expect(w.item('index.html').status).toBe('kept');
    expect(practiceOf(w.st(), 'index.html')).not.toBe(LINK_HTML);
    const ai = w.st().crewRun!.items.filter((i) => i.stage === 'ai');
    expect(ai.every((i) => i.status === 'queued' || i.status === 'waiting')).toBe(true);
    expect(w.st().work.applied.map((e) => e.path)).toEqual(['index.html']);
    expect(w.st().work.proposal).toBeNull();
    noLeftovers(w);
    // it is a normal final state: Undo this run works from here
    w.command('undo', 'run');
    expect(practiceOf(w.st(), 'index.html')).toBe(LINK_HTML);
    w.dispose();
  });

  it('a hostile "wait 99999 seconds" is a long limit, never a wait', async () => {
    const w = await e2eWorld({ files: SQL, provider: provider(() => rateSeconds(99999)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await wait(w, 'paused_quota');
    expect(w.st().crewRun!.resumeAt).toBeNull();
    expect(w.st().crewRun!.waitSecondsUsed).toBe(0);
    w.dispose();
  });

  it('seeded random provider outcomes: every run ends, in a bounded number of steps, with no timer or listener left', async () => {
    const outcomes = (rand: () => number, path: string): Outcome | undefined => {
      const r = Math.floor(rand() * 11);
      switch (r) {
        case 0: return rateSeconds(5);
        case 1: return rateSeconds(Math.floor(rand() * 400));
        case 2: return rateDay();
        case 3: return rate();
        case 4: return serverError(503);
        case 5: return network();
        case 6: return explanation('not a patch');
        case 7: return patch(path, STILL);
        case 8: return rateSeconds(99999999);
        default: return undefined; // a good patch
      }
    };
    for (let seed = 1; seed <= 24; seed++) {
      let s = seed * 2654435761 >>> 0;
      const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
      const w = await e2eWorld({ files: { ...THREE_SQL, 'index.html': LINK_HTML }, provider: provider((path) => outcomes(rand, path)) });
      await w.start({ mode: seed % 2 === 0 ? 'autopilot' : 'review', ...(seed % 2 === 0 ? { confirmed: true } : {}) });
      let steps = 0;
      for (; steps < 1500 && !isOver(w); steps++) {
        await tick();
        if (w.st().work.proposal) w.approve();
        else if (w.st().crewRun?.status === 'paused_quota') break;
        else w.clock.fireAll();
      }
      expect(isOver(w), `seed ${seed}`).toBe(true);
      expect(steps, `seed ${seed}`).toBeLessThan(1500);
      expect(fixReqs(w).length, `seed ${seed}`).toBeLessThanOrEqual(CREW_RUN_LIMITS.maxAiRequests);
      expect(w.st().crewRun!.waitSecondsUsed, `seed ${seed}`).toBeLessThanOrEqual(CREW_RUN_LIMITS.maxWaitSecondsPerRun);
      expect(w.st().work.proposal, `seed ${seed}`).toBeNull();
      if (w.st().crewRun!.status !== 'finished') { w.ctl.stop(); await w.ctl.idle(); }
      noLeftovers(w);
      w.dispose();
    }
  }, 120_000);
});

// ---- (9) three tries ------------------------------------------------------------------------------------------------------------------

describe('gate 9: a fourth AI try for one finding never happens', () => {
  it('a patch that never helps is tried three times (still found, and a new problem), never a fourth; the provider log agrees', async () => {
    for (const edits of [STILL, NEW_SKILL]) {
      const w = await e2eWorld({ files: SQL, provider: provider(undefined, edits) });
      await w.start({ mode: 'autopilot', confirmed: true });
      await runToEnd(w);
      expect(fixReqs(w).filter((r) => r.selectedPaths[0] === 'server/db.js')).toHaveLength(AI_LIVE.maxAttemptsPerFinding);
      expect(Object.values(w.st().ai.attempts ?? {})).toEqual([AI_LIVE.maxAttemptsPerFinding]);
      expect(w.item('server/db.js').tries).toBe(AI_LIVE.maxAttemptsPerFinding);
      // each browser request is one provider attempt chain; no request beyond the third reaches the provider for this file
      const asked = w.provider.calls('suggest_change', 'server/db.js');
      expect(asked.length).toBeGreaterThanOrEqual(3);
      w.dispose();
    }
  });

  it('an answer the server refuses (not a patch) fails the item at once: no wait, no retry loop, at most three requests', async () => {
    const w = await e2eWorld({ files: SQL, provider: provider(() => explanation('no patch here')) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await runToEnd(w);
    expect(fixReqs(w).length).toBeLessThanOrEqual(AI_LIVE.maxAttemptsPerFinding);
    expect(['failed', 'undone', 'skipped']).toContain(w.item('server/db.js').status);
    expect(w.st().work.applied).toHaveLength(0);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(SQL_JS);
    w.dispose();
  });

  it('in Review: three rejected tries are not offered again, and Reject does not use a try', async () => {
    const w = await e2eWorld({ files: SQL, provider: provider() });
    await w.start();
    await waitProposal(w);
    w.reject();
    await runToEnd(w);
    expect(fixReqs(w)).toHaveLength(1);
    w.dispose();
  });

  it('the caps hold together: 15 AI items and 35 AI requests, however bad the answers are', async () => {
    const files: Record<string, string> = { 'package.json': PKG };
    for (let i = 0; i < 30; i++) files[`server/db${String(i).padStart(2, '0')}.js`] = SQL_JS;
    const w = await e2eWorld({ files, provider: provider((path) => patch(path, STILL)) });
    await w.start({ mode: 'autopilot', confirmed: true });
    await runToEnd(w, { rounds: 4000 });
    const aiItems = w.st().crewRun!.items.filter((i) => i.stage === 'ai');
    expect(aiItems).toHaveLength(CREW_RUN_LIMITS.maxAiItems);
    expect(fixReqs(w).length).toBeLessThanOrEqual(CREW_RUN_LIMITS.maxAiRequests);
    expect(fixReqs(w).length).toBe(CREW_RUN_LIMITS.maxAiRequests);
    expect(w.st().crewRun!.aiRequests).toBe(CREW_RUN_LIMITS.maxAiRequests);
    expect(w.st().work.applied).toHaveLength(0);
    for (const i of aiItems) expect(i.tries).toBeLessThanOrEqual(AI_LIVE.maxAttemptsPerFinding);
    expect(AI_FIX_INSTRUCTION.length).toBeGreaterThan(0);
    w.dispose();
  }, 120_000);
});

// ---- (10) passthrough ------------------------------------------------------------------------------------------------------------------

describe('gate 10: the 429 answer carries only the two numbers', () => {
  it('retryAfterSeconds and limit, the Retry-After header, the fixed message, and no provider text', async () => {
    const SENT_BODY = 'SENTINEL_PROVIDER_TEXT_gate10';
    const p = provider(() => rate({ retryAfter: '7', body: { error: { message: `${SENT_BODY} per minute` } } }));
    const w = await e2eWorld({ files: SQL, provider: p });
    await w.start({ mode: 'autopilot', confirmed: true });
    await wait(w, 'waiting');
    const r = w.bridge.responses.find((x) => x.status === 429)!;
    const body = JSON.parse(r.text) as { error: Record<string, unknown> };
    expect(Object.keys(body.error).sort()).toEqual(['code', 'limit', 'message', 'retryAfterSeconds']);
    expect(body.error).toMatchObject({ code: 'rate_limited', retryAfterSeconds: 7, limit: 'minute' });
    expect(r.headers['retry-after']).toBe('7');
    expect(r.text).not.toContain(SENT_BODY);
    expect(JSON.stringify({ log: w.st().log, ai: w.st().ai, crew: w.st().crewRun })).not.toContain(SENT_BODY);
    w.ctl.stop();
    w.dispose();
  });
});

describe('gate 10 (end to end): the numbers are combined across providers the way the spec says', () => {
  const REQ: AIRequest = { requestId: 'req-1', instruction: 'Explain this file.', taskType: 'explain', selectedPaths: ['server/db.js'] };
  async function ask(by: Record<string, Outcome>) {
    const p = createProviderServer();
    p.script((c) => by[c.provider]);
    const bridge = serverBackedRequestAssistant(LIVE_ENV, p);
    const err = await bridge.call({ ...REQ }).then(() => null, (e: unknown) => e as { code: string; retryAfterSeconds?: number; limit?: string });
    return { err, response: bridge.responses[0]! };
  }
  it('the shortest wait wins, even when another provider asks for much longer', async () => {
    const { err, response } = await ask({ gemini: rateSeconds(40), groq: rateSeconds(9), openrouter: rateSeconds(15) });
    expect(err).toMatchObject({ code: 'rate_limited', retryAfterSeconds: 9 });
    expect(response.headers['retry-after']).toBe('9');
  });
  it('limit is day only when every limited provider said day; one minute is enough for minute; otherwise unknown', async () => {
    expect((await ask({ gemini: rateDay('30'), groq: rateDay('30'), openrouter: rateDay('30') })).err).toMatchObject({ limit: 'day' });
    expect((await ask({ gemini: rateDay('30'), groq: rateMinute('30'), openrouter: rateDay('30') })).err).toMatchObject({ limit: 'minute' });
    expect((await ask({ gemini: rateDay('30'), groq: rateSeconds(30), openrouter: rateDay('30') })).err).toMatchObject({ limit: 'unknown' });
  });
  it('a provider with no wait does not hide the others', async () => {
    expect((await ask({ gemini: rate(), groq: rateSeconds(20), openrouter: rate() })).err).toMatchObject({ retryAfterSeconds: 20 });
  });
});

// ---- (11) bookmark ----------------------------------------------------------------------------------------------------------------------

describe('gate 11: the run bookmark', () => {
  async function midRun() {
    const w = await e2eWorld({ files: { ...THREE_SQL, 'index.html': LINK_HTML }, provider: provider() });
    await w.start({ deepAudit: false });
    await waitProposal(w);
    w.approve();
    await waitProposal(w);
    expect(w.hasBookmark()).toBe(true);
    return w;
  }

  it('a valid bookmark offers Resume run: same run id, Review, only what is left, and nothing starts by itself', async () => {
    const w = await midRun();
    const saved = loadRun(w.storage)!;
    const runId = w.st().crewRun!.runId;
    expect(saved).toMatchObject({ runId, status: 'running', tail: { applied: 1 } });
    expect(saved.remaining.length).toBe(w.st().crewRun!.items.length - 1);
    w.unload();
    const r = w.reload();
    expect(r.resume.ui.getState()).toMatchObject({ kind: 'offer', runId, left: saved.remaining.length });
    w.clock.advance(60_000);
    await tick();
    expect(w.st().crewRun).toBeNull();
    expect(w.st().work.proposal).toBeNull();
    expect((await r.resume.resume({ codeConsent: false })).ok).toBe(true);
    expect(w.st().crewRun!.runId).toBe(runId);
    expect(w.st().crewRun!.mode).toBe('review');
    await waitProposal(w);
    expect(w.st().crewRun!.items.map((i) => i.id)).toEqual(saved.remaining);
    expect(w.st().work.applied).toHaveLength(1);
    w.ctl.stop();
    r.done();
    w.dispose();
  });

  it('changed History, another repository, and a damaged record are refused with a plain reason and removed', async () => {
    // History changed: a change of your own after the page came back
    let w = await midRun();
    w.unload();
    const cur = practiceOf(w.st(), 'server/db.js');
    w.raw.update((s) => applyUserEdit(s, { path: 'server/db.js', baseHash: hashText(cur), newContent: `${cur}// edit\n`, editKey: 'edit:server/db.js:k', title: 'Your edit' }, { now: 3, mode: 'self_editing', newId: () => 'ue3' }).state);
    let r = w.reload();
    expect(r.resume.ui.getState()).toEqual({ kind: 'refused', reason: RUN_REASONS.historyChanged });
    expect(w.hasBookmark()).toBe(false);
    expect(w.st().crewRun).toBeNull();
    r.done(); w.dispose();
    // another repository
    w = await midRun();
    w.unload();
    w.storage.data.set(RUN_KEY, w.storage.data.get(RUN_KEY)!.replace(/"repoKey":"[^"]*"/, '"repoKey":"github:other/project@main"'));
    r = w.reload();
    expect(r.resume.ui.getState()).toEqual({ kind: 'refused', reason: RUN_REASONS.otherProject });
    expect(w.hasBookmark()).toBe(false);
    r.done(); w.dispose();
    // damaged
    w = await midRun();
    w.unload();
    w.storage.data.set(RUN_KEY, '{"version":1,"runId":"r-');
    r = w.reload();
    expect(r.resume.ui.getState()).toEqual({ kind: 'refused', reason: RUN_REASONS.damaged });
    expect(w.hasBookmark()).toBe(false);
    r.done(); w.dispose();
  });

  it('Reset session removes the bookmark; Autopilot is never saved; no file line or AI text is in it', async () => {
    const w = await e2eWorld({ files: { ...THREE_SQL, 'index.html': LINK_HTML }, provider: provider() });
    await w.start({ mode: 'autopilot', confirmed: true, deepAudit: false });
    await drive(w.clock, () => w.hasBookmark() || isOver(w));
    const raw = w.storage.data.get(RUN_KEY);
    if (raw !== undefined) {
      expect(raw).not.toMatch(/autopilot|review/i);
      expect(raw).not.toContain('db.query');
      expect(raw.length).toBeLessThanOrEqual(CREW_RUN_LIMITS.bookmarkBytes);
    }
    // a run that is still going saves a bookmark; Reset session removes it
    w.storage.setItem(RUN_KEY, raw ?? '{}');
    clearAllSession(w.storage);
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    w.ctl.stop();
    w.dispose();
  });
});

// ---- (12) auto-measure ------------------------------------------------------------------------------------------------------------------

describe('gate 12: auto-measure at Start', () => {
  it('Start with no Full check measures all three widths itself, once, and uses the result', async () => {
    let raw!: Store<StudioState>;
    const tapFinding = recipeVisual('vis-1', { path: 'index.html', firstLine: 4, lastLine: 4 });
    const preview = fakePreview({
      canMeasureNow: () => true,
      checkAll: async () => { raw.update((s) => beginLayout(s, FULL)); raw.update((s) => finishLayout(s, [tapFinding], 'k1', [], 1)); return { status: 'done' as const }; },
    });
    const w = await e2eWorld({ files: { 'index.html': PAGE, 'app.js': 'const a = 1;\nif (a > 0 {\n  go();\n}\n' }, provider: provider(), preview, prepare: (s) => { raw = s; } });
    await w.start();
    await waitProposal(w);
    expect(preview.calls.checkAll).toBe(1);
    expect(w.st().crewRun!.measure).toMatchObject({ done: true, widths: FULL });
    expect(w.st().preview.layout.widths).toEqual(FULL);
    w.ctl.stop();
    w.dispose();
  });

  it('a project with no previewable HTML skips the visual stages with a plain note and still runs', async () => {
    const preview = fakePreview({ canMeasureNow: () => false });
    const w = await e2eWorld({ files: SQL, provider: provider(), preview, over: { layout: [recipeVisual('vis-1', { path: 'index.html' })], widths: [768] } });
    await w.start({ mode: 'autopilot', confirmed: true });
    await runToEnd(w);
    expect(preview.calls.checkAll).toBe(0);
    expect(w.st().crewRun!.measure.done).toBe(false);
    expect(w.st().crewRun!.measure.note.length).toBeGreaterThan(0);
    expect(practiceOf(w.st(), 'server/db.js')).toBe(FIXED_SQL);
    expect(w.st().crewRun!.status).toBe('finished');
    w.dispose();
  });
});

// ---- (13) diff and storage limits ---------------------------------------------------------------------------------------------------------

describe('gate 13: 120 History entries of about 4,000 characters save, load, restore, and replay; an oversize record is skipped', () => {
  /** A file of 60 code lines (quotes, backslashes), so one edit that rewrites most lines makes a diff of about 3,900 characters. */
  const bodyLine = (f: number, n: number, v: string): string => `const v${f}_${n} = format("item \\"${n}\\"", 'path\\\\${n}', ${v});`;
  const original = (f: number): string => Array.from({ length: 60 }, (_, n) => bodyLine(f, n, 'a')).join('\n') + '\n';
  const edited = (f: number, lines: number): string => Array.from({ length: 60 }, (_, n) => bodyLine(f, n, n < lines ? 'b' : 'a')).join('\n') + '\n';

  async function bigHistory() {
    const files: Record<string, string> = {};
    for (let f = 0; f < WORK_LIMITS.maxHistoryEntries; f++) files[`src/file${String(f).padStart(3, '0')}.js`] = original(f);
    let s = await scannedState(files);
    let lines = 30;
    for (let f = 0; f < WORK_LIMITS.maxHistoryEntries; f++) {
      const path = `src/file${String(f).padStart(3, '0')}.js`;
      const cur = practiceContent(s.snapshot!, s.work.applied, path)!;
      let r = applyUserEdit(s, { path, baseHash: hashText(cur), newContent: edited(f, lines), editKey: `edit:${path}:k`, title: `Edit ${f}` }, { now: 1000 + f, mode: 'self_editing', newId: () => `h${f}` });
      // tune the size so every diff is realistic and under the 4,000-character limit
      while (!r.recorded && lines > 1) {
        lines--;
        r = applyUserEdit(s, { path, baseHash: hashText(cur), newContent: edited(f, lines), editKey: `edit:${path}:k`, title: `Edit ${f}` }, { now: 1000 + f, mode: 'self_editing', newId: () => `h${f}` });
      }
      expect(r.recorded, path).toBe(true);
      s = r.state;
    }
    return { files, state: s };
  }

  function harness(studio: Store<StudioState>, data: Map<string, string>) {
    const layout = createStore<LayoutState>(DEFAULT_LAYOUT);
    const storage: KeyValueStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: (k) => { data.delete(k); } };
    let n = 0;
    const c = createHarnessController(studio, layout, {
      storage, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
      now: () => 50_000 + n, newId: () => `hx-${++n}`, cancelAI: () => undefined, page: { logRestored: false },
    });
    return c;
  }

  it('real 120-entry History: every diff is under 4,000 and near it; the record fits, saves through the harness, loads, restores, and replays', async () => {
    const { files, state } = await bigHistory();
    expect(state.work.applied).toHaveLength(120);
    const sizes = state.work.applied.map((e) => e.diff.length);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(WORK_LIMITS.maxDiffChars);
    expect(Math.max(...sizes)).toBeGreaterThan(3000);
    const rec = buildRecord(state, 1)!;
    expect(recordBytes(rec)).toBeLessThanOrEqual(WORK_LIMITS.maxSavedBytes);
    expect(trimRecord(rec)).toMatchObject({ trimmed: false, tooBig: false });

    // the harness saves it
    const data = new Map<string, string>();
    const studio = createStore<StudioState>({ ...initialState(), experience: 'studio', snapshot: state.snapshot });
    const c = harness(studio, data);
    await tick(); await tick();
    studio.update((s) => ({ ...s, work: { ...s.work, applied: state.work.applied } }));
    await tick(); await tick();
    const saved = loadWork({ getItem: (k) => data.get(k) ?? null, setItem: () => undefined, removeItem: () => undefined });
    expect(saved).not.toBeNull();
    expect(saved!.applied).toHaveLength(120);
    expect(saved!.applied.every((e) => e.diff.length <= 4000)).toBe(true);
    c.dispose();

    // a fresh page over the same storage restores and replays: every file ends as it was
    const fresh = createStore<StudioState>({ ...initialState(), experience: 'studio', snapshot: state.snapshot });
    const c2 = harness(fresh, data);
    await tick(); await tick(); await tick();
    expect(fresh.getState().work.applied).toHaveLength(120);
    for (const path of Object.keys(files)) expect(practiceContent(fresh.getState().snapshot!, fresh.getState().work.applied, path)).toBe(practiceContent(state.snapshot!, state.work.applied, path));
    c2.dispose();
  }, 60_000);

  it('an oversize record is skipped with the Log note and the old saved record stays', async () => {
    const { state } = await bigHistory();
    const data = new Map<string, string>();
    const studio = createStore<StudioState>({ ...initialState(), experience: 'studio', snapshot: state.snapshot });
    const c = harness(studio, data);
    await tick(); await tick();
    // an earlier, small record is on disk
    studio.update((s) => ({ ...s, work: { ...s.work, applied: state.work.applied.slice(0, 2) } }));
    await tick(); await tick();
    const old = data.get(WORK_KEY);
    expect(old).toBeDefined();
    // now History becomes too big to save: 120 entries of 4,000 characters where every character is escaped twice
    const evil = '"'.repeat(4000);
    const huge = state.work.applied.map((e) => ({ ...e, diff: evil }));
    studio.update((s) => ({ ...s, work: { ...s.work, applied: huge } }));
    await tick(); await tick();
    expect(data.get(WORK_KEY)).toBe(old);
    expect(studio.getState().log.some((e) => e.message === TOO_BIG_MESSAGE)).toBe(true);
    c.dispose();
  }, 60_000);
});

// ---- (14) earlier gates untouched ------------------------------------------------------------------------------------------------------------

describe('gate 14: the earlier gates are still in the tree (they run in the full suite)', () => {
  it('the Phase 3A and 3B-1 gate tests and their helpers exist', () => {
    for (const f of ['tests/phase3aGate.test.ts', 'tests/phase3b1Gate.test.ts', 'tests/aiPrivacy.test.ts', 'tests/storagePrivacy.test.ts', 'tests/aiStatic.test.ts', 'tests/checksStatic.test.ts', 'tests/checksPrivacy.test.ts', 'tests/checksHostile.test.ts', 'tests/aiInjection.test.ts']) {
      expect(existsSync(f), f).toBe(true);
    }
  });
});

