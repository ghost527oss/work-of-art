// @node: F3.5
// Server-render tests for the rewired Studio. The global stores are seeded and reset around each test.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderScreen5 } from './helpers/screen5Render';
import ProjectPanel from '../src/components/screen3/ProjectPanel';
import { StudioLayout } from '../src/components/StudioLayout';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { layoutStore } from '../src/hooks/useLayout';
import { shellStore } from '../src/hooks/useShell';
import { DEFAULT_LAYOUT, type LayoutState } from '../src/store/layoutSlice';
import { INITIAL_VIEW, type ShellView } from '../src/store/shellView';
import { beginIngestion, completeIngestion, initialState, studioStore, withLog } from '../src/store/useStudioStore';

const noop = () => undefined;
const assistant = { send: () => null, cancel: noop, clear: noop };
const snapshot = buildSampleSnapshot('static-site', 1);
const target = { owner: 'sample', repo: 'static-site', source: 'sample' as const, sampleId: 'static-site' };

function seedLoaded() {
  let s = beginIngestion(initialState(), target, 1);
  s = completeIngestion(s, s.ingestion.runId, snapshot, 2);
  studioStore.setState(s);
}

function render() {
  return renderToStaticMarkup(
    createElement(StudioLayout, { onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop, onBack: noop, assistant }),
  );
}

function setLayout(l: LayoutState) {
  layoutStore.setState(l);
}
function setView(v: ShellView) {
  shellStore.setState(v);
}

beforeEach(() => {
  seedLoaded();
  setLayout(DEFAULT_LAYOUT);
  setView(INITIAL_VIEW);
});
afterEach(() => {
  studioStore.setState(initialState());
  setLayout(DEFAULT_LAYOUT);
  setView(INITIAL_VIEW);
});

describe('Studio shell (Screen 3)', () => {
  it('renders nothing without a snapshot', () => {
    studioStore.setState(initialState());
    expect(render()).toBe('');
  });

  // F16.4: Screen 3 is the locked Halloween studio. Project info moved into the Project panel; Back to Start and
  // Reset session moved into the Settings window; the removed labels are gone from the main view.
  it('contains the lava bar, the toolbar, the sandbox, and the AI panel (default layout), and no removed label', () => {
    const html = render();
    expect(html.match(/<nav class="toolbar s3-toolbar"/g)).toHaveLength(1);
    expect(html).toContain('<main class="s3-shell s3-panel-open">');
    expect(html).toContain('class="s3-lava"');
    expect(html).toContain('Sandbox Preview');
    expect(html).toContain('class="ai-chat-status"'); // Phase 5: the chat's one status row replaces the mode banner
    expect(html).not.toContain('Mock mode: responses are canned examples.');
    expect(html).toMatch(/<div><section class="ai-chat"/); // the wrapper is not hidden when AI Chat is open
    for (const gone of ['Sample: static-site', '>Back to Start</button>', 'Reset session</button>', 'Saved in this browser', 'Inventory (']) expect(html).not.toContain(gone);
    expect(html).toContain('class="s3-ground"');
    expect(html).toContain('class="s3-layer"');
  });

  it('the Project icon opens the merged Project section (loaded on demand) in the right panel', () => {
    setLayout({ openPanel: 'project', collapsed: false, width: 'narrow' });
    const html = render();
    expect(html).toContain('aria-label="Loading Project"');
    expect(html).toMatch(/aria-label="Project"[^>]*aria-pressed="true"/);
    // F16.10: the old separate blocks are not rendered on Screen 3 any more.
    expect(html).not.toContain('Inventory (');
    expect(html).not.toContain('id="coverage-heading"');
  });

  it('locks the page: the root is fixed to the screen size with no page scroll', () => {
    const css = readFileSync(fileURLToPath(new URL('../src/styles/screen3.css', import.meta.url)), 'utf8');
    expect(css).toMatch(/\.studio-root\.s3-root \{[^}]*height: 100dvh;[^}]*overflow: hidden/);
    expect(css).toMatch(/\.s3-shell \{[^}]*height: 100dvh;[^}]*overflow: hidden/);
    expect(render()).toContain('class="studio-root s3-root"');
  });

  it('keeps the AI panel in the page but hidden when another panel or none is open', () => {
    setLayout({ openPanel: 'log', collapsed: false, width: 'narrow' });
    let html = render();
    expect(html).toMatch(/<div hidden=""><section class="ai-chat"/);
    setLayout({ openPanel: null, collapsed: false, width: 'narrow' });
    html = render();
    expect(html).toMatch(/<div hidden=""><section class="ai-chat"/);
    expect(html).toMatch(/<aside[^>]* hidden=""/);
  });

  it('shows exactly the opened panel title in the frame, for each panel', () => {
    const titles: Array<[LayoutState['openPanel'], string]> = [
      ['edit', 'Edit'],
      ['ai', 'AI Chat'],
      ['log', 'Log'],
      ['history', 'History'],
      ['journal', 'Journal'],
    ];
    for (const [id, title] of titles) {
      setLayout({ openPanel: id, collapsed: false, width: 'narrow' });
      expect(render()).toContain(`<h2>${title}</h2>`);
    }
  });

  it('the Log panel lists the session log entries (the 2B note is gone)', () => {
    setLayout({ openPanel: 'log', collapsed: false, width: 'narrow' });
    const html = render();
    expect(html).toContain('Session log');
    expect(html).toContain('ingest_completed');
    expect(html).not.toContain('Planning and skill entries arrive in sub-phase 2B.');
  });

  it('placeholder panels name their sub-phase', () => {
    setLayout({ openPanel: 'edit', collapsed: false, width: 'narrow' });
    expect(render()).toContain('Editing tools arrive in sub-phase 2E.');
    setLayout({ openPanel: 'history', collapsed: false, width: 'narrow' });
    expect(render()).toContain('No changes yet.');
    setLayout({ openPanel: 'journal', collapsed: false, width: 'narrow' });
    // 2F: the Journal replaces the placeholder.
    expect(render()).not.toContain('Arrives in sub-phase 2F.');
    expect(render()).toContain('Journal');
  });

  it('collapsed panel shows Expand and marks the shell as folded (no divider)', () => {
    setLayout({ openPanel: 'ai', collapsed: true, width: 'narrow' });
    const html = render();
    expect(html).toContain('aria-label="Expand AI Chat"');
    expect(html).toContain('<main class="s3-shell s3-panel-folded">');
    expect(html).not.toContain('s3-divider');
    setLayout({ openPanel: 'ai', collapsed: false, width: 'wide' });
    const open = render();
    expect(open).toContain('<main class="s3-shell s3-panel-open s3-wide">');
    expect(open).toContain('class="s3-divider"');
  });

  it('has no Apply, Approve, Reject, Pause, Resume, Step, or Stop button', () => {
    const buttons = [...render().matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((m) => m[1]);
    for (const label of buttons) expect(label).not.toMatch(/^(Apply|Approve|Reject|Pause|Resume|Step|Stop)$/);
  });

  it('still shows the background reload status and error blocks (existing behavior)', () => {
    const s = studioStore.getState();
    studioStore.setState(beginIngestion(s, target, 3, { keepSnapshot: true }));
    // F16.10: the status lives in the Project section.
    const m = renderToStaticMarkup(createElement(ProjectPanel, { onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop }));
    expect(m).toContain('Reloading selected folders from');
  });
});

