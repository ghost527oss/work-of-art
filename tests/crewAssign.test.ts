// @node: F17.6
// Where the skeletons stand: assign, send back, pick, lit windows, and refusals that return the same state.
import { describe, expect, it } from 'vitest';
import { ASSIGN_REASONS, assign, cancelPick, countOn, INITIAL_ASSIGN, litAreas, onWindow, pick, sendBack, type AssignState } from '../src/store/crewAssign';

const s0 = INITIAL_ASSIGN;

describe('assignments', () => {
  it('a placed skeleton lights its window; several can share one; each is on one window at a time', () => {
    let s = assign(s0, 2, 'security').state;
    expect(litAreas(s)).toEqual(['security']);
    s = assign(s, 3, 'security').state;
    expect(onWindow(s, 'security')).toEqual([2, 3]);
    s = assign(s, 2, 'frontend').state;
    expect(s.place).toEqual({ 1: null, 2: 'frontend', 3: 'security', 4: null });
    expect(litAreas(s)).toEqual(['frontend', 'security']);
    expect(countOn(s, 'security')).toBe(1);
  });
  it('placing ends a pick; placing on the same window again changes nothing', () => {
    const picked = pick(s0, 1);
    const s = assign(picked, 1, 'backend').state;
    expect(s.picked).toBeNull();
    expect(assign(s, 1, 'backend').state).toBe(s);
  });
  it('sending back clears the place; a skeleton at the bottom stays the same object', () => {
    const s = assign(s0, 4, 'api_data').state;
    expect(sendBack(s, 4).state.place[4]).toBeNull();
    expect(sendBack(s0, 4).state).toBe(s0);
  });
  it('pick toggles; cancel ends it; cancel without a pick keeps the object', () => {
    const p = pick(s0, 3);
    expect(p.picked).toBe(3);
    expect(pick(p, 3).picked).toBeNull();
    expect(pick(p, 1).picked).toBe(1);
    expect(cancelPick(p).picked).toBeNull();
    expect(cancelPick(s0)).toBe(s0);
  });
});

describe('refusals return the same state with a plain reason', () => {
  const s: AssignState = assign(s0, 1, 'frontend').state;
  it('the last skeleton cannot leave a window the run covers', () => {
    const r = sendBack(s, 1, ['frontend']);
    expect(r).toEqual({ state: s, reason: ASSIGN_REASONS.stopRunFirst });
    expect(r.reason).toBe('Stop the run first');
    expect(assign(s, 1, 'backend', ['frontend']).state).toBe(s);
  });
  it('one of several may leave (the window stays lit)', () => {
    const two = assign(s, 2, 'frontend').state;
    expect(sendBack(two, 1, ['frontend']).reason).toBeNull();
  });
  it('an unknown skeleton or window is refused', () => {
    expect(assign(s0, 9 as never, 'frontend')).toEqual({ state: s0, reason: ASSIGN_REASONS.unknown });
    expect(assign(s0, 1, 'kitchen' as never).state).toBe(s0);
  });
});
