// @node: F16.10
// The merged Project section: Understanding, Files and Missed views of the same files, linked by facts.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ProjectPanel, { FileDetail, filesForFact } from '../src/components/screen3/ProjectPanel';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { analyzeProject } from '../src/engine/analyzeProject';
import { buildProjectView } from '../src/project/projectModel';
import { understandingDone } from '../src/store/understandingSlice';
import { initialState, studioStore } from '../src/store/useStudioStore';

const noop = () => undefined;
const props = { onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop };
const render = (extra: Record<string, unknown> = {}) => renderToStaticMarkup(createElement(ProjectPanel, { ...props, ...extra }));
const snapshot = buildSampleSnapshot('fullstack-api', 1);

beforeEach(async () => {
  const s = initialState();
  studioStore.setState({ ...s, experience: 'studio', snapshot, understanding: understandingDone(await analyzeProject(snapshot)) });
});
afterEach(() => studioStore.setState(initialState()));

describe('Project section', () => {
  it('opens on the repository facts, grouped, each naming its files', () => {
    const m = render();
    for (const h of ['In short', 'Server routes', 'Built with']) expect(m).toContain(`<h3>${h}</h3>`);
    expect(m).toContain('Route PUT /api/profile/:id is defined in server/routes/profile.js, line 7.');
    expect(m).toContain('fullstack-api');
  });
  it('Files: every file with status, size and role, and the missed ones marked', () => {
    const m = render({ initialTab: 'files' });
    const v = buildProjectView(snapshot);
    for (const f of v.files) expect(m).toContain(`>${f.path}</button>`);
    expect(m).toContain('s3-row-missed');
  });
  it('Missed: grouped by folder with the reason and where it was missed, plus the folder loader', () => {
    const m = render({ initialTab: 'missed' });
    const v = buildProjectView(snapshot);
    expect(v.missed.length).toBeGreaterThan(0);
    for (const x of v.missed) {
      expect(m).toContain(`<code>${x.path}</code>`);
      expect(m).toContain(`Missed ${x.where}.`);
    }
    expect(m).toContain('Load more folders and limits');
  });
  it('a fact leads to exactly the files it came from', () => {
    const v = buildProjectView(snapshot, studioStore.getState().understanding.result);
    const route = v.facts.find((f) => f.kind === 'route')!;
    expect(filesForFact(v, route).map((f) => f.path)).toEqual(route.sources.filter((p) => v.files.some((f) => f.path === p)).sort());
    expect(filesForFact(v, null)).toHaveLength(v.files.length);
  });
  it('the file detail pop-up shows full details', () => {
    const v = buildProjectView(snapshot, studioStore.getState().understanding.result);
    const f = v.files.find((x) => x.path === 'client/app.js')!;
    const m = renderToStaticMarkup(createElement(FileDetail, { file: f, onClose: noop }));
    for (const k of ['Path', 'Folder', 'Status', 'Language', 'Calls it makes']) expect(m).toContain(`>${k}</th>`);
  });
  it('without a finished reading it still shows the files and offers to read the project', () => {
    const s = studioStore.getState();
    studioStore.setState({ ...s, understanding: { ...s.understanding, status: 'idle', result: undefined } });
    const m = render({ understanding: { run: noop, cancel: noop, setLabels: () => null, removeCorrection: noop, clearCorrections: noop } });
    expect(m).toContain('aria-label="Read the project"');
    expect(m).toContain('In short');
  });
});
