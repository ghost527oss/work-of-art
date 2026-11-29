// @node: F14.10
// What to do after a rate-limited (429) AI request: wait, skip the item, or stop for the day (3B-3, design 8, R9, R10).
// Pure and deterministic: the same input always gives the same plan. No clock, no timers, no store, no React. The caller passes `now`.
// Hostile numbers are handled here: a wait that is not a finite, non-negative number is ignored (as if the server sent none), and
// counters that are NaN, negative, or not numbers count as zero (+Infinity means everything is used up). A string can never become a wait.
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';

/** The fixed phrase for an item that was skipped because the free AI stayed busy (the same words as CREW_NOTES.skippedBusy). */
export const BUSY_NOTE = 'The free AI stayed busy.';

/** What the browser knows about a 429: two optional values, a number of seconds and a three-value word. Never provider text. */
export interface WaitError {
  retryAfterSeconds?: number | undefined;
  limit?: 'minute' | 'day' | 'unknown' | undefined;
}

export interface WaitCounters {
  /** Waits already used on this item (or this audit chunk). */
  waits: number;
  /** Seconds of waiting already used in this run. */
  runWaitSeconds: number;
}

export type WaitPlan =
  | { kind: 'wait'; resumeAt: number; seconds: number }
  | { kind: 'skip'; note: string }
  | { kind: 'quota' };

export interface WaitLimits {
  minWaitSeconds: number;
  longWaitSeconds: number;
  maxWaitsPerItem: number;
  maxWaitSecondsPerRun: number;
  defaultWaitSeconds: number;
}

// NaN, a negative number, or a non-number counts as zero. Infinity stays Infinity (everything is used up, the cautious reading).
const count = (n: unknown): number => (typeof n === 'number' && n > 0 ? n : 0);

/**
 * Rules, in this order:
 * 1. seconds = the server's wait (default 60), but never under 5.
 * 2. `limit: 'day'` is quota. 3. A wait over 300 seconds is quota. 4. Three waits already used on the item is a skip.
 * 5. A run that would wait over 900 seconds in all is quota. 6. `limit: 'unknown'` (also when missing) with no wait given and two waits used is quota.
 * Otherwise wait until `now + seconds`.
 */
export function planWait(err: WaitError, counters: WaitCounters, now: number, limits: WaitLimits = CREW_RUN_LIMITS): WaitPlan {
  const given = typeof err?.retryAfterSeconds === 'number' && Number.isFinite(err.retryAfterSeconds) && err.retryAfterSeconds >= 0 ? err.retryAfterSeconds : undefined;
  // A missing or unreadable `limit` means `unknown` (R11.6).
  const limit = err?.limit === 'minute' || err?.limit === 'day' ? err.limit : 'unknown';
  const seconds = Math.ceil(Math.max(given ?? limits.defaultWaitSeconds, limits.minWaitSeconds));
  const waits = count(counters?.waits);
  const used = count(counters?.runWaitSeconds);

  if (limit === 'day') return { kind: 'quota' };
  if (seconds > limits.longWaitSeconds) return { kind: 'quota' };
  if (waits >= limits.maxWaitsPerItem) return { kind: 'skip', note: BUSY_NOTE };
  if (used + seconds > limits.maxWaitSecondsPerRun) return { kind: 'quota' };
  if (limit === 'unknown' && given === undefined && waits >= 2) return { kind: 'quota' };
  const base = typeof now === 'number' && Number.isFinite(now) ? now : 0;
  return { kind: 'wait', resumeAt: base + seconds * 1000, seconds };
}
