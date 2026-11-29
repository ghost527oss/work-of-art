// @node: F14.10
// The Deep Audit stage of the crew run (3B-3, R16): ranked windows go to the AI one by one, every finding is checked against the
// current practice copy, and only verified ones become "Possible (AI)" findings (memory only). The real store, the real assistant
// controller, and the real crew run controller; only the provider, the clock, and the Sandbox hooks are fakes.
import { describe, expect, it } from 'vitest';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { createAssistantController, type SendInput } from '../src/hooks/useAssistant';
import { planAudit } from '../src/hooks/crewAuditStage';
import { createAiFinding } from '../src/engine/audit/auditVerify';
import { AI_FOUND_SKILL_ID } from '../src/skillbook';
import { CREW_NOTES, summaryLines } from '../src/store/crewRunState';
import { buildRecord } from '../src/store/workStorage';
import { auditDroppedNote, type AIRequest, type AIResult } from '../src/types/contracts';
import { createStore } from '../src/store/useStudioStore';
import { patchResult } from './helpers/aiHarness';
import { auditAnswer, code } from './helpers/auditFixtures';
import { aiWorld, everything, limited, tickN, type AiWorld, type Script, type WorldOpts } from './helpers/crewAiWorld';
import { createFakeClock, drive } from './helpers/clockHarness';
import { BAD_JS, FIXED_JS, PKG, SENT, SQL_JS, practiceOf, scannedState } from './helpers/crewWorld';

// ---- fixtures ---------------------------------------------------------------------------------------------------------

const APP = 'const items = [1, 2, 3];\nfor (let i = 0; i <= items.length; i++) {\n  total += items[i];\n}\nexport default items;\n';
const FIXED_APP = APP.replace('i <= items.length', 'i < items.length');
const QUOTE = 'i <= items.length';
const FILES = { 'server/db.js': SQL_JS, 'src/app.js': APP, 'package.json': PKG };
const meta: NonNullable<AIResult['meta']> = { tier: 'light', provider: 'groq', model: 'm', lighter: false, attempts: [] };

const SEN_TITLE = 'SENTINEL_AI_TITLE_off_by_one';
const SEN_NOTE = 'SENTINEL_AI_EXPLANATION_loop_goes_one_too_far';
const SEN_LIMIT = 'SENTINEL_AI_LIMITATION_only_saw_a_window';
const SEN_QUOTE_LINE = 'SENTINEL_FILE_QUOTE_line';
const AI_SENTINELS = [SEN_TITLE, SEN_NOTE, SEN_LIMIT];

type Found = { path: string; line: number; quote: string; title?: string; explanation?: string };
const auditResult = (req: AIRequest, findings: Found[], limitations: string[] = []): AIResult => ({ requestId: req.requestId, mode: 'live', response: auditAnswer(findings, limitations), meta });

/** A provider: audit requests are answered from `byPath`; fix requests get a patch for the first line of the request's window. */
function provider(byPath: Record<string, Found[]>, over: { limitations?: string[] | ((path: string) => string[]); fix?: (req: AIRequest) => AIResult | Error } = {}): Script {
  return (req) => {
    if (req.taskType === 'audit') return auditResult(req, byPath[req.selectedPaths[0]!] ?? [], typeof over.limitations === 'function' ? over.limitations(req.selectedPaths[0]!) : over.limitations ?? []);
    if (over.fix) return over.fix(req) as AIResult;
    return patchResult(req, [{ start_line: 2, end_line: 2, new_text: "db.query('SELECT * FROM t WHERE id = ?', [id]);" }]);
  };
}

const good: Found = { path: 'src/app.js', line: 2, quote: QUOTE, title: SEN_TITLE, explanation: SEN_NOTE };
const auditReqs = (w: AiWorld) => w.requests.filter((r) => r.taskType === 'audit');
const fixReqs = (w: AiWorld) => w.requests.filter((r) => r.taskType !== 'audit');
const status = (w: AiWorld) => w.st().crewRun?.status;
const auditDone = (w: AiWorld) => w.logActions().includes('crew_audit_finished');
const noLeftovers = (w: AiWorld) => { expect(w.clock.pendingCount(), 'timers').toBe(0); expect(w.visibility.count(), 'listeners').toBe(0); };

/** Lets the run work (only the 20 ms gap between items moves the clock) until `done()`. */
async function reach(w: AiWorld, done: () => boolean, rounds = 120): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await tickN(1);
    if (done()) return;
    w.clock.advance(20);
  }
  throw new Error(`never reached; the run is ${status(w)}`);
}

/** Starts a Review run with the audit tick on and stops it as soon as the audit is over (nothing else is wanted). */
async function auditOnly(w: AiWorld, opts: Parameters<AiWorld['start']>[0] = {}): Promise<void> {
  await w.start({ deepAudit: true, ...opts });
  await drive(w.clock, () => auditDone(w) || ['finished', 'stopped'].includes(status(w) ?? ''));
  w.ctl.stop();
  await w.ctl.idle();
  await tickN();
}

