// @node: F17.13
// The Screen 4 window victory in the skeleton director, stepped at 30 fps: step out onto the sill's front lip
// (Walking_A, 0.4 s), stand tall looking down (Idle_B, 0.6 s, head pitch -0.35), jump down to its own bottom slot
// 0.25 s after the one before (Jump_Start, Jump_Idle on an arc, Jump_Land), land on the ground band, report it for one
// frame, then walk home. Plus: a skeleton still climbing steps out once on its sill; a new home or a drag cancels a
// victory that has not started; reduced motion lands at once.
import { describe, expect, it } from 'vitest';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { BOTTOM_SLOTS, GROUND_FEET_Y } from '../src/components/screen4/crewSlots';
import { GROUND_Z, initialStates, leapSeconds, startVictory4, stepDirector, type Home, type SkelState } from '../src/three/skeletonDirector';

const V = SCREEN4_3D.victory;
const DT = 1 / 30;
const FRAME_W = 188;
const SILL_Y = 297;
const onSill = (x: number): Home => ({ x, y: SILL_Y, onSill: true });
const bottom = (id: 1 | 2 | 3 | 4): Home => ({ x: BOTTOM_SLOTS[id], y: GROUND_FEET_Y, onSill: false });

interface Frame { t: number; phase: string; clip: string; x: number; y: number; z: number; pitch: number; landed: boolean }

function world(homes: Home[], reduced = false) {
  const states = initialStates(homes, false, reduced);
  let ms = 0;
  const trace: Frame[][] = homes.map(() => []);
  const step = (n: number, hs: Home[] = homes) => {
    for (let k = 0; k < n; k++) {
      ms += DT * 1000;
      stepDirector(states, { dt: DT, ms, emergeVisit: false, reduced, homes: hs, drag: null, picked: null, path: null });
      states.forEach((s, i) => trace[i]!.push({ t: ms / 1000, phase: s.phase, clip: s.clip, x: s.x, y: s.y, z: s.z, pitch: s.lookPitch, landed: s.vLanded }));
    }
  };
  return { states, step, trace, get ms() { return ms; } };
}
const firstAt = (tr: Frame[], phase: string) => tr.find((f) => f.phase === phase)!;

