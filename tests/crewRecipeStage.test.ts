// @node: F14.9
// The recipe stage of the crew run, with the real store, the real crew run controller, and the real recipe controller.
// Only the clock, the Sandbox hooks, and the Sandbox's own measuring (a test plays the panel) are fakes.
import { describe, expect, it, vi } from 'vitest';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { makeRecipeAvailable } from '../src/engine/crewRecipes';
import { hashText } from '../src/engine/diffApply';
import type { Finding } from '../src/engine/scanFindingTypes';
import { createRecipeStageHandler } from '../src/hooks/crewRecipeStage';
import { createCrewRunController, DEFAULT_STAGE_HANDLERS, type CrewRunController, type CrewRunDepsInput } from '../src/hooks/useCrewRun';
import { createRecipeController, FULL_WIDTHS } from '../src/hooks/useRecipe';
import { previewInfoStore, type PreviewInfo } from '../src/edit/previewHandle';
import { buildStaticPreview } from '../src/preview/previewDocument';
import { CREW_NOTES } from '../src/store/crewRunState';
import { beginLayout, discardLayout, finishLayout } from '../src/store/previewActions';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import { runCommand } from '../src/store/workActions';
import { countingStore, createFakeClock, fakePreview, tick, type FakeClock } from './helpers/clockHarness';
import { SENT, logActions, practiceOf, scannedState } from './helpers/crewWorld';

const PAGE = `<!doctype html>\n<html lang="en">\n<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T</title></head>\n<body>\n<p>a</p>\n<button class="b">Go</button>\n<button class="c">Stop</button>\n<!-- ${SENT} -->\n</body>\n</html>\n`;

const tap = (id: string, line: number, over: Partial<Finding> = {}): Finding => ({
  id, skillId: 'scan.frontend.tap-target', primary: 'frontend', areas: ['frontend'], severity: 'medium', certainty: 'found', fix: 'guided', path: 'index.html', firstLine: line, lastLine: line,
  snippet: [], extra: 'x', confidence: 'high', measure: { kind: 'tap-target', value: 30, limit: 44, info: { display: 'block' } }, ...over,
});
const TAP1 = () => tap('tap1', 6);
const TAP2 = () => tap('tap2', 7);
/** A layout problem with no recipe (boxes that overlap): it stays Guided and is never worked on. */
const OTHER = (): Finding => tap('o', 5, { skillId: 'scan.frontend.layout-overlap', measure: { kind: 'overlap', value: 1, limit: 16 } });

interface World {
  raw: Store<StudioState>;
  store: ReturnType<typeof countingStore<StudioState>>;
  clock: FakeClock;
  ctl: CrewRunController;
  info: Store<PreviewInfo>;
  gone: { fire(): void; listeners(): number };
  checkAll: ReturnType<typeof vi.fn>;
  st: () => StudioState;
  /** What the Sandbox panel does after the content changed: drops the old result, measures again, and finishes. */
  panelMeasures(findings: Finding[], key: string, widths?: number[]): void;
  /** Waits (without firing the clock while a recipe is measuring, so its own 10 s timer never fires by accident). */
  until(done: () => boolean): Promise<void>;
}

