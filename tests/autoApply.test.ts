// @node: F14.7
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyzeProject } from '../src/engine/analyzeProject';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { WORK_LIMITS } from '../src/config/workLimits';
import { originOf, type CrewItem } from '../src/engine/crewQueue';
import { practiceContent } from '../src/engine/practiceScript';
import { scanProject } from '../src/engine/scanProject';
import type { Finding } from '../src/engine/scanFindingTypes';
import { buildLineDiff } from '../src/edit/textDiff';
import { problemKey } from '../src/preview/recipes';
import { AUTOPILOT_OFF_LINE, runAutoApply, type AutoApplyDeps, type AutoApplyResult, type MeasureOutcome } from '../src/store/autoApply';
import { CREW_NOTES, startCrewRunState, stopRunState } from '../src/store/crewRunState';
import { idleScan } from '../src/store/scanSlice';
import { understandingDone } from '../src/store/understandingSlice';
import { createStore, initialState, type Store, type StudioState } from '../src/store/useStudioStore';
import { applyUserEdit } from '../src/store/workActions';
import { createProposal, startQueueRun } from '../src/store/workSlice';
import { hashText } from '../src/engine/diffApply';
import { snapshotOf } from './helpers/analyzeFixture';
import { SENTINELS } from './helpers/runFixtures';

const SENT = 'SENTINEL_FILE_TEXT_autoapply';
const BAD = `const a = 1;\nif (a > 0 {\n  go();\n}\n// ${SENT}\n`;
const FIXED = BAD.replace('if (a > 0 {', 'if (a > 0) {');
const NOT_FIXED = BAD.replace('go();', 'go(); // tried');
const BAD2 = 'const b = 2;\nfunction f( {\n  go();\n}\n';
const HTML = '<!doctype html>\n<html>\n<body>\n<h1>Shop</h1>\n<a href="https://x.example" target="_blank">x</a>\n<p>Hi</p>\n</body>\n</html>\n';
const HTML_LINK_FIXED = HTML.replace('target="_blank">', 'target="_blank" rel="noopener noreferrer">');
const HTML_LINK_FIXED_NEW_IMG = HTML_LINK_FIXED.replace('<p>Hi</p>', '<img src="p.png">\n<p>Hi</p>');
const HTML_H1_FIXED = HTML.replace('<h1>', '<h1 style="min-height:44px">');
const CSS = 'a { color: red; }\n';
const FILES = { 'app.js': BAD, 'app2.js': BAD2, 'index.html': HTML, 'style.css': CSS };

const widths = [375, 768, 1024];
const visualFinding = (id: string, skillId: string, line: number, kind: string, extra: string): Finding => ({
  id, skillId, primary: 'frontend', areas: ['frontend'], severity: 'medium', certainty: 'found', fix: 'guided', path: 'index.html',
  firstLine: line, lastLine: line, snippet: [], extra, measure: { kind, value: 20, limit: 44 }, origin: 'measured',
});
const TAP = visualFinding('vis-tap', 'scan.frontend.tap-target', 4, 'tap-target', 'Too small to tap, measured at 375, 768, 1024 px wide previews');
const OTHER = visualFinding('vis-over', 'scan.frontend.layout-overflow', 6, 'overflow-text-wider', 'Text is wider than its box, measured at 375 px wide preview');
const keys = (f: Finding, ws: number[]) => ws.map((w) => `${problemKey(f)}@${w}`);
const done = (...k: string[]): MeasureOutcome => ({ status: 'done', visualKeys: new Set(k) });

let counter = 0;
const newId = () => `e-${++counter}`;
const itemOf = (f: Finding, over: Partial<CrewItem> = {}): CrewItem => ({
  id: f.id, stage: 'fix', skillId: f.skillId, path: f.path, line: f.firstLine, area: f.primary, origin: originOf(f), status: 'queued', note: '', waits: 0, tries: 0, rechecked: 'none', ...over,
});

interface Setup { store: Store<StudioState>; findings: Finding[]; item(path: string, skill?: string): CrewItem; measure: ReturnType<typeof vi.fn>; deps: AutoApplyDeps }

