// @node: F17.11
// Phase 5 B4 follow-up, piece 3: a pure backend / library project (no HTML page, no JSX/Vue/Svelte component at
// all) never shows "No previewable HTML page was found, so visual fixes were skipped." in the Run Summary, and
// the mini preview shows the crew's active file (path and line only) instead of a facts card about a page that
// never existed.
import { afterEach, describe, expect, it } from 'vitest';
import { detectPreviewMode } from '../src/preview/previewMode';
import { practiceContent } from '../src/engine/practiceScript';
import { hidesNoPageNote } from '../src/components/screen5/Screen5Dashboard';
import { CREW_NOTES } from '../src/store/crewRunState';
import { studioStore, initialState } from '../src/store/useStudioStore';
import { BAD_JS, scannedState } from './helpers/crewWorld';
import { renderScreen5 } from './helpers/screen5Render';

const noop = () => undefined;
const harness = { submitText: () => false, run: noop, stop: noop };
const scan = { ensure: noop, run: noop, cancel: noop };

afterEach(() => { studioStore.setState(initialState()); });

describe('detectPreviewMode: a pure JS/backend fixture has no entry page and no components', () => {
  it('BAD_JS alone (no HTML, no JSX) detects as source with hasComponents: false', async () => {
    const s = await scannedState({ 'app.js': BAD_JS });
    const effective = (p: string) => practiceContent(s.snapshot!, s.work.applied, p);
    const d = detectPreviewMode(s.snapshot!, effective);
    expect(d.entryPath).toBeUndefined();
    expect(d.hasComponents).toBe(false);
  });
});

const previewActions = {
  init: noop, setMode: noop, setWidth: noop, setComponent: noop, setEntry: noop, setScripts: noop,
  startBridge: noop, stopBridge: noop, onFrameLoad: noop, setBuilt: noop, checkLayout: async () => undefined, markContent: noop,
};

describe('hidesNoPageNote (pure)', () => {
  it('hides the note for Security regardless of project shape', () => {
    expect(hidesNoPageNote('security', false, CREW_NOTES.measureNoPage)).toBe(true);
    expect(hidesNoPageNote('security', true, CREW_NOTES.measureNoPage)).toBe(true);
  });
  it('hides the note for every area once the project is a pure backend/library', () => {
    for (const area of ['frontend', 'backend', 'api_data', 'security'] as const) {
      expect(hidesNoPageNote(area, true, CREW_NOTES.measureNoPage)).toBe(true);
    }
  });
  it('shows the note for a non-Security area of a project that does have a page', () => {
    expect(hidesNoPageNote('frontend', false, CREW_NOTES.measureNoPage)).toBe(false);
    expect(hidesNoPageNote('backend', false, CREW_NOTES.measureNoPage)).toBe(false);
  });
  it('never hides a different measure note (ok, scripts off, timeout, a real failure), even for Security or a pure backend', () => {
    for (const note of [CREW_NOTES.measureOk, CREW_NOTES.measureScriptsOff, CREW_NOTES.measureTimeout, CREW_NOTES.measureFailed, CREW_NOTES.measureAlready]) {
      expect(hidesNoPageNote('security', true, note)).toBe(false);
    }
  });
});

describe('Screen5Dashboard: the pure-backend mini preview and Run Summary suppression', () => {
  it('shows "No page or component UI was found" (not a page-missing error) when no crew item is active', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = renderScreen5('backend', { harness, scan, preview: previewActions });
    expect(m).toContain('No page or component UI was found. This looks like a backend or a library.');
    expect(m).not.toContain('No previewable HTML page was found');
  });
});
