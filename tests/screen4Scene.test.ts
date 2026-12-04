// @node: F17.9
// The Screen 4 scene loop, run in Node with the real kits (portal, skeletons, spiders from the shipped files), a fake
// renderer lease and a hand-driven animation clock. Checks: one lease; pixel ratio 1.25 the whole time (no bloom since
// Phase 5 D3); the black floor (D2) and the lava lights that spike as each skeleton comes out (D3); at most 30 drawn
// frames a second; nothing drawn while the tab is hidden; the watcher never animates; the draw-call and triangle
// budgets; context loss; and dispose (every listener, the kit, the lease, once). Plus source checks on the hookup.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AnimationMixer, MeshBasicMaterial, type Mesh, type Object3D, type PointLight } from 'three';
import type { BloomHandle } from '../src/three/bloomControl';
import { bgMap } from '../src/components/screen4/bgMap';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import type { CrewKit } from '../src/three/crewPrep';
import type { Home } from '../src/three/skeletonDirector';
import type { AreaId } from '../src/store/shellView';
import { restoreCrewAssets, stubCrewAssets } from './helpers/crewAssets';

// ---- the fake lease ----
type Listener = (e: { preventDefault(): void }) => void;
const lease = vi.hoisted(() => ({ acquired: [] as string[], released: 0, revoke: null as null | (() => void), peek: false }));
const fakeCounters = vi.hoisted(() => ({ resets: 0 }));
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
    ratios: [] as number[], renders: 0, direct: 0,
    info: { autoReset: true, reset() { fakeCounters.resets++; }, render: { calls: 0, triangles: 0 }, memory: { geometries: 3, textures: 2 } },
    setPixelRatio(r: number) { this.ratios.push(r); },
    setSize: () => undefined,
    render() { this.renders++; this.direct++; },
    compiled: [] as Array<{ lights: number; toneMapping: number }>,
    compileAsync(scene: { traverse(f: (o: { isLight?: boolean }) => void): void }) {
      let lights = 0;
      scene.traverse((o) => { if (o.isLight) lights++; });
      this.compiled.push({ lights, toneMapping: this.toneMapping });
      return Promise.resolve();
    },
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

// ---- the kit ----
async function freshKit(): Promise<CrewKit> {
  const p = await import('../src/three/crewPrep');
  const s = new AbortController().signal;
  await p.loadPortal(s); await p.loadSkeletonModel(s); await p.loadRig('general', s); await p.loadRig('movement', s); await p.loadSpider(s);
  return p.takeCrewKit()!;
}
function fakeBloom() {
  let gone = false;
  const b = { renderer: fake.renderer as unknown, renders: 0, disposals: 0, calls: [] as Array<[number, number, number]>, fail: false, warm: () => undefined,
    render(w: number, h: number, r: number) { if (b.fail) throw new Error('composer failed'); b.renders++; b.calls.push([w, h, r]); fake.renderer.renders++; },
    dispose() { if (!gone) { gone = true; b.disposals++; } }, get disposed() { return gone; } };
  return b as typeof b & BloomHandle;
}

const VIEW = { w: 1376, h: 768, map: bgMap(1376, 768) };
const HOMES: Home[] = [560, 650, 740, 830].map((x) => ({ x, y: 742, onSill: false }));
const NO_SPIDERS: Record<AreaId, number> = { frontend: 0, backend: 0, api_data: 0, security: 0 };

async function start(o: { emergeVisit: boolean; spiders?: Record<AreaId, number>; homes?: Home[]; staleBloom?: boolean; noBloom?: boolean; failBloom?: boolean }) {
  const { createCrewScene } = await import('../src/three/crewScene');
  const kit = await freshKit();
  const bloom = fakeBloom();
  if (o.staleBloom) (bloom as { renderer: unknown }).renderer = {}; // a renderer that is not the lease's
  if (o.failBloom) bloom.fail = true;
  kit.bloom = o.noBloom ? null : bloom;
  const host = { appendChild: vi.fn(), dataset: {} as Record<string, string> } as unknown as HTMLElement;
  const boxes: Array<Array<unknown>> = [[], [], [], []];
  const lost: string[] = [];
  const handle = createCrewScene(host, kit, {
    emergeVisit: o.emergeVisit, reduced: false,
    view: () => VIEW, homes: () => o.homes ?? HOMES, drag: () => null, picked: () => null,
    spiders: () => o.spiders ?? NO_SPIDERS,
    onBox: (i, b) => boxes[i]!.push(b), onLost: (w) => lost.push(w),
  });
  return { kit, bloom, host, handle, boxes, lost };
}

