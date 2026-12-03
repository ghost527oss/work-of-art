// @node: F1.7
// @node: F17.2 (the Screen 2 finish rule as pure functions, shared with Loading A and B)
// When the warrior may leap and when the street fades to black. This is the rule LoadingStreet used
// inline (stoodLongEnough + checkFinish), moved here unchanged so Loading A and B can share it and tests
// can pin it with a fake clock. Times are performance.now() milliseconds. No DOM, no timers.

/** Black fade before the next screen, ms (matches .s2-dark's transition). */
export const DARK_MS = 420;
/** After all work is done, wait at most this long for the warrior to finish loading. */
export const WAIT_FOR_WARRIOR_MS = 3000;
/** Screen 2: he stands on the street at least this long before the leap (or the fade, without motion). */
export const MIN_STAND_MS = 5000;
/** After the leap is allowed, go dark after this long whatever happens (stuck leap). */
export const FINISH_SAFETY_MS = 9000;
/** After all work is done, go dark after this long whatever happens (he never arrived). */
export const STUCK_MS = 20000;

export type WarriorState = 'loading' | 'ready' | 'none';

export interface StandInput {
  now: number;
  reduced: boolean;
  warriorState: WarriorState;
  /** A warrior handle exists (he finished loading). */
  hasWarrior: boolean;
  /** When the screen was shown. */
  shownAt: number;
  /** When he reached the middle of the street (0 = not yet). */
  standSince: number;
  minStandMs: number;
}

/** True once he has stood still long enough (without motion or 3D, counted from when the screen was shown). */
export function stoodLongEnough(i: StandInput): boolean {
  const since = i.reduced || i.warriorState === 'none' || (!i.hasWarrior && i.warriorState === 'loading') ? i.shownAt : i.standSince;
  return since > 0 && i.now - since >= i.minStandMs;
}

export interface FinishInput {
  now: number;
  /** Every piece of work is done (and nothing failed). */
  allDone: boolean;
  /** When the work was first seen done (0 = not yet). */
  readyAt: number;
  reduced: boolean;
  warriorState: WarriorState;
  hasWarrior: boolean;
  /** Result of stoodLongEnough for this frame. */
  stood: boolean;
  /** The leap has filled the screen with his eyes. */
  leapDone: boolean;
  /** When the leap was allowed (0 = not yet). */
  leapAt: number;
}

/** One finish check: the new readyAt, and whether to fade to black now. */
export function finishStep(i: FinishInput): { readyAt: number; dark: boolean } {
  if (!i.allDone) return { readyAt: 0, dark: false };
  const readyAt = i.readyAt || i.now;
  const waited = i.now - readyAt;
  let dark = false;
  if (i.reduced || i.warriorState === 'none') dark = i.stood;
  else if (!i.hasWarrior && waited > WAIT_FOR_WARRIOR_MS) dark = i.stood;
  else if (i.leapDone) dark = true;
  else if (i.leapAt && i.now - i.leapAt > FINISH_SAFETY_MS) dark = true;
  else if (waited > STUCK_MS) dark = true;
  return { readyAt, dark };
}

/** The leap is asked for once the work is done and he has stood long enough. */
export function leapAllowed(allDone: boolean, stood: boolean): boolean {
  return allDone && stood;
}
