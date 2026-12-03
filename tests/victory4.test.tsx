// @node: F17.13
// The Screen 4 victory for one window: the controller (victory4.ts) with fake timers and a fake scene; the spiders a
// completed window shows (13.3); the dim complete window after its skeletons jumped down; the scene run in Node with the
// real models, a fake lease and a hand-driven clock (the sill's spiders die as the skeletons land, burn out and shrink
// away, the other sills keep theirs, each landing is reported once); and source checks on the hookup (Complete on the
// window, the arrival from Screen 5 consumed once, the scene handle, the Screen 5 side of the signal).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Mesh, Object3D } from 'three';
import { bgMap } from '../src/components/screen4/bgMap';
import { BOTTOM_SLOTS, homeOf } from '../src/components/screen4/crewSlots';
import { VICTORY4_SAFETY_MS, VICTORY4_WAIT_SCENE_MS, createVictory4, spidersShown, type Victory4Scene } from '../src/components/screen4/victory4';
import { WindowBlock } from '../src/components/screen4/WindowBlock';
import { SCREEN4_3D, SCREEN4_WINDOWS } from '../src/config/screen4Limits';
import { INITIAL_ASSIGN, type AssignState, type SkeletonId } from '../src/store/crewAssign';
import type { AreaId } from '../src/store/shellView';
import type { CrewKit } from '../src/three/crewPrep';
import { restoreCrewAssets, stubCrewAssets } from './helpers/crewAssets';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');

// ---- the controller ----
function controller(o: { place?: Partial<Record<SkeletonId, AreaId | null>>; reduced?: boolean } = {}) {
  const place: Record<SkeletonId, AreaId | null> = { 1: null, 2: null, 3: null, 4: null, ...(o.place ?? {}) };
  const log: string[] = [];
  const timers = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const v = createVictory4({
    skeletonsOn: (a) => ([1, 2, 3, 4] as const).filter((id) => place[id] === a),
    placeOf: (id) => place[id],
    sendBack: (id) => { place[id] = null; log.push(`back ${id}`); },
    reduced: () => o.reduced ?? false,
    setTimer: (fn, ms) => { timers.set(next, { fn, ms }); return next++; },
    clearTimer: (h) => { timers.delete(h as number); },
  });
  const calls: Array<[AreaId, readonly number[], readonly number[]]> = [];
  const scene: Victory4Scene = { victory: (a, s, x) => { calls.push([a, [...s], [...x]]); } };
  const fire = () => { for (const [id, t] of [...timers]) { timers.delete(id); t.fn(); } };
  return { v, place, log, timers, scene, calls, fire };
}

