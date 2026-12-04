// @node: F17.8
// The emergence and the timed bloom, stepped with a fixed 30 fps clock: skeletons come out at 1000, 1800, 2600 and
// 3400 ms; bloom is off before 1000 ms, on from 1000 ms until the fourth has landed, then off; never on a return
// visit or with reduced motion.
import { describe, expect, it } from 'vitest';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { bloomWanted } from '../src/three/bloomControl';
import { emergeStartMs, GROUND_Z, groundY, initialStates, jumpClip, stepDirector, type Home, type PortalPath, type SkelState } from '../src/three/skeletonDirector';
import { BOTTOM_SLOTS, GROUND_FEET_Y } from '../src/components/screen4/crewSlots';

const DT = 1 / 30;
const PATH: PortalPath = { door: { x: 228, y: 600, z: -50 }, step: { x: 236, y: 640, z: 0 }, ground: { x: 300, y: 742, z: 40 } };
const HOMES: Home[] = ([1, 2, 3, 4] as const).map((id) => ({ x: BOTTOM_SLOTS[id], y: GROUND_FEET_Y, onSill: false }));

function run(opts: { emergeVisit: boolean; reduced: boolean; untilMs: number; path?: PortalPath | null; homes?: Home[] }) {
  const homes = opts.homes ?? HOMES;
  const states = initialStates(homes, opts.emergeVisit, opts.reduced);
  const frames: Array<{ ms: number; landed: number; bloom: boolean; phases: string[] }> = [];
  for (let f = 0; f * DT * 1000 <= opts.untilMs; f++) {
    const ms = f * DT * 1000;
    const landed = stepDirector(states, { dt: DT, ms, emergeVisit: opts.emergeVisit, reduced: opts.reduced, homes, drag: null, picked: null, path: opts.path === undefined ? PATH : opts.path });
    frames.push({ ms, landed, bloom: bloomWanted({ ms, landed, emergeVisit: opts.emergeVisit, reduced: opts.reduced }), phases: states.map((s) => s.phase) });
  }
  return { states, frames };
}

describe('the start times', () => {
  it('are 1000, 1800, 2600 and 3400 ms', () => {
    expect([0, 1, 2, 3].map(emergeStartMs)).toEqual([1000, 1800, 2600, 3400]);
    expect(SCREEN4_3D.bloom.startMs).toBe(1000);
    expect(SCREEN4_3D.emerge.gapMs).toBe(800);
  });
  it('each skeleton leaves "hidden" on the first frame at or after its start', () => {
    const { frames } = run({ emergeVisit: true, reduced: false, untilMs: 4000 });
    for (let i = 0; i < 4; i++) {
      const first = frames.find((f) => f.phases[i] !== 'hidden')!;
      expect(first.ms).toBeGreaterThanOrEqual(emergeStartMs(i));
      expect(first.ms).toBeLessThan(emergeStartMs(i) + DT * 1000 + 0.001);
      expect(first.phases[i]).toBe('door');
    }
  });
  it('the path is door, step, stairs, walk, then waiting (idle) at its own slot', () => {
    const { states, frames } = run({ emergeVisit: true, reduced: false, untilMs: 12000 });
    for (let i = 0; i < 4; i++) {
      const seen = frames.map((f) => f.phases[i]).filter((p, k, a) => p !== a[k - 1]);
      expect(seen).toEqual(['hidden', 'door', 'step', 'stairs', 'walk', 'idle']);
    }
    for (let i = 0; i < 4; i++) {
      expect(states[i]).toMatchObject({ phase: 'idle', x: HOMES[i]!.x, y: HOMES[i]!.y, z: GROUND_Z, clip: 'Idle_A', scale: 1 });
    }
  });
});

describe('the timed bloom', () => {
  it('is off before 1000 ms, on from 1000 ms while fewer than four have landed, and off for good after', () => {
    const { frames } = run({ emergeVisit: true, reduced: false, untilMs: 12000 });
    for (const f of frames.filter((x) => x.ms < 1000)) expect(f.bloom).toBe(false);
    const allLanded = frames.find((f) => f.landed === 4)!;
    expect(allLanded.ms).toBeGreaterThan(emergeStartMs(3));
    for (const f of frames.filter((x) => x.ms >= 1000 && x.ms < allLanded.ms)) expect(f.bloom).toBe(true);
    for (const f of frames.filter((x) => x.ms >= allLanded.ms)) expect(f.bloom).toBe(false);
    // landed only ever grows
    for (let k = 1; k < frames.length; k++) expect(frames[k]!.landed).toBeGreaterThanOrEqual(frames[k - 1]!.landed);
  });
  it('the fourth lands about 1.6 s after it starts (door 0.45 + step 0.35 + stairs 0.9)', () => {
    const { frames } = run({ emergeVisit: true, reduced: false, untilMs: 8000 });
    const t = frames.find((f) => f.landed === 4)!.ms;
    expect(t).toBeGreaterThan(emergeStartMs(3) + 1600);
    expect(t).toBeLessThan(emergeStartMs(3) + 1800);
  });
  it('is never on for a return visit: everyone starts in place and has landed', () => {
    const homes: Home[] = [{ x: 400, y: 260, onSill: true }, ...HOMES.slice(1)];
    const { frames, states } = run({ emergeVisit: false, reduced: false, untilMs: 5000, homes });
    expect(frames.every((f) => !f.bloom && f.landed === 4)).toBe(true);
    expect(states[0]).toMatchObject({ phase: 'sill', clip: 'Idle_B' });
    expect(states[1]).toMatchObject({ phase: 'idle', clip: 'Idle_A' });
  });
  it('is never on with reduced motion: no emergence at all', () => {
    const s = initialStates(HOMES, true, true);
    expect(s.map((x) => x.phase)).toEqual(['idle', 'idle', 'idle', 'idle']);
    const { frames } = run({ emergeVisit: true, reduced: true, untilMs: 5000 });
    expect(frames.every((f) => !f.bloom && f.landed === 4)).toBe(true);
  });
  it('without a portal the hidden skeletons go straight home on the first frame', () => {
    const { frames } = run({ emergeVisit: true, reduced: false, untilMs: 100, path: null });
    expect(frames[0]!.phases).toEqual(['idle', 'idle', 'idle', 'idle']);
    expect(frames[0]!.landed).toBe(4);
  });
  it('bloomWanted is a plain rule', () => {
    const base = { ms: 1500, landed: 1, emergeVisit: true, reduced: false };
    expect(bloomWanted(base)).toBe(true);
    expect(bloomWanted({ ...base, ms: 999 })).toBe(false);
    expect(bloomWanted({ ...base, ms: 1000 })).toBe(true);
    expect(bloomWanted({ ...base, landed: 4 })).toBe(false);
    expect(bloomWanted({ ...base, emergeVisit: false })).toBe(false);
    expect(bloomWanted({ ...base, reduced: true })).toBe(false);
  });
});