beforeAll(() => { stubCrewAssets(); vi.spyOn(performance, 'now').mockReturnValue(0); stubWindow(); });
afterEach(() => { fake.renderer.ratios.length = 0; fake.renderer.renders = 0; fake.renderer.direct = 0; fakeCounters.resets = 0; fake.renderer.info.autoReset = true; lease.acquired.length = 0; lease.released = 0; doc.hidden = false; queued = null; });
afterAll(() => restoreCrewAssets());

describe('the lease and the pixel ratio', () => {
  it('takes ONE lease named s4-canvas, puts the canvas in the host, and uses min(devicePixelRatio, 1.25)', async () => {
    const s = await start({ emergeVisit: false });
    expect(lease.acquired).toEqual(['s4-canvas']);
    expect(s.host.appendChild).toHaveBeenCalledWith(fake.canvas);
    expect(fake.renderer.ratios).toEqual([1.25]);
    s.handle.dispose();
    expect(lease.released).toBe(1);
  });
});

const lightOf = (kit: CrewKit, color: number) => { let found: PointLight | null = null; kit.scene.traverse((o) => { const l = o as PointLight; if (l.isPointLight && l.color.getHex() === color) found = l; }); return found as PointLight | null; };

describe('Unreal Bloom, on the whole time (Phase 5)', () => {
  it('every drawn frame goes through the bloom at pixel ratio 1.25, on an emergence visit and on a return visit; nothing is drawn directly', async () => {
    for (const emergeVisit of [true, false]) {
      const s = await start({ emergeVisit });
      const ds = (s.host as unknown as { dataset: Record<string, string> }).dataset;
      expect(ds.bloom).toBe('off'); // until the first frame
      for (let ts = 34; ts <= 9000; ts += 34) tick(ts);
      expect(s.bloom.renders).toBeGreaterThan(200);
      expect(fake.renderer.direct).toBe(0);
      expect(ds.bloom).toBe('on');
      expect(s.handle.info()).toMatchObject({ bloomOn: true });
      expect(new Set(s.bloom.calls.map((c) => c[2]))).toEqual(new Set([1.25]));
      expect(s.bloom.calls[0]!.slice(0, 2)).toEqual([VIEW.w, VIEW.h]);
      expect(fake.renderer.ratios).toEqual([1.25]); // the renderer never drops its ratio for the bloom
      expect(s.bloom.disposals).toBe(0); // not freed while the screen is up
      s.handle.dispose();
      expect(s.bloom.disposals).toBe(1);
      expect(ds.bloom).toBeUndefined();
      fake.renderer.ratios.length = 0; fake.renderer.renders = 0; fake.renderer.direct = 0;
    }
  });
  it('counts every pass of a frame: the info counters are reset once a frame, and the renderer\'s own auto reset is back after dispose', async () => {
    const s = await start({ emergeVisit: false });
    expect(fake.renderer.info.autoReset).toBe(false);
    tick(34); tick(68); tick(102);
    expect(fakeCounters.resets).toBeGreaterThanOrEqual(2);
    s.handle.dispose();
    expect(fake.renderer.info.autoReset).toBe(true);
  });
  it('a composer that throws is freed once and the frames draw directly from then on', async () => {
    const s = await start({ emergeVisit: false, failBloom: true });
    const ds = (s.host as unknown as { dataset: Record<string, string> }).dataset;
    for (let ts = 34; ts <= 1000; ts += 34) tick(ts);
    expect(s.bloom.disposals).toBe(1);
    expect(fake.renderer.direct).toBeGreaterThan(20);
    expect(ds.bloom).toBe('off');
    expect(s.handle.info()).toMatchObject({ bloomOn: false });
    s.handle.dispose();
    expect(s.bloom.disposals).toBe(1);
  });
  it('without a bloom (it could not be prepared) the frames draw directly', async () => {
    const s = await start({ emergeVisit: false, noBloom: true });
    for (let ts = 34; ts <= 500; ts += 34) tick(ts);
    expect(fake.renderer.direct).toBeGreaterThan(10);
    expect(s.handle.info()).toMatchObject({ bloomOn: false });
    s.handle.dispose();
  });
  it('a bloom prepared on a renderer that was since replaced is dropped at once, and the frames draw directly', async () => {
    const s = await start({ emergeVisit: true, staleBloom: true });
    expect(s.bloom.disposals).toBe(1);
    for (let ts = 34; ts <= 3000; ts += 34) tick(ts);
    expect(s.bloom.renders).toBe(0);
    expect(fake.renderer.direct).toBeGreaterThan(80);
    s.handle.dispose();
  });
  it('the scene module and the kit use the one bloom handle with the viewer\'s values', () => {
    expect(SCREEN4_3D.bloom).toEqual({ strength: 0.58, radius: 0.42, threshold: 0.72 });
    const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
    expect(read('src/three/crewPrep.ts')).toContain('createBloom(renderer, k.scene, k.camera)');
    expect(read('src/three/bloomControl.ts')).toContain('new UnrealBloomPass(new Vector2(32, 32), B.strength, B.radius, B.threshold)');
  });
});