async function world(opts: { findings?: Finding[]; html?: string; deps?: CrewRunDepsInput; layoutWidths?: number[] } = {}): Promise<World> {
  const html = opts.html ?? PAGE;
  const findings = opts.findings ?? [TAP1(), TAP2(), OTHER()];
  const state = await scannedState({ 'index.html': html }, { layout: findings, widths: opts.layoutWidths ?? FULL_WIDTHS });
  const raw = createStore(state);
  const store = countingStore(raw);
  const clock = createFakeClock();
  const built = buildStaticPreview({ entryPath: 'index.html', effective: () => html, loaded: new Set(['index.html']), scripts: false, nonce: '0123456789abcdef', origin: 'http://a' });
  if (!built.ok) throw new Error(built.reason);
  const info = createStore<PreviewInfo>({ ...previewInfoStore.getState(), mode: 'static', editable: true, elements: built.elements, tableHash: hashText(html), ready: true, path: 'index.html' });
  const listeners = new Set<() => void>();
  const checkAll = vi.fn(async () => ({ status: 'unavailable' as const }));
  const preview = fakePreview({ canMeasureNow: () => true, checkAll });
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl = createCrewRunController({
    store, clock, newId, preview, selfEditing: () => false, cancelAI: () => undefined,
    recipeAvailable: makeRecipeAvailable(() => raw.getState(), () => info.getState()),
    stageHandlers: { ...DEFAULT_STAGE_HANDLERS, recipe: createRecipeStageHandler({ info, onSandboxGone: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; } }) },
    ...(opts.deps ?? {}),
  });
  const st = () => raw.getState();
  // The panel rebuilds the page from the practice copy whenever it changes, and publishes the new element table.
  let lastApplied = raw.getState().work.applied;
  raw.subscribe(() => {
    const a = raw.getState().work.applied;
    if (a === lastApplied) return;
    lastApplied = a;
    const now = practiceOf(raw.getState(), 'index.html');
    const rebuilt = buildStaticPreview({ entryPath: 'index.html', effective: () => now, loaded: new Set(['index.html']), scripts: false, nonce: '0123456789abcdef', origin: 'http://a' });
    if (rebuilt.ok) info.update((i) => ({ ...i, elements: rebuilt.elements, tableHash: hashText(now) }));
  });
  const w: World = {
    raw, store, clock, ctl, info, checkAll,
    gone: { fire: () => { for (const fn of [...listeners]) fn(); }, listeners: () => listeners.size },
    st,
    panelMeasures(found, key, widths = FULL_WIDTHS) {
      raw.update((s) => discardLayout(s));
      raw.update((s) => beginLayout(s, widths));
      raw.update((s) => finishLayout(s, found, key, [], 1));
    },
    async until(done) {
      for (let i = 0; i < 400; i++) {
        await tick();
        if (done()) return;
        if (st().preview.recipe?.status !== 'measuring') clock.fireAll();
      }
      throw new Error(`until: the condition was never met ${JSON.stringify({ items: st().crewRun?.items.map((i) => [i.id, i.status, i.note]), status: st().crewRun?.status, recipe: st().preview.recipe, ui: ctl.ui.getState(), log: st().log.map((l) => `${l.action}:${l.message}`).slice(-8) })}`);
    },
  };
  return w;
}

const item = (w: World, id: string) => w.st().crewRun!.items.find((i) => i.id === id)!;
const over = (w: World) => w.st().crewRun?.status === 'finished' || w.st().crewRun?.status === 'stopped';
const original = (w: World) => hashText(practiceOf(w.st(), 'index.html')) === hashText(PAGE);