async function world(over: Partial<WorldOpts> & { script: Script }): Promise<AiWorld> {
  return aiWorld({ files: FILES, ...over });
}

// ---- good and bad quotes ----------------------------------------------------------------------------------------------------

describe('a verified finding becomes "Possible (AI)"', () => {
  it('is stored in memory with origin ai, the skill, certainty possible, the file\'s own line, and the area PatchBay chose', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }) });
    const chunks = planAudit(w.st(), (p) => practiceOf(w.st(), p));
    const area = chunks.find((c) => c.path === 'src/app.js')!.area;
    await auditOnly(w);
    const ai = w.st().audit.aiFindings;
    expect(ai).toHaveLength(1);
    expect(ai[0]).toMatchObject({
      origin: 'ai', skillId: AI_FOUND_SKILL_ID, certainty: 'possible', path: 'src/app.js', firstLine: 2, lastLine: 2,
      primary: area, areas: [area], aiTitle: SEN_TITLE, aiNote: SEN_NOTE,
    });
    expect(ai[0]!.snippet).toEqual(['for (let i = 0; i <= items.length; i++) {']);
    expect(w.st().crewRun!.audit).toMatchObject({ enabled: true, found: 1, dropped: 0 });
    expect(w.st().crewRun!.audit!.files).toContain('src/app.js');
    w.dispose();
  });

  it('the area comes from PatchBay\'s rule, not from anything in the answer', async () => {
    const w = await world({
      files: { 'api/users.js': code(10, 'u'), 'package.json': PKG },
      script: (req) => ({ ...auditResult(req, [{ path: 'api/users.js', line: 3, quote: 'const u3 = 3;' }]), response: { ...auditAnswer([{ path: 'api/users.js', line: 3, quote: 'const u3 = 3;' }]), area: 'security' } as never }),
    });
    await auditOnly(w);
    const f = w.st().audit.aiFindings[0];
    // A path in an API folder is a backend file by the rule; an `area` field in the answer is ignored (and a strict schema may refuse it).
    expect(f === undefined || f.primary !== 'security').toBe(true);
    w.dispose();
  });

  it('the audit request is one file, one window, with only the allowed fields, and the answer never reaches AI Chat\'s hand-off', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }) });
    await auditOnly(w);
    const reqs = auditReqs(w);
    expect(reqs.length).toBeGreaterThanOrEqual(2);
    for (const r of reqs) {
      expect(Object.keys(r).sort()).toEqual(['instruction', 'repoMap', 'requestId', 'selectedPaths', 'sourceContext', 'taskType']);
      expect(r.selectedPaths).toHaveLength(1);
      expect(r.sourceContext).toHaveLength(1);
      expect(r.requestId).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
      expect(JSON.stringify(r)).not.toMatch(/queueOwned|prebuilt|onResult|bypassCache/);
    }
    expect(w.globalHandled).toEqual([]);
    expect(w.st().ai.status).toBe('done');
    w.dispose();
  });

  it('Log lines and the summary hold counts and paths only: never the title, explanation, quote, or limitations', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }, { limitations: [SEN_LIMIT] }) });
    await auditOnly(w);
    const text = everything(w);
    for (const s of AI_SENTINELS) expect(text, s).not.toContain(s);
    expect(text).not.toContain(QUOTE);
    const started = w.st().log.find((e) => e.action === 'crew_audit_started')!;
    expect(started.message).toMatch(/^Deep Audit started: \d+ windows\.$/);
    const finished = w.st().log.find((e) => e.action === 'crew_audit_finished')!;
    expect(finished.message).toMatch(/^Deep Audit finished: \d+ of \d+ windows, 1 possible bugs kept, 0 dropped\./);
    expect(finished.affectedPaths).toContain('src/app.js');
    w.dispose();
  });
});