describe('the black floor (Phase 5 D2)', () => {
  it('one solid black plane, far behind the portal and skeletons, from the ground band to the bottom edge', async () => {
    const s = await start({ emergeVisit: false });
    tick(34);
    const floors: Mesh[] = [];
    s.kit.scene.traverse((o) => { if (o.name === 'screen4-black-floor') floors.push(o as Mesh); });
    expect(floors).toHaveLength(1);
    const f = floors[0]!;
    const mat = f.material as MeshBasicMaterial;
    expect(mat.color.getHex()).toBe(0x000000);
    expect(f.position.z).toBeLessThan(-300 * VIEW.map.s * 0.99);
    // its top edge is the ground band's top (picture y 704) and it reaches past the bottom and both sides of the screen
    const top = f.position.y + f.scale.y / 2;
    const bottom = f.position.y - f.scale.y / 2;
    expect(bottom).toBeLessThan(-VIEW.h / 2);
    expect(f.scale.x).toBeGreaterThan(VIEW.w);
    const far = (1433 + 400 * VIEW.map.s) / 1433;
    expect(top).toBeCloseTo((VIEW.h / 2 - (VIEW.map.y + 704 * VIEW.map.s)) * far, -1);
    let geoFreed = 0, matFreed = 0;
    f.geometry.addEventListener('dispose', () => geoFreed++);
    mat.addEventListener('dispose', () => matFreed++);
    s.handle.dispose();
    expect([geoFreed, matFreed]).toEqual([1, 1]);
  });
});

