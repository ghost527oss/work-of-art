// @node: F17.12
// The Screen 5 fight arena: the pure placement and camera numbers; the arena lines; crewPrep's Screen 5 kit slot
// (filled by Loading B's four new parts, independent of Screen 4's); the scene loop run in Node with the real models, a
// fake renderer lease and a hand-driven clock (one s5-canvas lease, pixel ratio 1.25, at most 30 frames a second,
// nothing drawn while paused or hidden, the draw-call and triangle budgets with four skeletons and eight tiny spiders,
// a kept item killing a tiny spider, the victory ending once, a lost context, dispose freeing everything); and source
// checks on the Screen 5 hookup.
import { FIGHT_MIN_S } from '../src/three/fightDirector';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Mesh, Object3D } from 'three';
import { arenaState } from '../src/components/screen5/Screen5';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { partsFor } from '../src/three/scenePrep';
import { FIGHT_TIMES, type FightPhase } from '../src/three/fightDirector';
import { ARENA, FIGHT_CAMERA, arcPlace, fightCameraDistance } from '../src/three/fightScene';
import { MINI } from '../src/three/miniFight';
import type { CrewKit } from '../src/three/crewPrep';
import { VICTORY_SAFETY_MS, clearedWhileWatched, createVictoryFlow } from '../src/components/screen5/victoryFlow';
import { restoreCrewAssets, stubCrewAssets } from './helpers/crewAssets';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

// ---- the fake lease ----
type Listener = (e: { preventDefault(): void }) => void;
const lease = vi.hoisted(() => ({ acquired: [] as string[], released: 0, revoke: null as null | (() => void), peek: false }));
const fake = vi.hoisted(() => {
  const listeners = new Map<string, Set<(e: { preventDefault(): void }) => void>>();
  const canvas = {
    style: {} as Record<string, string>,
    setAttribute: () => undefined,
    addEventListener: (t: string, f: (e: { preventDefault(): void }) => void) => { (listeners.get(t) ?? listeners.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: (e: { preventDefault(): void }) => void) => { listeners.get(t)?.delete(f); },
  };
  const renderer = {
    toneMapping: 0, toneMappingExposure: 1,
    ratios: [] as number[], renders: 0,
    info: { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } },
    setPixelRatio(r: number) { this.ratios.push(r); },
    setSize: () => undefined,
    render() { this.renders++; },
    compiled: 0,
    compileAsync() { this.compiled++; return Promise.resolve(); },
  };
  return { listeners, canvas, renderer };
});
vi.mock('../src/three/sharedRenderer', () => ({
  acquireRenderer: (id: string, onRevoke?: () => void) => {
    lease.acquired.push(id);
    lease.revoke = onRevoke ?? null;
    return { renderer: fake.renderer, canvas: fake.canvas, active: true, release: () => { lease.released++; } };
  },
  peekRenderer: () => (lease.peek ? fake.renderer : null),
  hasWebGL: () => false,
}));