describe('the queue and the real recipeAvailable', () => {
  it('queues the two buttons as recipe items and nothing else for this page', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.st().crewRun?.items !== undefined && w.st().crewRun!.items.length > 0);
    const stages = w.st().crewRun!.items.map((i) => `${i.stage}:${i.id}`);
    expect(stages).toEqual(['recipe:tap1', 'recipe:tap2']);
    expect(w.st().crewRun!.items.every((i) => i.note === CREW_NOTES.recipe || i.status !== 'queued')).toBe(true);
    w.ctl.dispose();
  });

  it('is true only for a visual finding with a recipe, on the look-only static html page, with the Sandbox mounted', async () => {
    const w = await world();
    const avail = makeRecipeAvailable(() => w.st(), () => w.info.getState());
    expect(avail(TAP1())).toBe(true);
    expect(avail(OTHER())).toBe(false);
    // no recipe for overlap, an unknown kind, a static (not measured) finding, or a finding on another file
    expect(avail(tap('ov', 6, { skillId: 'scan.frontend.layout-overlap', measure: { kind: 'overlap', value: 1, limit: 16 } }))).toBe(false);
    expect(avail({ ...TAP1(), measure: undefined, origin: 'scan' } as Finding)).toBe(false);
    expect(avail(tap('x', 6, { path: 'other.html' }))).toBe(false);
    expect(avail(tap('y', 6, { path: 'app.js' }))).toBe(false);
    // the element is not on that line
    expect(avail(tap('z', 40))).toBe(false);
    // Sandbox not mounted, not editable, scripts on, another mode, not ready, an entry that is not html
    expect(makeRecipeAvailable(() => w.st(), () => null)(TAP1())).toBe(false);
    w.info.update((i) => ({ ...i, editable: false }));
    expect(avail(TAP1())).toBe(false);
    w.info.update((i) => ({ ...i, editable: true }));
    w.raw.update((s) => ({ ...s, preview: { ...s.preview, scripts: true } }));
    expect(avail(TAP1())).toBe(false);
    w.raw.update((s) => ({ ...s, preview: { ...s.preview, scripts: false, mode: 'source' as const } }));
    expect(avail(TAP1())).toBe(false);
    w.raw.update((s) => ({ ...s, preview: { ...s.preview, mode: 'static' as const, status: 'loading' as never } }));
    expect(avail(TAP1())).toBe(false);
    w.raw.update((s) => ({ ...s, preview: { ...s.preview, status: 'ready', entryPath: 'app.js' } }));
    expect(avail(TAP1())).toBe(false);
  });
});