async function setup(opts: { mode?: 'autopilot' | 'review'; autoApplied?: number; layout?: boolean; files?: Record<string, string>; canMeasure?: boolean; measure?: (w: number[]) => Promise<MeasureOutcome>; timeoutMs?: number } = {}): Promise<Setup> {
  const snap = snapshotOf(opts.files ?? FILES);
  const analysis = await analyzeProject(snap, { yieldToMain: async () => undefined });
  const result = await scanProject({ snapshot: snap, analysis, corrections: {}, effective: (p) => practiceContent(snap, [], p) }, { yieldToMain: async () => undefined });
  const base: StudioState = { ...initialState(), experience: 'studio', snapshot: snap, understanding: understandingDone(analysis, {}), scan: { ...idleScan(), status: 'done', runId: 1, snapshotId: snap.id, result } };
  const withLayout: StudioState = opts.layout === false ? base : { ...base, preview: { ...base.preview, layout: { status: 'done', widths, findings: [TAP, OTHER], contentKey: 'k1', partialReasons: [] } } };
  const items = [...result.findings, TAP, OTHER].map((f) => itemOf(f));
  const state: StudioState = {
    ...withLayout,
    work: startQueueRun(withLayout.work, 'run-1', false),
    crewRun: { ...startCrewRunState({ runId: 'run-1', status: 'running', mode: opts.mode ?? 'autopilot', items }), autoApplied: opts.autoApplied ?? 0 },
  };
  const store = createStore(state);
  const measure = vi.fn(opts.measure ?? (async () => done(...keys(OTHER, [375]))));
  const deps: AutoApplyDeps = { measure, canMeasure: () => opts.canMeasure ?? true, now: () => 5000, newId, ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}) };
  const findings = [...result.findings, TAP, OTHER];
  return {
    store, findings, measure, deps,
    item: (path, skill) => store.getState().crewRun!.items.find((i) => i.path === path && (skill === undefined || i.skillId === skill))!,
  };
}

const text = (s: StudioState, path: string) => practiceContent(s.snapshot!, s.work.applied, path)!;
const itemNow = (st: Setup, id: string) => st.store.getState().crewRun!.items.find((i) => i.id === id)!;

/** Puts one waiting proposal in the store, the way the crew does, and returns its id. */
function propose(st: Setup, path: string, newText: string, findingId: string): string {
  const id = `p-${++counter}`;
  st.store.update((s) => {
    const diff = buildLineDiff(path, text(s, path), newText)!;
    return { ...s, work: createProposal(s.work, { id, path, title: `Change ${path}`, diff, source: 'crew', findingId }) };
  });
  return id;
}

const run = (st: Setup, item: CrewItem, proposalId?: string): Promise<AutoApplyResult> => runAutoApply({ store: st.store, deps: st.deps, item, ...(proposalId ? { proposalId } : {}) });
const logActions = (s: StudioState) => s.log.map((e) => e.action);

afterEach(() => { vi.useRealTimers(); });

