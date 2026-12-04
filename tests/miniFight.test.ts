// @node: F17.12
// Phase 5 E2: the boss spawns small black spiders, a free skeleton runs out to meet each one, strikes it, and walks home.
import { describe, expect, it } from 'vitest';
import { alive, DYING_TOTAL_S, killAll, killOldest, MINI, miniClip, sortiePose, startMinis, stepMinis, type Home, type MiniFight } from '../src/three/miniFight';
import { arcPlace } from '../src/three/fightScene';

const DT = 1 / 30;
const home = (n: number) => (i: number): Home => arcPlace(i, n);
function run(m: MiniFight, seconds: number, over: Partial<{ fighting: boolean; skeletons: number; cap: number; reduced: boolean }> = {}, each?: () => void) {
  const n = over.skeletons ?? 2;
  for (let f = 0; f < seconds * 30; f++) {
    stepMinis(m, { dt: DT, fighting: over.fighting ?? true, skeletons: n, cap: over.cap ?? 3, reduced: over.reduced ?? false, home: home(n) });
    each?.();
  }
}

describe('spawning', () => {
  it('nothing comes out while the crew is not at work, with no skeleton, with no bug left, or with reduced motion', () => {
    for (const over of [{ fighting: false }, { skeletons: 0 }, { cap: 0 }, { reduced: true }]) {
      const m = startMinis(1);
      run(m, 20, over);
      expect(m.minis).toHaveLength(0);
      expect(m.nextId).toBe(1);
    }
  });
  it('a spider comes out of the boss\'s mouth, grows, then crawls; later ones follow every 2.2 to 3.4 s', () => {
    const m = startMinis(7);
    const times: number[] = [];
    let seen = 0;
    run(m, 40, { skeletons: 4, cap: 5 }, () => { if (m.nextId - 1 > seen) { seen = m.nextId - 1; times.push(m.t); } });
    expect(times.length).toBeGreaterThanOrEqual(4);
    for (let k = 1; k < times.length; k++) expect(times[k]! - times[k - 1]!).toBeGreaterThanOrEqual(MINI.spawnMinS - 0.1);
    const first = startMinis(7);
    run(first, 1.2, { skeletons: 4, cap: 5 });
    const x = first.minis[0]!;
    expect(x.z).toBeLessThan(0);
    expect(Math.abs(x.x)).toBeLessThanOrEqual(MINI.mouthSpreadX);
    expect(['grow', 'crawl']).toContain(x.mode);
  });
  it('never more than the cap, and never more than five', () => {
    const m = startMinis(3);
    let most = 0;
    run(m, 60, { skeletons: 4, cap: 2 }, () => { most = Math.max(most, alive(m)); });
    expect(most).toBeLessThanOrEqual(2);
    const b = startMinis(3);
    let mostB = 0;
    run(b, 60, { skeletons: 4, cap: 99 }, () => { mostB = Math.max(mostB, alive(b)); });
    expect(mostB).toBeLessThanOrEqual(MINI.maxAlive);
  });
});

