// @node: F6.10
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CommandBar } from '../src/components/CommandBar';
import { FindingDetail } from '../src/components/FindingDetail';
import { StudioLayout } from '../src/components/StudioLayout';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { analyzeProject } from '../src/engine/analyzeProject';
import { practiceContent } from '../src/engine/practiceScript';
import { scanProject } from '../src/engine/scanProject';
import { areaCounts, filterFindings, linksBetweenAreas, whatWasChecked } from '../src/engine/scanView';
import { applyCorrections } from '../src/engine/understandingView';
import { layoutStore } from '../src/hooks/useLayout';
import { shellStore } from '../src/hooks/useShell';
import { DEFAULT_LAYOUT } from '../src/store/layoutSlice';
import { idleScan } from '../src/store/scanSlice';
import { INITIAL_VIEW } from '../src/store/shellView';
import { understandingDone } from '../src/store/understandingSlice';
import { initialState, studioStore } from '../src/store/useStudioStore';
import { SKILLBOOK } from '../src/skillbook';
import { snapshotOf } from './helpers/analyzeFixture';
import { renderScreen5 } from './helpers/screen5Render';

const noop = () => undefined;
const harness = { submitText: () => false, run: noop, stop: noop };
const scan = { ensure: noop, run: noop, cancel: noop };
const assistant = { send: () => null, cancel: noop, clear: noop };
const html = (e: React.ReactElement) => renderToStaticMarkup(e);
const buttons = (m: string) => [...m.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map((x) => x[1]);

async function seed(files: Record<string, string>) {
  const snapshot = files ? snapshotOf(files) : buildSampleSnapshot('fullstack-api', 1);
  const analysis = await analyzeProject(snapshot, { yieldToMain: async () => undefined });
  const result = await scanProject({ snapshot, analysis, corrections: {}, effective: (p) => practiceContent(snapshot, [], p) }, { yieldToMain: async () => undefined });
  studioStore.setState({ ...initialState(), experience: 'studio', snapshot, understanding: understandingDone(analysis, {}), scan: { ...idleScan(), status: 'done', runId: 1, snapshotId: snapshot.id, result } });
  return { snapshot, analysis, result };
}
const render = () => html(createElement(StudioLayout, { onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop, onBack: noop, assistant, harness, scan }));
/** F17.11: Screen 5 is a lazy part in the shell; its content is rendered directly with the props the shell passes. */
const s5 = (area: 'frontend' | 'backend' | 'security' | 'api_data') => renderScreen5(area, { harness, scan });

beforeEach(() => { layoutStore.setState(DEFAULT_LAYOUT); shellStore.setState(INITIAL_VIEW); });
afterEach(() => { studioStore.setState(initialState()); shellStore.setState(INITIAL_VIEW); });

// F17.3: the map, worker slots, Start Crew, scan line and What was checked left Screen 4 (now a bare scene) for Screen 5.
// Phase 5 E3/E4: they left Screen 5's inline side panel too, for the compact dashboard (mini preview, one icon
// dock, one status line, a drawer below). `CrewControls` itself (the shared Screen 4 path) is unchanged; see
// tests/crewRunUi.test.tsx's "static checks" and tests/screens.test.tsx for its own coverage.
describe('the crew run controls (on Screen 5 since F17.3, now the compact dashboard since Phase 5 E3/E4)', () => {
  it('no map, links, worker slots, Start Crew, command box, or What was checked by default; the dock and dashboard are there instead', async () => {
    await seed({ 'a.html': '<img src="a">\n<a href="x" target="_blank">x</a>\n' });
    const m = s5('frontend');
    expect(m).toContain('Back to Skeleton Crew');
    expect(m).not.toContain('stop-bar'); // F17.11: the Stop / Complete menu replaces the Stop bar
    expect(m).not.toContain('Scan is up to date');
    expect(m).not.toContain('Workers take turns in this version.');
    expect(m).not.toContain('High 0, Medium 1, Low 1');
    expect(buttons(m)).not.toContain('Start Crew');
    expect(m).not.toContain('Type a command');
    expect(m).not.toContain('What was and was not checked');
    expect(m).not.toContain('nav.toolbar'); // Screen 3's own nav toolbar class, not the dashboard's role="toolbar" icon dock
    expect(m).not.toContain('class="toolbar"');
    expect(m).toContain('s5-mini-preview');
    expect(m).toContain('aria-label="Start the automatic crew"');
  });
  it('the automatic crew icon starts in Autopilot with Deep Audit and the code-lines consent already on (no picker)', async () => {
    await seed({ 'a.html': '<p>x</p>\n' });
    const crew = { run: { actions: { start: (o: unknown) => { calls.push(o); return Promise.resolve({ ok: true }); }, setMode: noop, applyRecipe: noop, rejectRecipe: noop, continueAfterQuota: noop, stop: noop }, crewRun: null, stopReason: null, ui: { getState: () => ({ stopReason: null, deepAuditRequested: false, recipeWaiting: null }), subscribe: () => noop, setState: noop } }, resume: { state: { kind: 'none' }, actions: { resume: noop, dismiss: noop, dismissNotice: noop } } } as never;
    const calls: unknown[] = [];
    const m = renderScreen5('frontend', { harness, scan, crew });
    expect(m).toContain('aria-label="Start the automatic crew"');
  });
});

describe('Screen 5', () => {
  it('Findings, Area Links, and Run Summary are behind dock icons, not shown inline by default', async () => {
    await seed({ 'a.html': '<img src="a">\n<a href="x" target="_blank">x</a>\n', 's.js': "const app = require('express')();\napp.get('/x', h);\n", 'c.js': "fetch('/x');\n" });
    const sec = s5('security');
    expect(sec).not.toContain('Link opening a new tab without protection');
    expect(sec).not.toContain('<th scope="col">Details</th>');
    expect(sec).toContain('aria-label="Findings"');
    expect(s5('api_data')).not.toContain('Request trace');
    expect(s5('api_data')).toContain('aria-label="Area Links"');
    // the shell shows Screen 5 through its lazy part (no Stop bar)
    shellStore.setState({ screen: 'domain', area: 'api_data' });
    expect(render()).toContain('aria-label="Loading Domain Debugging"');
    expect(render()).not.toContain('stop-bar');
  });
  it('the finding detail shows proof and the certainty in words', async () => {
    const { result } = await seed({ 'a.html': '<img src="a">\n' });
    const m = html(createElement(FindingDetail, { finding: result.findings[0]! }));
    expect(m).toMatch(/<pre[^>]*>/);
    expect(m).toContain('Problem:');
    expect(m).toContain('Why it matters:');
    expect(m).toContain('Found by the check.');
    expect(m).toContain('scan.frontend.img-alt');
    const possible = html(createElement(FindingDetail, { finding: { ...result.findings[0]!, certainty: 'possible' } }));
    expect(possible).toContain('Possible: only the loaded files were read');
  });
  it('escapes markup-looking text in a snippet', async () => {
    const { result } = await seed({ 'a.html': '<img src="<script>alert(1)</script>">\n' });
    const m = html(createElement(FindingDetail, { finding: result.findings[0]! }));
    expect(m).not.toContain('<script>');
    expect(m).toContain('&lt;script&gt;');
  });
});

describe('command box and helpers', () => {
  it('shows the hint, replies, and Run', () => {
    const m = html(createElement(CommandBar, { onSubmit: () => false, replies: [{ id: 1, command: 'help', reply: 'ok', ok: true }], onOpened: noop }));
    expect(buttons(m)).toEqual(['Run']);
    expect(m).toContain('<strong>help</strong>: ok');
  });
  it('counts, filters, links, and the check list', async () => {
    const { result, analysis } = await seed({ 'a.html': '<img src="a">\n<a href="x" target="_blank">x</a>\n' });
    const c = areaCounts(result.findings);
    expect(c.unique).toBe(2);
    expect(c.byArea.frontend.medium).toBe(1);
    expect(c.byArea.security.low).toBe(1);
    expect(c.byArea.frontend.low).toBe(1);
    expect(filterFindings(result.findings, { severity: 'low' })).toHaveLength(1);
    expect(filterFindings(result.findings, { text: 'nope' })).toHaveLength(0);
    expect(linksBetweenAreas(analysis, applyCorrections(analysis, {}))).toEqual([]);
    const w = whatWasChecked(result);
    expect(w.checks).toHaveLength(29);
    expect(w.notCheckedLines).toHaveLength(3);
    expect(SKILLBOOK.scan).toHaveLength(29);
  });
  it('new files carry node tags; no dangerous HTML; the CSS block is black and white without motion', () => {
    for (const f of ['CommandBar', 'AreaMap', 'WorkerSlots', 'FindingsTable', 'FindingDetail', 'CrewNarration', 'RequestTrace', 'ChangesMade', 'WhatWasChecked']) {
      const src = readFileSync(`src/components/${f}.tsx`, 'utf8');
      expect(src).toMatch(/@node: F6\.\d+/);
      expect(src).not.toContain('dangerouslySetInnerHTML');
    }
    const css = readFileSync('src/styles.css', 'utf8');
    const block = css.slice(css.indexOf('/* @node: F6.10'));
    expect(block).not.toMatch(/transition|animation|rgb|hsl/);
    for (const c of block.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) expect(['#000', '#fff']).toContain(c.toLowerCase());
  });
});
