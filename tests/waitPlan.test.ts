// @node: F14.10
// planWait (3B-3, design 8): every rule, every boundary, hostile numbers, and determinism. Pure: no clock, no store.
import { describe, expect, it } from 'vitest';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { BUSY_NOTE, planWait, type WaitCounters, type WaitError } from '../src/engine/waitPlan';
import { CREW_NOTES } from '../src/store/crewRunState';

const NOW = 1_700_000_000_000;
const C0: WaitCounters = { waits: 0, runWaitSeconds: 0 };
const plan = (err: WaitError, counters: Partial<WaitCounters> = {}, now = NOW) => planWait(err, { ...C0, ...counters }, now);
const wait = (seconds: number, now = NOW) => ({ kind: 'wait', seconds, resumeAt: now + seconds * 1000 });

describe('the wait length', () => {
  it('waits exactly the seconds the server gave (Retry-After 7 is 7 s)', () => {
    expect(plan({ retryAfterSeconds: 7, limit: 'minute' })).toEqual(wait(7));
  });
  it('uses the default of 60 s when no wait was given', () => {
    expect(plan({})).toEqual(wait(60));
    expect(plan({ limit: 'minute' })).toEqual(wait(60));
    expect(CREW_RUN_LIMITS.defaultWaitSeconds).toBe(60);
  });
  it('never waits under the 5 s minimum (0, 1, 4 become 5; 5 stays 5; 6 stays 6)', () => {
    for (const n of [0, 1, 4]) expect(plan({ retryAfterSeconds: n })).toEqual(wait(5));
    expect(plan({ retryAfterSeconds: 5 })).toEqual(wait(5));
    expect(plan({ retryAfterSeconds: 6 })).toEqual(wait(6));
  });
  it('resumeAt is now + seconds * 1000 (a clock time, not a countdown)', () => {
    expect(plan({ retryAfterSeconds: 12 }, {}, 5_000)).toEqual({ kind: 'wait', seconds: 12, resumeAt: 17_000 });
  });
  it('rounds a fractional wait up to whole seconds', () => {
    expect(plan({ retryAfterSeconds: 7.2 })).toEqual(wait(8));
  });
});

describe('quota rules', () => {
  it('limit day is quota, whatever the wait', () => {
    expect(plan({ limit: 'day' })).toEqual({ kind: 'quota' });
    expect(plan({ retryAfterSeconds: 7, limit: 'day' })).toEqual({ kind: 'quota' });
    expect(plan({ retryAfterSeconds: 7, limit: 'day' }, { waits: 3 })).toEqual({ kind: 'quota' });
  });
  it('300 s is still a wait; 301 s is quota', () => {
    expect(plan({ retryAfterSeconds: 300 })).toEqual(wait(300));
    expect(plan({ retryAfterSeconds: 301 })).toEqual({ kind: 'quota' });
    expect(plan({ retryAfterSeconds: 400, limit: 'minute' })).toEqual({ kind: 'quota' });
  });
  it('a long wait is quota even when the item has used its waits (long beats the per-item cap)', () => {
    expect(plan({ retryAfterSeconds: 301 }, { waits: 3 })).toEqual({ kind: 'quota' });
  });
  it('the per-run total: 900 s is allowed, one more second is quota', () => {
    expect(plan({ retryAfterSeconds: 100 }, { runWaitSeconds: 800 })).toEqual(wait(100));
    expect(plan({ retryAfterSeconds: 101 }, { runWaitSeconds: 800 })).toEqual({ kind: 'quota' });
    expect(plan({ retryAfterSeconds: 5 }, { runWaitSeconds: 896 })).toEqual({ kind: 'quota' });
    expect(plan({ retryAfterSeconds: 5 }, { runWaitSeconds: 895 })).toEqual(wait(5));
    expect(plan({}, { runWaitSeconds: 900 })).toEqual({ kind: 'quota' });
  });
  it('limit unknown with no wait given and two waits used is quota; with a wait given it is a wait', () => {
    expect(plan({ limit: 'unknown' }, { waits: 1 })).toEqual(wait(60));
    expect(plan({ limit: 'unknown' }, { waits: 2 })).toEqual({ kind: 'quota' });
    expect(plan({ limit: 'unknown', retryAfterSeconds: 10 }, { waits: 2 })).toEqual(wait(10));
    expect(plan({}, { waits: 2 })).toEqual({ kind: 'quota' });
    expect(plan({ limit: 'minute' }, { waits: 2 })).toEqual(wait(60));
  });
});

