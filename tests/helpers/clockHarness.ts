// @node: F14.8
// A fake clock and small fakes for the crew run controller tests. No real timers are ever used by the code under test.
import type { CrewClock } from '../../src/hooks/useCrewRun';
import type { CrewPreviewHooks } from '../../src/edit/previewHandle';
import type { Store } from '../../src/store/useStudioStore';

export interface FakeClock extends CrewClock {
  /** How many timers are waiting right now. */
  pendingCount(): number;
  /** Moves time forward and fires every timer that falls due, in order. Timers set while firing are honoured. */
  advance(ms: number): void;
  /** Fires every pending timer now, earliest first, until none is left (bounded). */
  fireAll(): void;
}

export function createFakeClock(start = 1_700_000_000_000): FakeClock {
  let t = start;
  let seq = 0;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const nextDue = (limit: number): [number, { at: number; fn: () => void }] | undefined => {
    let best: [number, { at: number; fn: () => void }] | undefined;
    for (const e of pending.entries()) if (e[1].at <= limit && (!best || e[1].at < best[1].at || (e[1].at === best[1].at && e[0] < best[0]))) best = e;
    return best;
  };
  return {
    now: () => t,
    setTimer(fn, ms) {
      const id = ++seq;
      pending.set(id, { at: t + Math.max(0, ms), fn });
      return id;
    },
    clearTimer(handle) {
      pending.delete(handle as number);
    },
    pendingCount: () => pending.size,
    advance(ms) {
      const target = t + ms;
      for (let guard = 0; guard < 10_000; guard++) {
        const due = nextDue(target);
        if (!due) break;
        pending.delete(due[0]);
        t = Math.max(t, due[1].at);
        due[1].fn();
      }
      t = target;
    },
    fireAll() {
      for (let guard = 0; guard < 10_000 && pending.size > 0; guard++) {
        const first = nextDue(Number.MAX_SAFE_INTEGER)!;
        pending.delete(first[0]);
        t = Math.max(t, first[1].at);
        first[1].fn();
      }
    },
  };
}

/** One real macrotask, so every promise the controller is waiting on can run. */
export const tick = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/**
 * Lets the controller run: waits a few macrotasks, firing the fake clock's timers between them, until `done()` is true.
 * The step gap is the only timer in a normal run, so firing "all" is the same as letting that much time pass.
 */
export async function drive(clock: FakeClock, done: () => boolean, maxRounds = 400): Promise<void> {
  for (let i = 0; i < maxRounds; i++) {
    await tick();
    if (done()) return;
    clock.fireAll();
  }
  throw new Error('drive: the condition was never met');
}

/** The same store, with the live subscriber count visible. */
export function countingStore<S>(inner: Store<S>): Store<S> & { subscribers(): number } {
  let n = 0;
  return {
    getState: () => inner.getState(),
    setState: (next) => inner.setState(next),
    update: (fn) => inner.update(fn),
    subscribe(listener) {
      n++;
      const off = inner.subscribe(listener);
      let released = false;
      return () => { if (!released) { released = true; n--; off(); } };
    },
    subscribers: () => n,
  };
}

export interface FakePreview extends CrewPreviewHooks {
  calls: { canMeasureNow: number; ensureMeasurable: number; checkAll: number };
}

/** Sandbox hooks as plain functions. Each one can be replaced by a test. */
export function fakePreview(over: Partial<CrewPreviewHooks> = {}): FakePreview {
  const calls = { canMeasureNow: 0, ensureMeasurable: 0, checkAll: 0 };
  return {
    calls,
    canMeasureNow: () => { calls.canMeasureNow++; return over.canMeasureNow ? over.canMeasureNow() : false; },
    ensureMeasurable: async () => { calls.ensureMeasurable++; return over.ensureMeasurable ? over.ensureMeasurable() : { ok: false, switchedToLookOnly: false }; },
    checkAll: async (signal) => { calls.checkAll++; return over.checkAll ? over.checkAll(signal) : { status: 'unavailable' }; },
  };
}
