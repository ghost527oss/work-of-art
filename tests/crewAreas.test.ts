// @node: F17.10
// E1, the `areas` start option, and the per-item window check (Q8, option a) in a real crew run: only the chosen windows'
// findings are queued (each finding counts in every window it belongs to); `[]` is refused; the Design upgrade stays only
// with Frontend; an item none of whose windows is still wanted is skipped as the loop reaches it, and the run goes on.
import { describe, expect, it } from 'vitest';
import { createCrewRunController, type CrewRunController } from '../src/hooks/useCrewRun';
import { findingsInAreas, windowsOfFindings } from '../src/engine/areaBugs';
import { TEMPLATE_IDS } from '../src/config/knowledgeLimits';
import { mergedFindings } from '../src/engine/scanView';
import { applyCorrections } from '../src/engine/understandingView';
import { CREW_NOTES } from '../src/store/crewRunState';
import type { AreaId } from '../src/store/shellView';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import { runCommand } from '../src/store/workActions';
import { createFakeClock, drive, fakePreview, type FakeClock } from './helpers/clockHarness';
import { BAD_JS, LINK_HTML, PKG, SQL_JS, scannedState } from './helpers/crewWorld';

const FILES = { 'app.js': BAD_JS, 'index.html': LINK_HTML, 'server/db.js': SQL_JS, 'package.json': PKG };

interface World { raw: Store<StudioState>; clock: FakeClock; ctl: CrewRunController; st(): StudioState; approve(): void; waitProposal(): Promise<void>; ended(): Promise<void> }

async function world(): Promise<World> {
  const raw = createStore(await scannedState(FILES));
  const clock = createFakeClock();
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl = createCrewRunController({ store: raw, clock, newId, preview: fakePreview(), selfEditing: () => false });
  const st = () => raw.getState();
  return {
    raw, clock, ctl, st,
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, { now: clock.now(), mode: 'automation', newId }).state),
    waitProposal: () => drive(clock, () => st().work.proposal !== null || st().crewRun?.status === 'finished'),
    ended: () => drive(clock, () => st().crewRun?.status === 'finished' || st().crewRun?.status === 'stopped'),
  };
}

const filesOf = (s: StudioState) => (s.understanding.result ? applyCorrections(s.understanding.result, s.understanding.corrections) : []);
const queued = (w: World) => w.st().crewRun!.items.map((i) => i.id);
/** Queued and guided (listed with a reason, e.g. the Design upgrade without live AI). */
const listed = (w: World) => [...w.st().crewRun!.items, ...w.st().crewRun!.guided].map((i) => i.id);

/** Approves every proposal until the run ends. */
async function approveAll(w: World): Promise<void> {
  for (let k = 0; k < 20; k++) {
    await w.waitProposal();
    if (w.st().crewRun?.status === 'finished' || w.st().crewRun?.status === 'stopped') return;
    w.approve();
  }
}

describe('the fixture (so the expectations below are read from the real scan)', () => {
  it('has findings that count in several windows', async () => {
    const s = await scannedState(FILES);
    const map = windowsOfFindings(mergedFindings(s), filesOf(s));
    const multi = [...map.values()].filter((set) => set.size > 1);
    expect(multi.length).toBeGreaterThanOrEqual(2);
  });
});