describe('a good change is kept', () => {
  it('applies through the Approve code, re-scans, keeps it, and counts it', async () => {
    const st = await setup();
    const it0 = st.item('app.js');
    const pid = propose(st, 'app.js', FIXED, it0.id);
    const r = await run(st, it0, pid);
    expect(r).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'scanned' });
    const s = st.store.getState();
    expect(text(s, 'app.js')).toBe(FIXED);
    expect(s.work.proposal).toBeNull();
    expect(s.work.applied).toHaveLength(1);
    expect(s.work.applied[0]!.runId).toBe('run-1');
    expect(s.scan.result!.findings.some((f) => f.skillId === 'scan.frontend.js-syntax' && f.path === 'app.js')).toBe(false);
    const item = itemNow(st, it0.id);
    expect(item).toMatchObject({ status: 'kept', note: CREW_NOTES.keptNoLonger, rechecked: 'scanned' });
    expect(s.crewRun!.autoApplied).toBe(1);
    expect(s.crewRun!.mode).toBe('autopilot');
    expect(st.measure).not.toHaveBeenCalled();
    expect(logActions(s)).toEqual(expect.arrayContaining(['proposal_approved', 'change_applied', 'crew_item_kept']));
    expect(s.log.at(-1)).toMatchObject({ action: 'crew_item_kept', status: 'verified', affectedPaths: ['app.js'], message: 'Kept the change to app.js. Re-check: no longer found.' });
    // No chat line is added for the app's own approve.
    expect(s.work.chat).toEqual([]);
  });

  it('a link fix in a page is kept and re-measured when the Sandbox can measure (same layout keys before and after)', async () => {
    const st = await setup({ measure: async () => done(...keys(TAP, widths), ...keys(OTHER, [375])) });
    const it0 = st.item('index.html', 'scan.security.target-blank');
    propose(st, 'index.html', HTML_LINK_FIXED, it0.id);
    const r = await run(st, it0);
    expect(r).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'measured' });
    expect(st.measure).toHaveBeenCalledTimes(1);
    expect(st.measure).toHaveBeenCalledWith([375, 768, 1024]);
    expect(itemNow(st, it0.id)).toMatchObject({ status: 'kept', note: CREW_NOTES.keptMeasured, rechecked: 'measured' });
  });

  it('a page change is only "scanned" when the Sandbox cannot measure', async () => {
    const st = await setup({ canMeasure: false });
    const it0 = st.item('index.html', 'scan.security.target-blank');
    propose(st, 'index.html', HTML_LINK_FIXED, it0.id);
    expect(await run(st, it0)).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'scanned' });
    expect(st.measure).not.toHaveBeenCalled();
    expect(itemNow(st, it0.id)).toMatchObject({ status: 'kept', note: CREW_NOTES.keptScanOnly, rechecked: 'scanned' });
  });
});

describe('a change that fails the re-check is undone', () => {
  it('target still found: undone, back in the redo list, and the practice copy equals the original', async () => {
    const st = await setup();
    const it0 = st.item('app.js');
    propose(st, 'app.js', NOT_FIXED, it0.id);
    const r = await run(st, it0);
    expect(r).toEqual({ kind: 'undone', text: 'still found', rechecked: 'scanned' });
    const s = st.store.getState();
    expect(text(s, 'app.js')).toBe(BAD);
    expect(s.work.applied).toEqual([]);
    expect(s.work.undone).toHaveLength(1);
    expect(s.work.undone[0]!.runId).toBe('run-1');
    expect(s.scan.result!.findings.some((f) => f.skillId === 'scan.frontend.js-syntax' && f.path === 'app.js' && f.firstLine === 2)).toBe(true);
    expect(itemNow(st, it0.id)).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneStill });
    expect(s.crewRun!.autoApplied).toBe(0);
    expect(s.log.slice(-2).map((e) => e.action)).toEqual(['change_undone', 'crew_item_undone']);
    expect(s.log.at(-1)).toMatchObject({ status: 'undone', message: 'Undid the change to app.js. Re-check: still found.' });
  });

  it('a new finding of another skill: undone with the skill title', async () => {
    const st = await setup({ measure: async () => done(...keys(TAP, widths), ...keys(OTHER, [375])) });
    const it0 = st.item('index.html', 'scan.security.target-blank');
    propose(st, 'index.html', HTML_LINK_FIXED_NEW_IMG, it0.id);
    const r = await run(st, it0);
    expect(r).toEqual({ kind: 'undone', text: 'a new problem appeared (Image without a text description)', rechecked: 'measured' });
    const s = st.store.getState();
    expect(text(s, 'index.html')).toBe(HTML);
    expect(itemNow(st, it0.id)).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneNew });
  });

  it('visual: the problem is gone and nothing new appeared at any width: kept and re-measured', async () => {
    const st = await setup({ measure: async () => done(...keys(OTHER, [375])) });
    const it0 = st.item('index.html', 'scan.frontend.tap-target');
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, it0);
    expect(r).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'measured' });
    expect(itemNow(st, TAP.id)).toMatchObject({ status: 'kept', note: CREW_NOTES.keptMeasured, rechecked: 'measured' });
    expect(st.store.getState().work.applied).toHaveLength(1);
  });

  it('visual: another problem gets worse at one more width: undone', async () => {
    const st = await setup({ measure: async () => done(...keys(OTHER, [375, 768])) });
    const it0 = st.item('index.html', 'scan.frontend.tap-target');
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, it0);
    expect(r).toEqual({ kind: 'undone', text: 'a new layout problem appeared at 768 px', rechecked: 'measured' });
    expect(text(st.store.getState(), 'index.html')).toBe(HTML);
    expect(itemNow(st, TAP.id)).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneWorse });
  });

  it('visual: a brand-new problem at another width: undone', async () => {
    const newer = visualFinding('vis-new', 'scan.frontend.text-small', 5, 'text-small', 'x, measured at 1024 px wide preview');
    const st = await setup({ measure: async () => done(...keys(OTHER, [375]), ...keys(newer, [1024])) });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, st.item('index.html', 'scan.frontend.tap-target'));
    expect(r).toMatchObject({ kind: 'undone', text: 'a new layout problem appeared at 1024 px' });
    expect(itemNow(st, TAP.id)).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneLayout });
  });

  it('visual: the problem is still there at some width: undone', async () => {
    const st = await setup({ measure: async () => done(...keys(TAP, [1024]), ...keys(OTHER, [375])) });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    expect(await run(st, st.item('index.html', 'scan.frontend.tap-target'))).toMatchObject({ kind: 'undone', text: 'still found' });
  });
});