describe('the per-item cap', () => {
  it('three waits are allowed (0, 1, 2 used); the fourth is a skip with the fixed phrase', () => {
    for (const waits of [0, 1, 2]) expect(plan({ retryAfterSeconds: 7, limit: 'minute' }, { waits }).kind).toBe('wait');
    expect(plan({ retryAfterSeconds: 7, limit: 'minute' }, { waits: 3 })).toEqual({ kind: 'skip', note: 'The free AI stayed busy.' });
    expect(plan({ retryAfterSeconds: 7, limit: 'minute' }, { waits: 9 }).kind).toBe('skip');
  });
  it('the phrase is the same words the item note uses', () => {
    expect(BUSY_NOTE).toBe(CREW_NOTES.skippedBusy);
  });
  it('the cap comes before the run total and before the unknown rule', () => {
    expect(plan({ retryAfterSeconds: 100 }, { waits: 3, runWaitSeconds: 850 }).kind).toBe('skip');
    expect(plan({ limit: 'unknown' }, { waits: 3 }).kind).toBe('skip');
  });
});

describe('hostile input', () => {
  const bad = [Number.NaN, -1, -1e9, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '7', '', null, {}, [], true] as unknown[];
  it('a wait that is not a finite, non-negative number is ignored (the default 60 s is used)', () => {
    for (const v of bad) {
      expect(plan({ retryAfterSeconds: v as number }), String(v)).toEqual(wait(60));
    }
  });
  it('a huge wait (1e12) is quota, not a timer', () => {
    expect(plan({ retryAfterSeconds: 1e12 })).toEqual({ kind: 'quota' });
    expect(plan({ retryAfterSeconds: Number.MAX_VALUE })).toEqual({ kind: 'quota' });
  });
  it('an unknown limit word is read as unknown, never as day', () => {
    expect(plan({ limit: 'DAY' as 'day' })).toEqual(wait(60));
    expect(plan({ limit: 'day ' as 'day' })).toEqual(wait(60));
    expect(plan({ limit: 5 as unknown as 'day' })).toEqual(wait(60));
    expect(plan({ limit: 'weekly' as unknown as 'day' }, { waits: 2 })).toEqual({ kind: 'quota' });
  });
  it('counters that are NaN, negative, or not numbers count as zero; +Infinity means used up', () => {
    for (const v of [Number.NaN, -5, Number.NEGATIVE_INFINITY, '3', null, undefined] as unknown[]) {
      expect(plan({ retryAfterSeconds: 7 }, { waits: v as number, runWaitSeconds: v as number }), String(v)).toEqual(wait(7));
    }
    expect(plan({ retryAfterSeconds: 7 }, { waits: Number.POSITIVE_INFINITY }).kind).toBe('skip');
    expect(plan({ retryAfterSeconds: 7 }, { runWaitSeconds: Number.POSITIVE_INFINITY }).kind).toBe('quota');
  });
  it('a missing error object or counters object does not throw', () => {
    expect(planWait(undefined as unknown as WaitError, undefined as unknown as WaitCounters, NOW)).toEqual(wait(60));
    expect(planWait(null as unknown as WaitError, C0, NOW)).toEqual(wait(60));
  });
  it('a clock time that is not finite gives a finite resumeAt (never NaN)', () => {
    for (const now of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const p = plan({ retryAfterSeconds: 7 }, {}, now);
      expect(p).toEqual({ kind: 'wait', seconds: 7, resumeAt: 7000 });
    }
  });
});

describe('determinism and limits', () => {
  it('the same input gives the same plan, every time, and the input is not changed', () => {
    const err = Object.freeze({ retryAfterSeconds: 9, limit: 'minute' as const });
    const counters = Object.freeze({ waits: 1, runWaitSeconds: 30 });
    const first = planWait(err, counters, NOW);
    for (let i = 0; i < 20; i++) expect(planWait(err, counters, NOW)).toEqual(first);
    expect(err).toEqual({ retryAfterSeconds: 9, limit: 'minute' });
  });
  it('reads the numbers from the limits it is given (defaults are the run limits)', () => {
    expect(CREW_RUN_LIMITS).toMatchObject({ minWaitSeconds: 5, longWaitSeconds: 300, maxWaitsPerItem: 3, maxWaitSecondsPerRun: 900, defaultWaitSeconds: 60 });
    const tight = { ...CREW_RUN_LIMITS, longWaitSeconds: 10 };
    expect(planWait({ retryAfterSeconds: 11 }, C0, NOW, tight)).toEqual({ kind: 'quota' });
    expect(planWait({ retryAfterSeconds: 10 }, C0, NOW, tight)).toEqual(wait(10));
  });
  it('every plan is one of three kinds, for many generated inputs', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
    for (let i = 0; i < 500; i++) {
      const p = plan(
        { ...(rnd() < 0.7 ? { retryAfterSeconds: Math.floor(rnd() * 700) } : {}), limit: (['minute', 'day', 'unknown', undefined] as const)[Math.floor(rnd() * 4)] },
        { waits: Math.floor(rnd() * 6), runWaitSeconds: Math.floor(rnd() * 1000) },
      );
      expect(['wait', 'skip', 'quota']).toContain(p.kind);
      if (p.kind === 'wait') {
        expect(p.seconds).toBeGreaterThanOrEqual(5);
        expect(p.seconds).toBeLessThanOrEqual(300);
        expect(p.resumeAt).toBe(NOW + p.seconds * 1000);
      }
    }
  });
});