describe('the window victory (design 13.2)', () => {
  it('steps out toward the camera onto the sill lip, stands looking down, then jumps to its own bottom slot', () => {
    const w = world([onSill(560), bottom(2), bottom(3), bottom(4)]);
    w.step(2);
    const s = w.states[0]!;
    expect(s.phase).toBe('sill');
    const t0 = w.ms / 1000;
    expect(startVictory4(s, 0, FRAME_W, BOTTOM_SLOTS[1])).toBe(true);
    w.step(Math.round(3 / DT));
    const tr = w.trace[0]!.filter((f) => f.t > t0);
    const out = firstAt(tr, 'stepOut');
    expect(out.clip).toBe('Walking_A');
    const stand = firstAt(tr, 'stand');
    expect(Math.abs(stand.t - t0 - V.stepOutS)).toBeLessThanOrEqual(2 * DT + 1e-9);
    // On the lip: forward toward the camera and a little lower, never off the sill.
    expect(stand.z - GROUND_Z).toBeCloseTo(V.stepOutShare * FRAME_W, 0);
    expect(stand.y - SILL_Y).toBeCloseTo(V.stepDownShare * FRAME_W, 0);
    expect(stand.x).toBe(560);
    const standing = tr.filter((f) => f.phase === 'stand');
    expect(standing.every((f) => f.clip === 'Idle_B')).toBe(true);
    expect(standing.at(-1)!.pitch).toBeCloseTo(V.headPitch, 5);
    expect(Math.max(...standing.map((f) => f.pitch))).toBeLessThanOrEqual(0); // looking down, never up
    const leap = firstAt(tr, 'leap');
    expect(Math.abs(leap.t - stand.t - V.standS)).toBeLessThanOrEqual(2 * DT + 1e-9);
    // The jump: Jump_Start, then Jump_Idle in the air (above the start for a moment), then Jump_Land.
    const air = tr.filter((f) => f.phase === 'leap');
    const clips = air.map((f) => f.clip).filter((c, i, a) => c !== a[i - 1]);
    expect(clips).toEqual(['Jump_Start', 'Jump_Idle', 'Jump_Land']);
    expect(Math.min(...air.map((f) => f.y))).toBeLessThan(stand.y);
    expect(air.at(-1)!.t - leap.t).toBeCloseTo(leapSeconds(BOTTOM_SLOTS[1] - 560), 1);
    // Lands on the ground band at its slot, reports it for exactly one frame.
    const landed = tr.filter((f) => f.landed);
    expect(landed).toHaveLength(1);
    expect(landed[0]!).toMatchObject({ phase: 'idle', clip: 'Idle_A', y: GROUND_FEET_Y, z: GROUND_Z });
    expect(landed[0]!.x).toBeCloseTo(BOTTOM_SLOTS[1], 5);
  });
  it('the skeletons of one window jump 0.25 s apart, in the order given', () => {
    const xs = [540, 590, 640];
    const w = world([onSill(xs[0]!), onSill(xs[1]!), onSill(xs[2]!), bottom(4)]);
    w.step(2);
    [0, 1, 2].forEach((i) => startVictory4(w.states[i]!, i, FRAME_W, BOTTOM_SLOTS[(i + 1) as 1 | 2 | 3]));
    w.step(Math.round(4 / DT));
    const leaps = [0, 1, 2].map((i) => firstAt(w.trace[i]!, 'leap').t);
    expect(leaps[1]! - leaps[0]!).toBeCloseTo(V.gapS, 1);
    expect(leaps[2]! - leaps[1]!).toBeCloseTo(V.gapS, 1);
    // All step out and stand together.
    const outs = [0, 1, 2].map((i) => firstAt(w.trace[i]!, 'stepOut').t);
    expect(new Set(outs.map((t) => t.toFixed(3))).size).toBe(1);
  });
  it('after landing it walks to its home (sent back) or climbs back up (if it was not)', () => {
    const w = world([onSill(560), bottom(2), bottom(3), bottom(4)]);
    w.step(2);
    startVictory4(w.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1]);
    for (let k = 0; k < 200 && !w.states[0]!.vLanded; k++) w.step(1);
    expect(w.states[0]!.phase).toBe('idle');
    // Sent back: its home is now its bottom slot (where it already landed): it stays there, idle.
    w.step(30, [bottom(1), bottom(2), bottom(3), bottom(4)]);
    expect(w.states[0]!).toMatchObject({ phase: 'idle', x: BOTTOM_SLOTS[1], y: GROUND_FEET_Y });
    const again = world([onSill(560), bottom(2), bottom(3), bottom(4)]);
    again.step(2);
    startVictory4(again.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1]);
    again.step(Math.round(2.6 / DT));
    again.step(Math.round(6 / DT));
    expect(again.states[0]!.phase).toBe('sill'); // never sent back: it walked under the window and climbed back
  });
  it('a home change while it stands or jumps does not cut the jump short', () => {
    const w = world([onSill(560), bottom(2), bottom(3), bottom(4)]);
    w.step(2);
    startVictory4(w.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1]);
    w.step(Math.round(0.7 / DT)); // standing
    expect(w.states[0]!.phase).toBe('stand');
    w.step(Math.round(2.4 / DT), [bottom(1), bottom(2), bottom(3), bottom(4)]);
    expect(w.trace[0]!.some((f) => f.landed)).toBe(true);
    expect(w.trace[0]!.some((f) => f.phase === 'drop')).toBe(false);
  });
  it('one still climbing to its sill steps out once it stands there; a new home before that cancels it', () => {
    const w = world([bottom(1), bottom(2), bottom(3), bottom(4)]);
    w.step(2, [onSill(560), bottom(2), bottom(3), bottom(4)]);
    expect(['walk', 'climb']).toContain(w.states[0]!.phase);
    expect(startVictory4(w.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1])).toBe(true);
    w.step(Math.round(8 / DT), [onSill(560), bottom(2), bottom(3), bottom(4)]);
    expect(w.trace[0]!.some((f) => f.phase === 'stepOut')).toBe(true);
    const c = world([bottom(1), bottom(2), bottom(3), bottom(4)]);
    c.step(2, [onSill(560), bottom(2), bottom(3), bottom(4)]);
    startVictory4(c.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1]);
    c.step(4, [bottom(1), bottom(2), bottom(3), bottom(4)]);
    expect(c.states[0]!.vOrder).toBe(-1);
    c.step(Math.round(6 / DT), [bottom(1), bottom(2), bottom(3), bottom(4)]);
    expect(c.trace[0]!.some((f) => f.phase === 'stepOut')).toBe(false);
  });
  it('one waiting at the bottom (not on its way to a sill) has nothing to play; a second start is ignored', () => {
    const w = world([bottom(1), bottom(2), bottom(3), bottom(4)]);
    w.step(2);
    expect(startVictory4(w.states[0]!, 0, FRAME_W)).toBe(false);
    const v = world([onSill(560), bottom(2), bottom(3), bottom(4)]);
    v.step(2);
    expect(startVictory4(v.states[0]!, 0, FRAME_W)).toBe(true);
    v.step(3);
    expect(startVictory4(v.states[0]!, 2, FRAME_W)).toBe(false);
    expect(v.states[0]!.vOrder).toBe(0);
  });
  it('a drag takes it out of the victory', () => {
    const w = world([onSill(560), bottom(2), bottom(3), bottom(4)]);
    w.step(2);
    startVictory4(w.states[0]!, 0, FRAME_W);
    stepDirector(w.states, { dt: DT, ms: 2000, emergeVisit: false, reduced: false, homes: [onSill(560), bottom(2), bottom(3), bottom(4)], drag: { index: 0, x: 400, y: 400 }, picked: null, path: null });
    expect(w.states[0]!).toMatchObject({ phase: 'drag', vOrder: -1 });
  });
  it('reduced motion: it lands at once on its slot and reports it', () => {
    const w = world([onSill(560), bottom(2), bottom(3), bottom(4)], true);
    w.step(1);
    startVictory4(w.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1]);
    w.step(1);
    const s: SkelState = w.states[0]!;
    expect(s).toMatchObject({ phase: 'idle', x: BOTTOM_SLOTS[1], y: GROUND_FEET_Y, vLanded: true, vOrder: -1 });
    w.step(1, [bottom(1), bottom(2), bottom(3), bottom(4)]);
    expect(s).toMatchObject({ phase: 'idle', x: BOTTOM_SLOTS[1], vLanded: false });
    // Not sent back: it goes back onto its sill at once.
    const k = world([onSill(560), bottom(2), bottom(3), bottom(4)], true);
    k.step(1);
    startVictory4(k.states[0]!, 0, FRAME_W, BOTTOM_SLOTS[1]);
    k.step(2);
    expect(k.states[0]!).toMatchObject({ phase: 'sill', x: 560, y: SILL_Y });
  });
  it('leapSeconds: 1 s straight down, a little longer sideways, at most 1.5 s', () => {
    expect(leapSeconds(0)).toBe(V.leapS);
    expect(leapSeconds(240)).toBeCloseTo(V.leapS + 0.2, 6);
    expect(leapSeconds(-5000)).toBe(V.leapS + 0.5);
  });
});
