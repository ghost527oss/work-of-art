// @node: F13.7
// The Design upgrade item in a whole crew run: the real stores, controllers, the real /api/assistant handler, and a scripted fake provider.
// Review waits for Approve; Autopilot keeps it only when nothing got worse at any width; Undo this run removes it; the bookmark and the guards.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { designFinding, DESIGN_INSTRUCTION } from '../src/engine/designTarget';
import { QUEUE_NOTES, GUIDED_REASONS } from '../src/engine/crewQueue';
import type { Finding } from '../src/engine/scanFindingTypes';
import { recipeDeclarations } from '../src/preview/recipes';
import { DESIGN_SKILL_ID } from '../src/skillbook';
import { templateCss } from '../src/skillbook/templates/templateCss';
import { templateById } from '../src/skillbook/templates/templates';
import { loadRun } from '../src/store/runStorage';
import type { Store } from '../src/store/useStudioStore';
import type { StudioState } from '../src/store/useStudioStore';
import { drive, fakePreview, tick } from './helpers/clockHarness';
import { e2eWorld, type E2EWorld } from './helpers/crewE2E';
import { PKG, practiceOf, SQL_JS, withLayout } from './helpers/crewWorld';
import { audit, createProviderServer, patch, type ProviderServer } from './helpers/fakeProviderServer';
import { recipeVisual } from './helpers/runFixtures';

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

const OCEAN = templateById('tpl.ocean')!;
const CSS = 'p { font-size: 16px; }\n';
const PAGE = '<!doctype html>\n<html>\n<head>\n<title>Shop</title>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<h1>Shop</h1>\n<p>Hi</p>\n</body>\n</html>\n';
const FILES = { 'index.html': PAGE, 'style.css': CSS };
const WITH_CSS = `p { font-size: 16px; }\n${templateCss(OCEAN)}\n`;
const ADD_TEMPLATE = [{ start_line: 1, end_line: 1, new_text: `p { font-size: 16px; }\n${templateCss(OCEAN)}` }];
const design = { design: { templateId: 'tpl.ocean' } } as const;
const autopilot = { mode: 'autopilot', confirmed: true } as const;

function provider(edits = ADD_TEMPLATE): ProviderServer {
  const p = createProviderServer();
  p.script((c) => {
    if (c.task === 'audit') return audit([]);
    if (c.task !== 'suggest_change') return undefined;
    return patch(c.paths[0]!, edits);
  });
  return p;
}
const fixReqs = (w: E2EWorld) => w.bridge.requests.filter((r) => r.taskType === 'suggest_change');
const isOver = (w: E2EWorld): boolean => ['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? '');
async function runToEnd(w: E2EWorld, opts: { approve?: boolean; reject?: boolean; rounds?: number } = {}): Promise<void> {
  for (let i = 0; i < (opts.rounds ?? 1500) && !isOver(w); i++) {
    await tick();
    if (w.st().work.proposal) { if (opts.reject) w.reject(); else if (opts.approve !== false) w.approve(); }
    else w.clock.fireAll();
  }
  if (!isOver(w)) throw new Error(`never ended: ${w.st().crewRun?.status}`);
}
/** A Sandbox that measures every width, with each check giving the next scripted list of findings. */
const sandbox = (store: () => Store<StudioState>, results: Finding[][]) => {
  let n = 0;
  return fakePreview({
    canMeasureNow: () => true,
    ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }),
    checkAll: async () => { const r = results[Math.min(n++, results.length - 1)]!; store().update((s) => withLayout(s, r)); return { status: 'done' as const }; },
  });
};
/**
 * A Sandbox that behaves like the real one: the layout result is dropped whenever the practice copy changes (a change, an undo), so the
 * run measures again before the next try; each check reports the problems that `problem(css)` finds in the CURRENT stylesheet.
 */
