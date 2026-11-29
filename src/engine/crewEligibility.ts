// @node: F14.9
// @node: F13.7 (a Design upgrade may target a stylesheet as well as a page)
// "May this finding go to the AI as a one-file fix?" (3B-3, R7.1). Pure given the state it is asked about: no store write, no DOM,
// no network. Live mode and the code-lines consent are NOT decided here (the queue builder and the AI stage check them); this is
// only about the finding and its file. A refusal is always one of the fixed GUIDED_REASONS, never text from the file.
import { AI_LIVE } from '../config/aiLive';
import { WORK_LIMITS } from '../config/workLimits';
import type { StudioState } from '../store/useStudioStore';
import { GUIDED_REASONS, originOf, type AiEligibility } from './crewQueue';
import { isDesignFinding } from './designTarget';
import { practiceContent } from './practiceScript';
import { containsSecret } from './redact';
import { isSafeRepoPath } from './repoUrl';
import type { Finding } from './scanFindingTypes';

const encoder = new TextEncoder();
const HTML_PAGE = /\.html?$/i;
const CSS_FILE = /\.css$/i;

const no = (reason: string): AiEligibility => ({ ok: false, reason });

/**
 * Builds the `aiEligible` predicate the crew queue and the AI stage use.
 * `measurable` says whether the Sandbox can measure the page now (a visual fix needs it); the default is "no".
 */
export function makeAiEligible(getState: () => StudioState, measurable: () => boolean = () => false): (f: Finding) => AiEligibility {
  return (f) => {
    const s = getState();
    if (f.fix === 'auto') return no(GUIDED_REASONS.noOneFileFix);
    if (!isSafeRepoPath(f.path)) return no(GUIDED_REASONS.unsafePath);
    if (containsSecret(f.path)) return no(GUIDED_REASONS.secret);
    const snap = s.snapshot;
    const file = snap?.files.find((x) => x.path === f.path);
    if (!snap || !file || file.loadStatus !== 'loaded' || file.truncated || typeof file.content !== 'string') return no(GUIDED_REASONS.notLoaded);
    // The practice copy is what a patch would be applied to, so size and secrets are judged on it.
    const text = practiceContent(snap, s.work.applied, f.path);
    if (text === undefined) return no(GUIDED_REASONS.notLoaded);
    if (encoder.encode(text).length > WORK_LIMITS.maxPracticeFileBytes) return no(GUIDED_REASONS.tooLarge);
    if (containsSecret(text)) return no(GUIDED_REASONS.secret);
    if ((s.ai.attempts?.[f.id] ?? 0) >= AI_LIVE.maxAttemptsPerFinding) return no(GUIDED_REASONS.attemptsUsed);
    if (originOf(f) === 'measured') {
      // A visual fix is judged by re-measuring the page, and the one-file fix must be in the page itself.
      if (!measurable()) return no(GUIDED_REASONS.visualNeedsMeasure);
      if (!HTML_PAGE.test(f.path) && !(isDesignFinding(f) && CSS_FILE.test(f.path))) return no(GUIDED_REASONS.oneFileOnly);
    }
    return { ok: true };
  };
}