describe('a bad finding is dropped and counted', () => {
  const cases: Array<[string, Found, { browser?: number }]> = [
    ['a wrong line', { ...good, line: 3 }, {}],
    ['a made-up quote', { ...good, quote: 'for (const x of nothing_here_at_all)' }, {}],
    ['another path', { ...good, path: 'server/db.js' }, {}],
    ['a short quote (under 8 characters)', { ...good, quote: 'i <= it' }, {}],
    ['a quote that is only punctuation', { ...good, quote: ');;);;);;);' }, {}],
    ['a line outside the window', { ...good, line: 500 }, {}],
    ['a quote with redacted text', { ...good, quote: '[REDACTED:token] items' }, {}],
  ];
  it.each(cases)('%s', async (_name, finding) => {
    const w = await world({ script: provider({ 'src/app.js': [finding] }) });
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(0);
    expect(w.st().crewRun!.audit).toMatchObject({ found: 0 });
    const reqSeen = auditReqs(w).some((r) => r.selectedPaths[0] === 'src/app.js');
    expect(reqSeen).toBe(true);
    // The finding came back, was checked, and was counted as dropped (never kept, never silently lost).
    expect(w.st().crewRun!.audit!.dropped).toBe(1);
    w.dispose();
  });

  it('browser-dropped and server-dropped counts both reach the audit counts', async () => {
    const bad = [{ ...good, line: 3 }, { ...good, quote: 'nothing like it in this file' }];
    const w = await world({ script: provider({ 'src/app.js': [good, ...bad] }, { limitations: (p) => (p === 'src/app.js' ? [auditDroppedNote(3)] : []) }) });
    await auditOnly(w);
    expect(w.st().crewRun!.audit).toMatchObject({ found: 1, dropped: 2 + 3 });
    expect(w.st().audit.aiFindings).toHaveLength(1);
    expect(summaryLines(w.st().crewRun!.summary!).join('\n')).toContain('1 possible bugs found, 5 dropped because the quote was not found.');
    w.dispose();
  });

  it('a quote that was true when the window was sent but is gone from the practice copy is dropped (the CURRENT copy is checked)', async () => {
    let changed = false;
    const w = await world({
      script: (req) => {
        if (req.taskType !== 'audit') return patchResult(req, []);
        // The file changes while the request is in flight.
        if (!changed && req.selectedPaths[0] === 'src/app.js') {
          changed = true;
          w0.raw.update((s) => ({ ...s, snapshot: { ...s.snapshot!, files: s.snapshot!.files.map((f) => (f.path === 'src/app.js' ? { ...f, content: APP.replace(QUOTE, 'i < items.length') } : f)) } }));
        }
        return auditResult(req, req.selectedPaths[0] === 'src/app.js' ? [good] : []);
      },
    });
    const w0 = w;
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(0);
    expect(w.st().crewRun!.audit!.dropped).toBe(1);
    w.dispose();
  });

  it('identical findings in one answer are kept once', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good, good] }) });
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(1);
    expect(w.st().crewRun!.audit).toMatchObject({ found: 1, dropped: 0 });
    w.dispose();
  });

  it('an answer that is not an audit answer yields zero findings and the run goes on', async () => {
    const w = await world({ script: (req) => (req.taskType === 'audit' ? { requestId: req.requestId, mode: 'live', response: { type: 'clarification', questions: ['SENTINEL_AI_QUESTION'] }, meta } : patchResult(req, [])) });
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(0);
    expect(everything(w)).not.toContain('SENTINEL_AI_QUESTION');
    w.dispose();
  });
});

// ---- caps -------------------------------------------------------------------------------------------------------------------

describe('caps', () => {
  const MANY: Record<string, string> = { 'package.json': PKG };
  for (let i = 0; i < 17; i++) MANY[`src/mod${String(i).padStart(2, '0')}.js`] = code(30, 'm');

  it('at most 12 audit windows are sent in one run', async () => {
    const w = await aiWorld({ files: MANY, script: provider({}) });
    await auditOnly(w);
    expect(auditReqs(w)).toHaveLength(AUDIT_LIMITS.maxChunks);
    expect(w.st().crewRun!.audit).toMatchObject({ chunksTotal: 12, chunksDone: 12 });
    expect(w.st().crewRun!.auditRequests).toBe(12);
    w.dispose();
  });

  it('every send counts: with every request rate-limited, the 12th send is the last, and the run still goes on', async () => {
    const w = await aiWorld({ files: MANY, script: () => limited(5) });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => auditDone(w));
    expect(auditReqs(w)).toHaveLength(12);
    expect(w.st().crewRun!.auditRequests).toBe(12);
    // The audit ended at the cap; the run itself goes on to its queue.
    await drive(w.clock, () => ['finished', 'paused_quota', 'stopped'].includes(status(w) ?? ''));
    expect(auditReqs(w)).toHaveLength(12);
    w.ctl.stop();
    w.dispose();
  });

  it('at most 40 AI-found bugs are kept, and the audit stops asking once it has them', async () => {
    const files: Record<string, string> = { 'package.json': PKG };
    for (let i = 0; i < 10; i++) files[`src/part${i}.js`] = code(30, 'q');
    const w = await aiWorld({
      files,
      script: (req) => auditResult(req, [1, 2, 3, 4, 5, 6].map((n) => ({ path: req.selectedPaths[0]!, line: n, quote: `const q${n} = ${n};` }))),
    });
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(AUDIT_LIMITS.maxAiBugs);
    expect(w.st().crewRun!.audit!.found).toBe(AUDIT_LIMITS.maxAiBugs);
    // 40 bugs need 7 windows of 6; the audit does not go on after that.
    expect(auditReqs(w)).toHaveLength(7);
    expect(w.st().crewRun!.audit!.note).toBe(CREW_NOTES.auditCapBugs);
    w.dispose();
  });
});

