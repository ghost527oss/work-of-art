// @node: F14.4
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { analyzeProject } from '../src/engine/analyzeProject';
import { createAiFinding } from '../src/engine/audit/auditVerify';
import { practiceContent } from '../src/engine/practiceScript';
import { buildLogJson, buildLogMarkdown } from '../src/export/logExport';
import { buildJournalMarkdown } from '../src/export/journalExport';
import { journalInputOf } from '../src/hooks/useJournal';
import { buildJournal } from '../src/journal/journalModel';
import { allFindings, areaCounts, countsBy, mergedFindings, offlineFindings } from '../src/engine/scanView';
import { scanProject } from '../src/engine/scanProject';
import type { Finding } from '../src/engine/scanFindingTypes';
import { idleAudit, setAiFindings } from '../src/store/auditSlice';
import { buildSessionRecord } from '../src/store/sessionRecord';
import { idleScan } from '../src/store/scanSlice';
import { understandingDone } from '../src/store/understandingSlice';
import { initialState, type StudioState } from '../src/store/useStudioStore';
import { buildRecord } from '../src/store/workStorage';

const TITLE = 'AI_TITLE_SENTINEL_6001';
const NOTE = 'AI_NOTE_SENTINEL_6002';
const QUOTE = 'AI_QUOTE_SENTINEL_6003';

async function seeded(): Promise<StudioState> {
  const snapshot = buildSampleSnapshot('fullstack-api', 1);
  const analysis = await analyzeProject(snapshot, { yieldToMain: async () => undefined });
  const result = await scanProject({ snapshot, analysis, corrections: {}, effective: (p) => practiceContent(snapshot, [], p) }, { yieldToMain: async () => undefined });
  return { ...initialState(), experience: 'studio', snapshot, understanding: understandingDone(analysis, {}), scan: { ...idleScan(), status: 'done', runId: 1, snapshotId: snapshot.id, result } };
}
const aiFinding = (path: string, line: number, over: { title?: string; area?: 'frontend' | 'backend' | 'security' | 'api_data' } = {}): Finding =>
  createAiFinding({ path, line, quote: QUOTE, title: over.title ?? TITLE, explanation: NOTE, lineText: `const x = 1; // ${QUOTE}`, area: over.area ?? 'backend' });
const withAi = (s: StudioState, ...f: Finding[]): StudioState => ({ ...s, audit: setAiFindings(idleAudit(), f) });

describe('mergedFindings and AI-found bugs', () => {
  it('without AI-found bugs it is exactly what it was (the offline list)', async () => {
    const s = await seeded();
    expect(s.scan.result!.findings.length).toBeGreaterThan(0);
    expect(mergedFindings(s)).toEqual(offlineFindings(s));
    expect(mergedFindings(s)).toBe(s.scan.result!.findings);
    expect(offlineFindings(s)).toEqual(allFindings(s.scan.result!.findings, []));
  });
  it('lists the AI-found bugs after the offline ones, in the order they were kept', async () => {
    const s0 = await seeded();
    const a = aiFinding('server.js', 3);
    const b = aiFinding('a.js', 1);
    const s = withAi(s0, a, b);
    const merged = mergedFindings(s);
    const n = offlineFindings(s).length;
    expect(merged).toHaveLength(n + 2);
    expect(merged.slice(0, n)).toEqual(offlineFindings(s));
    expect(merged.slice(n).map((f) => f.id)).toEqual([a.id, b.id]);
    expect(mergedFindings(s).map((f) => f.id)).toEqual(merged.map((f) => f.id));
  });
  it('counts an AI-found bug in its own area and severity (medium)', async () => {
    const s0 = await seeded();
    const before = areaCounts(mergedFindings(s0));
    const s = withAi(s0, aiFinding('server.js', 3, { area: 'security' }));
    const after = areaCounts(mergedFindings(s));
    expect(after.unique).toBe(before.unique + 1);
    expect(after.byArea.security.medium).toBe(before.byArea.security.medium + 1);
    expect(countsBy(mergedFindings(s)).medium).toBe(countsBy(mergedFindings(s0)).medium + 1);
  });
  it('works with no scan result', () => {
    expect(mergedFindings(initialState())).toEqual([]);
    expect(mergedFindings(withAi(initialState(), aiFinding('a.js', 1))).map((f) => f.path)).toEqual(['a.js']);
  });
});

describe('AI-found bugs stay out of exports, the Journal, the Log, and saved records', () => {
  it('the Log export (Markdown and JSON) is the same with and without them, and holds no AI text', async () => {
    const s0 = await seeded();
    const s = withAi(s0, aiFinding('server.js', 3), aiFinding('src/a.js', 7));
    const now = new Date(0);
    for (const build of [buildLogMarkdown, buildLogJson]) {
      const text = build(s, now);
      expect(text).not.toContain(TITLE);
      expect(text).not.toContain(NOTE);
      expect(text).not.toContain(QUOTE);
      expect(text).toBe(build(s0, now));
    }
  });
  it('the Journal input and the Journal download are the same with and without them', async () => {
    const s0 = await seeded();
    const s = withAi(s0, aiFinding('server.js', 3));
    const input = journalInputOf(s);
    expect(input.scan).toBe(s0.scan.result);
    expect(JSON.stringify(input)).not.toMatch(/SENTINEL/);
    const md = buildJournalMarkdown(buildJournal(input, 'practical'), s.snapshot!, new Date(0));
    expect(md).not.toMatch(/SENTINEL/);
    expect(md).toBe(buildJournalMarkdown(buildJournal(journalInputOf(s0), 'practical'), s0.snapshot!, new Date(0)));
  });
  it('the saved work record and the saved session record never hold them', async () => {
    const s = withAi(await seeded(), aiFinding('server.js', 3));
    const work = buildRecord(s, 5);
    expect(work).not.toBeNull();
    expect(JSON.stringify(work)).not.toMatch(/SENTINEL|possible-bug/);
    const session = buildSessionRecord({ state: s, view: { screen: 'skeleton' }, restoreStatus: 'done' });
    expect(JSON.stringify(session)).not.toMatch(/SENTINEL|possible-bug/);
  });
  it('setting AI-found bugs writes nothing to the Log', async () => {
    const s0 = await seeded();
    const s = withAi(s0, aiFinding('server.js', 3));
    expect(s.log).toBe(s0.log);
    expect(JSON.stringify(s.log)).not.toMatch(/SENTINEL/);
  });
});