describe('Review: the item waits for your Apply', () => {
  it('changes nothing before Apply; Apply keeps a good recipe; History has the run id; the summary counts it', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    expect(item(w, 'tap1')).toMatchObject({ status: 'waiting', note: CREW_NOTES.waitApply });
    expect(item(w, 'tap2').status).toBe('queued');
    expect(w.st().work.applied).toHaveLength(0);
    expect(original(w)).toBe(true);
    expect(w.clock.pendingCount()).toBe(0);

    // only the waiting item can be applied
    expect(w.ctl.applyRecipe('tap2')).toEqual({ ok: false, reason: CREW_NOTES.noRecipeWaiting });
    expect(w.ctl.applyRecipe('tap1')).toEqual({ ok: true });
    expect(w.ctl.applyRecipe('tap1')).toEqual({ ok: false, reason: CREW_NOTES.noRecipeWaiting }); // a second, rapid click
    expect(w.ctl.ui.getState().recipeWaiting).toBeNull();
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(w.st().work.applied).toHaveLength(1);
    expect(practiceOf(w.st(), 'index.html')).toContain('<button class="b" style="min-width: 44px; min-height: 44px">Go</button>');
    expect(w.st().work.applied[0]!.runId).toBe(w.st().crewRun!.runId);
    expect(item(w, 'tap1').status).toBe('working');
    // only one recipe at a time: the second item has not started
    expect(item(w, 'tap2').status).toBe('queued');
    expect(w.ctl.ui.getState().recipeWaiting).toBeNull();

    w.panelMeasures([TAP2(), OTHER()], 'k1');
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    expect(item(w, 'tap1')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptMeasured, rechecked: 'measured' });
    expect(w.st().crewRun!.autoApplied).toBe(0);

    // the second one: Not now
    expect(w.ctl.rejectRecipe('tap2')).toEqual({ ok: true });
    await w.until(() => over(w));
    expect(item(w, 'tap2')).toMatchObject({ status: 'rejected', note: CREW_NOTES.rejected });
    expect(w.st().work.applied).toHaveLength(1);
    expect(w.st().crewRun!.status).toBe('finished');
    const sum = w.st().crewRun!.summary!;
    expect(sum).toMatchObject({ kept: 1, rejected: 1, undone: 0, skipped: 0, autoApplied: 0 });
    expect(sum.measuredAt).toEqual([375, 768, 1024]);
    expect(logActions(w.st())).toEqual(expect.arrayContaining(['recipe_applied', 'recipe_kept', 'crew_item_kept', 'crew_item_rejected', 'crew_run_finished']));
    expect(w.store.subscribers()).toBe(0);
    expect(w.clock.pendingCount()).toBe(0);
    w.ctl.dispose();
  });

  it('a recipe that fails the re-measure is undone automatically: the practice copy equals the original and the note is a fixed phrase', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(original(w)).toBe(false);
    w.panelMeasures([TAP1(), TAP2(), OTHER()], 'k1'); // the problem is still found
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    expect(item(w, 'tap1')).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneStill });
    expect(original(w)).toBe(true);
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().work.undone).toHaveLength(1);
    expect(logActions(w.st())).toEqual(expect.arrayContaining(['recipe_undone', 'crew_item_undone']));
    // the run did not stop for its own undo
    expect(w.st().crewRun!.status).toBe('running');
    w.ctl.stop();
    w.ctl.dispose();
  });

  it.each([
    ['a new problem appears', [OTHER(), TAP2(), { ...OTHER(), id: 'n', skillId: 'scan.frontend.contrast', firstLine: 8, lastLine: 8, measure: { kind: 'contrast' as const, value: 2, limit: 4.5 } }], 'undoneLayout'],
    ['the check covers fewer widths', [OTHER(), TAP2()], 'failedRecheck'],
  ] as const)('is undone when %s', async (_name, after, note) => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    w.panelMeasures([...after], 'k1', note === 'failedRecheck' ? [768] : FULL_WIDTHS);
    // with a result for one width only, the next item cannot start either: the stage is skipped together
    await w.until(() => (note === 'failedRecheck' ? over(w) : w.ctl.ui.getState().recipeWaiting === 'tap2'));
    expect(item(w, 'tap1')).toMatchObject({ status: 'undone', note: CREW_NOTES[note] });
    if (note === 'failedRecheck') expect(item(w, 'tap2')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipNotMeasurable });
    expect(original(w)).toBe(true);
    w.ctl.dispose();
  });

  it('a check that never finishes is undone by the recipe timer (fixed phrase, no timers left)', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(w.clock.pendingCount()).toBe(1);
    w.clock.advance(10_000);
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    expect(item(w, 'tap1')).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneTimeout });
    expect(original(w)).toBe(true);
    w.ctl.dispose();
  });

  it('Not now changes nothing: no History entry, no recipe state, no timer', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    const before = w.st().work;
    expect(w.ctl.rejectRecipe('tap1')).toEqual({ ok: true });
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    expect(item(w, 'tap1')).toMatchObject({ status: 'rejected', note: CREW_NOTES.rejected });
    expect(w.st().work).toBe(before);
    expect(w.st().preview.recipe).toBeUndefined();
    expect(original(w)).toBe(true);
    expect(w.ctl.rejectRecipe('tap1')).toMatchObject({ ok: false });
    w.ctl.rejectRecipe('tap2');
    await w.until(() => over(w));
    expect(w.st().crewRun!.summary).toMatchObject({ rejected: 2, kept: 0 });
    w.ctl.dispose();
  });

  it('applyRecipe and rejectRecipe do nothing without a run, after the run, or for an unknown id', async () => {
    const w = await world();
    expect(w.ctl.applyRecipe('tap1')).toMatchObject({ ok: false });
    await w.ctl.start();
    expect(w.ctl.rejectRecipe('nope')).toMatchObject({ ok: false });
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    expect(w.ctl.applyRecipe('nope')).toMatchObject({ ok: false });
    w.ctl.stop();
    expect(w.ctl.applyRecipe('tap1')).toMatchObject({ ok: false });
    expect(w.st().work.applied).toHaveLength(0);
    w.ctl.dispose();
  });

  it('the item and the Log hold fixed phrases only (no page text, no sentinel)', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    w.panelMeasures([TAP2(), OTHER()], 'k1');
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    w.ctl.rejectRecipe('tap2');
    await w.until(() => over(w));
    const text = JSON.stringify({ log: w.st().log, items: w.st().crewRun!.items.map((i) => i.note), summary: w.st().crewRun!.summary, ui: w.ctl.ui.getState(), stop: w.ctl.getState().stopReason });
    expect(text).not.toContain(SENT);
    expect(text).not.toContain('<button');
    expect(text).not.toContain('min-width');
    expect(w.st().log.filter((e) => e.action.startsWith('recipe_')).map((e) => e.message)).toEqual(['Recipe applied.', 'Recipe kept: the problem is gone at three widths and nothing new appeared.']);
    w.ctl.dispose();
  });
});

