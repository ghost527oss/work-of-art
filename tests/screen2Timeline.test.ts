// @node: F17.2
// Pins the Screen 2 finish rule (5 s stand, 3 s wait for the warrior, 9 s leap safety, 20 s stuck limit,
// reduced motion and no WebGL) before LoadingStreet's loop moves into the shared stage hook, and checks
// that Loading A and B use the same rule with no minimum stand.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DARK_MS, FINISH_SAFETY_MS, MIN_STAND_MS, STUCK_MS, WAIT_FOR_WARRIOR_MS, finishStep, leapAllowed, stoodLongEnough, type FinishInput, type StandInput,
} from '../src/components/screen2/streetTimeline';

const stand = (o: Partial<StandInput>): boolean =>
  stoodLongEnough({ now: 0, reduced: false, warriorState: 'ready', hasWarrior: true, shownAt: 1, standSince: 0, minStandMs: MIN_STAND_MS, ...o });
const finish = (o: Partial<FinishInput>) =>
  finishStep({ now: 0, allDone: true, readyAt: 0, reduced: false, warriorState: 'ready', hasWarrior: true, stood: false, leapDone: false, leapAt: 0, ...o });

describe('Screen 2 numbers (unchanged)', () => {
  it('keeps the constants Screen 2 has always used', () => {
    expect([DARK_MS, WAIT_FOR_WARRIOR_MS, MIN_STAND_MS, FINISH_SAFETY_MS, STUCK_MS]).toEqual([420, 3000, 5000, 9000, 20000]);
  });
});

describe('stoodLongEnough', () => {
  it('with a warrior: counts from when he reached the middle, at least 5 s', () => {
    expect(stand({ now: 9000, standSince: 0 })).toBe(false); // not arrived yet
    expect(stand({ now: 6999, standSince: 2000 })).toBe(false);
    expect(stand({ now: 7000, standSince: 2000 })).toBe(true);
  });
  it('reduced motion, no WebGL, or a warrior still loading: counts from when the screen was shown', () => {
    for (const o of [{ reduced: true }, { warriorState: 'none' as const }, { warriorState: 'loading' as const, hasWarrior: false }]) {
      expect(stand({ ...o, shownAt: 100, now: 5099 })).toBe(false);
      expect(stand({ ...o, shownAt: 100, now: 5100 })).toBe(true);
    }
  });
  it('Loading A and B (no minimum): he still has to reach the middle first', () => {
    expect(stand({ minStandMs: 0, now: 50, standSince: 0 })).toBe(false);
    expect(stand({ minStandMs: 0, now: 50, standSince: 40 })).toBe(true);
    expect(stand({ minStandMs: 0, warriorState: 'none', shownAt: 10, now: 10 })).toBe(true);
  });
});

describe('finishStep', () => {
  it('work not done: nothing happens and readyAt resets', () => {
    expect(finish({ allDone: false, readyAt: 50, now: 99999, leapDone: true })).toEqual({ readyAt: 0, dark: false });
  });
  it('remembers when the work was first seen done', () => {
    expect(finish({ now: 700 }).readyAt).toBe(700);
    expect(finish({ now: 900, readyAt: 700 }).readyAt).toBe(700);
  });
  it('reduced motion or no WebGL: fade once he has stood long enough', () => {
    expect(finish({ reduced: true, stood: false }).dark).toBe(false);
    expect(finish({ reduced: true, stood: true }).dark).toBe(true);
    expect(finish({ warriorState: 'none', stood: true }).dark).toBe(true);
  });
  it('the warrior never arrives: wait 3 s, then fade once the stand time is over', () => {
    const base = { warriorState: 'loading' as const, hasWarrior: false, readyAt: 1000 };
    expect(finish({ ...base, now: 1000 + WAIT_FOR_WARRIOR_MS, stood: true }).dark).toBe(false);
    expect(finish({ ...base, now: 1001 + WAIT_FOR_WARRIOR_MS, stood: false }).dark).toBe(false);
    expect(finish({ ...base, now: 1001 + WAIT_FOR_WARRIOR_MS, stood: true }).dark).toBe(true);
  });
  it('with the warrior: fade when the leap is done, or 9 s after the leap was allowed, or 20 s after the work was done', () => {
    expect(finish({ leapDone: true }).dark).toBe(true);
    expect(finish({ now: 500 + FINISH_SAFETY_MS, readyAt: 1, leapAt: 500 }).dark).toBe(false);
    expect(finish({ now: 501 + FINISH_SAFETY_MS, readyAt: 1, leapAt: 500 }).dark).toBe(true);
    expect(finish({ now: 100 + STUCK_MS, readyAt: 100 }).dark).toBe(false);
    expect(finish({ now: 101 + STUCK_MS, readyAt: 100 }).dark).toBe(true);
  });
  it('the leap is asked for only when the work is done and he has stood long enough', () => {
    expect(leapAllowed(true, true)).toBe(true);
    expect(leapAllowed(false, true)).toBe(false);
    expect(leapAllowed(true, false)).toBe(false);
  });
});

describe('who uses the rule', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it('Screen 2 passes its 5 s stand; Loading A and B pass 0', () => {
    expect(read('src/components/screen2/LoadingStreet.tsx')).toMatch(/minStandMs:\s*MIN_STAND_MS/);
    expect(read('src/components/loading/TransitionLoading.tsx')).toMatch(/minStandMs:\s*0\b/);
  });
  it('the stage hook decides only through the pure rule', () => {
    const hook = read('src/components/screen2/useStreetStage.ts');
    for (const fn of ['stoodLongEnough(', 'finishStep(', 'leapAllowed(']) expect(hook).toContain(fn);
    expect(hook).not.toMatch(/WAIT_FOR_WARRIOR_MS\s*=|STUCK_MS\s*=/);
  });
});
