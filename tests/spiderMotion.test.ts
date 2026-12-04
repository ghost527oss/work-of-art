// @node: F17.8
// A burning spider crawling along a sill: it stays on the sill for 10,000 steps, stops 0.4 to 0.9 s at each end,
// turns round over 0.35 s, walks back at its own seeded speed (18 to 30 px/s), allocates nothing per step, and
// spiders on one sill start spread out going both ways.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { SILL_MARGIN, startCrawl, stepCrawl, TURN_S, type Sill } from '../src/three/spiderMotion';

const SILL: Sill = { y: 300, x0: 500, x1: 680 };
const DT = 1 / 30;

describe('startCrawl', () => {
  it('spreads spiders along the sill, alternating directions, each with a speed of 18 to 30 px/s', () => {
    const c = [0, 1, 2, 3].map((i) => startCrawl(SILL, i, 4, 977));
    const xs = c.map((s) => s.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(xs[0]).toBeGreaterThan(SILL.x0 + SILL_MARGIN);
    expect(xs[3]).toBeLessThan(SILL.x1 - SILL_MARGIN);
    expect(c.map((s) => s.dir)).toEqual([1, -1, 1, -1]);
    for (const s of c) {
      expect(s.speed).toBeGreaterThanOrEqual(SCREEN4_3D.spider.crawlMinPxS);
      expect(s.speed).toBeLessThanOrEqual(SCREEN4_3D.spider.crawlMaxPxS);
      expect(s.yaw).toBe((s.dir * Math.PI) / 2);
      expect(s.mode).toBe('walk');
    }
  });
});

describe('stepCrawl', () => {
  it('stays on the sill for 10,000 steps, turns at both ends, and never goes NaN', () => {
    const c = startCrawl(SILL, 0, 1, 5);
    let turns = 0, lastDir = c.dir, hitLo = false, hitHi = false;
    for (let k = 0; k < 10_000; k++) {
      stepCrawl(c, SILL, DT);
      expect(c.x).toBeGreaterThanOrEqual(SILL.x0 + SILL_MARGIN);
      expect(c.x).toBeLessThanOrEqual(SILL.x1 - SILL_MARGIN);
      expect(Number.isFinite(c.yaw)).toBe(true);
      expect(Math.abs(c.yaw)).toBeLessThanOrEqual(Math.PI / 2 + 1e-9);
      if (c.dir !== lastDir) { turns++; lastDir = c.dir; }
      if (c.x === SILL.x0 + SILL_MARGIN) hitLo = true;
      if (c.x === SILL.x1 - SILL_MARGIN) hitHi = true;
    }
    expect(turns).toBeGreaterThan(20);
    expect(hitLo && hitHi).toBe(true);
  });
  it('at an end: walk, then a 0.4 to 0.9 s pause, then a 0.35 s turn to face the other way, then walk', () => {
    const c = startCrawl(SILL, 0, 1, 11);
    let k = 0;
    while (c.mode === 'walk' && k++ < 10_000) stepCrawl(c, SILL, DT);
    let pause = 0;
    while (c.mode === 'pause') { expect(stepCrawl(c, SILL, DT)).toBe('idle'); pause += DT; }
    expect(pause).toBeGreaterThanOrEqual(0.4 - DT);
    expect(pause).toBeLessThanOrEqual(0.9 + DT);
    let turn = 0;
    while (c.mode === 'turn') { expect(stepCrawl(c, SILL, DT)).toBe('idle'); turn += DT; }
    expect(turn).toBeGreaterThanOrEqual(TURN_S - DT);
    expect(turn).toBeLessThanOrEqual(TURN_S + 2 * DT);
    expect(c.yaw).toBe((c.dir * Math.PI) / 2);
    expect(stepCrawl(c, SILL, DT)).toBe('walk');
  });
  it('is seeded: the same seed walks the same path', () => {
    const a = startCrawl(SILL, 1, 3, 42), b = startCrawl(SILL, 1, 3, 42);
    for (let k = 0; k < 2000; k++) { stepCrawl(a, SILL, DT); stepCrawl(b, SILL, DT); }
    expect(a.x).toBe(b.x);
    expect(a.dir).toBe(b.dir);
  });
  it('updates the state in place and builds nothing per step', () => {
    const c = startCrawl(SILL, 0, 1, 3);
    const rand = c.rand;
    const keys = Object.keys(c).sort();
    for (let k = 0; k < 500; k++) stepCrawl(c, SILL, DT);
    expect(c.rand).toBe(rand);
    expect(Object.keys(c).sort()).toEqual(keys);
    const src = readFileSync(resolve(__dirname, '../src/three/spiderMotion.ts'), 'utf8');
    const body = src.slice(src.indexOf('export function stepCrawl')).replace(/\/\/.*$/gm, '');
    expect(body).not.toMatch(/\bnew\b|=>|\[\s*\]|\{\s*\w+:/);
  });
  it('a sill shorter than its margins keeps the spider clamped, without NaN', () => {
    const tiny: Sill = { y: 10, x0: 100, x1: 110 };
    const c = startCrawl(tiny, 0, 1, 1);
    for (let k = 0; k < 500; k++) stepCrawl(c, tiny, DT);
    expect(Number.isFinite(c.x)).toBe(true);
  });
});