describe('Autopilot', () => {
  const auto = { mode: 'autopilot' as const, confirmed: true };

  it('applies at once and keeps a good recipe; it counts toward the Autopilot cap', async () => {
    const w = await world({ findings: [TAP1(), OTHER()] });
    await w.ctl.start(auto);
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(w.ctl.ui.getState().recipeWaiting).toBeNull();
    expect(w.st().work.applied[0]!.runId).toBe(w.st().crewRun!.runId);
    w.panelMeasures([OTHER()], 'k1');
    await w.until(() => over(w));
    expect(item(w, 'tap1')).toMatchObject({ status: 'kept', note: CREW_NOTES.keptMeasured, rechecked: 'measured' });
    expect(w.st().crewRun).toMatchObject({ autoApplied: 1, mode: 'autopilot', status: 'finished' });
    expect(w.st().crewRun!.summary).toMatchObject({ kept: 1, autoApplied: 1 });
    w.ctl.dispose();
  });

  it('undoes a recipe that fails the re-measure and goes on to the next item', async () => {
    const w = await world();
    await w.ctl.start(auto);
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    w.panelMeasures([TAP1(), TAP2(), OTHER()], 'k1');
    // the second item starts by itself and is applied by Autopilot
    await w.until(() => w.st().work.applied.length === 1 && w.st().preview.recipe?.status === 'measuring');
    expect(item(w, 'tap1')).toMatchObject({ status: 'undone', note: CREW_NOTES.undoneStill });
    expect(w.st().work.applied[0]!.title).toContain('line 7');
    w.panelMeasures([TAP1(), OTHER()], 'k2'); // tap2 gone, tap1 is still there but it was there before
    await w.until(() => over(w));
    expect(item(w, 'tap2')).toMatchObject({ status: 'kept' });
    expect(w.st().crewRun!.autoApplied).toBe(1);
    expect(w.st().crewRun!.summary).toMatchObject({ undone: 1, kept: 1 });
    w.ctl.dispose();
  });

  it('the 20th Autopilot change switches the run to Review with a note; the next item then waits for Apply', async () => {
    const w = await world();
    await w.ctl.start(auto);
    w.raw.update((s) => ({ ...s, crewRun: { ...s.crewRun!, autoApplied: CREW_RUN_LIMITS.maxAutoApplied - 1 } }));
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    w.panelMeasures([TAP2(), OTHER()], 'k1');
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    expect(w.st().crewRun).toMatchObject({ mode: 'review', autopilotCapReached: true, autoApplied: CREW_RUN_LIMITS.maxAutoApplied });
    expect(logActions(w.st())).toContain('crew_autopilot_off');
    expect(item(w, 'tap2').note).toBe(CREW_NOTES.waitApply);
    w.ctl.stop();
    w.ctl.dispose();
  });

  it('a Review keep is not counted as an Autopilot change', async () => {
    const w = await world({ findings: [TAP1(), OTHER()] });
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    w.panelMeasures([OTHER()], 'k1');
    await w.until(() => over(w));
    expect(w.st().crewRun!.autoApplied).toBe(0);
    w.ctl.dispose();
  });
});