describe('the re-measure can fail', () => {
  it('a timeout undoes a visual change and keeps a static change as "scanned"', async () => {
    vi.useFakeTimers();
    const never = () => new Promise<MeasureOutcome>(() => undefined);
    // visual
    const v = await setup({ measure: never });
    propose(v, 'index.html', HTML_H1_FIXED, TAP.id);
    const pv = run(v, v.item('index.html', 'scan.frontend.tap-target'));
    await vi.advanceTimersByTimeAsync(CREW_RUN_LIMITS.recheckTimeoutMs - 1);
    expect(v.store.getState().work.applied).toHaveLength(1); // still waiting
    await vi.advanceTimersByTimeAsync(1);
    expect(await pv).toEqual({ kind: 'undone', text: 'could not be re-checked in time', rechecked: 'scanned' });
    expect(text(v.store.getState(), 'index.html')).toBe(HTML);
    expect(itemNow(v, TAP.id)).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneTimeout });
    expect(vi.getTimerCount()).toBe(0);
    // static
    const s = await setup({ measure: never });
    const it0 = s.item('index.html', 'scan.security.target-blank');
    propose(s, 'index.html', HTML_LINK_FIXED, it0.id);
    const ps = run(s, it0);
    await vi.advanceTimersByTimeAsync(CREW_RUN_LIMITS.recheckTimeoutMs);
    expect(await ps).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'scanned' });
    expect(itemNow(s, it0.id)).toMatchObject({ status: 'kept', note: CREW_NOTES.keptScanOnly });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a custom timeoutMs is used, and the timer is cleared when the measure finishes first', async () => {
    vi.useFakeTimers();
    const st = await setup({ timeoutMs: 50, measure: async () => done(...keys(OTHER, [375])) });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, st.item('index.html', 'scan.frontend.tap-target'));
    expect(r.kind).toBe('kept');
    expect(vi.getTimerCount()).toBe(0);
  });

  for (const [name, measure] of [
    ['unavailable', async (): Promise<MeasureOutcome> => ({ status: 'unavailable', visualKeys: null })],
    ['timeout status', async (): Promise<MeasureOutcome> => ({ status: 'timeout', visualKeys: null })],
    ['done without keys', async (): Promise<MeasureOutcome> => ({ status: 'done', visualKeys: null })],
    ['rejection', async (): Promise<MeasureOutcome> => { throw new Error('SENTINEL_provider_text'); }],
    ['a throw before a promise exists', (): Promise<MeasureOutcome> => { throw new Error('SENTINEL_sync_throw'); }],
  ] as const) {
    it(`${name}: undone for a visual change, scanned-only for a static one, and nothing leaks`, async () => {
      const v = await setup({ measure });
      propose(v, 'index.html', HTML_H1_FIXED, TAP.id);
      expect(await run(v, v.item('index.html', 'scan.frontend.tap-target'))).toMatchObject({ kind: 'undone', text: 'could not be re-checked in time' });
      const s = await setup({ measure });
      const it0 = s.item('index.html', 'scan.security.target-blank');
      propose(s, 'index.html', HTML_LINK_FIXED, it0.id);
      expect(await run(s, it0)).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'scanned' });
      for (const state of [v.store.getState(), s.store.getState()]) {
        expect(JSON.stringify([state.log, state.crewRun])).not.toContain('SENTINEL_');
      }
    });
  }
});