// ---- A14 review fix 2: AI-found bugs belong to one run ------------------------------------------------------------------------------

describe('AI-found bugs belong to one run', () => {
  const found: Found = { path: 'src/app.js', line: 2, quote: QUOTE };

  it('a new run clears the AI-found bugs of the earlier one before anything is built', async () => {
    const carried = createAiFinding({ path: 'src/app.js', line: 2, quote: QUOTE, title: 't', explanation: 'e', lineText: 'for (let i = 0; i <= items.length; i++) {', area: 'frontend' });
    const w = await world({ script: provider({}), over: { aiFindings: [carried] } });
    expect(w.st().audit.aiFindings).toHaveLength(1);
    await w.start();
    expect(w.st().audit.aiFindings).toHaveLength(0);
    await reach(w, () => w.st().crewRun!.items.length > 0);
    expect(w.st().crewRun!.items.some((i) => i.origin === 'ai')).toBe(false);
    expect(w.st().audit.aiFindings).toHaveLength(0);
    w.ctl.stop();
    await w.ctl.idle();
    w.dispose();
  });

  it('a second Deep Audit is not blocked by the 40-bug limit of the first', async () => {
    const files: Record<string, string> = { 'package.json': PKG };
    for (let i = 0; i < 10; i++) files[`src/part${i}.js`] = code(30, 'q');
    const w = await aiWorld({
      files,
      script: (req) => auditResult(req, [1, 2, 3, 4, 5, 6].map((n) => ({ path: req.selectedPaths[0]!, line: n, quote: `const q${n} = ${n};` }))),
    });
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(AUDIT_LIMITS.maxAiBugs);
    expect(auditReqs(w)).toHaveLength(7);
    await auditOnly(w);
    // The second run audited in full: seven more windows, forty bugs of ITS OWN.
    expect(auditReqs(w)).toHaveLength(14);
    expect(w.st().crewRun!.audit!.found).toBe(AUDIT_LIMITS.maxAiBugs);
    expect(w.st().audit.aiFindings).toHaveLength(AUDIT_LIMITS.maxAiBugs);
    w.dispose();
  });

  it('bugs found in one run are not queued again by the next run without a new audit', async () => {
    const w = await world({ script: provider({ 'src/app.js': [found] }) });
    await auditOnly(w);
    expect(w.st().audit.aiFindings).toHaveLength(1);
    await w.start();
    expect(w.st().audit.aiFindings).toHaveLength(0);
    w.ctl.stop();
    await w.ctl.idle();
    w.dispose();
  });
});

// ---- skips ---------------------------------------------------------------------------------------------------------------------

describe('the audit is skipped, with a fixed note, when it may not run', () => {
  it('mock mode: no request, the note is recorded, the run goes on', async () => {
    const w = await world({ live: false, script: provider({ 'src/app.js': [good] }) });
    await w.start({ deepAudit: true });
    await w.ended();
    expect(auditReqs(w)).toHaveLength(0);
    expect(w.requests).toHaveLength(0);
    expect(w.st().crewRun!.audit).toEqual({ enabled: false, chunksTotal: 0, chunksDone: 0, found: 0, dropped: 0, files: [], note: CREW_NOTES.auditSkipMock });
    expect(w.st().crewRun!.status).toBe('finished');
    expect(summaryLines(w.st().crewRun!.summary!)).toContain(CREW_NOTES.auditSkipMock);
    w.dispose();
  });

  it('no code-lines consent: no request, the note is recorded', async () => {
    const w = await world({ consent: false, script: provider({ 'src/app.js': [good] }) });
    await w.start({ deepAudit: true });
    await w.ended();
    expect(w.requests).toHaveLength(0);
    expect(w.st().crewRun!.audit).toMatchObject({ enabled: false, note: CREW_NOTES.auditSkipConsent });
    w.dispose();
  });

  it('the Deep Audit tick off: no audit at all, nothing recorded, and AI fixes still run', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }) });
    await w.start();
    await w.waitProposal();
    expect(auditReqs(w)).toHaveLength(0);
    expect(fixReqs(w).length).toBeGreaterThan(0);
    expect(w.st().crewRun!.audit).toBeNull();
    expect(w.logActions().filter((a) => a.startsWith('crew_audit'))).toEqual([]);
    w.ctl.stop();
    w.dispose();
  });

  it('no sender available: the audit is skipped with a fixed note', async () => {
    const w = await world({ noSender: true, script: provider({}) });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => w.logActions().includes('crew_audit_skipped'));
    expect(w.st().crewRun!.audit).toMatchObject({ enabled: false, note: CREW_NOTES.auditSkipUnavailable });
    expect(auditReqs(w)).toHaveLength(0);
    w.ctl.stop();
    w.dispose();
  });

  it('no file can be audited: the audit is skipped with a fixed note', async () => {
    const w = await aiWorld({ files: { 'notes.txt': 'plain text\n', 'package.json': PKG }, script: provider({}) });
    await w.start({ deepAudit: true });
    await w.ended();
    expect(w.requests).toHaveLength(0);
    expect(w.st().crewRun!.audit).toMatchObject({ enabled: false, note: CREW_NOTES.auditSkipNoFiles });
    w.dispose();
  });

  it('the first-request notice is declined: the audit stops, the AI items are skipped with "The AI notice was not accepted.", one notice only', async () => {
    const w = await world({ acceptNotice: false, script: provider({ 'src/app.js': [good] }) });
    await w.start({ deepAudit: true });
    await w.ended();
    expect(w.requests).toHaveLength(0);
    expect(w.notices()).toBe(1);
    expect(w.st().crewRun!.audit!.note).toBe(CREW_NOTES.auditSkipNotice);
    const ai = w.st().crewRun!.items.filter((i) => i.stage === 'ai');
    expect(ai.length).toBeGreaterThan(0);
    for (const i of ai) expect(i).toMatchObject({ status: 'skipped', note: 'The AI notice was not accepted.' });
    expect(w.st().crewRun!.status).toBe('finished');
    w.dispose();
  });
});

