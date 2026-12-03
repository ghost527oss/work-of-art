// @node: F17.10
// E2, Stop and Save: `stop({ keepBookmark: true })` ends the run as stopped but keeps the run bookmark (written fresh at
// the stop), says "Run {id} stopped and saved.", and the resume controller then offers the rest. Plain stop is unchanged.
import { describe, expect, it } from 'vitest';
import { createCrewRunController, type CrewRunController } from '../src/hooks/useCrewRun';
import { evaluateResume } from '../src/store/runResume';
import { repoKeyOf } from '../src/store/workStorage';
import { RUN_KEY, createRunBookmarkPort, loadRun } from '../src/store/runStorage';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import { runCommand } from '../src/store/workActions';
import { createFakeClock, drive, fakePreview, type FakeClock } from './helpers/clockHarness';
import { manyLinkPages, scannedState } from './helpers/crewWorld';
import { recordingStorage } from './helpers/sessionFakes';

const PAGES = manyLinkPages(4);

interface World { raw: Store<StudioState>; clock: FakeClock; ctl: CrewRunController; storage: ReturnType<typeof recordingStorage>; st(): StudioState; approve(): void; waitProposal(path?: string): Promise<void>; ended(): Promise<void> }

async function world(storage = recordingStorage()): Promise<World> {
  const raw = createStore(await scannedState(PAGES));
  const clock = createFakeClock();
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl = createCrewRunController({ store: raw, clock, newId, preview: fakePreview(), selfEditing: () => false, bookmark: createRunBookmarkPort(storage) });
  const st = () => raw.getState();
  return {
    raw, clock, ctl, storage, st,
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, { now: clock.now(), mode: 'automation', newId }).state),
    waitProposal: (path) => drive(clock, () => st().work.proposal !== null && (path === undefined || st().work.proposal!.path === path)),
    ended: () => drive(clock, () => st().crewRun?.status === 'finished' || st().crewRun?.status === 'stopped'),
  };
}

describe('stop({ keepBookmark: true })', () => {
  it('stops the run, keeps the bookmark with what is left, and logs "stopped and saved"', async () => {
    const w = await world();
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('p000.html');
    w.approve();
    await w.waitProposal('p001.html');
    const all = w.st().crewRun!.items.map((i) => i.id);
    w.ctl.stop({ keepBookmark: true });
    await w.ended();
    expect(w.st().crewRun!.status).toBe('stopped');
    const b = loadRun(w.storage)!;
    expect(b).not.toBeNull();
    expect(b.runId).toBe(w.st().crewRun!.runId);
    expect(b.remaining).toEqual(all.slice(1));
    expect(w.storage.removals).not.toContain(RUN_KEY);
    const last = w.st().log.filter((e) => e.action === 'crew_run_stopped').at(-1)!;
    expect(last.message).toBe(`Run ${w.st().crewRun!.runId} stopped and saved.`);
    w.ctl.dispose();
  });
  it('after a refresh, Resume run offers the rest of the run (the same check the resume controller makes)', async () => {
    const w = await world();
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('p000.html');
    w.ctl.stop({ keepBookmark: true });
    await w.ended();
    const offer = evaluateResume({ bookmark: loadRun(w.storage), repoKey: repoKeyOf(w.st().snapshot!), work: w.st().work, scanReady: true, now: w.clock.now() });
    expect(offer).toMatchObject({ kind: 'offer', runId: w.st().crewRun!.runId, left: 4, codeConsent: true });
    w.ctl.dispose();
  });
  it('plain stop still clears the bookmark and says why', async () => {
    const w = await world();
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('p000.html');
    w.ctl.stop();
    await w.ended();
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    const last = w.st().log.filter((e) => e.action === 'crew_run_stopped').at(-1)!;
    expect(last.message).not.toContain('saved');
    w.ctl.dispose();
  });
  it('the keep flag belongs to one run: the next run\'s plain stop clears its bookmark', async () => {
    const w = await world();
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('p000.html');
    w.ctl.stop({ keepBookmark: true });
    await w.ended();
    expect(w.storage.data.has(RUN_KEY)).toBe(true);
    await w.ctl.start({ codeConsent: true });
    await w.waitProposal('p000.html');
    w.ctl.stop();
    await w.ended();
    expect(w.storage.data.has(RUN_KEY)).toBe(false);
    w.ctl.dispose();
  });
  it('a stop with no run active does nothing', async () => {
    const w = await world();
    const before = w.st();
    w.ctl.stop({ keepBookmark: true });
    expect(w.st()).toBe(before);
    expect(w.storage.writes).toHaveLength(0);
  });
});

// Review fix: in Autopilot the stop waits for the in-flight change to be kept or undone; the bookmark is written then.
describe('Stop and Save during an Autopilot change', () => {
  async function autopilotWorking(w: World): Promise<string> {
    let id: string | null = null;
    const off = w.raw.subscribe(() => {
      const c = w.st().crewRun;
      const item = c?.items[c.index];
      if (!id && item?.status === 'working') id = item.id;
    });
    await w.ctl.start({ mode: 'autopilot', confirmed: true, codeConsent: true });
    await drive(w.clock, () => id !== null);
    off();
    return id!;
  }
  it('the bookmark lists what is left after the change settled (the settled item is not offered again)', async () => {
    const w = await world();
    const id = await autopilotWorking(w);
    w.ctl.stop({ keepBookmark: true });
    await w.ended();
    const settled = w.st().crewRun!.items.find((i) => i.id === id)!;
    const b = loadRun(w.storage);
    expect(b).not.toBeNull();
    if (settled.status === 'kept' || settled.status === 'undone') expect(b!.remaining).not.toContain(id);
    for (const r of b!.remaining) expect(['queued', 'working', 'waiting', 'skipped']).toContain(w.st().crewRun!.items.find((i) => i.id === r)?.status ?? 'queued');
    w.ctl.dispose();
  });
  it('Stop and Save pressed while a plain stop is already on its way still keeps the bookmark', async () => {
    const w = await world();
    // Both stops at the moment an Autopilot change has been applied and is being re-checked (the run ends after it).
    let pressed = false;
    let openAfterFirst = false;
    const off = w.raw.subscribe(() => {
      if (pressed || w.st().work.applied.length === 0) return;
      const c = w.st().crewRun;
      if (c?.items[c.index]?.status !== 'working') return;
      pressed = true;
      w.ctl.stop();
      openAfterFirst = w.st().crewRun!.status !== 'stopped';
      w.ctl.stop({ keepBookmark: true });
    });
    await w.ctl.start({ mode: 'autopilot', confirmed: true, codeConsent: true });
    await drive(w.clock, () => pressed);
    off();
    await w.ended();
    expect(openAfterFirst).toBe(true); // the first stop waited for the change
    expect(w.storage.data.has(RUN_KEY)).toBe(true);
    expect(w.st().log.filter((e) => e.action === 'crew_run_stopped').at(-1)!.message).toContain('stopped and saved');
    w.ctl.dispose();
  });
});