describe('nothing is applied when the change is not allowed', () => {
  it('an AI-found bug is refused before anything is touched', async () => {
    const st = await setup();
    const it0 = st.item('app.js');
    propose(st, 'app.js', FIXED, it0.id);
    const before = st.store.getState();
    const r = await run(st, { ...it0, origin: 'ai', skillId: 'scan.ai.possible-bug' });
    expect(r).toEqual({ kind: 'skipped', text: CREW_NOTES.aiFound, rechecked: 'none' });
    expect(st.store.getState()).toBe(before);
    expect(st.measure).not.toHaveBeenCalled();
  });

  it('Review mode, a missing run, and a finished run apply nothing', async () => {
    const review = await setup({ mode: 'review' });
    const it0 = review.item('app.js');
    propose(review, 'app.js', FIXED, it0.id);
    const b1 = review.store.getState();
    expect(await run(review, it0)).toEqual({ kind: 'skipped', text: CREW_NOTES.autopilotOff, rechecked: 'none' });
    expect(review.store.getState()).toBe(b1);

    const none = await setup();
    propose(none, 'app.js', FIXED, none.item('app.js').id);
    none.store.update((s) => ({ ...s, crewRun: null }));
    const b2 = none.store.getState();
    expect(await run(none, it0)).toEqual({ kind: 'skipped', text: CREW_NOTES.noCrewRun, rechecked: 'none' });
    expect(none.store.getState()).toBe(b2);

    const over = await setup();
    propose(over, 'app.js', FIXED, over.item('app.js').id);
    over.store.update((s) => ({ ...s, crewRun: stopRunState(s.crewRun!) }));
    const b3 = over.store.getState();
    expect((await run(over, it0)).kind).toBe('skipped');
    expect(over.store.getState()).toBe(b3);
  });

  it('no waiting proposal, a different proposal id, or no scan result: skipped and unchanged', async () => {
    const st = await setup();
    const it0 = st.item('app.js');
    const b0 = st.store.getState();
    expect(await run(st, it0)).toMatchObject({ kind: 'skipped', text: 'No proposal is waiting.' });
    expect(st.store.getState()).toBe(b0);
    propose(st, 'app.js', FIXED, it0.id);
    const b1 = st.store.getState();
    expect(await run(st, it0, 'some-other-proposal')).toEqual({ kind: 'skipped', text: CREW_NOTES.proposalMismatch, rechecked: 'none' });
    expect(st.store.getState()).toBe(b1);
    st.store.update((s) => ({ ...s, scan: { ...s.scan, result: undefined } }));
    const b2 = st.store.getState();
    expect(await run(st, it0)).toMatchObject({ kind: 'skipped', text: CREW_NOTES.notScanned });
    expect(st.store.getState()).toBe(b2);
  });

  it('a visual change with no measured layout, or no Sandbox, is skipped and unchanged', async () => {
    for (const o of [{ layout: false }, { canMeasure: false }]) {
      const st = await setup(o);
      propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
      const before = st.store.getState();
      expect(await run(st, st.item('index.html', 'scan.frontend.tap-target'))).toEqual({ kind: 'skipped', text: CREW_NOTES.notMeasurable, rechecked: 'none' });
      expect(st.store.getState()).toBe(before);
    }
  });

  it('a target that is no longer in the latest check is skipped', async () => {
    const st = await setup();
    const it0 = st.item('app.js');
    propose(st, 'app.js', FIXED, 'gone-id');
    const before = st.store.getState();
    expect(await run(st, { ...it0, line: 4, id: 'gone-id' })).toEqual({ kind: 'skipped', text: CREW_NOTES.targetMissing, rechecked: 'none' });
    expect(st.store.getState()).toBe(before);
  });

  it('the approve checks refuse: the diff does not apply, a secret would be added, History is full', async () => {
    // The diff does not apply (the file changed under the proposal)
    const a = await setup();
    const ia = a.item('app.js');
    propose(a, 'app.js', FIXED, ia.id);
    a.store.update((s) => ({ ...s, work: { ...s.work, proposal: { ...s.work.proposal!, diff: s.work.proposal!.diff.replace('if (a > 0 {', 'if (b > 0 {') } } }));
    const ba = a.store.getState();
    const ra = await run(a, ia);
    expect(ra.kind).toBe('skipped');
    expect(ra.rechecked).toBe('none');
    expect(ra.text).toMatch(/^The change could not be applied: /);
    expect(a.store.getState()).toBe(ba);
    expect(text(a.store.getState(), 'app.js')).toBe(BAD);

    // A secret
    const b = await setup();
    const ib = b.item('app.js');
    const secret = 'AKIA' + 'ABCDEFGHIJKLMNOP';
    propose(b, 'app.js', FIXED + `const k = "${secret}";\n`, ib.id);
    const bb = b.store.getState();
    const rb = await run(b, ib);
    expect(rb).toEqual({ kind: 'skipped', text: 'The change contains a likely secret, so it was not applied.', rechecked: 'none' });
    expect(b.store.getState()).toBe(bb);
    expect(JSON.stringify(rb)).not.toContain(secret);

    // History is full
    const c = await setup();
    const ic = c.item('app.js');
    propose(c, 'app.js', FIXED, ic.id);
    const filler = { id: 'f', path: 'util.js', title: 't', at: 1, diff: '', beforeHash: 'a', afterHash: 'b' };
    c.store.update((s) => ({ ...s, work: { ...s.work, undone: Array.from({ length: WORK_LIMITS.maxHistoryEntries }, (_, i) => ({ ...filler, id: `f${i}` })) } }));
    const bc = c.store.getState();
    expect(await run(c, ic)).toEqual({ kind: 'skipped', text: `History is full (${WORK_LIMITS.maxHistoryEntries} changes). Reject this proposal or type reset.`, rechecked: 'none' });
    expect(c.store.getState()).toBe(bc);

    // A diff that is too large
    const d = await setup();
    const id0 = d.item('app.js');
    propose(d, 'app.js', FIXED + 'x'.repeat(WORK_LIMITS.maxDiffChars) + '\n', id0.id);
    expect(await run(d, id0)).toMatchObject({ kind: 'skipped', text: 'The change is too large for one reviewable diff.' });
    expect(text(d.store.getState(), 'app.js')).toBe(BAD);
  });
});