describe('A14 review fix 9: a file with a likely secret is never sent to the Deep Audit', () => {
  const KEY = `ghp_${'Q1w2E3r4T5y6U7i8O9p0A1s2D3f4G5h6J7k8'}`;
  const KEYED = `${APP}const token = "${KEY}";\n`;

  it('no request names or carries it; the count (a number only) is in the audit info and the summary', async () => {
    const w = await world({ files: { ...FILES, 'src/keyed.js': KEYED }, script: provider({}) });
    await auditOnly(w);
    expect(auditReqs(w).length).toBeGreaterThan(0);
    for (const r of auditReqs(w)) {
      expect(r.selectedPaths).not.toContain('src/keyed.js');
      expect(JSON.stringify(r)).not.toContain(KEY);
      expect(JSON.stringify(r)).not.toContain('token');
    }
    expect(w.st().crewRun!.audit!.files).not.toContain('src/keyed.js');
    expect(w.st().crewRun!.audit!.withheld).toBe(1);
    expect(summaryLines(w.st().crewRun!.summary!)).toContain('Deep Audit: 1 files were not sent because they hold a likely secret.');
    expect(everything(w)).not.toContain(KEY);
    w.dispose();
  });

  it('when every file holds a secret there is nothing to audit: skipped with the fixed note, and the count is still reported', async () => {
    const w = await world({ files: { 'src/a.js': KEYED, 'src/b.js': KEYED, 'package.json': PKG }, script: provider({}) });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => w.st().crewRun?.audit !== null && w.st().crewRun?.audit !== undefined);
    expect(auditReqs(w)).toHaveLength(0);
    expect(w.st().crewRun!.audit).toMatchObject({ enabled: false, note: CREW_NOTES.auditSkipNoFiles, withheld: 2 });
    w.ctl.stop();
    await w.ctl.idle();
    w.dispose();
  });
});

describe('A14 review fix 7: a chat question that replaces the held audit request', () => {
  it('is not a decline: the audit ends with the busy note, and the AI items of the run are NOT skipped as "notice not accepted"', async () => {
    const w = await world({
      script: provider({ 'src/app.js': [good] }),
      onNotice: (n, actions) => {
        if (n === 1) actions.send({ snapshot: w.st().snapshot!, instruction: 'What does this do?', taskType: 'explain', selectedPaths: ['src/app.js'], includeContent: true } as never);
        else actions.acceptNotice!();
      },
    });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => auditDone(w) || ['finished', 'stopped'].includes(status(w) ?? ''));
    expect(w.st().crewRun!.audit!.note).toBe(CREW_NOTES.auditSkipBusy);
    expect(w.st().crewRun!.audit!.note).not.toBe(CREW_NOTES.auditSkipNotice);
    // the run goes on: its AI item is not marked as declined (it waits for Approve like any other)
    await drive(w.clock, () => w.st().work.proposal !== null || ['finished', 'stopped'].includes(status(w) ?? ''));
    const ai = w.st().crewRun!.items.filter((i) => i.stage === 'ai');
    for (const i of ai) expect(i.note).not.toBe('The AI notice was not accepted.');
    w.ctl.stop();
    await w.ctl.idle();
    w.dispose();
  });
});

// ---- no side effects ---------------------------------------------------------------------------------------------------------------