function livePreview(problem: (css: string) => Finding[]) {
  let raw!: Store<StudioState>;
  let last = '';
  const idle = { status: 'idle' as const, widths: [] as number[], findings: [] as Finding[], contentKey: '', partialReasons: [] as string[] };
  const preview = fakePreview({
    canMeasureNow: () => true,
    ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }),
    checkAll: async () => { raw.update((s) => withLayout(s, problem(practiceOf(s, 'style.css')))); return { status: 'done' as const }; },
  });
  const attach = (s: Store<StudioState>): void => {
    raw = s;
    s.subscribe(() => {
      const st = s.getState();
      const key = `${st.work.applied.length}/${st.work.undone.length}`;
      if (key === last) return;
      last = key;
      s.update((x) => ({ ...x, preview: { ...x.preview, layout: idle } }));
    });
  };
  return { preview, attach };
}
const newProblem = (): Finding => recipeVisual('vis-new', { path: 'index.html', skillId: 'scan.frontend.tap-target', measure: { kind: 'tap-target', value: 30, limit: 44, info: { tag: 'h1', col: '1' } }, extra: 'Too small to tap, measured at 375 px wide preview', firstLine: 8, lastLine: 8 });
const designItem = (w: E2EWorld) => w.st().crewRun!.items.find((i) => i.id === 'design:tpl.ocean')!;

async function world(preview?: ReturnType<typeof fakePreview>, extra: Partial<Parameters<typeof e2eWorld>[0]> = {}) {
  let raw!: Store<StudioState>;
  const w = await e2eWorld({ files: FILES, over: { layout: [] }, provider: provider(), prepare: (s) => { raw = s; }, preview: preview ?? sandbox(() => raw, [[]]), ...extra });
  return w;
}

describe('the request and the prompt', () => {
  it('is one suggest_change for the stylesheet, with the fixed instruction, the skill, a template id, and the outline, and no measured line', async () => {
    const w = await world();
    await w.start(design);
    await drive(w.clock, () => w.st().work.proposal !== null);
    expect(w.st().crewRun!.items.map((i) => i.id)).toEqual(['design:tpl.ocean']);
    expect(designItem(w)).toMatchObject({ stage: 'ai', origin: 'measured', path: 'style.css' });
    const req = fixReqs(w)[0]!;
    expect(req).toMatchObject({ taskType: 'suggest_change', selectedPaths: ['style.css'], instruction: DESIGN_INSTRUCTION, skillId: DESIGN_SKILL_ID, templateId: 'tpl.ocean' });
    expect(req.measured).toBeUndefined();
    expect(req.repoMap).toMatch(/^REPO MAP v1/);
    expect(JSON.stringify(req)).not.toContain('linear-gradient');
    w.ctl.stop();
    w.dispose();
  });
  it('the SERVER adds the template text and the rules, and the outline block', async () => {
    const w = await world();
    await w.start(design);
    await drive(w.clock, () => w.st().work.proposal !== null);
    const call = w.provider.calls('suggest_change')[0]!;
    expect(call.user).toContain('TEMPLATE:\n<data name="template">');
    expect(call.user).toContain(templateCss(OCEAN));
    expect(call.user).toContain('Name: Ocean (modern)');
    expect(call.user).toContain('Template rules:');
    expect(call.user).toContain('<data name="repomap">');
    expect(call.system).toContain('TEMPLATE is a set of style values');
    w.ctl.stop();
    w.dispose();
  });
  it('shows the end of the stylesheet, where the new block goes', async () => {
    const css = Array.from({ length: 300 }, (_, i) => `.row${i} { margin: ${i}px; }`).join('\n') + '\n';
    const w = await e2eWorld({ files: { 'index.html': PAGE, 'style.css': css.slice(0, 5000) }, over: { layout: [] }, provider: provider([{ start_line: 1, end_line: 1, new_text: 'x' }]) });
    await w.start(design);
    await drive(w.clock, () => w.provider.calls('suggest_change').length > 0 || isOver(w));
    const user = w.provider.calls('suggest_change')[0]?.user ?? '';
    const last = css.slice(0, 5000).trimEnd().split('\n').length;
    expect(user).toContain(`${last}| `);
    w.ctl.stop();
    w.dispose();
  });
});

