// @node: F17.8
// How a burning spider crawls along a window's wooden sill: pure numbers, updated in place (no allocation per step).
// It walks at its own seeded speed (18 to 30 px/s), stops at a sill end for 0.4 to 0.9 s, turns round over 0.35 s,
// and walks back. Several spiders on one sill start spread out, some going each way. Positions are picture px.
import { SCREEN4_3D } from '../config/screen4Limits';
import { seeded } from './flameField';

const SP = SCREEN4_3D.spider;
export const TURN_S = 0.35;

export interface Sill { y: number; x0: number; x1: number }

export interface CrawlState {
  x: number;
  /** +1 walks right, -1 walks left. */
  dir: 1 | -1;
  /** Body turn: +PI/2 facing right, -PI/2 facing left (in between while turning). */
  yaw: number;
  speed: number;
  /** 'walk', or stopped at an end ('pause') then turning ('turn'). */
  mode: 'walk' | 'pause' | 'turn';
  left: number;
  rand: () => number;
}

/** Spiders keep this far from the sill ends (picture px). */
export const SILL_MARGIN = 10;

export function startCrawl(sill: Sill, index: number, count: number, seed: number): CrawlState {
  const rand = seeded(seed + index * 911);
  const span = Math.max(0, sill.x1 - sill.x0 - 2 * SILL_MARGIN);
  const x = sill.x0 + SILL_MARGIN + span * ((index + 0.5) / Math.max(1, count));
  const dir: 1 | -1 = index % 2 === 0 ? 1 : -1;
  return { x, dir, yaw: (dir * Math.PI) / 2, speed: SP.crawlMinPxS + rand() * (SP.crawlMaxPxS - SP.crawlMinPxS), mode: 'walk', left: 0, rand };
}

/** One step. Returns the clip to play: 'walk' while moving, 'idle' while stopped or turning. */
export function stepCrawl(c: CrawlState, sill: Sill, dt: number): 'walk' | 'idle' {
  const lo = sill.x0 + SILL_MARGIN;
  const hi = sill.x1 - SILL_MARGIN;
  if (c.mode === 'walk') {
    c.x += c.dir * c.speed * dt;
    if (c.x >= hi || c.x <= lo) {
      c.x = Math.min(hi, Math.max(lo, c.x));
      c.mode = 'pause';
      c.left = 0.4 + c.rand() * 0.5;
    }
    return 'walk';
  }
  c.left -= dt;
  if (c.mode === 'pause') {
    if (c.left <= 0) { c.mode = 'turn'; c.left = TURN_S; c.dir = c.dir === 1 ? -1 : 1; }
    return 'idle';
  }
  // turning toward the new direction
  const target = (c.dir * Math.PI) / 2;
  const u = Math.min(1, Math.max(0, 1 - c.left / TURN_S));
  c.yaw = -target + (2 * target) * u;
  if (c.left <= 0) { c.mode = 'walk'; c.yaw = target; }
  return 'idle';
}