describe('the audit changes nothing', () => {
  it('no file, no History entry, no proposal, no redo list; the practice copy is exactly what it was', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }) });
    const before = { db: practiceOf(w.st(), 'server/db.js'), app: practiceOf(w.st(), 'src/app.js') };
    const workBefore = w.st().work;
    await auditOnly(w);
    const s = w.st();
    expect(s.work.applied).toEqual(workBefore.applied);
    expect(s.work.undone).toEqual(workBefore.undone);
    expect(s.work.proposal).toBeNull();
    expect(practiceOf(s, 'server/db.js')).toBe(before.db);
    expect(practiceOf(s, 'src/app.js')).toBe(before.app);
    expect(auditReqs(w).every((r) => r.taskType === 'audit')).toBe(true);
    // No audit answer is read as a patch: a queued proposal can only come from a fix request (the run's own AI item), never from an audit request.
    expect(w.logActions().filter((a) => a === 'ai_proposal_queued').length).toBeLessThanOrEqual(fixReqs(w).length);
    w.dispose();
  });

  it('AI-found findings and the audit counts are not in the saved work record', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }) });
    await auditOnly(w);
    const rec = JSON.stringify(buildRecord(w.st(), w.clock.now()));
    for (const s of [...AI_SENTINELS, QUOTE, AI_FOUND_SKILL_ID]) expect(rec, s).not.toContain(s);
    w.dispose();
  });
});

// ---- AI-found findings in the queue ----------------------------------------------------------------------------------------------