describe('the lava lights (Phase 5 D3)', () => {
  it('the two warm lights glow at v 0.8, and flare to 1.2 as each skeleton comes out of the portal, then settle', async () => {
    const s = await start({ emergeVisit: true });
    const stair = lightOf(s.kit, 0xff4a0a)!;
    const lava = lightOf(s.kit, 0xff6a14)!;
    expect(stair).not.toBeNull();
    expect(lava).not.toBeNull();
    expect(stair.decay).toBe(1.5);
    expect(lava.decay).toBe(1.6);
    const seen: Array<[number, number]> = [];
    tick(34); // the first frame only starts the clock
    for (let ts = 68; ts <= 6000; ts += 34) { tick(ts); seen.push([ts, stair.intensity]); }
    const base = Math.min(...seen.map(([, v]) => v));
    const top = Math.max(...seen.map(([, v]) => v));
    expect(base).toBeGreaterThan(0);
    expect(top / base).toBeCloseTo(1.2 / 0.8, 1);
    // before the first skeleton (1000 ms) it rests; a spike follows each start; by 6 s it has settled
    expect(seen.filter(([ts]) => ts < 990).every(([, v]) => Math.abs(v - base) < 1e-6)).toBe(true);
    const spikeAt = (start: number) => seen.some(([ts, v]) => ts >= start && ts < start + 300 && v > base * 1.45);
    expect([1000, 1800, 2600, 3400].map(spikeAt)).toEqual([true, true, true, true]);
    expect(Math.abs(seen.at(-1)![1] - base)).toBeLessThan(1e-6);
    // in model units: intensity = base x v x k^decay, with k the portal's scale (picture px per model unit)
    const k = (SCREEN4_3D.portal.width * VIEW.map.s) / s.kit.portal!.modelWidth;
    expect(stair.intensity).toBeCloseTo(4.4 * 0.8 * Math.pow(k, 1.5), 3);
    expect(lava.intensity).toBeCloseTo(4.6 * 0.8 * Math.pow(k, 1.6), 3);
    expect(stair.distance).toBeCloseTo(6.5 * k, 6);
    expect(lava.distance).toBeCloseTo(6.2 * k, 6);
    s.handle.dispose();
  });
  it('a return visit never flares: the lights stay at v 0.8', async () => {
    const s = await start({ emergeVisit: false });
    const stair = lightOf(s.kit, 0xff4a0a)!;
    const seen = new Set<number>();
    tick(34);
    for (let ts = 68; ts <= 4000; ts += 34) { tick(ts); seen.add(+stair.intensity.toFixed(6)); }
    expect(seen.size).toBe(1);
    s.handle.dispose();
  });
});

describe('time edge cases', () => {
  it('time hidden before the first frame does not count: the emergence starts from the first shown frame', async () => {
    const s = await start({ emergeVisit: true });
    doc.hidden = true;
    for (let ts = 34; ts <= 5000; ts += 34) tick(ts);
    doc.hidden = false;
    const t0 = 5100;
    let firstShown = -1;
    for (let ts = t0; ts <= t0 + 2000; ts += 34) { tick(ts); if (firstShown < 0 && s.boxes[0]!.at(-1) !== null && s.boxes[0]!.length > 0) firstShown = ts - t0; }
    expect(firstShown).toBeGreaterThanOrEqual(1000);
    expect(firstShown).toBeLessThan(1000 + 3 * 34);
    s.handle.dispose();
  });
  it('dispose clears data-bloom and data-landed', async () => {
    const s = await start({ emergeVisit: true });
    for (let ts = 34; ts <= 1500; ts += 34) tick(ts);
    const ds = (s.host as unknown as { dataset: Record<string, string> }).dataset;
    expect(ds.landed).toBeDefined();
    expect(ds.bloom).toBe('on');
    for (const f of fake.listeners.get('webglcontextlost') ?? []) (f as Listener)({ preventDefault: () => undefined });
    s.handle.dispose();
    expect(ds.bloom).toBeUndefined();
    expect(ds.landed).toBeUndefined();
  });
});

describe('the "3D shaders" step (crewPrep.compileKit)', () => {
  it('compiles under Screen 4\'s seven lights (the five and the two lava lights) and ACES tone mapping, then gives the renderer its own tone mapping back', async () => {
    const p = await import('../src/three/crewPrep');
    const { CREW_TONE_MAPPING } = await import('../src/three/crewLights');
    const s = new AbortController().signal;
    await p.loadPortal(s); await p.loadSkeletonModel(s); await p.loadRig('general', s); await p.loadRig('movement', s); await p.loadSpider(s);
    const create = await import('../src/three/bloomControl');
    const made = vi.spyOn(create, 'createBloom').mockImplementation(() => fakeBloom());
    lease.peek = true;
    fake.renderer.toneMapping = 0;
    fake.renderer.compiled.length = 0;
    try { await p.compileKit(s); } finally { lease.peek = false; }
    expect(fake.renderer.compiled).toEqual([{ lights: 7, toneMapping: CREW_TONE_MAPPING }]);
    expect(fake.renderer.toneMapping).toBe(0);
    const k = p.takeCrewKit()!;
    expect(k.scene.children).toHaveLength(0);
    expect(made).toHaveBeenCalledTimes(1);
    expect(k.bloom).not.toBeNull();
    made.mockRestore();
    p.disposeCrewKit(k);
  });
});

