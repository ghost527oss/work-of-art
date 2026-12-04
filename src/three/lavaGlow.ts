// @node: F17.7
// Phase 5 D3: the stair and lava glow `v` of the portal viewer. It is 0.8 normally and rises to 1.2 for a split second
// as each skeleton comes out of the portal: a quick rise, a short hold, then an ease back down. Pure (no three.js).
import { SCREEN4_3D } from '../config/screen4Limits';

const G = SCREEN4_3D.portal.lava;

/** 0 to 1: how far into a spike a time `sinceS` seconds after its start is. */
export function spikeShape(sinceS: number): number {
  if (!(sinceS >= 0)) return 0;
  if (sinceS < G.attackS) return sinceS / G.attackS;
  if (sinceS < G.attackS + G.holdS) return 1;
  const u = (sinceS - G.attackS - G.holdS) / G.decayS;
  if (u >= 1) return 0;
  const k = 1 - u;
  return k * k * (3 - 2 * k);
}

/** Seconds after which a spike has fully ended. */
export const SPIKE_TOTAL_S = G.attackS + G.holdS + G.decayS;

/** The glow `v` at `nowMs`, given the times (ms) at which skeletons came out. Overlapping spikes take the highest. */
export function lavaGlow(nowMs: number, spikesMs: readonly number[]): number {
  let k = 0;
  for (const t0 of spikesMs) k = Math.max(k, spikeShape((nowMs - t0) / 1000));
  return G.normal + (G.spike - G.normal) * k;
}

/** Drops spikes that have ended (in place), so the list stays tiny. */
export function pruneSpikes(spikesMs: number[], nowMs: number): void {
  for (let i = spikesMs.length - 1; i >= 0; i--) if ((nowMs - spikesMs[i]!) / 1000 >= SPIKE_TOTAL_S) spikesMs.splice(i, 1);
}
