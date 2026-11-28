// @node: F14.1
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AI_LIVE } from '../src/config/aiLive';
import { AUDIT_LIMITS as L } from '../src/config/auditLimits';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';

describe('AUDIT_LIMITS (3B-3 Deep Audit)', () => {
  it('is marked provisional', () => expect(L.provisional).toBe(true));
  it('holds the documented values', () => {
    expect(L).toMatchObject({
      maxChunks: 12, perArea: 3, maxWindowLines: 100, maxWindowBytes: 6144, maxFindingsPerChunk: 6, maxAiBugs: 40,
      quoteMin: 8, quoteMax: 200, titleMax: 120, explanationMax: 400,
    });
  });
  it('has only positive integers', () => {
    for (const [k, v] of Object.entries(L)) {
      if (k === 'provisional') continue;
      expect(Number.isInteger(v), k).toBe(true);
      expect(v as number, k).toBeGreaterThan(0);
    }
  });
  it('keeps sane relationships', () => {
    expect(L.quoteMin).toBeLessThan(L.quoteMax);
    expect(L.perArea * 4).toBeGreaterThanOrEqual(L.maxChunks);
    expect(L.maxFindingsPerChunk * L.maxChunks).toBeGreaterThanOrEqual(L.maxAiBugs);
    expect(L.titleMax).toBeLessThanOrEqual(L.explanationMax);
    expect(L.maxWindowLines).toBeGreaterThan(AI_LIVE.windowMaxLines - 1);
    expect(L.maxWindowBytes).toBeLessThanOrEqual(AI_LIVE.maxPromptChars);
    expect(L.maxWindowBytes).toBe(AI_LIVE.windowMaxBytes);
  });
  it('the audit request count fits the AI request cap of one run', () => {
    expect(L.maxChunks).toBeLessThan(CREW_RUN_LIMITS.maxAiRequests);
  });
  it('the file imports nothing and carries its node tag', () => {
    const src = readFileSync('src/config/auditLimits.ts', 'utf8');
    expect(src.startsWith('// @node: F14.1')).toBe(true);
    expect(src).not.toMatch(/^\s*import\s/m);
  });
});