describe('the victory controller', () => {
  it('with a scene: plays the window\'s skeletons in id order, landing on their own slots, and sends each back as it lands', () => {
    const c = controller({ place: { 2: 'frontend', 4: 'frontend', 3: 'backend' } });
    c.v.attach(c.scene);
    c.v.start('frontend');
    expect(c.calls).toEqual([['frontend', [1, 3], [BOTTOM_SLOTS[2], BOTTOM_SLOTS[4]]]]);
    expect(c.v.running()).toEqual(['frontend']);
    expect([...c.timers.values()].map((t) => t.ms)).toEqual([VICTORY4_SAFETY_MS]);
    c.v.landed(1);
    expect(c.log).toEqual(['back 2']);
    c.v.landed(3);
    expect(c.log).toEqual(['back 2', 'back 4']);
    expect(c.place).toEqual({ 1: null, 2: null, 3: 'backend', 4: null });
    expect(c.v.running()).toEqual([]);
    expect(c.timers.size).toBe(0);
    c.v.landed(3); // a late report changes nothing
    expect(c.log).toEqual(['back 2', 'back 4']);
  });
  it('arriving before the scene runs: waits for it (2.5 s at most), then plays', () => {
    const c = controller({ place: { 1: 'api_data' } });
    c.v.start('api_data');
    expect(c.calls).toEqual([]);
    expect([...c.timers.values()].map((t) => t.ms)).toEqual([VICTORY4_WAIT_SCENE_MS]);
    c.v.attach(c.scene);
    expect(c.calls).toEqual([['api_data', [0], [BOTTOM_SLOTS[1]]]]);
    expect([...c.timers.values()].map((t) => t.ms)).toEqual([VICTORY4_SAFETY_MS]);
  });
  it('no 3D on this visit (the scene effect says so), or reduced motion: everyone is sent back at once', () => {
    const c = controller({ place: { 1: 'security', 2: 'security' } });
    c.v.noScene();
    c.v.start('security');
    expect(c.log).toEqual(['back 1', 'back 2']);
    expect(c.v.running()).toEqual([]);
    expect(c.timers.size).toBe(0);
    // Said while a victory waits: it ends then.
    const w = controller({ place: { 1: 'backend' } });
    w.v.start('backend');
    w.v.noScene();
    expect(w.log).toEqual(['back 1']);
    // The next visit may have a scene again.
    w.v.shown();
    w.place[2] = 'backend';
    w.v.start('backend');
    expect(w.v.running()).toEqual(['backend']);
    const r = controller({ place: { 3: 'frontend' }, reduced: true });
    r.v.attach(r.scene);
    r.v.start('frontend');
    expect(r.calls).toEqual([]);
    expect(r.log).toEqual(['back 3']);
  });
  it('the scene never came in 2.5 s: everyone is sent back', () => {
    const c = controller({ place: { 1: 'security' } });
    c.v.start('security');
    c.fire();
    expect(c.log).toEqual(['back 1']);
  });
  it('a skeleton moved to another window while the victory waited for the scene is left out of it', () => {
    const c = controller({ place: { 1: 'frontend', 2: 'frontend' } });
    c.v.start('frontend');
    c.place[2] = 'backend';
    c.v.attach(c.scene);
    expect(c.calls).toEqual([['frontend', [0], [BOTTOM_SLOTS[1]]]]);
    const all = controller({ place: { 1: 'frontend' } });
    all.v.start('frontend');
    all.place[1] = 'security';
    all.v.attach(all.scene);
    expect(all.calls).toEqual([]);
    expect(all.v.running()).toEqual([]);
    expect(all.log).toEqual([]);
  });
  it('the app\'s controller sends back through the assignment store and keeps a pick of another skeleton', async () => {
    const { victory4 } = await import('../src/components/screen4/victory4');
    const { assignStore } = await import('../src/hooks/useCrewAssign');
    victory4.reset();
    assignStore.setState({ place: { 1: 'frontend', 2: 'frontend', 3: null, 4: null }, picked: 3 });
    victory4.noScene();
    victory4.start('frontend');
    expect(assignStore.getState()).toEqual({ place: { 1: null, 2: null, 3: null, 4: null }, picked: 3 });
    victory4.reset();
    assignStore.setState(INITIAL_ASSIGN);
  });
  it('a scene that never reports (6 s), or that ends (lost context, leaving Screen 4), sends back the rest', () => {
    const c = controller({ place: { 1: 'frontend', 2: 'frontend' } });
    c.v.attach(c.scene);
    c.v.start('frontend');
    c.v.landed(0);
    c.fire();
    expect(c.log).toEqual(['back 1', 'back 2']);
    const e = controller({ place: { 1: 'backend' } });
    e.v.attach(e.scene);
    e.v.start('backend');
    e.v.attach(null);
    expect(e.log).toEqual(['back 1']);
    expect(e.timers.size).toBe(0);
  });
  it('a skeleton the user moved to another window meanwhile stays there; a second start is ignored; an empty window does nothing', () => {
    const c = controller({ place: { 1: 'frontend', 2: 'frontend' } });
    c.v.attach(c.scene);
    c.v.start('frontend');
    c.v.start('frontend');
    expect(c.calls).toHaveLength(1);
    c.place[2] = 'backend';
    c.v.landed(1);
    c.v.landed(0);
    expect(c.log).toEqual(['back 1']);
    expect(c.place[2]).toBe('backend');
    c.v.start('security');
    expect(c.v.running()).toEqual([]);
    expect(c.calls).toHaveLength(1);
  });
});