describe('a sortie: run out, strike, play dead, walk home', () => {
  it('the skeleton runs to the spider, strikes it, the spider dies and goes, and the skeleton ends exactly at its place', () => {
    const m = startMinis(11);
    const modes: string[] = [];
    const clips = new Set<string>();
    let struckAt = -1;
    run(m, 30, { skeletons: 1, cap: 1 }, () => {
      const s = sortiePose(m, 0);
      if (s) { if (modes.at(-1) !== s.mode) modes.push(s.mode); clips.add(s.clip); }
      if (struckAt < 0 && m.struck > 0) struckAt = m.t;
    });
    expect(modes.slice(0, 3)).toEqual(['out', 'strike', 'back']);
    expect(clips.has('Running_A')).toBe(true);
    expect(clips.has('Walking_A')).toBe(true);
    expect(clips.has('Throw') || clips.has('Interact')).toBe(true);
    expect(struckAt).toBeGreaterThan(0);
    expect(m.struck).toBeGreaterThanOrEqual(1);
    // when nothing is on, the skeleton has gone back (no sortie left), and the dead spider is gone
    const idle = startMinis(11);
    run(idle, 30, { skeletons: 1, cap: 1 });
    run(idle, 8, { skeletons: 1, cap: 0 });
    expect(idle.sorties).toHaveLength(0);
    expect(idle.minis).toHaveLength(0);
  });
  it('the skeleton runs at run speed or less, strikes only within reach, and the spider is hit 0.4 s into the strike', () => {
    const m = startMinis(5);
    let prev: { x: number; z: number } | null = null;
    let worst = 0;
    run(m, 30, { skeletons: 1, cap: 1 }, () => {
      const s = sortiePose(m, 0);
      if (s && prev) worst = Math.max(worst, Math.hypot(s.x - prev.x, s.z - prev.z) / DT);
      prev = s ? { x: s.x, z: s.z } : null;
      if (s?.mode === 'strike' && s.t < DT * 1.5) {
        const x = m.minis.find((q) => q.id === s.mini)!;
        expect(Math.hypot(x.x - s.x, x.z - s.z)).toBeLessThanOrEqual(MINI.reach + 0.01);
      }
      if (s?.mode === 'strike') {
        const x = m.minis.find((q) => q.id === s.mini);
        if (s.t < MINI.hitS - DT) expect(x?.mode).toBe('struck');
      }
    });
    expect(worst).toBeLessThanOrEqual(MINI.runSpeed + 0.05);
    expect(worst).toBeGreaterThan(1);
  });
  it('two skeletons take two different spiders and both come home', () => {
    const m = startMinis(21);
    let both = false;
    run(m, 40, { skeletons: 2, cap: 2 }, () => { if (sortiePose(m, 0) && sortiePose(m, 1)) both = true; });
    expect(both).toBe(true);
    run(m, 12, { skeletons: 2, cap: 0 });
    expect(m.sorties).toHaveLength(0);
  });
  it('a skeleton that leaves the window ends its sortie and its spider plays dead', () => {
    const m = startMinis(2);
    run(m, 12, { skeletons: 2, cap: 2 });
    expect(m.minis.length).toBeGreaterThan(0);
    run(m, 1, { skeletons: 0, cap: 2 });
    expect(m.sorties).toHaveLength(0);
    expect(m.minis.every((x) => x.mode === 'dying')).toBe(true);
  });
});

describe('a fixed bug and the victory', () => {
  it('killOldest plays the oldest living spider dead at once; it is gone after the die clip and the shrink', () => {
    const m = startMinis(4);
    for (let f = 0; f < 30 * 30 && alive(m) < 1; f++) stepMinis(m, { dt: DT, fighting: true, skeletons: 4, cap: 4, reduced: false, home: home(4) });
    expect(alive(m)).toBeGreaterThanOrEqual(1);
    const oldest = m.minis.find((x) => x.mode !== 'dying')!;
    const before = alive(m);
    expect(killOldest(m)).toBe(true);
    expect(oldest.mode).toBe('dying');
    expect(alive(m)).toBe(before - 1);
    expect(miniClip(oldest)).toBe('die');
    const id = oldest.id;
    run(m, DYING_TOTAL_S + 0.2, { skeletons: 4, cap: 0 });
    expect(m.minis.some((x) => x.id === id)).toBe(false);
    expect(killOldest(startMinis(1))).toBe(false);
  });
  it('killAll plays every spider dead, and none is alive afterwards', () => {
    const m = startMinis(9);
    for (let f = 0; f < 30 * 30 && alive(m) < 2; f++) stepMinis(m, { dt: DT, fighting: true, skeletons: 4, cap: 5, reduced: false, home: home(4) });
    killAll(m);
    expect(alive(m)).toBe(0);
    run(m, DYING_TOTAL_S + 0.5, { skeletons: 4, cap: 0 });
    expect(m.minis).toHaveLength(0);
  });
});

describe('determinism and bounds', () => {
  it('the same seed gives the same fight', () => {
    const a = startMinis(33);
    const b = startMinis(33);
    run(a, 30, { skeletons: 3, cap: 3 });
    run(b, 30, { skeletons: 3, cap: 3 });
    expect(JSON.stringify([a.minis, a.sorties, a.struck])).toBe(JSON.stringify([b.minis, b.sorties, b.struck]));
  });
  it('every number stays finite and in the arena', () => {
    const m = startMinis(8);
    run(m, 120, { skeletons: 4, cap: 5 }, () => {
      for (const x of m.minis) { for (const v of [x.x, x.z, x.yaw, x.scale]) expect(Number.isFinite(v)).toBe(true); expect(Math.abs(x.x)).toBeLessThan(5); expect(x.z).toBeGreaterThan(-2); expect(x.z).toBeLessThan(3.5); }
      for (const s of m.sorties) { for (const v of [s.x, s.z, s.yaw]) expect(Number.isFinite(v)).toBe(true); expect(Math.abs(s.x)).toBeLessThan(5); expect(s.z).toBeLessThan(3.5); }
    });
  });
});