describe('the undo is of the right entry', () => {
  it('with two earlier run entries kept, only the failed change is undone', async () => {
    const st = await setup({ measure: async () => done(...keys(TAP, widths), ...keys(OTHER, [375])) });
    const i1 = st.item('app.js');
    propose(st, 'app.js', FIXED, i1.id);
    expect((await run(st, i1)).kind).toBe('kept');
    const i2 = st.item('index.html', 'scan.security.target-blank');
    propose(st, 'index.html', HTML_LINK_FIXED, i2.id);
    expect((await run(st, i2)).kind).toBe('kept');
    const i3 = st.item('app2.js');
    const bad2NotFixed = BAD2.replace('go();', 'go(); // tried');
    propose(st, 'app2.js', bad2NotFixed, i3.id);
    expect(await run(st, i3)).toMatchObject({ kind: 'undone', text: 'still found' });
    const s = st.store.getState();
    expect(s.work.applied.map((e) => e.path)).toEqual(['app.js', 'index.html']);
    expect(s.work.applied.every((e) => e.runId === 'run-1')).toBe(true);
    expect(s.work.undone.map((e) => e.path)).toEqual(['app2.js']);
    expect(text(s, 'app.js')).toBe(FIXED);
    expect(text(s, 'index.html')).toBe(HTML_LINK_FIXED);
    expect(text(s, 'app2.js')).toBe(BAD2);
    expect(s.crewRun!.autoApplied).toBe(2);
    expect(['kept', 'kept', 'undone']).toEqual([itemNow(st, i1.id).status, itemNow(st, i2.id).status, itemNow(st, i3.id).status]);
  });

  it('the entry is no longer the newest: the result is stop, with a plain reason, and nothing is undone', async () => {
    let st!: Setup;
    st = await setup({
      measure: async () => {
        // Something else changes the practice copy while the re-measure runs.
        st.store.update((s) => applyUserEdit(s, { path: 'style.css', baseHash: hashText(CSS), newContent: CSS + 'b { color: blue; }\n', editKey: 'edit:x', title: 'Style change' }, { now: 1, mode: 'automation', newId }).state);
        return done(...keys(OTHER, [375, 768]));
      },
    });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, st.item('index.html', 'scan.frontend.tap-target'));
    expect(r).toEqual({ kind: 'stop', text: CREW_NOTES.stopNotNewest, rechecked: 'measured' });
    const s = st.store.getState();
    expect(s.work.applied.map((e) => e.path)).toEqual(['index.html', 'style.css']);
    expect(s.work.undone).toEqual([]);
    expect(text(s, 'index.html')).toBe(HTML_H1_FIXED);
    expect(s.log.at(-1)).toMatchObject({ action: 'crew_item_stopped', status: 'failed', message: CREW_NOTES.stopNotNewest });
    expect(itemNow(st, TAP.id).status).toBe('working');
  });

  it('the file no longer matches the entry (hash check): stop', async () => {
    let st!: Setup;
    st = await setup({
      measure: async () => {
        st.store.update((s) => ({ ...s, work: { ...s.work, applied: s.work.applied.map((e, i, all) => (i === all.length - 1 ? { ...e, afterHash: 'tampered' } : e)) } }));
        return done(...keys(OTHER, [375, 768]));
      },
    });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, st.item('index.html', 'scan.frontend.tap-target'));
    expect(r).toEqual({ kind: 'stop', text: CREW_NOTES.stopFileChanged, rechecked: 'measured' });
    expect(st.store.getState().work.applied).toHaveLength(1);
    expect(st.store.getState().work.undone).toEqual([]);
  });
});