describe('placing, sending back, dragging (the director)', () => {
  const step = (states: SkelState[], homes: Home[], n: number, extra: Partial<{ drag: { index: number; x: number; y: number } | null; reduced: boolean }> = {}) => {
    for (let k = 0; k < n; k++) stepDirector(states, { dt: DT, ms: 10000 + k * 33, emergeVisit: false, reduced: extra.reduced ?? false, homes, drag: extra.drag ?? null, picked: null, path: PATH });
  };
  it('placed on a window: walks under it, jumps up, stands on the sill with Idle_B; sent back: drops and walks home', () => {
    const homes = HOMES.map((h) => ({ ...h }));
    const states = initialStates(homes, false, false);
    homes[1] = { x: 590, y: 300, onSill: true };
    const seen: string[] = [];
    for (let k = 0; k < 300; k++) { step(states, homes, 1); if (seen[seen.length - 1] !== states[1]!.phase) seen.push(states[1]!.phase); }
    expect(seen).toEqual(['walk', 'climb', 'sill']);
    expect(states[1]).toMatchObject({ x: 590, y: 300, clip: 'Idle_B' });
    homes[1] = HOMES[1]!;
    const back: string[] = [];
    for (let k = 0; k < 300; k++) { step(states, homes, 1); if (back[back.length - 1] !== states[1]!.phase) back.push(states[1]!.phase); }
    expect(back).toEqual(['drop', 'walk', 'idle']);
    expect(states[1]).toMatchObject({ x: HOMES[1]!.x, y: groundY() });
  });
  it('dragged: hangs under the pointer with Jump_Idle; released over a sill: climbs onto it', () => {
    const homes = HOMES.map((h) => ({ ...h }));
    const states = initialStates(homes, false, false);
    step(states, homes, 3, { drag: { index: 2, x: 700, y: 400 } });
    expect(states[2]).toMatchObject({ phase: 'drag', x: 700, y: 430, clip: 'Jump_Idle' });
    homes[2] = { x: 760, y: 320, onSill: true };
    step(states, homes, 1);
    expect(states[2]!.phase).toBe('climb');
    step(states, homes, 60);
    expect(states[2]).toMatchObject({ phase: 'sill', x: 760, y: 320 });
  });
  it('reduced motion: a move ends at once in its final place', () => {
    const homes = HOMES.map((h) => ({ ...h }));
    const states = initialStates(homes, false, true);
    homes[0] = { x: 400, y: 260, onSill: true };
    step(states, homes, 1, { reduced: true });
    expect(states[0]).toMatchObject({ phase: 'sill', x: 400, y: 260, clip: 'Idle_B' });
  });
  it('reduced motion turned on mid-emergence: every skeleton is at once in its final place, not frozen on the path', () => {
    const states = initialStates(HOMES, true, false);
    for (let f = 0; f * 33 <= 2200; f++) stepDirector(states, { dt: DT, ms: f * 33, emergeVisit: true, reduced: false, homes: HOMES, drag: null, picked: null, path: PATH });
    expect(states.map((s) => s.phase)).not.toEqual(['idle', 'idle', 'idle', 'idle']);
    const landed = stepDirector(states, { dt: DT, ms: 2233, emergeVisit: true, reduced: true, homes: HOMES, drag: null, picked: null, path: PATH });
    expect(landed).toBe(4);
    for (let i = 0; i < 4; i++) expect(states[i]).toMatchObject({ phase: 'idle', x: HOMES[i]!.x, y: HOMES[i]!.y, z: GROUND_Z, scale: 1, clip: 'Idle_A' });
  });
  it('jump clips: crouch for 0.25 s, air, land for the last 0.3 s', () => {
    expect(jumpClip(0.1, 0.9)).toBe('Jump_Start');
    expect(jumpClip(0.4, 0.9)).toBe('Jump_Idle');
    expect(jumpClip(0.7, 0.9)).toBe('Jump_Land');
  });
});
