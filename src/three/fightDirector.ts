// @node: F17.12
// What the Screen 5 fight does, as pure numbers and events (no three.js), so tests can step it with a fixed dt.
//   - The phase comes from the crew run (design 15.3): `fighting` while the run works on an item of this area,
//     `standoff` while a run is active but waits, is paused, or works on another area, `cleared` once every item of
//     this area in the run is finished (none of them skipped by a Stop), `idle` with no run or a stopped one.
//   - Fighting: the skeletons take turns to attack every 1.6 to 2.4 s (Throw or Interact); the spider answers every
//     2.5 s with attack1, attack2 or dodge, and an attack lands on one skeleton 0.35 s later (Hit_A or Hit_B). The same
//     seed gives the same moves.
//   - Each item of this area that is kept: the spider recoils (hit) and one tiny spider dies.
//   - Victory (Complete, or the area cleared while you watch): the enemy and every tiny spider play `die` (1.33 s),
//     then shrink away over 0.4 s; the skeletons play Interact, then Idle_B; then the screen may leave.
//   - Reduced motion: no attacks; a victory ends at once.
// The caller passes an event list that is reused frame after frame (cleared by the caller).
import { CREW_NOTES, currentItem, type CrewRunState } from '../store/crewRunState';
import type { AreaId } from '../store/shellView';
import { seeded } from './seeded';

export type FightPhase = 'idle' | 'standoff' | 'fighting' | 'cleared';
export type SkeletonMove = 'Throw' | 'Interact' | 'Hit_A' | 'Hit_B' | 'Idle_B';
export type SpiderMove = 'attack1' | 'attack2' | 'dodge' | 'hit' | 'die';

export type FightEvent =
  | { who: 'skeleton'; index: number; move: SkeletonMove }
  | { who: 'spider'; move: SpiderMove }
  | { who: 'tiny'; index: number; move: 'die' }
  | { who: 'screen'; what: 'victoryDone' };

export const FIGHT_TIMES = {
  skelMinS: 1.6,
  skelMaxS: 2.4,
  spiderEveryS: 2.5,
  hitDelayS: 0.35,
  /** The first blow after the fight starts. */
  openingS: 0.6,
  dieS: 1.33,
  shrinkS: 0.4,
  /** Interact, then Idle_B, during the victory. */
  winPoseS: 1.1,
  /** The victory ends this long after it starts (the spiders are gone and the skeletons stand in their win pose). */
  victoryS: 2.4,
} as const;

const TERMINAL = new Set(['kept', 'undone', 'rejected', 'skipped', 'failed']);
/** Items a Stop skipped: the run (or this window) was stopped, nothing was beaten. */
const STOP_NOTES = new Set<string>([CREW_NOTES.skippedStopped, CREW_NOTES.skippedWindowStopped]);
const over = (c: CrewRunState) => c.status === 'stopped' || c.status === 'finished';

export interface PhaseInput {
  crew: CrewRunState | null;
  area: AreaId;
  /** The windows a finding counts in (the same rule as the window counts). */
  windowsOf(id: string): ReadonlySet<AreaId> | null;
}

/** Pure: the fight phase for this area right now. */
export function fightPhase({ crew, area, windowsOf }: PhaseInput): FightPhase {
  // A stopped run is never a win: Stop marks the current item skipped in the same update.
  if (!crew || crew.status === 'stopped') return 'idle';
  const mine = crew.items.filter((i) => windowsOf(i.id)?.has(area) ?? false);
  if (mine.length > 0 && mine.every((i) => TERMINAL.has(i.status)) && !mine.some((i) => STOP_NOTES.has(i.note))) return 'cleared';
  if (over(crew)) return 'idle';
  const cur = currentItem(crew);
  const working = crew.status === 'measuring' || crew.status === 'auditing' || crew.status === 'running';
  if (working && cur && cur.status === 'working' && (windowsOf(cur.id)?.has(area) ?? false)) return 'fighting';
  return 'standoff';
}

/** The least time (seconds) a fight stays on screen once it has started (the scene's hold, and the victory waits for it). */
export const FIGHT_MIN_S = 6;

/**
 * Pure: keeps a fight on screen for at least `minS` seconds once it has started. A mock or very quick run turns a bug
 * 'working' and 'kept' in milliseconds, too short for a spider to grow, crawl and meet a skeleton, and the next item or the
 * finish may arrive before a frame ever saw 'fighting'. So the clock starts at the first 'fighting' frame, or, when
 * `startsOnAnyRun` is set (the area has bugs, so a run will work on them), at the first frame of the run. Only what is drawn:
 * 'idle' (a Stop, or no run) ends it at once, and after the hold the real phase is shown as it is.
 */
export function createFightHold(minS: number, startsOnAnyRun: boolean | (() => boolean) = false): (real: FightPhase, nowS: number) => FightPhase {
  let since: number | null = null;
  return (real, nowS) => {
    if (real === 'idle') { since = null; return real; }
    if (since === null && (real === 'fighting' || (typeof startsOnAnyRun === 'function' ? startsOnAnyRun() : startsOnAnyRun))) since = nowS;
    if (real === 'fighting') return real;
    if (since !== null && nowS - since < minS) return 'fighting';
    return real;
  };
}

/** Pure: how many items of this area the run has kept. */
export function keptIn({ crew, area, windowsOf }: PhaseInput): number {
  if (!crew) return 0;
  let n = 0;
  for (const i of crew.items) if (i.status === 'kept' && (windowsOf(i.id)?.has(area) ?? false)) n++;
  return n;
}