describe('Screens 4 and 5 inside the shell', () => {
  // F17.3: Screen 4 is the new minimal scene, loaded lazily (its own markup is tested in screen4Shell.test.tsx);
  // it has no Sandbox, no toolbar, and no Stop bar.
  it('Screen 4: the lazy Skeleton Crew scene, no Sandbox, no toolbar', () => {
    setView({ screen: 'skeleton' });
    const html = render();
    expect(html).toContain('aria-label="Loading Skeleton Crew"');
    expect(html).not.toContain('Sandbox (coming in sub-phase 2E)');
    expect(html).not.toContain('class="toolbar"');
    expect(html).not.toContain('Studio tools');
  });
  it('Screen 5: the lazy full-screen page with the area heading, no toolbar (F17.11)', () => {
    setView({ screen: 'domain', area: 'api_data' });
    const html = render();
    expect(html).toContain('studio-root s5-host');
    expect(html).toContain('aria-label="Loading Domain Debugging"');
    expect(html).not.toContain('Studio tools');
    const page = renderScreen5('api_data');
    expect(page).toContain('<span>APIs &amp; Data</span></h1>');
    expect(page).not.toContain('Studio tools');
  });
  it('a remount keeps the screen because it comes from the store', () => {
    setView({ screen: 'skeleton' });
    expect(render()).toContain('aria-label="Loading Skeleton Crew"');
    expect(render()).toContain('aria-label="Loading Skeleton Crew"');
    setView({ screen: 'domain', area: 'backend' });
    expect(render()).toContain('aria-label="Loading Domain Debugging"');
    expect(render()).toContain('aria-label="Loading Domain Debugging"');
  });
});

describe('static checks', () => {
  const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
  it('StudioLayout imports no engine module, and the shell files are tagged F3.5', () => {
    const layout = read('../src/components/StudioLayout.tsx');
    expect(layout).not.toMatch(/from\s+['"]\.\.\/engine/);
    for (const f of ['StudioLayout', 'ProjectInfo', 'LogPanel']) {
      expect(read(`../src/components/${f}.tsx`)).toContain('@node: F3.5');
    }
  });
  it('withLog is untouched and exported for later specs', () => {
    expect(typeof withLog).toBe('function');
  });
});