describe('the Autopilot cap', () => {
  it('the 20th kept change switches the run to Review with a Log line and a flag, and the 21st is not applied', async () => {
    const st = await setup({ autoApplied: CREW_RUN_LIMITS.maxAutoApplied - 1 });
    const i1 = st.item('app.js');
    propose(st, 'app.js', FIXED, i1.id);
    const r = await run(st, i1);
    expect(r).toEqual({ kind: 'kept', text: 'no longer found', rechecked: 'scanned', capReached: true });
    let s = st.store.getState();
    expect(s.crewRun).toMatchObject({ autoApplied: CREW_RUN_LIMITS.maxAutoApplied, mode: 'review', autopilotCapReached: true });
    expect(s.log.at(-1)).toMatchObject({ action: 'crew_autopilot_off', status: 'info', message: 'Autopilot reached its change limit; the run continues in Review.' });
    expect(AUTOPILOT_OFF_LINE).toBe('Autopilot reached its change limit; the run continues in Review.');

    const i2 = st.item('app2.js');
    propose(st, 'app2.js', BAD2.replace('function f( {', 'function f() {'), i2.id);
    const before = st.store.getState();
    expect(await run(st, i2)).toEqual({ kind: 'skipped', text: CREW_NOTES.autopilotOff, rechecked: 'none' });
    s = st.store.getState();
    expect(s).toBe(before);
    expect(s.work.proposal).not.toBeNull();
    expect(s.work.applied).toHaveLength(1);
    // Autopilot cannot come back for this run.
    expect(s.crewRun!.autopilotCapReached).toBe(true);
  });

  it('an undone change does not count', async () => {
    const st = await setup({ autoApplied: 5 });
    const i1 = st.item('app.js');
    propose(st, 'app.js', NOT_FIXED, i1.id);
    await run(st, i1);
    expect(st.store.getState().crewRun!.autoApplied).toBe(5);
  });
});

