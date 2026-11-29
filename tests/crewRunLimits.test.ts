// @node: F14.1
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_LIVE } from '../src/config/aiLive';
import { CHECK_LIMITS } from '../src/config/checkLimits';
import { CREW_RUN_LIMITS as L } from '../src/config/crewRunLimits';
import { WORK_LIMITS } from '../src/config/workLimits';

describe('CREW_RUN_LIMITS (3B-3)', () => {
  it('is marked provisional', () => expect(L.provisional).toBe(true));
  it('holds the documented values', () => {
    expect(L).toMatchObject({
      maxItems: 60, maxAiItems: 15, maxAiRequests: 35, maxAutoApplied: 20, minWaitSeconds: 5, longWaitSeconds: 300,
      maxWaitsPerItem: 3, maxWaitSecondsPerRun: 900, defaultWaitSeconds: 60, countdownTickMs: 1000, bookmarkBytes: 16384,
      recheckTimeoutMs: 12000, measureTimeoutMs: 15000, stepGapMs: 20,
    });
  });
  it('has only positive integers (the step gap may be zero)', () => {
    for (const [k, v] of Object.entries(L)) {
      if (k === 'provisional') continue;
      expect(Number.isInteger(v), k).toBe(true);
      expect(v as number, k).toBeGreaterThanOrEqual(k === 'stepGapMs' ? 0 : 1);
    }
  });
  it('keeps sane relationships', () => {
    expect(L.maxAiItems).toBeLessThanOrEqual(L.maxItems);
    expect(L.maxAiItems).toBeLessThanOrEqual(L.maxAiRequests);
    expect(L.maxAutoApplied).toBeLessThanOrEqual(L.maxItems);
    expect(L.minWaitSeconds).toBeLessThanOrEqual(L.defaultWaitSeconds);
    expect(L.defaultWaitSeconds).toBeLessThanOrEqual(L.longWaitSeconds);
    expect(L.longWaitSeconds).toBeLessThanOrEqual(L.maxWaitSecondsPerRun);
    expect(L.maxWaitsPerItem * L.minWaitSeconds).toBeLessThanOrEqual(L.maxWaitSecondsPerRun);
    expect(L.stepGapMs).toBeLessThanOrEqual(50);
    expect(L.recheckTimeoutMs).toBeLessThanOrEqual(L.measureTimeoutMs);
    expect(L.countdownTickMs).toBeLessThanOrEqual(1000);
  });
  it('the AI request cap respects the 3-attempt cap per finding', () => {
    expect(AI_LIVE.maxAttemptsPerFinding).toBe(3);
    expect(L.maxAiRequests).toBeGreaterThanOrEqual(L.maxAiItems);
  });
  it('the bookmark fits the one new storage key and is far below the saved-work cap', () => {
    expect(L.bookmarkBytes).toBe(16 * 1024);
    expect(L.bookmarkBytes).toBeLessThan(WORK_LIMITS.maxSavedBytes);
  });
  it('the saved-work limits for 3B-3 (history 120, diffs 4000, cap 768 KiB); free fixes keep 2000', () => {
    expect(WORK_LIMITS.maxHistoryEntries).toBe(120);
    expect(WORK_LIMITS.maxDiffChars).toBe(4000);
    expect(WORK_LIMITS.maxSavedBytes).toBe(768 * 1024);
    expect(AI_LIVE.maxProposalDiffChars).toBe(4000);
    expect(CHECK_LIMITS.maxFixDiffChars).toBe(2000);
  });
  it('the file imports nothing and carries its node tag', () => {
    const src = readFileSync('src/config/crewRunLimits.ts', 'utf8');
    expect(src.startsWith('// @node: F14.1')).toBe(true);
    expect(src).not.toMatch(/^\s*import\s/m);
  });
});