describe('the frame budget', () => {
  it('draws at most 30 frames a second on a 60 Hz clock', async () => {
    const s = await start({ emergeVisit: false });
    for (let k = 1; k <= 120; k++) tick(k * (1000 / 60));
    expect(fake.renderer.renders).toBeGreaterThanOrEqual(58);
    expect(fake.renderer.renders).toBeLessThanOrEqual(60);
    s.handle.dispose();
  });
  it('draws nothing while the tab is hidden, and starts again cleanly when it shows', async () => {
    const s = await start({ emergeVisit: false });
    tick(34); tick(68);
    const before = fake.renderer.renders;
    doc.hidden = true;
    for (let ts = 100; ts < 3000; ts += 34) tick(ts);
    expect(fake.renderer.renders).toBe(before);
    doc.hidden = false;
    tick(3000); tick(3034);
    expect(fake.renderer.renders).toBe(before + 1);
    s.handle.dispose();
  });
  it('animates the 4 skeletons and the crawling spiders; the watcher never', async () => {
    const spy = vi.spyOn(AnimationMixer.prototype, 'update');
    const s = await start({ emergeVisit: false, spiders: { frontend: 2, backend: 1, api_data: 0, security: 0 } });
    tick(34);
    spy.mockClear();
    tick(68);
    expect(spy).toHaveBeenCalledTimes(4 + 3);
    spy.mockRestore();
    s.handle.dispose();
  });
  it('stays inside 100 draw calls and 200k triangles with every sill full (8 spiders on each)', async () => {
    const s = await start({ emergeVisit: false, spiders: { frontend: 8, backend: 8, api_data: 8, security: 8 } });
    tick(34); tick(68);
    let draws = 0, tris = 0;
    const shown = (o: Object3D) => { for (let p: Object3D | null = o; p; p = p.parent) if (!p.visible) return false; return true; };
    s.kit.scene.traverse((o) => {
      const m = o as Mesh & { isInstancedMesh?: boolean; count?: number };
      if (!m.isMesh || !shown(m)) return;
      draws++;
      const t = (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
      tris += m.isInstancedMesh ? t * (m.count ?? 0) : t;
    });
    expect(draws).toBeLessThanOrEqual(SCREEN4_3D.drawCallBudget);
    expect(tris).toBeLessThanOrEqual(SCREEN4_3D.triangleBudget);
    expect(draws).toBeGreaterThan(5 + 32); // portal, 32 crawlers, the watcher, skeletons, flames
    s.handle.dispose();
  });
});

describe('the skeleton buttons', () => {
  it('each visible skeleton writes its screen box every drawn frame; hidden ones and dispose write null', async () => {
    const s = await start({ emergeVisit: false });
    tick(34); tick(68);
    for (const b of s.boxes) expect(b.at(-1)).toMatchObject({ x: expect.any(Number), y: expect.any(Number), w: expect.any(Number), h: expect.any(Number) });
    s.handle.dispose();
    for (const b of s.boxes) expect(b.at(-1)).toBeNull();
  });
  it('on the emergence visit the skeletons are hidden (null box) until they step out', async () => {
    const s = await start({ emergeVisit: true });
    tick(34); tick(68);
    for (const b of s.boxes) expect(b.at(-1)).toBeNull();
    s.handle.dispose();
  });
});

describe('losing the GPU and disposing', () => {
  it('a lost context stops the loop and asks for the skull tray', async () => {
    const s = await start({ emergeVisit: false });
    tick(34);
    const prevent = vi.fn();
    for (const f of fake.listeners.get('webglcontextlost') ?? []) (f as Listener)({ preventDefault: prevent });
    expect(prevent).toHaveBeenCalled();
    expect(s.lost).toEqual(['the GPU context was lost']);
    expect(queued).toBeNull();
    s.handle.dispose();
  });
  it('another screen taking the canvas also ends the scene', async () => {
    const s = await start({ emergeVisit: false });
    lease.revoke?.();
    expect(s.lost).toEqual(['the 3D view was taken by another screen']);
    s.handle.dispose();
  });
  it('dispose removes every listener, frees the kit and the lease once, and logs scene_memory', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const s = await start({ emergeVisit: false });
    tick(34);
    const portalFree = vi.spyOn(s.kit.portal!, 'dispose');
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
    expect([portalFree.mock.calls.length, skelFree.mock.calls.length, spiderFree.mock.calls.length]).toEqual([1, 1, 1]);
    expect(s.bloom.disposals).toBe(1);
    expect(lease.released).toBe(1);
    expect(s.kit.scene.children).toHaveLength(0);
    expect(info.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith('[screen4] scene_memory before'))).toHaveLength(1);
    info.mockRestore();
  });
});

