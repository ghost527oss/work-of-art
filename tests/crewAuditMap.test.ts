// @node: F13.5
// Deep Audit chunk requests carry a Repo Map built around that chunk's file, only with the code-lines consent, and the AI fix
// requests of the crew carry one too. The real store, assistant controller, and crew controller; the provider and the clock are fakes.
import { describe, expect, it } from 'vitest';
import { auditAnswer } from './helpers/auditFixtures';
import { aiWorld, tickN, type AiWorld, type Script } from './helpers/crewAiWorld';
import { drive } from './helpers/clockHarness';
import { PKG, SENT, SQL_JS } from './helpers/crewWorld';
import type { AIRequest, AIResult } from '../src/types/contracts';
import { patchResult } from './helpers/aiHarness';

const APP = 'import { cleanup } from "./util.js";\nfunction startApp() {\n  for (let i = 0; i <= items.length; i++) { total += items[i]; }\n}\n';
const FILES = { 'server/db.js': SQL_JS, 'src/app.js': APP, 'src/util.js': 'export function cleanup() {}\n', 'package.json': PKG };
const meta: NonNullable<AIResult['meta']> = { tier: 'light', provider: 'groq', model: 'm', lighter: false, attempts: [] };

const script: Script = (req: AIRequest) => req.taskType === 'audit'
  ? { requestId: req.requestId, mode: 'live', response: auditAnswer([]), meta }
  : patchResult(req, [{ start_line: 2, end_line: 2, new_text: "db.query('SELECT * FROM t WHERE id = ?', [id]);" }]);

const status = (w: AiWorld) => w.st().crewRun?.status;
const auditDone = (w: AiWorld) => w.logActions().includes('crew_audit_finished');

async function auditRun(consent: boolean): Promise<AiWorld> {
  const w = await aiWorld({ files: FILES, script, consent });
  await w.start({ deepAudit: true });
  await drive(w.clock, () => auditDone(w) || ['finished', 'stopped'].includes(status(w) ?? ''));
  w.ctl.stop();
  await w.ctl.idle();
  await tickN();
  return w;
}

describe('Deep Audit and the Repo Map', () => {
  it('each audit window carries a map that starts with the fixed line and lists the window\'s own file first', async () => {
    const w = await auditRun(true);
    const audits = w.requests.filter((r) => r.taskType === 'audit');
    expect(audits.length).toBeGreaterThan(0);
    for (const r of audits) {
      expect(r.repoMap, r.selectedPaths[0]).toMatch(/^REPO MAP v1 \(\d+ files\)\n/);
      expect(r.repoMap!.split('\n')[1]!.startsWith(`${r.selectedPaths[0]} [`)).toBe(true);
      expect(r.repoMap!.length).toBeLessThanOrEqual(3000);
    }
    w.dispose();
  });
  it('the map holds names and links, never a line of code or a value', async () => {
    const w = await auditRun(true);
    const maps = w.requests.filter((r) => r.taskType === 'audit').map((r) => r.repoMap ?? '');
    expect(maps.some((m) => m.includes('startApp'))).toBe(true);
    for (const m of maps) {
      expect(m).not.toContain(SENT);
      expect(m).not.toContain('items.length');
      expect(m).not.toContain('SELECT');
    }
    w.dispose();
  });
  it('without the code-lines consent the audit does not run at all, so no map leaves', async () => {
    const w = await auditRun(false);
    expect(w.requests.filter((r) => r.taskType === 'audit')).toHaveLength(0);
    expect(w.requests.every((r) => r.repoMap === undefined)).toBe(true);
    w.dispose();
  });
  it('the crew\'s AI fix requests carry the map too, when the consent is on', async () => {
    const w = await aiWorld({ files: FILES, script, consent: true });
    await w.start({});
    await drive(w.clock, () => w.requests.some((r) => r.taskType === 'suggest_change'));
    w.ctl.stop();
    await w.ctl.idle();
    const fixes = w.requests.filter((r) => r.taskType === 'suggest_change');
    expect(fixes.length).toBeGreaterThan(0);
    for (const r of fixes) expect(r.repoMap).toMatch(/^REPO MAP v1/);
    w.dispose();
  });
});

// ---- the stage itself: a missing consent means no map, whatever the controller does --------------------------------------------

import { runAuditChunks, type AuditStageCtx } from '../src/hooks/crewAuditStage';
import { setQueue, startCrewRunState } from '../src/store/crewRunState';
import { createStore } from '../src/store/useStudioStore';
import { scannedState } from './helpers/crewWorld';
import { buildCrewQueue } from '../src/engine/crewQueue';

describe('the audit stage on its own', () => {
  async function stageWith(codeConsent: boolean | undefined) {
    const state = await scannedState(FILES);
    const run = setQueue(startCrewRunState({ runId: 'r-test', status: 'auditing' }), buildCrewQueue({ findings: [], ctx: { aiLive: true, codeConsent: true, measurable: false, recipeAvailable: () => false, autoFixAvailable: () => false, aiEligible: () => ({ ok: true }) } }));
    const store = createStore({ ...state, crewRun: run });
    const sent: Array<AIRequest | undefined> = [];
    const ctx: AuditStageCtx = {
      runId: 'r-test', store, signal: new AbortController().signal, newId: () => 'x', alive: () => true,
      contentOf: (p) => state.snapshot!.files.find((f) => f.path === p)?.content,
      ...(codeConsent === undefined ? {} : { codeConsent }),
      send: (input) => { sent.push(input.prebuilt); input.onError?.({ code: 'upstream_failure', message: 'x' }); return null; },
      rateLimited: async () => 'skip',
    };
    await runAuditChunks(ctx, [{ path: 'src/app.js', area: 'frontend', startLine: 1 } as never]);
    return sent;
  }
  it('adds no map when the consent is false or absent', async () => {
    for (const c of [false, undefined]) {
      const sent = await stageWith(c);
      expect(sent).toHaveLength(1);
      expect(sent[0]!.repoMap).toBeUndefined();
    }
  });
  it('adds the map, built around the window\'s file, when the consent is true', async () => {
    const sent = await stageWith(true);
    expect(sent[0]!.repoMap).toMatch(/^REPO MAP v1 \(\d+ files\)\nsrc\/app\.js \[/);
  });
});