export interface FightState {
  t: number;
  phase: FightPhase;
  nextSkeleton: number;
  nextSpider: number;
  turn: number;
  /** A spider blow on its way to a skeleton. */
  pendingHit: { at: number; index: number; move: 'Hit_A' | 'Hit_B' } | null;
  kept: number;
  /** Tiny spiders still alive (they die from the last index down). */
  tinies: number;
  victoryAt: number | null;
  winPosed: boolean;
  done: boolean;
  rand: () => number;
}

export function startFight(opts: { seed: number; kept: number; tinies: number; phase: FightPhase }): FightState {
  return {
    t: 0, phase: opts.phase, nextSkeleton: FIGHT_TIMES.openingS, nextSpider: FIGHT_TIMES.openingS + 1.0, turn: 0,
    pendingHit: null, kept: opts.kept, tinies: Math.max(0, Math.min(8, Math.trunc(opts.tinies))), victoryAt: null, winPosed: false, done: false,
    rand: seeded(opts.seed),
  };
}

export interface FightInput {
  dt: number;
  phase: FightPhase;
  kept: number;
  /** Skeletons on this area (0 to 4). */
  skeletons: number;
  reduced: boolean;
  /** Complete was chosen: start the victory now. */
  victory: boolean;
}

function startVictory(s: FightState, i: FightInput, out: FightEvent[]): void {
  s.victoryAt = s.t;
  s.pendingHit = null;
  out.push({ who: 'spider', move: 'die' });
  for (let k = 0; k < s.tinies; k++) out.push({ who: 'tiny', index: k, move: 'die' });
  for (let k = 0; k < i.skeletons; k++) out.push({ who: 'skeleton', index: k, move: 'Interact' });
}

/** One frame. Pushes what happens into `out`. */
export function stepFight(s: FightState, i: FightInput, out: FightEvent[]): void {
  if (s.done) return;
  s.t += Math.max(0, i.dt);
  const was = s.phase;
  s.phase = i.phase;

  // Victory: chosen (Complete), or the area was cleared while the fight was on.
  if (s.victoryAt === null && (i.victory || (i.phase === 'cleared' && (was === 'fighting' || was === 'standoff')))) {
    startVictory(s, i, out);
    if (i.reduced) { s.done = true; out.push({ who: 'screen', what: 'victoryDone' }); }
    return;
  }
  if (s.victoryAt !== null) {
    const since = s.t - s.victoryAt;
    if (!s.winPosed && since >= FIGHT_TIMES.winPoseS) {
      s.winPosed = true;
      for (let k = 0; k < i.skeletons; k++) out.push({ who: 'skeleton', index: k, move: 'Idle_B' });
    }
    if (since >= FIGHT_TIMES.victoryS) { s.done = true; out.push({ who: 'screen', what: 'victoryDone' }); }
    return;
  }

  // A kept item: the spider recoils and one tiny spider dies.
  if (i.kept > s.kept) {
    for (let k = s.kept; k < i.kept; k++) {
      out.push({ who: 'spider', move: 'hit' });
      if (s.tinies > 0) { s.tinies--; out.push({ who: 'tiny', index: s.tinies, move: 'die' }); }
    }
  }
  s.kept = Math.max(s.kept, i.kept);

  if (i.phase !== 'fighting' || i.reduced) {
    // Facing each other: the next exchange starts a moment after the fight begins again.
    s.nextSkeleton = s.t + FIGHT_TIMES.openingS;
    s.nextSpider = s.t + FIGHT_TIMES.openingS + 1.0;
    s.pendingHit = null;
    return;
  }
  if (s.pendingHit && s.t >= s.pendingHit.at) {
    if (s.pendingHit.index < i.skeletons) out.push({ who: 'skeleton', index: s.pendingHit.index, move: s.pendingHit.move });
    s.pendingHit = null;
  }
  if (i.skeletons > 0 && s.t >= s.nextSkeleton) {
    const who = s.turn % i.skeletons;
    s.turn++;
    out.push({ who: 'skeleton', index: who, move: s.rand() < 0.5 ? 'Throw' : 'Interact' });
    s.nextSkeleton = s.t + FIGHT_TIMES.skelMinS + s.rand() * (FIGHT_TIMES.skelMaxS - FIGHT_TIMES.skelMinS);
  }
  if (s.t >= s.nextSpider) {
    const r = s.rand();
    const move: SpiderMove = r < 0.4 ? 'attack1' : r < 0.8 ? 'attack2' : 'dodge';
    out.push({ who: 'spider', move });
    if (move !== 'dodge' && i.skeletons > 0) {
      s.pendingHit = { at: s.t + FIGHT_TIMES.hitDelayS, index: Math.floor(s.rand() * i.skeletons) % i.skeletons, move: s.rand() < 0.5 ? 'Hit_A' : 'Hit_B' };
    }
    s.nextSpider = s.t + FIGHT_TIMES.spiderEveryS;
  }
}

/** The enemy's and the tiny spiders' size during the victory: 1 until they have played dead, then down to 0. */
export function spiderScale(s: FightState): number {
  if (s.victoryAt === null) return 1;
  const since = s.t - s.victoryAt - FIGHT_TIMES.dieS;
  if (since <= 0) return 1;
  return Math.max(0, 1 - since / FIGHT_TIMES.shrinkS);
}
