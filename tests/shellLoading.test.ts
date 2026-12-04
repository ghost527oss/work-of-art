// @node: F17.1
// Screen 4 and Screen 5 are reached through the loading view; a loading view is saved as its target; a restored
// Screen 4 or 5 goes through its loading screen only when the app passes `screenRestored`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { shellActions, shellStore } from '../src/hooks/useShell';
import { buildSessionRecord, SESSION_KEY, type SessionRecord } from '../src/store/sessionRecord';
import {
  AREAS, INITIAL_VIEW, backToSkeleton, backToStudio, loadingBack, loadingDone, openDomain, openSkeleton, savedScreenOf, toolbarVisible,
  viaLoading, viewWhenStudio, type LoadingView, type ShellView,
} from '../src/store/shellView';
import { initialState, type StudioState } from '../src/store/useStudioStore';
import { recordingStorage } from './helpers/sessionFakes';
import { makePage, network } from './helpers/sessionHarness';

const studio: ShellView = { screen: 'studio' };
const skeleton: ShellView = { screen: 'skeleton' };
const loadA = (from: LoadingView['from'] = { screen: 'studio' }): LoadingView => ({ screen: 'loading', to: { screen: 'skeleton' }, from });

describe('viaLoading and the loading moves (pure)', () => {
  it('Screen 3 -> Loading A -> Screen 4', () => {
    const v = viaLoading(studio, openSkeleton(studio));
    expect(v).toEqual({ screen: 'loading', to: { screen: 'skeleton' }, from: studio });
    expect(loadingDone(v)).toEqual(skeleton);
  });
  it('Screen 4 -> Loading B -> Screen 5, and Screen 5 -> Loading A -> Screen 4', () => {
    for (const a of AREAS) {
      const b = viaLoading(skeleton, openDomain(skeleton, a.id));
      expect(b).toEqual({ screen: 'loading', to: { screen: 'domain', area: a.id }, from: skeleton });
      expect(loadingDone(b)).toEqual({ screen: 'domain', area: a.id });
    }
    const d: ShellView = { screen: 'domain', area: 'security' };
    expect(viaLoading(d, backToSkeleton(d))).toEqual({ screen: 'loading', to: skeleton, from: d });
    expect(viaLoading(d, openDomain(d, 'backend'))).toEqual({ screen: 'loading', to: { screen: 'domain', area: 'backend' }, from: d });
  });
  it('Back returns to where the user came from', () => {
    const d: ShellView = { screen: 'domain', area: 'frontend' };
    expect(loadingBack(loadA())).toEqual(studio);
    expect(loadingBack(loadA(d))).toBe(d);
  });
  it('moves that are not allowed return the same object, also on a loading view', () => {
    const l = loadA();
    expect(viaLoading(skeleton, openSkeleton(skeleton))).toBe(skeleton);
    expect(viaLoading(studio, openDomain(studio, 'frontend'))).toBe(studio);
    expect(viaLoading(l, skeleton)).toBe(l);
    expect(openSkeleton(l)).toBe(l);
    expect(openDomain(l, 'backend')).toBe(l);
    expect(backToSkeleton(l)).toBe(l);
    expect(loadingDone(skeleton)).toBe(skeleton);
    expect(loadingBack(studio)).toBe(studio);
  });
  it('Return to Studio cancels a loading screen; the toolbar stays Screen 3 only; leaving the Studio resets it', () => {
    expect(backToStudio(loadA())).toEqual(INITIAL_VIEW);
    expect(toolbarVisible(loadA())).toBe(false);
    expect(viewWhenStudio(loadA(), false)).toEqual(INITIAL_VIEW);
    const l = loadA();
    expect(viewWhenStudio(l, true)).toBe(l);
  });
  it('a loading view is saved as its target', () => {
    expect(savedScreenOf(loadA())).toEqual(skeleton);
    expect(savedScreenOf(skeleton)).toBe(skeleton);
    const s0 = initialState();
    const state: StudioState = {
      ...s0, experience: 'studio', snapshot: buildSampleSnapshot('static-site', 1),
      ingestion: { ...s0.ingestion, status: 'done', target: { owner: 'sample', repo: 'static-site', source: 'sample', sampleId: 'static-site' } },
    };
    const b = (view: ShellView) => buildSessionRecord({ state, view, restoreStatus: 'idle' })!.screen;
    expect(b(loadA())).toEqual({ screen: 'skeleton' });
    expect(b({ screen: 'loading', to: { screen: 'domain', area: 'api_data' }, from: skeleton })).toEqual({ screen: 'domain', area: 'api_data' });
  });
});

