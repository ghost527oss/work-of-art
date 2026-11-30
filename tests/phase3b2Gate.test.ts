// @node: F13.8
// The 3B-2 exit gate (requirements section 5) at store level: the real stores, controllers, and /api/assistant handler, with a scripted
// fake provider and a fake clock. No browser. Item 7 (the real-browser run, the mutation checks, and the independent review) and the
// full-suite counts (item 1) are done by the W8 commands. Each test is named after the gate item it proves.
import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { buildLiveRequest } from '../src/engine/aiAssistant';
import { buildAuditRequest } from '../src/engine/audit/auditRequest';
import { contrastRatio, type Rgb } from '../src/preview/colors';
import { pickLibrary } from '../src/engine/live/libraryPicker';
import { buildRepoMapFor } from '../src/engine/repoMap/fromSnapshot';
import { analyzeProject } from '../src/engine/analyzeProject';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { loadPacks, loadedPackNames, resetLibraryCache } from '../src/skillbook/library/loadPacks';
import { packsForPaths } from '../src/skillbook/library/libraryPacks';
import { pickEntries } from '../src/skillbook/library/libraryLookup';
import { midColor, templateCss } from '../src/skillbook/templates/templateCss';
import { TEMPLATES, templateById } from '../src/skillbook/templates/templates';
import { fast, snapshotOf } from './helpers/analyzeFixture';
import { fakePreview, tick } from './helpers/clockHarness';
import { e2eWorld } from './helpers/crewE2E';
import { practiceOf, withLayout } from './helpers/crewWorld';
import { allEntries, readPackFiles, validatePackFiles } from './helpers/knowledgeFixtures';
import { audit, createProviderServer, patch } from './helpers/fakeProviderServer';
import type { Store, StudioState } from '../src/store/useStudioStore';

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); resetLibraryCache(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('gate 1: the earlier gates are still in the suite', () => {
  it('the Phase 3A, 3B-1, and 3B-3 gate tests exist and the phase line is Phase 4 (advanced by the human)', () => {
    for (const f of ['tests/phase3aGate.test.ts', 'tests/phase3b3Gate.test.ts', 'tests/crewStatic.test.ts']) expect(existsSync(f), f).toBe(true);
    expect(readFileSync('.kiro/steering/build-phases.md', 'utf8')).toMatch(/^Current Active Phase: Phase 4$/m);
  });
});

describe('gate 2: the library and the templates pass their schema and contrast tests', () => {
  it('every pack file passes the validation, with 40 to 50 starter recipes and 12 or more for Python', () => {
    expect(validatePackFiles(readPackFiles())).toEqual([]);
    const all = allEntries();
    expect(all.length).toBeGreaterThanOrEqual(K.library.starterMin);
    expect(all.length).toBeLessThanOrEqual(K.library.starterMax);
    expect(all.filter((e) => e.languages.length === 1 && e.languages[0] === 'python').length).toBeGreaterThanOrEqual(12);
  });
  it('every template passes the contrast rule, with the same math as the Visual Linter', () => {
    const rgb = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
    const r = (a: string, b: string): number => contrastRatio(rgb(a), rgb(b));
    expect(TEMPLATES).toHaveLength(10);
    for (const t of TEMPLATES) {
      const p = t.palette;
      for (const [a, b] of [[p.text, p.bg], [p.text, p.surface], [p.muted, p.bg], [p.onPrimary, p.primary], [p.text, t.gradient.from], [p.text, t.gradient.to], [p.text, midColor(t.gradient.from, t.gradient.to)]] as const) expect(r(a, b), t.id).toBeGreaterThanOrEqual(4.5);
      expect(r(p.primary, p.bg)).toBeGreaterThanOrEqual(3);
      expect(r(p.accent, p.bg)).toBeGreaterThanOrEqual(3);
      expect(t.button.minHeightPx).toBeGreaterThanOrEqual(44);
      expect(templateCss(t).length).toBeLessThanOrEqual(K.templates.cssMaxChars);
    }
  });
  it('the language lock holds: a Python recipe never matches a page or a script, and a recipe needs a trigger', () => {
    const all = allEntries();
    for (const e of all.filter((x) => x.languages.every((l) => l === 'python'))) {
      for (const path of ['a.html', 'b.js', 'c.css', 'd.tsx']) expect(pickEntries(all, { skillId: e.triggers.skillIds[0], words: e.triggers.keywords, text: e.triggers.patterns.join(' '), paths: [path] }).map((x) => x.id)).not.toContain(e.id);
    }
    expect(pickEntries(all, { words: ['hello'], text: 'nothing special', paths: ['a.py'] })).toEqual([]);
  });
});

describe('gate 3: a library recipe reaches the right requests, only the needed packs load, and mock is unchanged', () => {
  it('explain, review_finding, suggest_change, and audit get recipes; act gets none', () => {
    const base = { requestId: 'r', instruction: 'IndentationError: unexpected indent', selectedPaths: ['main.py'], sourceContext: [{ filePath: 'main.py', content: 'def f():\nreturn 1\n', startLine: 1 }] };
    for (const taskType of ['explain', 'review_finding', 'suggest_change'] as const) expect(pickLibrary({ ...base, taskType }).length, taskType).toBeGreaterThan(0);
    const auditReq = { requestId: 'a', instruction: 'Look for possible logic bugs in this backend file.', taskType: 'audit' as const, selectedPaths: ['main.py'], sourceContext: [{ filePath: 'main.py', content: 'app.run(debug=True)\n', startLine: 1 }] };
    expect(pickLibrary(auditReq).length).toBeGreaterThan(0);
    expect(pickLibrary({ ...base, taskType: 'act' })).toEqual([]);
    for (const e of pickLibrary({ ...base, taskType: 'explain' })) expect(e.text.length).toBeLessThanOrEqual(600);
  });
  it('a page-only project loads only html, css, and javascript; a Python-only project loads only servers and python', async () => {
    expect(packsForPaths(['index.html', 'a.css'])).toEqual(['html', 'css', 'javascript']);
    await loadPacks(packsForPaths(['index.html', 'a.css']));
    expect(loadedPackNames()).toEqual(['css', 'html', 'javascript']);
    resetLibraryCache();
    await loadPacks(packsForPaths(['app.py']));
    expect(loadedPackNames()).toEqual(['python', 'servers']);
  });
});

describe('gate 4: the Repo Map is capped, deterministic, follows the practice copy, needs consent, and holds no code', () => {
  it('on a bundled sample: within the caps, the same twice, names and links only', async () => {
    const snap = buildSampleSnapshot('fullstack-api', 1);
    const res = await analyzeProject(snap, fast);
    const a = buildRepoMapFor(snap, res.files, res.edges, []);
    expect(a.text).toBe(buildRepoMapFor(snap, res.files, res.edges, []).text);
    expect(a.chars).toBeLessThanOrEqual(K.repoMap.maxChars);
    expect(a.text.split('\n').every((l) => l.length <= K.repoMap.maxLineChars)).toBe(true);
    expect(a.text).not.toMatch(/\breturn\b|=>|require\(|import /);
  });
  it('follows the practice copy, and is sent only with the code-lines tick (also for the audit)', async () => {
    const snap = snapshotOf({ 'a.js': 'function oldName() {}\n', 'b.js': 'function other() {}\n' });
    const res = await analyzeProject(snap, fast);
    const build = (content: (p: string) => string | undefined) => (focus: readonly string[]) => buildRepoMapFor(snap, res.files, res.edges, focus, content);
    const off = buildLiveRequest(snap, { instruction: 'How does it fit?', taskType: 'explain', selectedPaths: ['a.js'], includeContent: false, repoMap: build((p) => snap.files.find((f) => f.path === p)?.content) });
    const on = buildLiveRequest(snap, { instruction: 'How does it fit?', taskType: 'explain', selectedPaths: ['a.js'], includeContent: true, repoMap: build((p) => (p === 'a.js' ? 'function renamed() {}' : snap.files.find((f) => f.path === p)?.content)) });
    if (!off.ok || !on.ok) throw new Error('build failed');
    expect(off.request.repoMap).toBeUndefined();
    expect(on.request.repoMap).toContain('renamed');
    expect(on.request.repoMap).not.toContain('oldName');
    const aud = buildAuditRequest({ chunk: { path: 'a.js', area: 'frontend', startLine: 1 } as never, content: 'const x = 1;\n', requestId: 'audit-1', repoMap: on.request.repoMap });
    if (!aud.ok) throw new Error(aud.reason);
    expect(aud.request.repoMap).toContain('renamed');
  });
});

describe('gate 5: the Design upgrade item is last, measured, kept only if nothing gets worse, undone otherwise, and removed by Undo this run', () => {
  const PAGE = '<!doctype html>\n<html>\n<head>\n<link rel="stylesheet" href="style.css">\n</head>\n<body>\n<h1>Shop</h1>\n</body>\n</html>\n';
  const CSS = 'p { font-size: 16px; }\n';
  const OCEAN = templateById('tpl.ocean')!;
  const provider = () => {
    const p = createProviderServer();
    p.script((c) => (c.task === 'audit' ? audit([]) : c.task === 'suggest_change' ? patch(c.paths[0]!, [{ start_line: 1, end_line: 1, new_text: `p { font-size: 16px; }\n${templateCss(OCEAN)}` }]) : undefined));
    return p;
  };
  const end = async (w: Awaited<ReturnType<typeof e2eWorld>>): Promise<void> => {
    for (let i = 0; i < 1500 && !['finished', 'stopped', 'paused_quota'].includes(w.st().crewRun?.status ?? ''); i++) { await tick(); if (w.st().work.proposal) w.approve(); else w.clock.fireAll(); }
  };
  it('kept when nothing is worse (Autopilot), then Undo this run removes it', async () => {
    let raw!: Store<StudioState>;
    const preview = fakePreview({ canMeasureNow: () => true, ensureMeasurable: async () => ({ ok: true, switchedToLookOnly: false }), checkAll: async () => { raw.update((s) => withLayout(s, [])); return { status: 'done' as const }; } });
    const w = await e2eWorld({ files: { 'index.html': PAGE, 'style.css': CSS }, over: { layout: [] }, provider: provider(), prepare: (s) => { raw = s; }, preview });
    await w.start({ mode: 'autopilot', confirmed: true, design: { templateId: 'tpl.ocean' } });
    await end(w);
    const items = w.st().crewRun!.items;
    expect(items.at(-1)!.id).toBe('design:tpl.ocean');
    expect(items.at(-1)).toMatchObject({ status: 'kept', rechecked: 'measured' });
    expect(practiceOf(w.st(), 'style.css')).toContain('--pb-primary');
    w.command('undo', 'run');
    expect(practiceOf(w.st(), 'style.css')).toBe(CSS);
    w.dispose();
  });
});

describe('gate 8: the report exists and names what is unverified', () => {
  it('PHASE_3B2_REPORT.md is there with an Unverified section', () => {
    expect(existsSync('PHASE_3B2_REPORT.md')).toBe(true);
    const t = readFileSync('PHASE_3B2_REPORT.md', 'utf8');
    expect(t).toMatch(/Unverified/);
    expect(t).toMatch(/Evidence/);
  });
});