describe('Review', () => {
  it('waits for Approve; Approve keeps it with the three-width words, and the run id is on the change', async () => {
    const w = await world();
    await w.start(design);
    await drive(w.clock, () => w.st().work.proposal !== null);
    expect(w.st().crewRun!.mode).toBe('review');
    expect(practiceOf(w.st(), 'style.css')).toBe(CSS);
    expect(designItem(w).status).toBe('waiting');
    w.approve();
    await runToEnd(w);
    expect(practiceOf(w.st(), 'style.css')).toBe(WITH_CSS);
    expect(designItem(w)).toMatchObject({ status: 'kept', rechecked: 'measured' });
    expect(w.st().work.applied[0]!.runId).toBe(w.st().crewRun!.runId);
    w.dispose();
  });
  it('Reject changes nothing', async () => {
    const w = await world();
    await w.start(design);
    await runToEnd(w, { reject: true });
    expect(designItem(w).status).toBe('rejected');
    expect(practiceOf(w.st(), 'style.css')).toBe(CSS);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });
  it('Undo this run removes the design change', async () => {
    const w = await world();
    await w.start(design);
    await runToEnd(w);
    expect(practiceOf(w.st(), 'style.css')).toBe(WITH_CSS);
    w.command('undo', 'run');
    expect(practiceOf(w.st(), 'style.css')).toBe(CSS);
    expect(w.st().work.applied).toHaveLength(0);
    w.dispose();
  });
});

describe('Autopilot', () => {
  it('keeps it when nothing got worse at any width: applied by the app, re-scanned, and re-measured', async () => {
    const w = await world();
    await w.start({ ...design, ...autopilot });
    await runToEnd(w);
    expect(designItem(w)).toMatchObject({ status: 'kept', rechecked: 'measured' });
    expect(practiceOf(w.st(), 'style.css')).toBe(WITH_CSS);
    expect(w.st().crewRun!.autoApplied).toBe(1);
    expect(fixReqs(w)).toHaveLength(1);
    w.dispose();
  });
  it('undoes it when a new layout problem appears, and asks the AI at most three times', async () => {
    const live = livePreview((css) => (css.includes('--pb-bg') ? [newProblem()] : []));
    const w = await e2eWorld({ files: FILES, over: { layout: [] }, provider: provider(), prepare: live.attach, preview: live.preview });
    await w.start({ ...design, ...autopilot });
    await runToEnd(w);
    expect(designItem(w).status).toBe('undone');
    expect(designItem(w).note).toMatch(/new layout problem/i);
    expect(practiceOf(w.st(), 'style.css')).toBe(CSS);
    expect(w.st().work.applied).toHaveLength(0);
    expect(fixReqs(w)).toHaveLength(3);
    w.dispose();
  });
  it('a problem the template fixes is allowed: fewer problems is not worse', async () => {
    let raw!: Store<StudioState>;
    // Before: one problem is measured (it becomes its own item). After the change it is gone, and nothing new appeared.
    const before = recipeVisual('vis-1', { path: 'index.html', skillId: 'scan.frontend.text-small', measure: { kind: 'text-small', value: 11, limit: 12, info: { tag: 'p', col: '1' } }, extra: 'Small, measured at 375 px wide preview', firstLine: 9, lastLine: 9 });
    const p = createProviderServer();
    p.script((c) => (c.task === 'audit' ? audit([]) : c.task === 'suggest_change' && c.paths[0] === 'style.css' ? patch('style.css', ADD_TEMPLATE) : patch('index.html', [{ start_line: 9, end_line: 9, new_text: '<p style="font-size:14px">Hi</p>' }])));
    const w = await e2eWorld({ files: FILES, over: { layout: [before] }, provider: p, prepare: (s) => { raw = s; }, preview: sandbox(() => raw, [[]]) });
    await w.start({ ...design, ...autopilot });
    await runToEnd(w);
    expect(designItem(w).status).toBe('kept');
    expect(w.st().crewRun!.items.at(-1)!.id).toBe('design:tpl.ocean');
    w.dispose();
  });
  it('a re-check that never finishes is undone (never kept unmeasured), and no timer is left', async () => {
    const hang = fakePreview({ canMeasureNow: () => true, ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }), checkAll: () => new Promise(() => undefined) });
    const w = await e2eWorld({ files: FILES, over: { layout: [] }, provider: provider(), preview: hang });
    await w.start({ ...design, ...autopilot });
    await runToEnd(w);
    expect(designItem(w).status).toBe('undone');
    expect(designItem(w).note).toMatch(/could not be re-checked in time/i);
    expect(practiceOf(w.st(), 'style.css')).toBe(CSS);
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.visibility.count()).toBe(0);
    w.dispose();
  });
});