describe('the spiders a sill shows (design 13.3, Q6)', () => {
  const counts = { frontend: 3, backend: 2, api_data: 0, security: 1 } as Record<AreaId, number>;
  const scan = {};
  it('a completed window shows none while its scan is the one it was completed on', () => {
    expect(spidersShown(counts, { frontend: { left: 1, scanRef: scan } }, scan, [])).toEqual({ ...counts, frontend: 0 });
  });
  it('a new scan brings them back; a window whose victory runs keeps them (the scene kills them)', () => {
    expect(spidersShown(counts, { frontend: { left: 1, scanRef: {} } }, scan, [])).toBe(counts);
    expect(spidersShown(counts, { frontend: { left: 1, scanRef: scan } }, scan, ['frontend'])).toBe(counts);
  });
  it('the same object when nothing changes', () => {
    expect(spidersShown(counts, {}, scan, [])).toBe(counts);
    expect(spidersShown(counts, { api_data: { left: 0, scanRef: scan } }, scan, [])).toBe(counts);
  });
});

describe('the window after its victory', () => {
  const place = SCREEN4_WINDOWS[0]!;
  const html = (lit: boolean, state: Parameters<typeof WindowBlock>[0]['state']) => renderToStaticMarkup(
    <WindowBlock place={place} lit={lit} line="Complete, 1 left" onOpen={() => undefined} onDim={() => undefined} onStop={() => undefined} onComplete={() => undefined} state={state} />,
  );
  it('unlit (its skeletons jumped down) it stays complete: the check, "Complete, 1 left", no Stop or Complete', () => {
    const m = html(false, { complete: true, left: 1 });
    expect(m).toContain('data-lit="false"');
    expect(m).toContain('data-mode="complete"');
    expect(m).toContain('s4-win-mark');
    expect(m).toContain('Complete, 1 left');
    expect(m).not.toContain('s4-win-actions');
  });
  it('an unlit stopped window shows no stopped mark (it forgets being stopped when its last skeleton leaves)', () => {
    expect(html(false, 'stopped')).not.toContain('data-mode');
  });
  it('the CSS keeps an unlit complete window dim', () => {
    const css = read('src/styles/screen4.css');
    const i = css.indexOf(".s4-win[data-lit='false'][data-mode='complete'] .s4-win-img {");
    expect(i).toBeGreaterThan(0);
    expect(css.slice(i, css.indexOf('}', i))).toContain('brightness(0.72)');
  });
});

// ---- the scene, with the real models ----
const lease = vi.hoisted(() => ({ released: 0 }));
const fake = vi.hoisted(() => {
  const canvas = { style: {} as Record<string, string>, setAttribute: () => undefined, addEventListener: () => undefined, removeEventListener: () => undefined };
  const renderer = {
    toneMapping: 0, toneMappingExposure: 1, renders: 0,
    info: { render: { calls: 0, triangles: 0 }, memory: { geometries: 0, textures: 0 } },
    setPixelRatio: () => undefined, setSize: () => undefined, render() { this.renders++; },
  };
  return { canvas, renderer };
});
vi.mock('../src/three/sharedRenderer', () => ({
  acquireRenderer: () => ({ renderer: fake.renderer, canvas: fake.canvas, active: true, release: () => { lease.released++; } }),
  peekRenderer: () => null,
  hasWebGL: () => false,
}));
let queued: ((ts: number) => void) | null = null;
let now = 0;
function tickFor(seconds: number, each?: () => void) {
  const end = now + seconds * 1000;
  while (now < end) { now += 34; const f = queued; queued = null; f?.(now); each?.(); }
}