describe('start conditions skip the whole stage', () => {
  it('a recipe item whose Full check is no longer current is re-measured once; when that fails every recipe item is skipped together', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    // while you waited, the old result went away and the Sandbox cannot measure again
    w.raw.update((s) => discardLayout(s));
    expect(w.ctl.applyRecipe('tap1')).toEqual({ ok: true });
    await w.until(() => over(w));
    expect(w.checkAll).toHaveBeenCalledTimes(1);
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipNotMeasurable });
    expect(item(w, 'tap2')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipNotMeasurable });
    expect(w.checkAll).toHaveBeenCalledTimes(1); // the second item did not try again
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.st().crewRun!.summary!.skippedReasons).toEqual([{ reason: CREW_NOTES.skipNotMeasurable, count: 2 }]);
    w.ctl.dispose();
  });

  it('a result that covers fewer than three widths counts as not measured', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.raw.update((s) => discardLayout(s));
    w.raw.update((s) => beginLayout(s, [768]));
    w.raw.update((s) => finishLayout(s, [TAP1(), TAP2()], 'k5', [], 1));
    w.ctl.applyRecipe('tap1');
    await w.until(() => over(w));
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipNotMeasurable });
    expect(item(w, 'tap2')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skipNotMeasurable });
    w.ctl.dispose();
  });

  it('a finished re-measure is enough: the stage measures again when the old result went away and goes on', async () => {
    const w = await world({ findings: [TAP1(), OTHER()] });
    w.checkAll.mockImplementation(async () => { w.panelMeasures([TAP1(), OTHER()], 'k9'); return { status: 'done' as const }; });
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.raw.update((s) => discardLayout(s));
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(w.checkAll).toHaveBeenCalledTimes(1);
    expect(w.st().work.applied).toHaveLength(1);
    w.ctl.stop();
    w.ctl.dispose();
  });

  it('the Sandbox closed or changed before an item starts: every recipe item is skipped with the Sandbox note', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.info.update((i) => ({ ...i, editable: false })); // the panel went away
    w.ctl.applyRecipe('tap1');
    await w.until(() => over(w));
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedSandbox });
    expect(item(w, 'tap2')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedSandbox });
    expect(w.st().work.applied).toHaveLength(0);
    w.ctl.dispose();
  });

  it('a finding that is no longer in the latest check skips only that item', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.panelMeasures([TAP2(), OTHER()], 'k7'); // a fresh full check without tap1
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2');
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.targetMissing });
    w.ctl.stop();
    w.ctl.dispose();
  });

  it('an element that can no longer be mapped skips that item and changes nothing', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    // the element table no longer matches the page, so a safe change cannot be built
    w.info.update((i) => ({ ...i, tableHash: 'different' }));
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap2' || over(w));
    expect(item(w, 'tap1').status).toBe('skipped');
    expect(w.st().work.applied).toHaveLength(0);
    expect(original(w)).toBe(true);
    w.ctl.stop();
    w.ctl.dispose();
  });
});

describe('the Sandbox closes or changes mode while a recipe is active', () => {
  it.each([
    ['closes', (w: World) => w.gone.fire()],
    ['switches to another mode', (w: World) => w.raw.update((s) => ({ ...s, preview: { ...s.preview, mode: 'source' as const } }))],
    ['turns scripts on', (w: World) => w.raw.update((s) => ({ ...s, preview: { ...s.preview, scripts: true } }))],
  ])('when it %s, the recipe is undone and the remaining recipe items are skipped', async (_name, act) => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(original(w)).toBe(false);
    act(w);
    await w.until(() => over(w));
    expect(original(w)).toBe(true);
    expect(w.st().work.applied).toHaveLength(0);
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedSandbox });
    expect(item(w, 'tap2')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedSandbox });
    expect(w.st().crewRun!.status).toBe('finished'); // the run itself goes on and ends normally
    expect(w.st().preview.recipe?.status).toBe('undone');
    expect(w.gone.listeners()).toBe(0);
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    w.ctl.dispose();
  });
});