describe('when it is not offered', () => {
  it('mock mode skips it with the fixed reason and sends nothing', async () => {
    const w = await world(undefined, { live: false });
    await w.start(design);
    await runToEnd(w);
    expect(designItem(w)).toMatchObject({ status: 'skipped', note: QUEUE_NOTES.skipMock });
    expect(fixReqs(w)).toHaveLength(0);
    w.dispose();
  });
  it('without the code-lines consent it is skipped and nothing is sent', async () => {
    const w = await world();
    await w.ctl.start({ ...design, codeConsent: false });
    await runToEnd(w);
    expect(designItem(w)).toMatchObject({ status: 'skipped', note: QUEUE_NOTES.skipConsent });
    expect(w.bridge.requests).toHaveLength(0);
    w.dispose();
  });
  it('a Sandbox that cannot measure lists it as Guided', async () => {
    const w = await e2eWorld({ files: FILES, provider: provider(), preview: fakePreview({}) });
    await w.start(design);
    await runToEnd(w);
    expect(w.st().crewRun!.items.find((i) => i.id.startsWith('design:'))).toBeUndefined();
    expect(w.st().crewRun!.guided.find((g) => g.id === 'design:tpl.ocean')?.reason).toBe(GUIDED_REASONS.visualNeedsMeasure);
    w.dispose();
  });
  it('an unknown template id is ignored: no item, no request', async () => {
    const w = await world();
    await w.start({ design: { templateId: 'tpl.nothing' } });
    await runToEnd(w);
    expect(w.st().crewRun!.items).toHaveLength(0);
    expect(fixReqs(w)).toHaveLength(0);
    w.dispose();
  });
  it('a project with no page or stylesheet that fits says so in one fixed line and has no item', async () => {
    const big = `<!doctype html>\n<html><body>${'<p>text</p>\n'.repeat(900)}</body></html>\n`;
    const w = await e2eWorld({ files: { 'index.html': big }, over: { layout: [] }, provider: provider() });
    await w.start(design);
    await runToEnd(w);
    expect(w.st().crewRun!.items.find((i) => i.id.startsWith('design:'))).toBeUndefined();
    expect(w.st().crewRun!.queueNotes.some((n) => n.includes('No Design upgrade'))).toBe(true);
    w.dispose();
  });
  it('the real recipe check never offers a free recipe for it', () => {
    const f = designFinding('tpl.ocean', 'style.css', CSS);
    expect(Array.isArray(recipeDeclarations(f))).toBe(false);
  });
});

describe('the run bookmark and Resume run', () => {
  const SQL = { 'server/db.js': SQL_JS, 'package.json': PKG, ...FILES };
  it('the bookmark may hold the design item id, and Resume run brings the item back', async () => {
    const w = await e2eWorld({ files: SQL, over: { layout: [] }, provider: provider() });
    await w.start({ ...design, deepAudit: false });
    await drive(w.clock, () => w.st().work.proposal !== null);
    const first = w.st().work.proposal!.path;
    expect(first).toBe('server/db.js');
    w.approve();
    await drive(w.clock, () => w.st().work.proposal !== null);
    expect(w.hasBookmark()).toBe(true);
    const saved = loadRun(w.storage)!;
    expect(saved.remaining).toContain('design:tpl.ocean');
    w.unload();
    const r = w.reload();
    expect(r.resume.ui.getState()).toMatchObject({ kind: 'offer' });
    expect((await r.resume.resume({ codeConsent: false })).ok).toBe(true);
    expect(w.st().crewRun!.items.map((i) => i.id)).toContain('design:tpl.ocean');
    expect(w.st().crewRun!.items.at(-1)!.id).toBe('design:tpl.ocean');
    expect(w.st().crewRun!.mode).toBe('review');
    w.ctl.stop();
    r.done();
    w.dispose();
  });
  it('a hand-edited bookmark with an unknown design id is refused as damaged and removed', async () => {
    const w = await e2eWorld({ files: SQL, over: { layout: [] }, provider: provider() });
    await w.start({ ...design, deepAudit: false });
    await drive(w.clock, () => w.st().work.proposal !== null);
    w.approve();
    await drive(w.clock, () => w.st().work.proposal !== null);
    w.unload();
    const key = 'patchbay.run.v1';
    w.storage.data.set(key, w.storage.data.get(key)!.replace('design:tpl.ocean', 'design:tpl.evil'));
    const r = w.reload();
    expect(r.resume.ui.getState()).toMatchObject({ kind: 'refused' });
    expect(w.hasBookmark()).toBe(false);
    r.done();
    w.dispose();
  });
  it('the run limits still hold: the design item is one of at most 15 AI items', () => {
    expect(CREW_RUN_LIMITS.maxAiItems).toBe(15);
  });
});
