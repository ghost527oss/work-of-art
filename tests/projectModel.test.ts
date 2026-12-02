// @node: F16.9
// The Project model: every file once with details, every missed file with folder, reason and where, repository facts with sources.
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot, SAMPLES } from '../src/data/sampleRepos';
import { analyzeProject } from '../src/engine/analyzeProject';
import { buildProjectView, REASON_WORDS, whereMissed } from '../src/project/projectModel';
import type { RepoSnapshot } from '../src/types/contracts';

/** A sample with some missed files added (a skipped folder, a too-large file, a budget stop, a partial read). */
function withMissed(): RepoSnapshot {
  const s = buildSampleSnapshot('react-frontend', 1);
  const extra = [
    { path: 'node_modules/react/index.js', entryType: 'file' as const, loadStatus: 'skipped' as const, classifications: [], confidence: 'low' as const, evidence: [], reasonCode: 'excluded_dependency' as const },
    { path: 'public/big.json', entryType: 'file' as const, loadStatus: 'skipped' as const, classifications: [], confidence: 'low' as const, evidence: [], reasonCode: 'over_hard_ceiling' as const, sizeBytes: 9_000_000 },
    { path: 'src/late.ts', entryType: 'file' as const, loadStatus: 'indexed_not_loaded' as const, classifications: [], confidence: 'low' as const, evidence: [], reasonCode: 'budget_reached' as const },
    { path: 'src/huge.ts', entryType: 'file' as const, loadStatus: 'truncated' as const, classifications: [], confidence: 'low' as const, evidence: [], reasonCode: 'over_file_prefix' as const },
  ];
  return { ...s, inventory: { ...s.inventory, entries: [...s.inventory.entries, ...extra] } };
}

describe('project model', () => {
  it('lists every inventory file exactly once, with folder, name, status, language and lines', () => {
    const s = buildSampleSnapshot('static-site', 1);
    const v = buildProjectView(s);
    const fileEntries = s.inventory.entries.filter((e) => e.entryType === 'file').map((e) => e.path);
    expect(v.files.map((f) => f.path).sort()).toEqual([...new Set(fileEntries)].sort());
    const index = v.files.find((f) => f.path === 'index.html')!;
    expect(index).toMatchObject({ folder: '(top level)', name: 'index.html', status: 'read' });
    expect(index.lines).toBeGreaterThan(1);
  });
  it('shows which files were missed, the folder they are in, why, and where in loading', () => {
    const v = buildProjectView(withMissed());
    const byPath = Object.fromEntries(v.missed.map((m) => [m.path, m]));
    expect(byPath['node_modules/react/index.js']).toMatchObject({ folder: 'node_modules/react', reason: REASON_WORDS.excluded_dependency, where: 'by the file rules, before download' });
    expect(byPath['public/big.json']).toMatchObject({ folder: 'public', reason: REASON_WORDS.over_hard_ceiling, where: 'by the size limits, before download' });
    expect(byPath['src/late.ts']).toMatchObject({ status: 'not read', where: 'by the size limits, before download' });
    expect(byPath['src/huge.ts']).toMatchObject({ status: 'partly read', where: 'while reading' });
    expect(v.totals.missed).toBe(v.missed.length);
    expect(v.totals.missed).toBeGreaterThanOrEqual(4);
    expect(v.folders.find((f) => f.path === 'node_modules')!.missed).toBe(1);
    expect(whereMissed('fetch_failed', 'failed')).toBe('while downloading');
  });
  it('totals add up and follow the coverage flags', () => {
    const s = withMissed();
    const t = buildProjectView(s).totals;
    expect(t.read + t.partlyRead + t.notRead + t.skipped + t.failed + t.pictures).toBe(t.found);
    expect(t.treeComplete).toBe(s.coverage.treeComplete);
    expect(t.loadedBytes).toBe(s.coverage.totalLoadedBytes);
  });
  it('every fact names at least one real file of this repository', async () => {
    for (const sample of SAMPLES) {
      const s = buildSampleSnapshot(sample.id, 1);
      const v = buildProjectView(s, await analyzeProject(s));
      const paths = new Set(v.files.map((f) => f.path));
      expect(v.facts.length, sample.id).toBeGreaterThan(3);
      for (const f of v.facts) {
        expect(f.sources.length, f.text).toBeGreaterThan(0);
        for (const p of f.sources) expect(paths.has(p), `${f.text} -> ${p}`).toBe(true);
      }
    }
  });
  it('the facts are specific: named entry points, frameworks with versions, scripts, routes, links between files', async () => {
    const react = buildSampleSnapshot('react-frontend', 1);
    const rv = buildProjectView(react, await analyzeProject(react));
    const kinds = new Set(rv.facts.map((f) => f.kind));
    expect(kinds.has('entry')).toBe(true);
    expect(kinds.has('summary')).toBe(true);
    expect(kinds.has('language')).toBe(true);
    const text = rv.facts.map((f) => f.text).join('\n');
    expect(text).toMatch(/Starts at \S+/);
    if (react.files.some((f) => f.path === 'package.json')) {
      expect(text).toMatch(/Built with .*React \S+/);
      expect(text).toMatch(/npm run \w+ runs "/);
    }
    const api = buildSampleSnapshot('fullstack-api', 1);
    const av = buildProjectView(api, await analyzeProject(api));
    expect(av.facts.some((f) => f.kind === 'route' || f.kind === 'api')).toBe(true);
    // No generic, source-less summary sentences.
    expect(text).not.toMatch(/This (project|repository) is a (web|software) (app|project)/i);
  });
  it('without an analysis it still shows the files and the facts that need only the snapshot', () => {
    const v = buildProjectView(buildSampleSnapshot('static-site', 1));
    expect(v.files.length).toBeGreaterThan(0);
    expect(v.facts.some((f) => f.kind === 'summary')).toBe(true);
    expect(v.facts.some((f) => f.kind === 'route')).toBe(false);
  });
});