describe('Stop and dispose', () => {
  it('Stop while an item waits for Apply: nothing changed, the item is skipped, nothing is left', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedStopped });
    expect(w.ctl.ui.getState().recipeWaiting).toBeNull();
    expect(w.st().work.applied).toHaveLength(0);
    expect(original(w)).toBe(true);
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    w.ctl.dispose();
  });

  it('Stop mid-recipe undoes the unfinished recipe: no half-applied change, no timer, no subscription', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    expect(original(w)).toBe(false);
    expect(w.clock.pendingCount()).toBe(1);
    w.ctl.stop();
    await w.ctl.idle();
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(original(w)).toBe(true);
    expect(w.st().work.applied).toHaveLength(0);
    expect(item(w, 'tap1')).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedStopped });
    expect(item(w, 'tap2').status).toBe('queued');
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    expect(w.gone.listeners()).toBe(0);
    expect(logActions(w.st())).toContain('recipe_undone');
    w.ctl.dispose();
  });

  it('dispose mid-recipe does the same', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    w.ctl.dispose();
    await w.ctl.idle();
    expect(original(w)).toBe(true);
    expect(w.st().work.applied).toHaveLength(0);
    expect(w.clock.pendingCount()).toBe(0);
    expect(w.store.subscribers()).toBe(0);
    expect(w.gone.listeners()).toBe(0);
    expect(w.ctl.applyRecipe('tap1')).toMatchObject({ ok: false });
  });

  it('a change you make yourself while a recipe is active still stops the run (only the recipe\'s own moves are accepted)', async () => {
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    // an undo of the recipe entry by hand is not the recipe's own move: it is a second change at the same time
    w.raw.update((s) => ({ ...s, work: { ...s.work, applied: [...s.work.applied, { ...s.work.applied[0]!, id: 'manual', runId: undefined }] } }));
    await w.until(() => over(w));
    expect(w.st().crewRun!.status).toBe('stopped');
    expect(w.ctl.getState().stopReason).toBe(CREW_NOTES.stopManual);
    w.ctl.dispose();
  });
});

describe('the Edit-panel recipe controller is unchanged', () => {
  it('without an undoEntry service it uses the plain Undo command, and a queue run refuses that command', async () => {
    const mk = async () => {
      const state = await scannedState({ 'index.html': PAGE }, { layout: [TAP1(), OTHER()] });
      const store = createStore(state);
      const built = buildStaticPreview({ entryPath: 'index.html', effective: () => PAGE, loaded: new Set(['index.html']), scripts: false, nonce: '0123456789abcdef', origin: 'http://a' });
      if (!built.ok) throw new Error(built.reason);
      const info = createStore<PreviewInfo>({ ...previewInfoStore.getState(), mode: 'static', editable: true, elements: built.elements, tableHash: hashText(PAGE), ready: true });
      let n = 0;
      const c = createRecipeController(store, info, { now: () => 5000, newId: () => `e${++n}`, setTimer: () => 1, clearTimer: () => undefined });
      return { store, c };
    };
    const a = await mk();
    a.c.actions.start('tap1');
    expect(a.store.getState().work.applied).toHaveLength(1);
    expect(a.store.getState().work.applied[0]!.runId).toBeUndefined();
    a.store.update((s) => discardLayout(s)); a.store.update((s) => beginLayout(s, FULL_WIDTHS)); a.store.update((s) => finishLayout(s, [TAP1(), OTHER()], 'k1', [], 1));
    expect(a.store.getState().preview.recipe).toMatchObject({ status: 'undone', message: 'The recipe was undone: the problem was still there.' });
    expect(hashText(practiceOf(a.store.getState(), 'index.html'))).toBe(hashText(PAGE));
    a.c.dispose();
    // the plain Undo command is what the Edit panel's controller calls: while a queue run is active it is refused (unchanged behaviour),
    // which is why the crew's own recipe controller passes `undoEntry`
    const w = await world();
    await w.ctl.start();
    await w.until(() => w.ctl.ui.getState().recipeWaiting === 'tap1');
    w.ctl.applyRecipe('tap1');
    await w.until(() => w.st().preview.recipe?.status === 'measuring');
    const r = runCommand(w.st(), { name: 'undo' }, { now: 1, mode: 'self_editing', newId: () => 'x' });
    expect(r.state.work.applied).toHaveLength(1);
    expect(r.state.work.undone).toHaveLength(0);
    w.ctl.stop();
    w.ctl.dispose();
  });
});
