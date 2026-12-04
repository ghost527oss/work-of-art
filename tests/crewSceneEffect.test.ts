// @node: F17.9
// Who owns the 3D kit while Screen 4 starts and stops (crewSceneEffect.ts), with fake chunks and fake timers:
// the normal start; a screen gone before the kit is taken (freed on the next task); React StrictMode's
// mount-unmount-mount (the second run takes the kit, nothing is freed); no skeletons; a throwing start (the kit
// it took is freed, the tray stays); a lost context (tray); unmount after the start (the scene is disposed).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCrewSceneEffect, type CrewSceneDeps, type CrewSceneModules } from '../src/components/screen4/crewSceneEffect';
import type { CrewKit } from '../src/three/crewPrep';
import type { CrewSceneOptions } from '../src/three/crewScene';

const host = {} as HTMLElement;
const flush = async () => { for (let k = 0; k < 5; k++) await Promise.resolve(); };

function world(o: { kit?: Partial<CrewKit> | null; throws?: boolean } = {}) {
  let slot: CrewKit | null = o.kit === null ? null : ({ skeletons: {}, ...(o.kit ?? {}) } as unknown as CrewKit);
  const log: string[] = [];
  const disposedKits: CrewKit[] = [];
  const scenes: Array<{ disposed: number; onLost: (w: string) => void }> = [];
  let released = 0;
  const mods: CrewSceneModules = {
    takeCrewKit: () => { const k = slot; slot = null; return k; },
    disposeCrewKit: (k) => { disposedKits.push(k); },
    releaseCrewKit: () => { if (slot) { disposedKits.push(slot); slot = null; } released++; },
    createCrewScene: (_h, _k, opts) => {
      if (o.throws) throw new Error('no WebGL here');
      const s = { disposed: 0, onLost: opts.onLost };
      scenes.push(s);
      return { canvas: {} as HTMLCanvasElement, info: () => ({ calls: 0, triangles: 0, geometries: 0, textures: 0, bloomOn: false, landed: 0, victories: 0, sillSpiders: { frontend: 0, backend: 0, api_data: 0, security: 0 } }), victory: () => undefined, dispose: () => { s.disposed++; } };
    },
  };
  const modes: string[] = [];
  let started = 0;
  const deps: CrewSceneDeps = {
    load: () => Promise.resolve(mods),
    options: (_h, onLost) => ({ onLost } as unknown as CrewSceneOptions),
    started: () => { started++; },
    log: (m) => log.push(m),
  };
  return { deps, modes, setMode: (m: 'tray' | '3d') => modes.push(m), log, disposedKits, scenes, get slot() { return slot; }, get released() { return released; }, get started() { return started; } };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('startCrewSceneEffect', () => {
  it('takes the kit, starts the scene, switches to 3D, and marks the arrival used', async () => {
    const w = world();
    const stop = startCrewSceneEffect(host, w.setMode, w.deps);
    await flush();
    expect(w.scenes).toHaveLength(1);
    expect(w.modes).toEqual(['3d']);
    expect(w.started).toBe(1);
    expect(w.slot).toBeNull();
    stop();
    expect(w.scenes[0]!.disposed).toBe(1);
    await vi.runAllTimersAsync();
    expect(w.disposedKits).toEqual([]); // the scene owned it; nothing left in the slot
  });
  it('a screen gone before the kit is taken frees the kit on the next task', async () => {
    const w = world();
    const stop = startCrewSceneEffect(host, w.setMode, w.deps);
    stop();
    await flush();
    expect(w.slot).not.toBeNull(); // not yet: a StrictMode second run may still take it
    await vi.runAllTimersAsync();
    expect(w.slot).toBeNull();
    expect(w.disposedKits).toHaveLength(1);
    expect(w.scenes).toHaveLength(0);
    expect(w.modes).toEqual([]);
  });
  it('StrictMode (mount, unmount, mount): the second run takes the kit and nothing is freed', async () => {
    const w = world();
    const stop1 = startCrewSceneEffect(host, w.setMode, w.deps);
    stop1();
    const stop2 = startCrewSceneEffect(host, w.setMode, w.deps);
    await flush();
    await vi.runAllTimersAsync();
    expect(w.scenes).toHaveLength(1);
    expect(w.modes).toEqual(['3d']);
    expect(w.disposedKits).toEqual([]);
    stop2();
    expect(w.scenes[0]!.disposed).toBe(1);
  });
  it('a kit without skeletons is freed and the tray stays', async () => {
    const w = world({ kit: { skeletons: null } });
    const stop = startCrewSceneEffect(host, w.setMode, w.deps);
    await flush();
    stop();
    expect(w.disposedKits).toHaveLength(1);
    expect(w.modes).toEqual([]);
    expect(w.log.join('\n')).toContain('the 3D skeletons are not loaded');
  });
  it('a start that throws frees the kit it took and keeps the tray', async () => {
    const w = world({ throws: true });
    const stop = startCrewSceneEffect(host, w.setMode, w.deps);
    await flush();
    expect(w.disposedKits).toHaveLength(1);
    expect(w.modes).toEqual([]);
    expect(w.log.join('\n')).toContain('the 3D scene could not start (no WebGL here)');
    stop();
    await vi.runAllTimersAsync();
    expect(w.disposedKits).toHaveLength(1); // not twice
  });
  it('a lost context disposes the scene and goes back to the tray', async () => {
    const w = world();
    const stop = startCrewSceneEffect(host, w.setMode, w.deps);
    await flush();
    w.scenes[0]!.onLost('the GPU context was lost');
    expect(w.scenes[0]!.disposed).toBe(1);
    expect(w.modes).toEqual(['3d', 'tray']);
    stop();
    expect(w.scenes[0]!.disposed).toBe(1);
  });
  it('a failed chunk load is logged, not thrown', async () => {
    const w = world();
    w.deps.load = () => Promise.reject(new Error('offline'));
    const stop = startCrewSceneEffect(host, w.setMode, w.deps);
    await flush();
    stop();
    await vi.runAllTimersAsync();
    expect(w.log.join('\n')).toContain('the 3D scene could not start (offline)');
    expect(w.log.join('\n')).toContain('the 3D kit could not be freed (offline)');
  });
});

// @node: F17.12 The same effect serves the Screen 5 fight scene: its own slot, the handle passed back, its own words.
describe('startCrewSceneEffect per slot (Screen 5)', () => {
  it('after the scene took the kit, leaving never releases the slot (it may already hold the next visit\'s kit)', async () => {
    const w = world();
    const stop = startCrewSceneEffect(host, w.setMode, w.deps, 'screen5');
    await flush();
    stop();
    expect(w.scenes[0]!.disposed).toBe(1); // the scene frees the kit it owns
    // Loading B for another area may fill the slot before a late release would run: none is scheduled.
    await vi.runAllTimersAsync();
    expect(w.released).toBe(0);
  });
  it('mounts are counted per slot: a Screen 4 effect still mounted does not keep an untaken Screen 5 kit alive', async () => {
    const four = world();
    const five = world();
    const stop4 = startCrewSceneEffect(host, four.setMode, four.deps, 'screen4');
    const stop5 = startCrewSceneEffect(host, five.setMode, five.deps, 'screen5');
    stop5(); // gone before its kit was taken
    await flush();
    await vi.runAllTimersAsync();
    expect(five.released).toBe(1);
    expect(five.disposedKits).toHaveLength(1);
    expect(four.scenes).toHaveLength(1);
    stop4();
  });
  it('passes the running handle back, and null when it ends or is lost', async () => {
    const w = world();
    const handles: Array<unknown> = [];
    w.deps.onHandle = (h) => handles.push(h);
    const stop = startCrewSceneEffect(host, w.setMode, w.deps, 'screen5');
    await flush();
    expect(handles).toHaveLength(1);
    expect(handles[0]).toMatchObject({ dispose: expect.any(Function) });
    w.scenes[0]!.onLost('the GPU context was lost');
    expect(handles.at(-1)).toBeNull();
    stop();
    expect(handles.at(-1)).toBeNull();
  });
  it('uses the screen\'s own fallback words in the log', async () => {
    const w = world({ kit: { skeletons: null } });
    w.deps.fallback = 'Screen 5 shows the arena without 3D.';
    const stop = startCrewSceneEffect(host, w.setMode, w.deps, 'screen5');
    await flush();
    stop();
    expect(w.log.join('\n')).toContain('the 3D skeletons are not loaded; Screen 5 shows the arena without 3D.');
  });
});
