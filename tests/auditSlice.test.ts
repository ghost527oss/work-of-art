// @node: F14.4
import { describe, expect, it } from 'vitest';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { createAiFinding } from '../src/engine/audit/auditVerify';
import type { Finding } from '../src/engine/scanFindingTypes';
import { clearAiFindings, idleAudit, setAiFindings } from '../src/store/auditSlice';
import { beginIngestion, cancelIngestion, completeIngestion, initialState, reset, type StudioState } from '../src/store/useStudioStore';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { finding } from './helpers/auditFixtures';

const ai = (i: number): Finding => createAiFinding({ path: 'src/a.js', line: i + 1, quote: `quote number ${i}`, title: 't', explanation: 'e', lineText: `x ${i}`, area: 'frontend' });
const target = { owner: 'sample', repo: 'fullstack-api', source: 'sample', sampleId: 'fullstack-api' } as const;

describe('the audit slice', () => {
  it('starts empty and is part of the initial studio state', () => {
    expect(idleAudit().aiFindings).toEqual([]);
    expect(initialState().audit).toEqual({ aiFindings: [] });
  });
  it('setAiFindings keeps only AI-found findings, at most 40', () => {
    const offline = finding('src/a.js', 3);
    const s = setAiFindings(idleAudit(), [ai(1), offline, { ...ai(2), origin: 'scan' }, ai(3)]);
    expect(s.aiFindings.map((f) => f.id)).toEqual([ai(1).id, ai(3).id]);
    expect(setAiFindings(idleAudit(), Array.from({ length: 60 }, (_, i) => ai(i))).aiFindings).toHaveLength(AUDIT_LIMITS.maxAiBugs);
  });
  it('replaces the list rather than adding to it', () => {
    const a = setAiFindings(idleAudit(), [ai(1), ai(2)]);
    expect(setAiFindings(a, [ai(5)]).aiFindings.map((f) => f.id)).toEqual([ai(5).id]);
  });
  it('clearAiFindings empties it, and returns the same object when already empty', () => {
    const a = setAiFindings(idleAudit(), [ai(1)]);
    expect(clearAiFindings(a).aiFindings).toEqual([]);
    const empty = idleAudit();
    expect(clearAiFindings(empty)).toBe(empty);
    expect(setAiFindings(empty, [])).toBe(empty);
    expect(setAiFindings(empty, [finding('a.js', 1)])).toBe(empty);
    expect(setAiFindings(a, [])).toEqual(idleAudit());
  });
});

describe('AI-found bugs are cleared with the snapshot', () => {
  const withAi = (): StudioState => ({ ...initialState(), experience: 'studio', snapshot: buildSampleSnapshot('fullstack-api', 1), audit: setAiFindings(idleAudit(), [ai(1), ai(2)]) });
  it('on Back to Start (reset)', () => {
    expect(withAi().audit.aiFindings).toHaveLength(2);
    expect(reset(withAi()).audit.aiFindings).toEqual([]);
  });
  it('when a new repository starts loading, and when that load finishes', () => {
    const begun = beginIngestion(withAi(), target, 1);
    expect(begun.audit.aiFindings).toEqual([]);
    const s = beginIngestion(withAi(), target, 1, { keepSnapshot: true });
    // A background (scoped) reload keeps the old snapshot on screen, so the list stays until the new snapshot arrives.
    expect(s.audit.aiFindings).toHaveLength(2);
    const done = completeIngestion(s, s.ingestion.runId, buildSampleSnapshot('fullstack-api', 2), 2);
    expect(done.audit.aiFindings).toEqual([]);
  });
  it('when loading is cancelled and nothing was loaded', () => {
    const s: StudioState = { ...beginIngestion({ ...initialState() }, target, 1), audit: setAiFindings(idleAudit(), [ai(1)]) };
    expect(cancelIngestion(s, 2).audit.aiFindings).toEqual([]);
  });
});
