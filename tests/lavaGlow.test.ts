// @node: F17.7
// Phase 5 D3: the stair and lava glow v is 0.8 normally and rises to 1.2 for a split second as each skeleton comes
// out of the portal, then settles back. Pure numbers.
import { describe, expect, it } from 'vitest';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { lavaGlow, pruneSpikes, spikeShape, SPIKE_TOTAL_S } from '../src/three/lavaGlow';

const G = SCREEN4_3D.portal.lava;

describe('lavaGlow', () => {
  it('is 0.8 with no spike and 1.2 at the top of one', () => {
    expect(G.normal).toBe(0.8);
    expect(G.spike).toBe(1.2);
    expect(lavaGlow(5000, [])).toBe(0.8);
    expect(lavaGlow(1000 + (G.attackS + G.holdS / 2) * 1000, [1000])).toBeCloseTo(1.2, 10);
  });
  it('rises quickly, holds, eases back to 0.8 and is a split second in all', () => {
    expect(spikeShape(-0.1)).toBe(0);
    expect(spikeShape(0)).toBe(0);
    expect(spikeShape(G.attackS)).toBe(1);
    expect(spikeShape(G.attackS + G.holdS)).toBe(1);
    expect(spikeShape(SPIKE_TOTAL_S)).toBe(0);
    expect(SPIKE_TOTAL_S).toBeLessThan(0.6);
    let prev = 1;
    for (let t = G.attackS + G.holdS; t <= SPIKE_TOTAL_S; t += 0.01) { const k = spikeShape(t); expect(k).toBeLessThanOrEqual(prev + 1e-9); prev = k; }
  });
  it('never goes outside 0.8 to 1.2, even with overlapping spikes', () => {
    for (let ms = 0; ms < 6000; ms += 7) {
      const v = lavaGlow(ms, [1000, 1100, 1800, 2600, 3400]);
      expect(v).toBeGreaterThanOrEqual(0.8);
      expect(v).toBeLessThanOrEqual(1.2 + 1e-12);
    }
  });
  it('is back at 0.8 once a spike has ended, and pruneSpikes drops it', () => {
    expect(lavaGlow(1000 + SPIKE_TOTAL_S * 1000 + 1, [1000])).toBe(0.8);
    const list = [1000, 1800, 2600];
    pruneSpikes(list, 1900);
    expect(list).toEqual([1800, 2600]); // 1000 ended; 1800 is still going; 2600 has not started and is kept
  });
});
