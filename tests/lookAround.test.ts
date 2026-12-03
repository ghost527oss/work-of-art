// @node: F17.8
// The waiting skeletons' look-around: left, right, up toward the windows, back to centre, again; each look eases over
// 0.6 s with seeded gaps of 2.5 to 4 s; the first comes 1 to 2.5 s after it stops; picking, dragging, walking and
// reduced motion stop it.
import { describe, expect, it } from 'vitest';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { initialStates, lookAt, stepDirector, type Home } from '../src/three/skeletonDirector';

const L = SCREEN4_3D.look;
const STEP = 0.01;

/** The looks the schedule holds, in order, with the time each hold starts. */
function holds(seed: number, untilS: number): Array<{ at: number; yaw: number; pitch: number }> {
  const out: Array<{ at: number; yaw: number; pitch: number }> = [];
  let prev = lookAt(0, seed);
  let moving = false;
  for (let t = STEP; t <= untilS; t += STEP) {
    const l = lookAt(t, seed);
    const same = Math.abs(l.yaw - prev.yaw) < 1e-9 && Math.abs(l.pitch - prev.pitch) < 1e-9;
    if (!same) moving = true;
    else if (moving) { moving = false; out.push({ at: t - STEP, yaw: l.yaw, pitch: l.pitch }); }
    prev = l;
  }
  return out;
}

describe('the schedule', () => {
  it('starts facing front and keeps the order left, right, up, centre', () => {
    expect(lookAt(0, 101)).toEqual({ yaw: 0, pitch: 0 });
    const h = holds(101, 40);
    expect(h.length).toBeGreaterThanOrEqual(8);
    const kinds = h.map((x) => (x.yaw === -L.yaw ? 'left' : x.yaw === L.yaw ? 'right' : x.pitch === L.up ? 'up' : x.yaw === 0 && x.pitch === 0 ? 'centre' : '?'));
    expect(kinds.slice(0, 8)).toEqual(['left', 'right', 'up', 'centre', 'left', 'right', 'up', 'centre']);
  });
  it('the first look starts 1 to 2.5 s after waiting begins', () => {
    for (const seed of [101, 138, 175, 212, 9, 77]) {
      let t = 0;
      while (lookAt(t, seed).yaw === 0 && lookAt(t, seed).pitch === 0) t += STEP;
      expect(t).toBeGreaterThanOrEqual(1 - STEP);
      expect(t).toBeLessThanOrEqual(2.5 + STEP);
    }
  });
  it('each look eases over 0.6 s and the gaps between looks are 2.5 to 4 s', () => {
    for (const seed of [101, 138, 175, 212]) {
      const h = holds(seed, 60);
      for (let k = 1; k < h.length; k++) {
        const between = h[k]!.at - h[k - 1]!.at; // one gap plus one 0.6 s ease
        expect(between).toBeGreaterThanOrEqual(L.easeS + L.gapMinS - 2 * STEP);
        expect(between).toBeLessThanOrEqual(L.easeS + L.gapMaxS + 2 * STEP);
      }
    }
  });
  it('is seeded: the same seed repeats, the four skeletons have different timings', () => {
    expect(holds(101, 20)).toEqual(holds(101, 20));
    const seeds = initialStates([1, 2, 3, 4].map(() => ({ x: 0, y: 0, onSill: false })), false, false).map((s) => s.seed);
    expect(new Set(seeds).size).toBe(4);
    const firsts = seeds.map((s) => holds(s, 10)[0]!.at.toFixed(2));
    expect(new Set(firsts).size).toBeGreaterThan(1);
  });
});

describe('in the director', () => {
  const HOMES: Home[] = [560, 650, 740, 830].map((x) => ({ x, y: 742, onSill: false }));
  const run = (frames: number, picked: number | null, drag: { index: number; x: number; y: number } | null = null, reduced = false, states = initialStates(HOMES, false, reduced)) => {
    for (let k = 0; k < frames; k++) stepDirector(states, { dt: 1 / 30, ms: k * 33, emergeVisit: false, reduced, homes: HOMES, drag, picked, path: null });
    return states;
  };
  it('a waiting skeleton looks around after a few seconds', () => {
    const s = run(30 * 8, null);
    expect(s.some((x) => x.lookYaw !== 0 || x.lookPitch !== 0)).toBe(true);
    expect(s.every((x) => x.phase === 'idle')).toBe(true);
  });
  it('picking stops it (faces front) and the schedule starts again after the pick', () => {
    const states = run(30 * 8, null);
    run(1, 0, null, false, states);
    expect(states[0]).toMatchObject({ lookYaw: 0, lookPitch: 0, wait: 0 });
    run(30 * 6, 0, null, false, states);
    expect(states[0]).toMatchObject({ lookYaw: 0, lookPitch: 0, wait: 0 });
    run(15, null, null, false, states);
    expect(states[0]!.wait).toBeCloseTo(0.5, 5);
    expect(states[0]).toMatchObject({ lookYaw: 0, lookPitch: 0 }); // the first look is at least 1 s away
  });
  it('dragging stops it', () => {
    const states = run(30 * 8, null);
    run(1, null, { index: 1, x: 500, y: 500 }, false, states);
    expect(states[1]).toMatchObject({ phase: 'drag', lookYaw: 0, lookPitch: 0 });
  });
  it('reduced motion: never looks around', () => {
    const s = run(30 * 20, null, null, true);
    expect(s.every((x) => x.lookYaw === 0 && x.lookPitch === 0)).toBe(true);
  });
  it('a skeleton on a sill does not look around', () => {
    const homes = HOMES.map((h, i) => (i === 0 ? { x: 400, y: 260, onSill: true } : h));
    const states = initialStates(homes, false, false);
    for (let k = 0; k < 30 * 10; k++) stepDirector(states, { dt: 1 / 30, ms: k * 33, emergeVisit: false, reduced: false, homes, drag: null, picked: null, path: null });
    expect(states[0]).toMatchObject({ phase: 'sill', lookYaw: 0, lookPitch: 0 });
  });
});