describe('AI-found findings become AI items that wait for Approve, even in Autopilot', () => {
  const fix = (req: AIRequest): AIResult | Error => {
    const path = req.selectedPaths[0]!;
    return path === 'src/app.js'
      ? patchResult(req, [{ start_line: 2, end_line: 2, new_text: 'for (let i = 0; i < items.length; i++) {' }])
      : patchResult(req, [{ start_line: 2, end_line: 2, new_text: "db.query('SELECT * FROM t WHERE id = ?', [id]);" }]);
  };

  it('the queue is built from the offline findings plus the AI-found ones; the app\'s own fix is applied, the AI-found one waits', async () => {
    const w = await world({ script: provider({ 'src/app.js': [good] }, { fix }) });
    await w.start({ deepAudit: true, mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => w.st().work.proposal !== null);
    const items = w.st().crewRun!.items;
    const aiItem = items.find((i) => i.origin === 'ai')!;
    expect(aiItem).toMatchObject({ stage: 'ai', path: 'src/app.js', skillId: AI_FOUND_SKILL_ID });
    expect(w.st().work.proposal).toMatchObject({ path: 'src/app.js', source: 'ai' });
    expect(aiItem.status).toBe('waiting');
    expect(aiItem.note).toBe(CREW_NOTES.aiFound);
    // The offline AI item (SQL) was handled by Autopilot before; the AI-found one is NOT applied.
    expect(practiceOf(w.st(), 'src/app.js')).toBe(APP);
    expect(w.st().crewRun!.autoApplied).toBe(1);
    expect(w.st().crewRun!.mode).toBe('autopilot');
    w.approve();
    await w.ended();
    expect(practiceOf(w.st(), 'src/app.js')).toBe(FIXED_APP);
    expect(w.st().crewRun!.items.find((i) => i.origin === 'ai')!.status).toBe('kept');
    expect(w.st().crewRun!.status).toBe('finished');
    // The AI title is data inside the request's instruction; it is never in the Log, the notes, or the summary.
    for (const s of AI_SENTINELS) expect(everything(w), s).not.toContain(s);
    w.dispose();
  });
});

// ---- waits and quota during the audit -----------------------------------------------------------------------------------------------

describe('a rate limit during the audit', () => {
  it('waits (status waiting, returns to the audit), resumes the same window, and finds the bug', async () => {
    let first = true;
    const w = await world({
      script: (req) => {
        if (req.taskType === 'audit' && first) { first = false; return limited(7); }
        return provider({ 'src/app.js': [good] })(req, 0);
      },
    });
    await w.start({ deepAudit: true });
    await reach(w, () => status(w) === 'waiting');
    expect(status(w)).toBe('waiting');
    expect(w.st().crewRun).toMatchObject({ waitReturn: 'auditing', waitSecondsUsed: 7 });
    expect(w.st().crewRun!.resumeAt! - w.clock.now()).toBe(7000);
    expect(auditReqs(w)).toHaveLength(1);
    w.clock.advance(7000);
    await tickN();
    expect(status(w)).not.toBe('waiting');
    expect(w.st().crewRun!.resumeAt).toBeNull();
    await drive(w.clock, () => auditDone(w));
    expect(w.st().audit.aiFindings).toHaveLength(1);
    expect(w.st().crewRun!.audit).toMatchObject({ found: 1 });
    expect(w.st().crewRun!.auditRequests).toBeGreaterThanOrEqual(2);
    w.ctl.stop();
    await w.ctl.idle();
    noLeftovers(w);
    w.dispose();
  });

  it('Stop during an audit wait leaves no timer and no listener, and sends nothing more', async () => {
    const w = await world({ script: () => limited(60) });
    await w.start({ deepAudit: true });
    await reach(w, () => status(w) === 'waiting');
    expect(status(w)).toBe('waiting');
    w.ctl.stop();
    await w.ctl.idle();
    noLeftovers(w);
    const n = w.requests.length;
    w.clock.advance(300_000);
    await tickN();
    expect(w.requests).toHaveLength(n);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });

  it('the free daily limit during the audit ends the audit; the free stages still run; the AI items wait for Continue (and the cut windows run first)', async () => {
    let dayLimit = true;
    const w = await aiWorld({
      files: { 'app.js': BAD_JS, ...FILES },
      script: (req, n) => {
        if (req.taskType === 'audit') return dayLimit ? limited(30, 'day') : auditResult(req, req.selectedPaths[0] === 'src/app.js' ? [good] : []);
        return provider({}, { fix: (r) => patchResult(r, [{ start_line: 2, end_line: 2, new_text: "db.query('SELECT * FROM t WHERE id = ?', [id]);" }]) })(req, n);
      },
    });
    await w.start({ deepAudit: true, mode: 'autopilot', confirmed: true });
    await drive(w.clock, () => status(w) === 'paused_quota');
    const c = w.st().crewRun!;
    // The audit: one window, cut by the limit.
    expect(auditReqs(w)).toHaveLength(1);
    expect(c.audit).toMatchObject({ enabled: true, found: 0 });
    expect(c.audit!.note).toBe(CREW_NOTES.auditQuota);
    // The free fix ran and was kept; no AI fix request was made.
    expect(practiceOf(w.st(), 'app.js')).toBe(FIXED_JS);
    expect(c.items.find((i) => i.stage === 'fix')!.status).toBe('kept');
    expect(fixReqs(w)).toHaveLength(0);
    // The AI items wait for Continue.
    const ai = c.items.filter((i) => i.stage === 'ai');
    expect(ai.length).toBeGreaterThan(0);
    for (const i of ai) expect(i).toMatchObject({ status: 'queued', note: CREW_NOTES.notTriedQuota });
    expect(c.summary!.notTriedQuota).toBe(ai.length);
    expect(w.st().work.run!.status).toBe('paused');
    noLeftovers(w);

    // Continue: the cut audit windows run first (their findings are listed, not queued), then the AI items.
    dayLimit = false;
    expect(w.ctl.continueAfterQuota().ok).toBe(true);
    expect(status(w)).toBe('auditing');
    await w.ended();
    expect(status(w)).toBe('finished');
    expect(auditReqs(w).length).toBeGreaterThan(1);
    expect(w.st().audit.aiFindings).toHaveLength(1);
    expect(fixReqs(w).length).toBeGreaterThan(0);
    // The queue was frozen: the bug found after Continue is listed as new since the run started, not worked on.
    expect(w.st().crewRun!.items.some((i) => i.origin === 'ai')).toBe(false);
    expect(w.st().crewRun!.summary!.newSinceStart).toBe(1);
    noLeftovers(w);
    w.dispose();
  });

  it('with nothing but AI items left, the daily limit in the audit pauses the run before the first AI request', async () => {
    const w = await world({ script: (req) => (req.taskType === 'audit' ? limited(30, 'day') : patchResult(req, [])) });
    await w.start({ deepAudit: true });
    await drive(w.clock, () => status(w) === 'paused_quota');
    expect(fixReqs(w)).toHaveLength(0);
    expect(w.st().crewRun!.items.every((i) => i.stage !== 'ai' || i.status === 'queued')).toBe(true);
    w.ctl.stop();
    w.dispose();
  });
});

describe('Stop during the audit', () => {
  it('a request in flight is cancelled; nothing changes; no timer or listener is left', async () => {
    let release: (() => void) | null = null;
    const w = await world({
      script: (req) => (req.taskType === 'audit'
        ? new Promise<AIResult>((resolve) => { release = () => resolve(auditResult(req, [good])); })
        : patchResult(req, [])),
    });
    await w.start({ deepAudit: true });
    await reach(w, () => release !== null);
    expect(release).not.toBeNull();
    expect(status(w)).toBe('auditing');
    w.ctl.stop();
    await w.ctl.idle();
    (release as unknown as () => void)();
    await tickN();
    expect(status(w)).toBe('stopped');
    expect(w.st().audit.aiFindings).toHaveLength(0);
    expect(w.st().work.applied).toHaveLength(0);
    expect(auditReqs(w)).toHaveLength(1);
    noLeftovers(w);
    w.dispose();
  });
});

// ---- the assistant's prebuilt request ------------------------------------------------------------------------------------------------

describe('SendInput.prebuilt', () => {
  async function bare() {
    const store = createStore(await scannedState(FILES));
    const sent: AIRequest[] = [];
    const clock = createFakeClock();
    const ctl = createAssistantController(store, {
      async requestAssistant(request) { sent.push(request); return { requestId: request.requestId, mode: 'live', response: { type: 'explanation', summary: 'x', evidencePaths: [], limitations: [] }, meta }; },
      now: () => clock.now(), newId: () => 'req-1', fetchStatus: async () => ({ kind: 'live', ready: true, providers: [] }),
    });
    await ctl.actions.refreshStatus!();
    ctl.actions.ui!.subscribe(() => { if (ctl.actions.ui!.getState().noticeOpen) queueMicrotask(() => ctl.actions.acceptNotice!()); });
    return { store, sent, ctl, snapshot: store.getState().snapshot! };
  }
  const prebuilt: AIRequest = { requestId: 'pre-1', instruction: 'Look for possible logic bugs in this frontend file. Report only problems you can quote exactly.', taskType: 'audit', selectedPaths: ['src/app.js'], sourceContext: [{ filePath: 'src/app.js', content: APP, startLine: 1 }] };
  const input = (snapshot: SendInput['snapshot'], over: Partial<SendInput>): SendInput =>
    ({ snapshot, instruction: 'A question about the app', taskType: 'explain', selectedPaths: ['src/app.js'], includeContent: false, ...over });

  it('is honoured only with queueOwned: the prebuilt request is sent as it is', async () => {
    const { sent, ctl, snapshot } = await bare();
    let got: string | null = 'unset';
    const done = new Promise<void>((resolve) => {
      got = ctl.actions.send(input(snapshot, { queueOwned: true, prebuilt, onResult: () => resolve(), onError: () => resolve(), onDiscard: () => resolve() }));
    });
    await done;
    expect(got).toBeNull();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual(prebuilt);
    ctl.dispose();
  });

  it('is ignored without queueOwned: the request is built from the other fields as always', async () => {
    const { sent, ctl, snapshot } = await bare();
    ctl.actions.setResultHandler!(() => undefined);
    ctl.actions.send(input(snapshot, { prebuilt }));
    await tickN(10);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.taskType).toBe('explain');
    expect(sent[0]!.instruction).toBe('A question about the app');
    expect(sent[0]).not.toEqual(prebuilt);
    ctl.dispose();
  });

  it('is checked again: an invalid prebuilt request is refused with a message and nothing is sent', async () => {
    const { sent, ctl, snapshot } = await bare();
    const bad = { ...prebuilt, extra: 'SENTINEL_EXTRA_FIELD' } as unknown as AIRequest;
    const message = ctl.actions.send(input(snapshot, { queueOwned: true, prebuilt: bad }));
    expect(typeof message).toBe('string');
    await tickN(5);
    expect(sent).toHaveLength(0);
    expect(message).not.toContain('SENTINEL_EXTRA_FIELD');
    ctl.dispose();
  });

  it('never uses the saved-answer cache: two sends of the same prebuilt request both reach the provider', async () => {
    const { sent, ctl, snapshot } = await bare();
    for (let i = 0; i < 2; i++) {
      await new Promise<void>((resolve) => { ctl.actions.send(input(snapshot, { queueOwned: true, prebuilt, onResult: () => resolve(), onError: () => resolve(), onDiscard: () => resolve() })); });
    }
    expect(sent).toHaveLength(2);
    ctl.dispose();
  });
});

describe('the Log, notes, and summary stay free of AI and file text for a whole audited run', () => {
  it('sentinels in the AI title, explanation, limitations, and the file text never appear', async () => {
    const files = { 'src/app.js': APP.replace('items.length', `items.length /* ${SENT} */`).replace('total += items[i];', `total += items[i]; // ${SEN_QUOTE_LINE}`), 'package.json': PKG };
    const w = await aiWorld({
      files,
      script: provider({ 'src/app.js': [{ ...good, quote: `${QUOTE} /* ${SENT} */` }] }, { limitations: [SEN_LIMIT] }),
    });
    await auditOnly(w, { mode: 'autopilot', confirmed: true });
    expect(w.st().audit.aiFindings.length).toBe(1);
    const text = everything(w);
    for (const s of [...AI_SENTINELS, SENT, SEN_QUOTE_LINE]) expect(text, s).not.toContain(s);
    for (const s of [...AI_SENTINELS, SENT]) expect(JSON.stringify(buildRecord(w.st(), w.clock.now())), s).not.toContain(s);
    w.dispose();
  });
});