describe('E1: areas', () => {
  for (const area of ['frontend', 'backend', 'security', 'api_data'] as AreaId[]) {
    it(`areas: ['${area}'] queues only the findings that count in that window`, async () => {
      const w = await world();
      const want = findingsInAreas(mergedFindings(w.st()), [area], filesOf(w.st())).map((f) => f.id);
      expect((await w.ctl.start({ areas: [area] })).ok).toBe(true);
      await drive(w.clock, () => (w.st().crewRun?.items.length ?? 0) > 0 || w.st().crewRun?.status === 'finished');
      for (const id of queued(w)) expect(want).toContain(id);
      w.ctl.dispose();
    });
  }
  it('two windows queue the union, each finding once', async () => {
    const w = await world();
    const want = findingsInAreas(mergedFindings(w.st()), ['frontend', 'backend'], filesOf(w.st())).map((f) => f.id);
    await w.ctl.start({ areas: ['frontend', 'backend'] });
    await drive(w.clock, () => (w.st().crewRun?.items.length ?? 0) > 0);
    const ids = queued(w);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(want).toContain(id);
    w.ctl.dispose();
  });
  it('areas: [] is refused with a plain reason and the store is untouched', async () => {
    const w = await world();
    const before = w.st();
    expect(await w.ctl.start({ areas: [] })).toEqual({ ok: false, reason: 'Place a skeleton on a window first.' });
    expect(w.st()).toBe(before);
  });
  it('without areas the run is the whole project, as before', async () => {
    const a = await world();
    const b = await world();
    await a.ctl.start();
    await b.ctl.start({ areas: ['frontend', 'backend', 'security', 'api_data'] });
    await drive(a.clock, () => (a.st().crewRun?.items.length ?? 0) > 0);
    await drive(b.clock, () => (b.st().crewRun?.items.length ?? 0) > 0);
    expect(queued(b).sort()).toEqual(queued(a).sort());
    a.ctl.dispose(); b.ctl.dispose();
  });
  it('the Design upgrade is kept only with the Frontend window', async () => {
    const templateId = TEMPLATE_IDS[0];
    const front = await world();
    await front.ctl.start({ areas: ['frontend'], design: { templateId } });
    await drive(front.clock, () => (front.st().crewRun?.items.length ?? 0) > 0);
    expect(listed(front)).toContain(`design:${templateId}`);
    front.ctl.dispose();
    const back = await world();
    await back.ctl.start({ areas: ['backend'], design: { templateId } });
    await drive(back.clock, () => (back.st().crewRun?.items.length ?? 0) > 0 || back.st().crewRun?.status === 'finished');
    expect(listed(back).some((id) => id.startsWith('design:'))).toBe(false);
    back.ctl.dispose();
  });
});

describe('Q8 option a: the per-item window check', () => {
  it('a window stopped mid-run: its items are skipped as reached, an item shared with a live window still runs, and the run finishes', async () => {
    const w = await world();
    let live: AreaId[] = ['frontend', 'backend'];
    await w.ctl.start({ areas: ['frontend', 'backend'], areasNow: () => live });
    await drive(w.clock, () => (w.st().crewRun?.items.length ?? 0) > 0);
    const map = windowsOfFindings(mergedFindings(w.st()), filesOf(w.st()));
    live = ['backend']; // Stop on Frontend
    await approveAll(w);
    expect(w.st().crewRun!.status).toBe('finished');
    for (const item of w.st().crewRun!.items) {
      const mine = map.get(item.id)!;
      if (!mine.has('backend')) expect(item).toMatchObject({ status: 'skipped', note: CREW_NOTES.skippedWindowStopped });
      else expect(item.note).not.toBe(CREW_NOTES.skippedWindowStopped);
    }
    // at least one item was skipped for the stopped window, and one shared item still ran
    expect(w.st().crewRun!.items.some((i) => i.note === CREW_NOTES.skippedWindowStopped)).toBe(true);
    expect(w.st().crewRun!.items.some((i) => map.get(i.id)!.has('backend') && i.status !== 'skipped')).toBe(true);
    expect(w.st().log.some((e) => e.action === 'crew_item_skipped' && e.message.endsWith(CREW_NOTES.skippedWindowStopped))).toBe(true);
    w.ctl.dispose();
  });
  it('areasNow is ignored for a run without areas', async () => {
    const w = await world();
    await w.ctl.start({ areasNow: () => [] });
    await approveAll(w);
    expect(w.st().crewRun!.items.some((i) => i.note === CREW_NOTES.skippedWindowStopped)).toBe(false);
    w.ctl.dispose();
  });
  it('an areasNow that throws keeps the item (the run is never broken by the window list)', async () => {
    const w = await world();
    await w.ctl.start({ areas: ['frontend'], areasNow: () => { throw new Error('gone'); } });
    await approveAll(w);
    expect(w.st().crewRun!.status).toBe('finished');
    expect(w.st().crewRun!.items.some((i) => i.note === CREW_NOTES.skippedWindowStopped)).toBe(false);
    w.ctl.dispose();
  });
});