describe('shellActions go through the loading screen', () => {
  it('Skeleton Crew, a window, Back, and Return to Studio', () => {
    shellStore.setState(INITIAL_VIEW);
    shellActions.openSkeleton();
    expect(shellStore.getState()).toEqual(loadA());
    shellActions.openSkeleton(); // ignored while loading
    expect(shellStore.getState()).toEqual(loadA());
    shellActions.loadingDone();
    expect(shellStore.getState()).toEqual(skeleton);
    shellActions.openDomain('backend');
    expect(shellStore.getState()).toEqual({ screen: 'loading', to: { screen: 'domain', area: 'backend' }, from: skeleton });
    shellActions.loadingBack();
    expect(shellStore.getState()).toEqual(skeleton);
    shellActions.openDomain('backend');
    shellActions.loadingDone();
    shellActions.backToSkeleton();
    expect(shellStore.getState()).toEqual({ screen: 'loading', to: skeleton, from: { screen: 'domain', area: 'backend' } });
    shellActions.backToStudio();
    expect(shellStore.getState()).toEqual(INITIAL_VIEW);
  });
  it('loadRestored turns a restored Screen 4 or 5 into its loading screen, with Back to Screen 3', () => {
    shellStore.setState({ screen: 'domain', area: 'security' });
    shellActions.loadRestored();
    expect(shellStore.getState()).toEqual({ screen: 'loading', to: { screen: 'domain', area: 'security' }, from: INITIAL_VIEW });
    shellActions.loadingBack();
    expect(shellStore.getState()).toEqual(INITIAL_VIEW);
    const before = shellStore.getState();
    shellActions.loadRestored(); // Screen 3 stays Screen 3
    expect(shellStore.getState()).toBe(before);
  });
});

describe('session restore through the loading screen', () => {
  const rec = (screen: SessionRecord['screen']): SessionRecord => ({ version: 1, savedAt: 1, target: { source: 'sample', owner: 'sample', repo: 'static-site', sampleId: 'static-site' }, screen, preview: { width: 768, mode: 'auto' }, notes: { crewWasActive: false, previewOnlyCount: 0 } });
  const page = (screen: SessionRecord['screen'], hook?: (shell: { update(fn: (v: ShellView) => ShellView): void }) => void) =>
    makePage(recordingStorage({ [SESSION_KEY]: JSON.stringify(rec(screen)) }), network(), hook ? { screenRestored: hook } : {});

  it('with the app hook, a restored Screen 5 shows Loading B first, and the Log still says screen 5', async () => {
    let calls = 0;
    const p = page({ screen: 'domain', area: 'security' }, (shell) => { calls++; shell.update((v) => viaLoading(INITIAL_VIEW, v)); });
    p.sessionCtl.actions.startup();
    await p.settle(); p.mountSandbox(); await p.settle();
    expect(calls).toBe(1);
    expect(p.shell.getState()).toEqual({ screen: 'loading', to: { screen: 'domain', area: 'security' }, from: INITIAL_VIEW });
    expect(p.studio.getState().log.some((e) => e.message.endsWith('screen 5.'))).toBe(true);
    p.dispose();
  });
  it('without the hook (every older harness) the shell is exactly the saved screen, as before', async () => {
    const p = page({ screen: 'skeleton' });
    p.sessionCtl.actions.startup();
    await p.settle(); p.mountSandbox(); await p.settle();
    expect(p.shell.getState()).toEqual({ screen: 'skeleton' });
    p.dispose();
  });
  it('a restored Screen 3 never calls the hook', async () => {
    let calls = 0;
    const p = page({ screen: 'studio' }, () => { calls++; });
    p.sessionCtl.actions.startup();
    await p.settle(); p.mountSandbox(); await p.settle();
    expect(calls).toBe(0);
    p.dispose();
  });
  it('the app instance passes shellActions.loadRestored', () => {
    expect(readFileSync('src/hooks/useSessionRestore.ts', 'utf8')).toContain('screenRestored: shellActions.loadRestored');
  });
});