describe('the Screen 4 hookup (source checks)', () => {
  const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
  it('Screen 4 loads three.js only through dynamic import and hands the lifecycle to crewSceneEffect (tested on its own)', () => {
    const src = read('src/components/screen4/Screen4.tsx');
    // Type-only imports are erased; no value import may pull three.js into the Screen 4 chunk.
    expect(src).not.toMatch(/^import (?!type )[^;]*from '(?:three|\.\.\/\.\.\/three\/[^']+)';/m);
    expect(src).toContain("import('../../three/crewScene')");
    expect(src).toContain("import('../../three/crewPrep')");
    expect(src).toContain('return startCrewSceneEffect(el, setMode, {');
    expect(src).toContain("emergeVisit: screen4Ui.getState().arrivedFrom === 'studio'");
    expect(src).toContain('started: () => setArrivedFrom(null)');
  });
  it('the 3D layer sits over the windows and under the skeleton buttons; Stop and Complete rise above both', () => {
    const css = read('src/styles/screen4.css');
    const rule = (sel: string) => { const i = css.indexOf(`${sel} {`); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };
    expect(rule('.s4-3d')).toContain('z-index: 3');
    expect(rule('.s4-3d')).toContain('pointer-events: none');
    expect(rule('.s4-hits')).toContain('z-index: 4');
    expect(rule('.s4-win-actions')).toContain('z-index: 6');
    expect(rule('.s4-windows')).not.toContain('z-index');
    for (const a of ['frontend', 'backend', 'api_data', 'security']) {
      expect(css).toContain(`.s4-root:has(.s4-skel[data-area='${a}']:is(:hover, :focus-visible)) .s4-win[data-area='${a}'][data-lit='true'] .s4-win-actions`);
    }
  });
  it('the sill-skeleton rules lift and fade only without reduced motion', () => {
    const css = read('src/styles/screen4.css');
    const i = css.indexOf('@media (prefers-reduced-motion: no-preference) {');
    expect(i).toBeGreaterThan(0);
    const block = css.slice(i, css.indexOf('\n}\n', i));
    expect(block).toContain('margin-top: -6px');
    expect(block).toContain('transition: opacity 140ms ease-out, visibility 0s');
    // Outside that block the :has() rules only show the controls.
    const outside = css.replace(block, '');
    const rules = [...outside.matchAll(/\.s4-root:has\([^{]+\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(0);
    for (const m of rules) expect(m[1]).not.toMatch(/margin-top|transition/);
  });
  it('a sill skeleton button names its window in data-area (so hovering it keeps that window\'s controls)', () => {
    expect(read('src/components/screen4/SkeletonHits.tsx')).toContain('data-area={assign.place[id] ?? undefined}');
  });
  it('the scene module has no emoji and caps the frame rate and pixel ratio from the limits', () => {
    const src = read('src/three/crewScene.ts');
    expect(src).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(src).toContain('const FRAME_MS = 1000 / S3.maxFps;');
    expect(src).toContain('S3.maxPixelRatio');
    expect(SCREEN4_3D).toMatchObject({ maxFps: 30, maxPixelRatio: 1.25, drawCallBudget: 100, triangleBudget: 200_000 });
  });
});
