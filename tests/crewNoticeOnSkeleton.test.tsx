// @node: F14.8
// Regression for the A14 browser gate: the first-live-request notice lives in the AI panel, which the Skeleton Crew screen does not
// mount. A crew run's first AI request (Deep Audit or AI fix) is held for that notice, so without it on this screen the run showed
// "Auditing..." and waited for a button nobody could see. The notice must show on the Skeleton Crew screen while a request is held.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { StudioLayout } from '../src/components/StudioLayout';
import type { AssistantUiState } from '../src/hooks/useAssistant';
import { shellStore } from '../src/hooks/useShell';
import { INITIAL_VIEW } from '../src/store/shellView';
import { createStore, initialState, studioStore } from '../src/store/useStudioStore';
import { BAD_JS, scannedState } from './helpers/crewWorld';
import { renderScreen5 } from './helpers/screen5Render';
import { AINotice } from '../src/components/AINotice';
import { readFileSync } from 'node:fs';

const noop = () => undefined;
const liveUi = (noticeOpen: boolean) => createStore<AssistantUiState>({
  status: { kind: 'live', ready: true, providers: [{ id: 'gemini', configured: true }] },
  noticeOpen,
});
const crew = {
  run: {
    actions: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }), stop: noop },
    crewRun: null, stopReason: null, ui: createStore({ stopReason: null, deepAuditRequested: false, recipeWaiting: null }),
  },
  resume: { state: { kind: 'none' } as const, actions: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop } },
};
const screen = (noticeOpen: boolean, calls: string[] = []) => renderToStaticMarkup(createElement(StudioLayout, {
  onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop, onBack: noop,
  assistant: { send: () => null, cancel: noop, clear: noop, ui: liveUi(noticeOpen), acceptNotice: () => { calls.push('ok'); }, discardHeld: () => { calls.push('cancel'); } },
  harness: { submitText: () => false, run: noop, stop: noop }, scan: { ensure: noop, run: noop, cancel: noop }, crew,
} as never));

describe('first-live-request notice on the Skeleton Crew screen (A14 gate fix)', () => {
  afterEach(() => { studioStore.setState(initialState()); shellStore.setState(INITIAL_VIEW); });

  it('shows the notice with OK and Cancel above the Run panel while a request is held (the Run panel is on Screen 5 since F17.3)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    // F17.11: Screen 5 is a lazy part; the shell hands it the notice it builds (checked here), and Screen 5 shows it.
    expect(readFileSync('src/components/StudioLayout.tsx', 'utf8')).toContain('live: harness ? { harness, scan, crew, preview, notice,');
    const notice = createElement(AINotice, { status: liveUi(true).getState().status, onOk: noop, onCancel: noop });
    const m = renderScreen5('frontend', { harness: { submitText: () => false, run: noop, stop: noop }, scan: { ensure: noop, run: noop, cancel: noop }, crew: crew as never, notice });
    expect(m).toContain('Before the first live request');
    expect(m).toContain('Your question is on hold. It is sent only when you press OK.');
    expect(m.indexOf('Before the first live request')).toBeLessThan(m.indexOf('id="run-panel-heading"'));
  });

  it('the bare Screen 4 still shows the notice while a request is held, so a run started there never waits unseen (F17.3)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    shellStore.setState({ screen: 'skeleton' });
    const m = screen(true);
    expect(m).toContain('class="s4-notice"');
    expect(m).toContain('Your question is on hold. It is sent only when you press OK.');
  });

  it('shows no notice when none is open', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    shellStore.setState({ screen: 'skeleton' });
    expect(screen(false)).not.toContain('Before the first live request');
  });
});