async function kit(): Promise<CrewKit> {
  const p = await import('../src/three/crewPrep');
  const s = new AbortController().signal;
  await p.loadSkeletonModel(s); await p.loadRig('general', s); await p.loadRig('movement', s); await p.loadSpider(s);
  return p.takeCrewKit()!;
}

async function sceneWith(assign: AssignState, spiders: Record<AreaId, number>, reduced = false) {
  const { createCrewScene } = await import('../src/three/crewScene');
  const k = await kit();
  const landed: number[] = [];
  let a = assign;
  const handle = createCrewScene({ appendChild: () => undefined, dataset: {} } as unknown as HTMLElement, k, {
    emergeVisit: false, reduced,
    view: () => ({ w: 1376, h: 768, map: bgMap(1376, 768) }),
    homes: () => ([1, 2, 3, 4] as const).map((id) => { const h = homeOf(a, id); return { x: h.x, y: h.y, onSill: a.place[id] !== null }; }),
    drag: () => null, picked: () => null, spiders: () => spiders,
    onBox: () => undefined, onLost: () => undefined,
    onVictoryLanded: (i) => { landed.push(i); a = { ...a, place: { ...a.place, [(i + 1) as SkeletonId]: null } }; },
  });
  return { k, handle, landed };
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

beforeAll(() => {
  stubCrewAssets();
  vi.spyOn(performance, 'now').mockReturnValue(0);
  vi.stubGlobal('window', {
    innerWidth: 1376, innerHeight: 768, devicePixelRatio: 1,
    matchMedia: (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined }),
    addEventListener: () => undefined, removeEventListener: () => undefined,
  });
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('requestAnimationFrame', (f: (ts: number) => void) => { queued = f; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { queued = null; });
});
afterEach(() => { queued = null; });
afterAll(() => restoreCrewAssets());

const ON_FRONT: AssignState = { ...INITIAL_ASSIGN, place: { 1: 'frontend', 2: 'frontend', 3: null, 4: null } };
const SPIDERS = { frontend: 4, backend: 2, api_data: 0, security: 0 } as Record<AreaId, number>;

describe('the victory in the Screen 4 scene', () => {
  it('each landing is reported once and kills its share of that sill\'s spiders; the others keep theirs', async () => {
    const s = await sceneWith(ON_FRONT, SPIDERS);
    tickFor(1);
    expect(s.handle.info()).toMatchObject({ victories: 0, sillSpiders: { frontend: 4, backend: 2 } });
    s.handle.victory('frontend', [0, 1], [BOTTOM_SLOTS[1], BOTTOM_SLOTS[2]]);
    expect(s.handle.info().victories).toBe(1);
    // Before the first landing nothing has died.
    tickFor(1.5);
    expect(s.landed).toEqual([]);
    expect(s.handle.info().sillSpiders.frontend).toBe(4);
    const alive: number[] = [];
    tickFor(2.5, () => { if (s.landed.length > alive.length) alive.push(s.handle.info().sillSpiders.frontend); });
    expect(s.landed).toEqual([0, 1]);
    expect(alive).toEqual([2, 0]); // half at the first landing, the rest at the last
    expect(s.handle.info().sillSpiders.backend).toBe(2);
    // The dead burn out and shrink; then the window lets its sill go.
    tickFor(2.5);
    expect(s.handle.info().victories).toBe(0);
    // The screen still asks for 4 here (a skeleton placed again, or a new scan with the same count): they come back
    // alive, crawling, on the next frame.
    tickFor(0.1);
    expect(s.handle.info().sillSpiders).toMatchObject({ frontend: 4, backend: 2 });
    s.handle.dispose();
  });
  it('a sill whose window is complete (the screen asks for 0) is empty once its dead are gone', async () => {
    const counts = { ...SPIDERS };
    const s = await sceneWith(ON_FRONT, counts);
    tickFor(1);
    s.handle.victory('frontend', [0, 1], [BOTTOM_SLOTS[1], BOTTOM_SLOTS[2]]);
    counts.frontend = 0; // completed: spidersShown hides them once the victory ends
    tickFor(7);
    expect(s.handle.info()).toMatchObject({ victories: 0, sillSpiders: { frontend: 0, backend: 2 } });
    s.handle.dispose();
  });
  it('a skeleton not on its way to that sill is reported at once (nothing to play)', async () => {
    const s = await sceneWith({ ...INITIAL_ASSIGN, place: { 1: 'frontend', 2: null, 3: null, 4: null } }, SPIDERS);
    tickFor(1);
    s.handle.victory('frontend', [0, 3], [BOTTOM_SLOTS[1], BOTTOM_SLOTS[4]]);
    expect(s.landed).toEqual([3]);
    s.handle.dispose();
  });
  it('stays inside the draw-call and triangle budgets during a victory with every sill full', async () => {
    const full = { frontend: 8, backend: 8, api_data: 8, security: 8 } as Record<AreaId, number>;
    const s = await sceneWith({ ...INITIAL_ASSIGN, place: { 1: 'frontend', 2: 'frontend', 3: 'frontend', 4: 'frontend' } }, full);
    tickFor(0.5);
    s.handle.victory('frontend', [0, 1, 2, 3], [560, 650, 740, 830]);
    tickFor(1.5);
    const { draws, tris } = drawn(s.k.scene);
    expect(draws).toBeLessThanOrEqual(SCREEN4_3D.drawCallBudget);
    expect(tris).toBeLessThanOrEqual(SCREEN4_3D.triangleBudget);
    s.handle.dispose();
  });
  it('pure: the spiders each landing kills (the last one takes the rest)', async () => {
    const { spidersPerLanding } = await import('../src/three/crewScene');
    expect(spidersPerLanding(8, 4)).toBe(2);
    expect(spidersPerLanding(3, 2)).toBe(2);
    expect(spidersPerLanding(1, 1)).toBe(1);
    expect(spidersPerLanding(5, 1)).toBe(5);
    expect(spidersPerLanding(0, 3)).toBe(0);
  });
});

describe('the hookup (source checks)', () => {
  const s4 = read('src/components/screen4/Screen4.tsx');
  it('Complete on a window completes it, says so, then plays its victory', () => {
    expect(s4).toContain('onComplete={(area) => { onComplete(area); announce(`${areaLabel(area)} is complete.`); victory4.start(area); }}');
  });
  it('arriving from a Screen 5 victory plays it once and consumes the flag at once', () => {
    expect(s4).toContain('const won = victoryOf(shellStore.getState());');
    expect(s4).toContain('for (const a of won) victory4.start(a);');
    expect(s4).toContain('shellActions.consumeVictory();');
  });
  it('the scene reports its handle and the landings to the controller; the sills hide a completed window\'s spiders', () => {
    expect(s4).toContain('onHandle: (h) => victory4.attach(h),');
    expect(s4).toContain('onVictoryLanded: (i) => victory4.landed(i),');
    expect(s4).toContain('spidersShown(windowData(s).spiders, areaCrewStore.getState().completed, s.scan.result ?? null, victory4.running())');
  });
  it('Screen 5 leaves with its window\'s victory; its plain Back does not', () => {
    const s5 = read('src/components/screen5/Screen5.tsx');
    expect(s5).toContain('back: () => leave(() => shellActions.backToSkeleton([area])),');
    expect(s5).toContain('const back = () => leave(() => shellActions.backToSkeleton());');
  });
  it('the scene effect reports only real handle changes (StrictMode\'s first mount never ends a victory)', () => {
    expect(read('src/components/screen4/crewSceneEffect.ts')).toContain('const setHandle = (h: H | null) => { if (h === handle) return; handle = h; deps.onHandle?.(h); };');
  });
  it('no emoji in the new files', () => {
    for (const f of ['src/components/screen4/victory4.ts', 'src/three/skeletonDirector.ts', 'src/three/crewScene.ts']) expect(read(f)).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
