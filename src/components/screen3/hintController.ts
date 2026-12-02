// @node: F16.1
// The timing of the hover help, without React or the page: one timer at a time.
// A button shows its short help after the pointer (or keyboard focus) rests on it for HINT_DELAY_MS,
// or after a touch long-press of LONG_PRESS_MS. Anything else (leave, click, Escape, scroll, blur) hides it.

/** 2 seconds of rest before the help appears (the requirement allows 2 to 3 seconds). */
export const HINT_DELAY_MS = 2000;
export const LONG_PRESS_MS = 600;

export interface HintTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface HintShown<T> { target: T; text: string }

export interface HintController<T> {
  /** Start waiting for `target`. Waiting again for the same target does not restart the wait. */
  arm(target: T, text: string, delay?: number): void;
  /** Stop waiting and hide whatever is shown. */
  cancel(): void;
  /** The target being waited for or shown, if any. */
  current(): T | null;
  isShown(): boolean;
  dispose(): void;
}

export function createHintController<T>(timers: HintTimers, onChange: (shown: HintShown<T> | null) => void): HintController<T> {
  let timer: unknown = null;
  let target: T | null = null;
  let shown = false;
  let disposed = false;
  const stopTimer = () => { if (timer !== null) timers.clear(timer); timer = null; };
  return {
    arm(t, text, delay = HINT_DELAY_MS) {
      if (disposed) return;
      const label = text.trim();
      if (!label) return;
      if (target === t && (timer !== null || shown)) return;
      this.cancel();
      target = t;
      timer = timers.set(() => {
        timer = null;
        if (disposed || target !== t) return;
        shown = true;
        onChange({ target: t, text: label });
      }, Math.max(0, delay));
    },
    cancel() {
      stopTimer();
      target = null;
      if (shown) { shown = false; onChange(null); }
    },
    current: () => target,
    isShown: () => shown,
    dispose() { this.cancel(); disposed = true; },
  };
}