describe('Stop-safe and never throws', () => {
  it('Stop pressed during the re-measure: the decision is still carried out, with no half state', async () => {
    let st!: Setup;
    st = await setup({
      measure: async () => {
        st.store.update((s) => ({ ...s, crewRun: stopRunState(s.crewRun!) }));
        return done(...keys(OTHER, [375, 768]));
      },
    });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    const r = await run(st, st.item('index.html', 'scan.frontend.tap-target'));
    expect(r.kind).toBe('undone');
    const s = st.store.getState();
    expect(s.crewRun!.status).toBe('stopped');
    expect(text(s, 'index.html')).toBe(HTML);
    expect(s.work.applied).toEqual([]);
    expect(s.work.undone).toHaveLength(1);
    expect(s.work.proposal).toBeNull();
  });

  it('Stop pressed during a re-measure that passes: the kept change stays and is not counted twice', async () => {
    let st!: Setup;
    st = await setup({
      measure: async () => {
        st.store.update((s) => ({ ...s, crewRun: stopRunState(s.crewRun!) }));
        return done(...keys(OTHER, [375]));
      },
    });
    propose(st, 'index.html', HTML_H1_FIXED, TAP.id);
    expect((await run(st, st.item('index.html', 'scan.frontend.tap-target'))).kind).toBe('kept');
    const s = st.store.getState();
    expect(text(s, 'index.html')).toBe(HTML_H1_FIXED);
    expect(s.work.applied).toHaveLength(1);
  });

  it('an unexpected error becomes a stop with a fixed phrase and leaves the state as it was', async () => {
    const st = await setup();
    const it0 = st.item('app.js');
    propose(st, 'app.js', FIXED, it0.id);
    const before = st.store.getState();
    const r = await runAutoApply({ store: st.store, deps: { ...st.deps, newId: () => { throw new Error('SENTINEL_boom'); } }, item: it0 });
    expect(r).toEqual({ kind: 'stop', text: CREW_NOTES.stopUnexpected, rechecked: 'none' });
    expect(JSON.stringify(r)).not.toContain('SENTINEL_boom');
    expect(st.store.getState()).toBe(before);
  });

  it('a change applied before an unexpected error is undone before the run stops', async () => {
    const st = await setup();
    const it0 = st.item('index.html', 'scan.security.target-blank');
    propose(st, 'index.html', HTML_LINK_FIXED, it0.id);
    // The timer fails after the change was applied and before any decision is recorded.
    const deps: AutoApplyDeps = { ...st.deps, setTimer: () => { throw new Error('SENTINEL_timer'); } };
    const r = await runAutoApply({ store: st.store, deps, item: it0 });
    expect(r).toEqual({ kind: 'stop', text: CREW_NOTES.stopUnexpected, rechecked: 'none' });
    const s = st.store.getState();
    expect(text(s, 'index.html')).toBe(HTML);
    expect(s.work.applied).toEqual([]);
    expect(s.work.undone).toHaveLength(1);
    expect(JSON.stringify(s.log)).not.toContain('SENTINEL_timer');
  });
});

describe('privacy', () => {
  it('Log lines, results, and run notes hold fixed phrases and paths: no file text, no sentinel', async () => {
    const st = await setup();
    const results: AutoApplyResult[] = [];
    const i1 = st.item('app.js');
    propose(st, 'app.js', NOT_FIXED, i1.id);
    results.push(await run(st, i1));
    const i2 = st.item('app2.js');
    propose(st, 'app2.js', BAD2.replace('function f( {', 'function f() {'), i2.id);
    results.push(await run(st, i2));
    expect(results.map((r) => r.kind)).toEqual(['undone', 'kept']);
    const s = st.store.getState();
    const dump = JSON.stringify([results, s.log.filter((e) => e.action.startsWith('crew_')), s.crewRun]);
    for (const w of [SENT, ...SENTINELS]) expect(dump).not.toContain(w);
    expect(dump).not.toMatch(/\b(fixed|valid)\b/i);
  });
});
