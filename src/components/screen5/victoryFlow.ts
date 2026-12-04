// @node: F17.12
// The Screen 5 victory, as a plain object (no React) so tests can drive it with fake timers (design 13.1):
//   - start: the arena says the spiders are beaten and the 3D scene plays the victory; without a scene the screen
//     leaves at once; if the scene never answers (a lost context, a hidden tab) a 6 s timer leaves anyway;
//   - done (the scene's victoryDone, or the timer): the window is completed if it was not already, then the screen goes
//     back through Loading A, once;
//   - a second start (Complete again, or the area clearing during the victory) changes nothing.
// The screen decides when to win; the scene only animates.
import type { FightPhase } from '../../three/fightDirector';

export const VICTORY_SAFETY_MS = 6000;

export interface VictoryDeps {
  /** The running fight scene, or null without 3D. */
  handle(): { victory(): void } | null;
  showVictory(): void;
  isComplete(): boolean;
  complete(): void;
  back(): void;
  setTimer(fn: () => void, ms: number): number;
  clearTimer(id: number): void;
}

export interface VictoryFlow {
  readonly running: boolean;
  start(): void;
  done(): void;
  /** Unmount: clears the timer (React StrictMode may mount again, so nothing else is closed). */
  dispose(): void;
}

export function createVictoryFlow(d: VictoryDeps): VictoryFlow {
  let running = false;
  let left = false;
  let timer: number | null = null;
  const clear = () => { if (timer !== null) { d.clearTimer(timer); timer = null; } };
  const done = () => {
    if (left) return;
    left = true;
    clear();
    if (!d.isComplete()) d.complete();
    d.back();
  };
  return {
    get running() { return running; },
    start() {
      if (running || left) return;
      running = true;
      d.showVictory();
      const h = d.handle();
      if (!h) { done(); return; }
      h.victory();
      timer = d.setTimer(done, VICTORY_SAFETY_MS);
    },
    done,
    dispose: clear,
  };
}

/** Pure: the area was cleared while you watched (it was in the run, and now every item of it is finished). */
export function clearedWhileWatched(prev: FightPhase | null, now: FightPhase): boolean {
  return now === 'cleared' && (prev === 'fighting' || prev === 'standoff');
}
