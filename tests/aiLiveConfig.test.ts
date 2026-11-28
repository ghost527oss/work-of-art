// @node: F11.1
import { describe, expect, it } from 'vitest';
import { AI_LIMITS } from '../src/config/aiLimits';
import { AI_LIVE } from '../src/config/aiLive';
import { AI_LIVE as FROM_PROXY } from '../src/config/budgets-proxy';
import { CHECK_LIMITS } from '../src/config/checkLimits';
import { WORK_LIMITS } from '../src/config/workLimits';

describe('AI_LIVE limits', () => {
  it('are marked provisional', () => {
    expect(AI_LIVE.provisional).toBe(true);
  });
  it('uses the user-approved timeouts: 15 s per attempt, 25 s total', () => {
    expect(AI_LIVE.attemptTimeoutMs).toBe(15000);
    expect(AI_LIVE.totalBudgetMs).toBe(25000);
  });
  it('fits inside the 28 s browser timeout and leaves a usable minimum attempt', () => {
    expect(AI_LIVE.totalBudgetMs).toBeLessThan(AI_LIMITS.clientTimeoutMs);
    expect(AI_LIVE.attemptTimeoutMs).toBeLessThanOrEqual(AI_LIVE.totalBudgetMs);
    expect(AI_LIVE.minAttemptMs).toBe(1500);
  });
  it('keeps the proposal diff limit equal to the History limit', () => {
    expect(AI_LIVE.maxProposalDiffChars).toBe(WORK_LIMITS.maxDiffChars);
  });
  it('3B-3: the proposal diff limit is 4000 and the free-fix diff caps stay 2000', () => {
    expect(AI_LIVE.maxProposalDiffChars).toBe(4000);
    expect(WORK_LIMITS.maxDiffChars).toBe(4000);
    expect(CHECK_LIMITS.maxFixDiffChars).toBe(2000);
  });
  it('matches design 7.3', () => {
    expect(AI_LIVE).toMatchObject({
      maxPromptChars: 12000, maxOutputTokensLight: 1500, maxOutputTokensHeavy: 3000, maxProviderBodyBytes: 65536,
      maxCards: 2, maxCardChars: 700, wholeFileMaxBytes: 2048, windowLinesBefore: 15, windowLinesAfter: 15,
      windowMaxLines: 80, windowMaxBytes: 6144, headLines: 60, maxConnections: 3, maxEdits: 3, maxEditNewLines: 40,
      cacheMaxEntries: 30, cacheMaxBytes: 262144, maxAttemptsPerFinding: 3, maxFindingsListed: 50,
    });
  });
  it('keeps the other Phase 2 limits unchanged (the browser timeout was raised from 15 s to 28 s for live mode)', () => {
    expect(AI_LIMITS).toMatchObject({ clientTimeoutMs: 28000, maxContextFiles: 5, maxContextTotalBytes: 60 * 1024, maxContextFileBytes: 20 * 1024, maxInstructionChars: 2000 });
  });
  it('is re-exported for browser code', () => {
    expect(FROM_PROXY).toBe(AI_LIVE);
  });
});