// ---- the clock and the window ----
let queued: ((ts: number) => void) | null = null;
let rafCancelled = 0;
const winListeners = new Map<string, Set<unknown>>();
const mqListeners = new Set<unknown>();
const doc = { hidden: false };
function stubWindow() {
  vi.stubGlobal('window', {
    innerWidth: 1376, innerHeight: 768, devicePixelRatio: 2,
    matchMedia: (q: string) => ({ matches: false, media: q, addEventListener: (_: string, f: unknown) => { if (q.includes('reduced')) mqListeners.add(f); }, removeEventListener: (_: string, f: unknown) => { mqListeners.delete(f); } }),
    addEventListener: (t: string, f: unknown) => { (winListeners.get(t) ?? winListeners.set(t, new Set()).get(t)!).add(f); },
    removeEventListener: (t: string, f: unknown) => { winListeners.get(t)?.delete(f); },
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (f: (ts: number) => void) => { queued = f; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { rafCancelled++; queued = null; });
}
function tick(ts: number) { const f = queued; queued = null; f?.(ts); }

// ---- the Screen 5 kit, the way Loading B fills it ----
async function fightKit(): Promise<CrewKit> {
  const p = await import('../src/three/crewPrep');
  const s = new AbortController().signal;
  await p.loadSkeletonModel(s, 5); await p.loadRig('general', s, 5); await p.loadRig('movement', s, 5); await p.loadSpider(s, 5);
  return p.takeCrewKit(5)!;
}

interface StartOpts { skeletons?: number; tinies?: number; phase?: FightPhase; paused?: boolean; reduced?: boolean }
async function start(o: StartOpts = {}) {
  const { createFightScene } = await import('../src/three/fightScene');
  const kit = await fightKit();
  const host = { appendChild: vi.fn(), dataset: {} as Record<string, string> } as unknown as HTMLElement;
  const ctl = { skeletons: o.skeletons ?? 4, kept: 0, phase: o.phase ?? ('fighting' as FightPhase), paused: o.paused ?? false };
  const lost: string[] = [];
  let started = 0;
  let done = 0;
  const handle = createFightScene(host, kit, {
    reduced: o.reduced ?? false,
    view: () => ({ w: 830, h: 690 }),
    skeletons: () => ctl.skeletons,
    tinies: o.tinies ?? 8,
    phase: () => ctl.phase,
    kept: () => ctl.kept,
    paused: () => ctl.paused,
    onVictoryStart: () => { started++; },
    onVictoryDone: () => { done++; },
    onLost: (w) => lost.push(w),
  });
  const ds = (host as unknown as { dataset: Record<string, string> }).dataset;
  return { kit, host, ds, ctl, handle, lost, get started() { return started; }, get done() { return done; } };
}

function drawn(root: Object3D) {
  let draws = 0, tris = 0;
  const shown = (o: Object3D) => { for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
  root.traverse((o) => {
    const m = o as Mesh & { isInstancedMesh?: boolean; count?: number };
    if (!m.isMesh || !shown(m)) return;
    draws++;
    const t = (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    tris += m.isInstancedMesh ? t * (m.count ?? 0) : t;
  });
  return { draws, tris };
}

beforeAll(() => { stubCrewAssets(); vi.spyOn(performance, 'now').mockReturnValue(0); stubWindow(); });
afterEach(() => { fake.renderer.ratios.length = 0; fake.renderer.renders = 0; lease.acquired.length = 0; lease.released = 0; doc.hidden = false; queued = null; });
afterAll(() => restoreCrewAssets());

describe('the arena numbers (pure)', () => {
  it('skeletons stand on the arc, on the floor, facing the enemy at the centre, left to right and mirrored', () => {
    for (const n of [1, 2, 3, 4]) {
      const ps = Array.from({ length: n }, (_, i) => arcPlace(i, n));
      for (const p of ps) {
        expect(Math.hypot(p.x, p.z)).toBeCloseTo(ARENA.arcRadius, 6);
        expect(p.z).toBeGreaterThan(0); // between the camera and the enemy
        // rotation.y = yaw turns the model's +z toward the origin.
        expect(Math.sin(p.yaw)).toBeCloseTo(-p.x / ARENA.arcRadius, 6);
        expect(Math.cos(p.yaw)).toBeCloseTo(-p.z / ARENA.arcRadius, 6);
      }
      for (let i = 1; i < n; i++) expect(ps[i]!.x).toBeGreaterThan(ps[i - 1]!.x);
      expect(ps.reduce((a, p) => a + p.x, 0)).toBeCloseTo(0, 6);
      for (let i = 1; i < n; i++) expect(Math.hypot(ps[i]!.x - ps[i - 1]!.x, ps[i]!.z - ps[i - 1]!.z)).toBeGreaterThan(1.1);
    }
    expect(arcPlace(0, 1)).toMatchObject({ x: 0 });
    expect(arcPlace(0, 9)).toEqual(arcPlace(0, 4));
  });
  it('the skeletons stand on the floor disc, and the boss (5.8 after the fix pass: about 2.6 times the old enemy, so its head and legs fit the view) is far behind the middle', () => {
    expect(ARENA.arcRadius + 0.5).toBeLessThan(ARENA.floorRadius);
    expect(ARENA.bossScale).toBeCloseTo(5.8, 6);
    expect((ARENA.bossScale * 0.93) / 2).toBeLessThan(2.75); // its legs (the model is 0.93 wide) stay inside the half-width the camera keeps in view
    expect(ARENA.bossZ).toBeLessThan(-ARENA.arcRadius / 2); // behind the middle of the floor, never between it and the skeletons
    expect(MINI.mouthZ).toBeGreaterThan(ARENA.bossZ); // the mouth is in front of the boss's middle
    expect(MINI.mouthZ).toBeLessThan(0); // and behind the arena's centre
    expect(ARENA.maxTinies).toBe(8);
  });
  it('the camera backs off for narrow boxes and keeps the arena in view at every shape', () => {
    const t = Math.tan((15 * Math.PI) / 180);
    let prev = Infinity;
    for (const aspect of [0.3, 0.5, 0.8, 1, 1.2, 1.6, 2.4]) {
      const d = fightCameraDistance(aspect);
      expect(d).toBeLessThanOrEqual(prev);
      prev = d;
      expect((d - 1.2) * t * aspect).toBeGreaterThanOrEqual(2.75 - 1e-9);
      expect((d - 1.2) * t).toBeGreaterThanOrEqual(1.55 - 1e-9);
    }
    expect(fightCameraDistance(0.1)).toBe(fightCameraDistance(0.3));
    expect(FIGHT_CAMERA.orbitDeg).toBe(0); // from the front: no skeleton hides the enemy
  });
});

describe('the arena lines', () => {
  it('the victory and the fight have their own words; otherwise the window state as before', () => {
    expect(arenaState(undefined as never, 2, true, 'victory')).toBe('The spiders are beaten');
    expect(arenaState(undefined as never, 2, true, 'fighting')).toBe('Fighting the spider');
    expect(arenaState(undefined as never, 2, true, 'standoff')).toBe('2 bugs');
    expect(arenaState('stopped' as never, 2, true, 'idle')).toBe('Stopped');
    expect(arenaState({ left: 1 } as never, 2, true, 'cleared')).toBe('Complete, 1 left');
  });
});

describe('crewPrep: the Screen 5 kit slot (Loading B)', () => {
  it('Loading B lists five parts: the code, the skeleton model, the fight moves, the spider, the shaders', () => {
    expect(partsFor(5).map((p) => [p.id, p.label])).toEqual([
      ['s5-code', 'Screen 5 code'], ['s5-skeleton', 'Skeleton model'], ['s5-moves', 'Fight moves'], ['s5-walk', 'Run moves'], ['s5-spider', 'Spider and fur'], ['s5-shaders', '3D shaders'],
    ]);
    expect(partsFor(5).every((p) => p.kind === 'task')).toBe(true);
  });
  it('fills its own slot (the General and Movement rigs), never Screen 4\'s; no portal, no bloom', async () => {
    const p = await import('../src/three/crewPrep');
    const s = new AbortController().signal;
    await p.loadSkeletonModel(s, 5); await p.loadRig('general', s, 5); await p.loadRig('movement', s, 5); await p.loadSpider(s, 5);
    lease.peek = true;
    const bloom = await import('../src/three/bloomControl');
    const made = vi.spyOn(bloom, 'createBloom');
    const compiled = fake.renderer.compiled;
    try { await p.compileKit(s, 5); } finally { lease.peek = false; }
    expect(fake.renderer.compiled).toBe(compiled + 1);
    expect(made).not.toHaveBeenCalled();
    made.mockRestore();
    expect(p.takeCrewKit(4)).toBeNull();
    const k = p.takeCrewKit(5)!;
    expect(k.skeletons).not.toBeNull();
    expect(k.spiders).not.toBeNull();
    expect([k.portal, k.bloom]).toEqual([null, null]);
    expect(k.scene.children).toHaveLength(0);
    expect(p.takeCrewKit(5)).toBeNull();
    // The copies have every move the fight plays.
    const sk = k.skeletons!.make();
    for (const m of ['Idle_A', 'Idle_B', 'Throw', 'Interact', 'Hit_A', 'Hit_B']) expect(sk.actions.has(m)).toBe(true);
    const sp = k.spiders!.make(true);
    for (const m of ['idle', 'walk', 'attack1', 'attack2', 'dodge', 'hit', 'die']) expect(sp.actions.has(m)).toBe(true);
    p.disposeCrewKit(k);
  });
  it('releasing Screen 5 frees only the Screen 5 kit', async () => {
    const p = await import('../src/three/crewPrep');
    const s = new AbortController().signal;
    await p.loadSpider(s, 4);
    await p.loadSpider(s, 5);
    p.releaseCrewKit(5);
    expect(p.takeCrewKit(5)).toBeNull();
    const four = p.takeCrewKit(4)!;
    expect(four.spiders).not.toBeNull();
    p.disposeCrewKit(four);
  });
});

describe('the fight scene: lease, pixel ratio, frame budget', () => {
  it('takes ONE lease named s5-canvas, puts the canvas in the host, uses min(devicePixelRatio, 1.25)', async () => {
    const s = await start();
    expect(lease.acquired).toEqual(['s5-canvas']);
    expect(s.host.appendChild).toHaveBeenCalledWith(fake.canvas);
    expect(fake.renderer.ratios).toEqual([1.25]);
    expect(s.ds.fight).toBe('fighting');
    s.handle.dispose();
    expect(lease.released).toBe(1);
  });
  it('frees a Screen 4 bloom left in the kit at once (Screen 5 never blooms)', async () => {
    const { createFightScene } = await import('../src/three/fightScene');
    const kit = await fightKit();
    let freed = 0;
    kit.bloom = { disposed: false, dispose() { freed++; (this as { disposed: boolean }).disposed = true; } } as unknown as CrewKit['bloom'];
    const h = createFightScene({ appendChild: () => undefined, dataset: {} } as unknown as HTMLElement, kit, {
      reduced: false, view: () => ({ w: 800, h: 600 }), skeletons: () => 1, tinies: 0, phase: () => 'idle', kept: () => 0, paused: () => false, onVictoryDone: () => undefined, onLost: () => undefined,
    });
    expect(freed).toBe(1);
    h.dispose();
    expect(freed).toBe(1);
  });
  it('draws at most 30 frames a second on a 60 Hz clock', async () => {
    const s = await start();
    for (let k = 1; k <= 120; k++) tick(k * (1000 / 60));
    expect(fake.renderer.renders).toBeGreaterThanOrEqual(58);
    expect(fake.renderer.renders).toBeLessThanOrEqual(60);
    s.handle.dispose();
  });
  it('draws nothing while the Preview is open or the tab is hidden', async () => {
    const s = await start();
    tick(34); tick(68);
    const before = fake.renderer.renders;
    s.ctl.paused = true;
    for (let ts = 100; ts < 2000; ts += 34) tick(ts);
    s.ctl.paused = false;
    doc.hidden = true;
    for (let ts = 2000; ts < 4000; ts += 34) tick(ts);
    expect(fake.renderer.renders).toBe(before);
    doc.hidden = false;
    tick(4000); tick(4034);
    expect(fake.renderer.renders).toBe(before + 1);
    s.handle.dispose();
  });
  it('stays inside 100 draw calls and 200k triangles with four skeletons, the boss and five mini spiders at once', async () => {
    const s = await start({ skeletons: 4, tinies: 8 });
    let most = 0;
    let most5 = 0;
    for (let ts = 34; ts <= 40_000; ts += 34) {
      tick(ts);
      const { draws, tris } = drawn(s.kit.scene);
      most = Math.max(most, draws);
      most5 = Math.max(most5, s.handle.info().tiniesAlive);
      expect(draws).toBeLessThanOrEqual(SCREEN4_3D.drawCallBudget);
      expect(tris).toBeLessThanOrEqual(SCREEN4_3D.triangleBudget);
    }
    expect(most5).toBeGreaterThanOrEqual(1);
    expect(most5).toBeLessThanOrEqual(MINI.maxAlive);
    expect(most).toBeGreaterThan(1 + 1 + 4); // the floor, the boss, four skeletons (and the spiders that came out)
    s.handle.dispose();
  });
  it('a skeleton leaving the area is hidden (the others take the smaller arc, see arcPlace)', async () => {
    const s = await start({ skeletons: 4, tinies: 0 });
    tick(34); tick(68); // the first tick only starts the clock
    const four = drawn(s.kit.scene).draws;
    s.ctl.skeletons = 2;
    tick(102);
    expect(drawn(s.kit.scene).draws).toBeLessThan(four);
    s.handle.dispose();
  });
});

describe('the fight scene: kept items and the victory', () => {
  it('the boss spawns mini spiders only while the crew works, never more than the bugs left, and a kept item kills the oldest', async () => {
    const idle = await start({ tinies: 3, phase: 'standoff' });
    for (let ts = 34; ts <= 12_000; ts += 34) tick(ts);
    expect(idle.handle.info().tiniesAlive).toBe(0);
    idle.handle.dispose();

    const s = await start({ tinies: 3, skeletons: 0 });
    for (let ts = 34; ts <= 8_000; ts += 34) tick(ts);
    expect(s.handle.info().tiniesAlive).toBe(0); // no skeleton to meet it: none come out
    s.handle.dispose();

    const f = await start({ tinies: 3, skeletons: 4 });
    let ts = 0;
    let peak = 0;
    for (ts = 34; ts <= 30_000 && f.handle.info().tiniesAlive < 1; ts += 34) tick(ts);
    expect(f.handle.info().tiniesAlive).toBeGreaterThanOrEqual(1);
    for (let k = 0; k < 600; k++) { ts += 34; tick(ts); peak = Math.max(peak, f.handle.info().tiniesAlive); }
    expect(peak).toBeLessThanOrEqual(3);
    // wait for one that is alive, then a kept item kills it
    for (let k = 0; k < 900 && f.handle.info().tiniesAlive < 1; k++) { ts += 34; tick(ts); }
    const before = f.handle.info().tiniesAlive;
    expect(before).toBeGreaterThanOrEqual(1);
    f.ctl.kept = 1;
    ts += 34; tick(ts);
    expect(f.handle.info().tiniesAlive).toBe(before - 1);
    f.handle.dispose();
  });
  it('Complete: data-victory turns on, onVictoryStart once, onVictoryDone once about 2.4 s later, and the spiders are gone by then', async () => {
    const s = await start();
    tick(34);
    s.handle.victory();
    tick(68);
    expect(s.ds.victory).toBe('on');
    expect(s.started).toBe(1);
    expect(s.handle.info()).toMatchObject({ victory: true, tiniesAlive: 0 }); // every mini spider plays dead at once
    let doneAt = -1;
    for (let ts = 102; ts <= 6000; ts += 34) { tick(ts); if (doneAt < 0 && s.done > 0) doneAt = ts - 68; }
    expect(s.done).toBe(1);
    expect(doneAt / 1000).toBeGreaterThanOrEqual(FIGHT_TIMES.victoryS - 0.05);
    expect(doneAt / 1000).toBeLessThan(FIGHT_TIMES.victoryS + 0.1);
    expect(s.started).toBe(1);
    // Only the floor, the skeletons and the (empty) flame field are left.
    s.handle.victory();
    tick(6034);
    expect(s.done).toBe(1);
    s.handle.dispose();
  });
  it('the area cleared while watched plays the victory by itself, after the fight has been on screen for FIGHT_MIN_S', async () => {
    const s = await start();
    tick(34);
    s.ctl.phase = 'cleared';
    tick(68);
    expect(s.ds.victory).toBeUndefined(); // a quick run: the fight is still shown, so the spiders can be seen
    expect(s.ds.fight).toBe('fighting');
    let t = 68;
    for (let i = 0; i < Math.ceil((FIGHT_MIN_S + 0.5) / 0.1); i++) { t += 100; tick(t); }
    expect(s.ds.victory).toBe('on');
    s.handle.dispose();
  });
  it('a Stop (idle) ends the shown fight at once', async () => {
    const s = await start();
    tick(34);
    s.ctl.phase = 'idle';
    tick(68);
    expect(s.ds.fight).not.toBe('fighting');
    s.handle.dispose();
  });
  it('reduced motion: the victory ends on its first frame', async () => {
    const s = await start({ reduced: true });
    tick(34);
    s.handle.victory();
    tick(68);
    expect(s.done).toBe(1);
    s.handle.dispose();
  });
});

describe('the fight scene: losing the GPU and disposing', () => {
  it('a lost context stops the loop and reports it; another screen taking the canvas does too', async () => {
    const s = await start();
    tick(34);
    const prevent = vi.fn();
    for (const f of fake.listeners.get('webglcontextlost') ?? []) (f as Listener)({ preventDefault: prevent });
    expect(prevent).toHaveBeenCalled();
    expect(s.lost).toEqual(['the GPU context was lost']);
    expect(queued).toBeNull();
    s.handle.dispose();
    const t = await start();
    lease.revoke?.();
    expect(t.lost).toEqual(['the 3D view was taken by another screen']);
    t.handle.dispose();
  });
  it('dispose removes every listener, frees the kit and the lease once, and clears data-fight and data-victory', async () => {
    const s = await start();
    tick(34);
    s.handle.victory();
    tick(68);
    const skelFree = vi.spyOn(s.kit.skeletons!, 'dispose');
    const spiderFree = vi.spyOn(s.kit.spiders!, 'dispose');
    expect(winListeners.get('resize')?.size).toBe(1);
    expect(mqListeners.size).toBe(1);
    expect(fake.listeners.get('webglcontextlost')?.size).toBe(1);
    const cancelled = rafCancelled;
    s.handle.dispose();
    s.handle.dispose();
    expect(rafCancelled).toBe(cancelled + 1);
    expect(winListeners.get('resize')?.size).toBe(0);
    expect(mqListeners.size).toBe(0);
    expect(fake.listeners.get('webglcontextlost')?.size).toBe(0);
    expect([skelFree.mock.calls.length, spiderFree.mock.calls.length]).toEqual([1, 1]);
    expect(lease.released).toBe(1);
    expect(s.kit.scene.children).toHaveLength(0);
    expect(s.ds.fight).toBeUndefined();
    expect(s.ds.victory).toBeUndefined();
    s.handle.victory(); // after dispose: nothing
    expect(queued).toBeNull();
  });
});

describe('the victory flow (design 13.1)', () => {
  function world(o: { scene?: boolean; complete?: boolean } = {}) {
    const log: string[] = [];
    const timers = new Map<number, () => void>();
    let next = 1;
    let complete = o.complete ?? false;
    const scene = { victory: vi.fn() };
    const flow = createVictoryFlow({
      handle: () => (o.scene === false ? null : scene),
      showVictory: () => log.push('show'),
      isComplete: () => complete,
      complete: () => { complete = true; log.push('complete'); },
      back: () => log.push('back'),
      setTimer: (fn, ms) => { log.push(`timer ${ms}`); timers.set(next, fn); return next++; },
      clearTimer: (id) => { if (timers.delete(id)) log.push('clear'); },
    });
    const fire = () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } };
    return { flow, log, scene, timers, fire };
  }
  it('with 3D: shows the victory, asks the scene for it, waits for its victoryDone, then completes and goes back once', () => {
    const w = world();
    w.flow.start();
    expect(w.log).toEqual(['show', `timer ${VICTORY_SAFETY_MS}`]);
    expect(w.scene.victory).toHaveBeenCalledTimes(1);
    expect(w.flow.running).toBe(true);
    w.flow.done();
    w.flow.done();
    expect(w.log).toEqual(['show', 'timer 6000', 'clear', 'complete', 'back']);
    expect(w.timers.size).toBe(0);
  });
  it('a window the menu already completed is not completed again', () => {
    const w = world({ complete: true });
    w.flow.start();
    w.flow.done();
    expect(w.log).toEqual(['show', 'timer 6000', 'clear', 'back']);
  });
  it('without 3D: leaves at once (no timer)', () => {
    const w = world({ scene: false });
    w.flow.start();
    expect(w.log).toEqual(['show', 'complete', 'back']);
    expect(w.timers.size).toBe(0);
  });
  it('a scene that never answers (lost context, hidden tab, open Preview): the 6 s timer leaves, once', () => {
    const w = world();
    w.flow.start();
    w.fire();
    w.flow.done(); // a late victoryDone changes nothing
    expect(w.log).toEqual(['show', 'timer 6000', 'complete', 'back']);
  });
  it('a second start (Complete again, the area clearing during the victory, the scene\'s own start) changes nothing', () => {
    const w = world();
    w.flow.start(); w.flow.start(); w.flow.start();
    expect(w.scene.victory).toHaveBeenCalledTimes(1);
    expect(w.timers.size).toBe(1);
    w.flow.done();
    w.flow.start();
    expect(w.log).toEqual(['show', 'timer 6000', 'clear', 'complete', 'back']);
  });
  it('unmount clears the timer, so nothing fires after the screen is gone', () => {
    const w = world();
    w.flow.start();
    w.flow.dispose();
    expect(w.timers.size).toBe(0);
    expect(w.log).toEqual(['show', 'timer 6000', 'clear']);
  });
  it('clearedWhileWatched: only a move from fighting or standoff to cleared (arriving at a cleared area is no victory)', () => {
    expect(clearedWhileWatched('fighting', 'cleared')).toBe(true);
    expect(clearedWhileWatched('standoff', 'cleared')).toBe(true);
    expect(clearedWhileWatched(null, 'cleared')).toBe(false);
    expect(clearedWhileWatched('idle', 'cleared')).toBe(false);
    expect(clearedWhileWatched('cleared', 'cleared')).toBe(false);
    expect(clearedWhileWatched('fighting', 'idle')).toBe(false);
  });
});

describe('the Screen 5 hookup (source checks)', () => {
  const src = read('src/components/screen5/Screen5.tsx');
  it('loads three.js only through dynamic import; the only value import from src/three is the pure director', () => {
    expect(src).not.toMatch(/^import (?!type )[^;]*from 'three';/m);
    const values = [...src.matchAll(/^import (?!type )[^;]*from '(\.\.\/\.\.\/three\/[^']+)';/gm)].map((m) => m[1]);
    expect(values).toEqual(['../../three/fightDirector']);
    expect(src).toContain("import('../../three/fightScene')");
    expect(src).toContain("import('../../three/crewPrep')");
    expect(src).toContain('takeCrewKit: () => prep.takeCrewKit(5)');
    expect(src).toContain('releaseCrewKit: () => prep.releaseCrewKit(5)');
    expect(src).toMatch(/\}, 'screen5'\);/);
  });
  it('the menu\'s Complete, the scene\'s own victory, and the area clearing while watched all go through one victory flow', () => {
    expect(src).toContain('back: victoryThenBack,');
    expect(src).toContain('const victoryThenBack = () => flow.current?.start();');
    expect(src).toContain('victoryStart.current = () => flow.current?.start();');
    expect(src).toContain('victoryDone.current = () => flow.current?.done();');
    expect(src).toContain('if (clearedWhileWatched(lastPhase.current, phaseNow)) {');
    expect(src).toContain('FIGHT_MIN_S * 1000'); // the victory waits for the rest of the minimum fight time
    expect(src).toContain('flow.current?.start()');
    expect(src).toContain('useEffect(() => () => flow.current?.dispose(), []);');
    expect(src).toContain("(c === 'complete' && flow.current?.running) ? undefined : runStopChoice(");
  });
  it('the ?fightDemo switch exists only in development builds', () => {
    const at = src.indexOf("has('fightDemo')");
    expect(at).toBeGreaterThan(0);
    expect(src.slice(src.lastIndexOf('\n', at), at)).toContain('import.meta.env.DEV &&');
    expect(src.match(/fightDemo/g)).toHaveLength(2); // the comment and the guarded check
  });
  it('the director has no three.js import; the scene caps the frame rate and pixel ratio from the limits; no emoji', () => {
    const scene = read('src/three/fightScene.ts');
    expect(read('src/three/fightDirector.ts')).not.toMatch(/from 'three'/);
    expect(scene).toContain('const FRAME_MS = 1000 / SCREEN4_3D.maxFps;');
    expect(scene).toContain('SCREEN4_3D.maxPixelRatio');
    expect(scene).toContain("acquireRenderer('s5-canvas'");
    for (const f of ['src/three/fightScene.ts', 'src/three/fightDirector.ts', 'src/three/seeded.ts', 'src/components/screen5/Screen5.tsx']) expect(read(f)).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('the CSS hides the arena\'s still picture once the canvas is in', () => {
    expect(read('src/styles/screen4.css')).toContain('.s5-arena:has(.s5-3d canvas)::after');
  });
});
