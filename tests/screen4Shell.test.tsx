// @node: F17.3
// The minimal Screen 4: one background map for everything on a painted shape, the hollow Return button on the painted
// ring, Escape rules, nothing else on the screen (no Stop bar, pop-up buttons, or global Stop / Complete), every run
// control reachable on Screen 5 instead, the lazy Screen 4 code part, and Loading A walking in from the left.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { renderScreen5 } from './helpers/screen5Render';
import { bgMap, bgVars, circleOf, rectOf, toScreen } from '../src/components/screen4/bgMap';
import { leave } from '../src/components/screen4/leave';
import Screen4 from '../src/components/screen4/Screen4';
import { escapeLeaves, type EscapeInput } from '../src/components/screen4/useEscapeToStudio';
import { entryOf } from '../src/components/screen2/warriorScene';
import { StudioLayout } from '../src/components/StudioLayout';
import { SCREEN4_BG, SCREEN4_FRAMES } from '../src/config/screen4Limits';
import type { AssistantUiState } from '../src/hooks/useAssistant';
import { shellStore } from '../src/hooks/useShell';
import { INITIAL_VIEW } from '../src/store/shellView';
import { createStore, initialState, studioStore } from '../src/store/useStudioStore';
import { partsFor } from '../src/three/scenePrep';
import { BAD_JS, scannedState } from './helpers/crewWorld';

const read = (rel: string) => readFileSync(rel, 'utf8');
const noop = () => undefined;
const crew = {
  run: {
    actions: { start: async () => ({ ok: true }), setMode: () => ({ ok: true }), applyRecipe: () => ({ ok: true }), rejectRecipe: () => ({ ok: true }), continueAfterQuota: () => ({ ok: true }), stop: noop },
    crewRun: null, stopReason: null, ui: createStore({ stopReason: null, deepAuditRequested: false, recipeWaiting: null }),
  },
  resume: { state: { kind: 'none' } as const, actions: { resume: async () => ({ ok: true }), dismiss: noop, dismissNotice: noop } },
};
const assistant = (noticeOpen: boolean) => ({
  send: () => null, cancel: noop, clear: noop, acceptNotice: noop, discardHeld: noop,
  ui: createStore<AssistantUiState>({ status: { kind: 'live', ready: true, providers: [{ id: 'gemini', configured: true }] }, noticeOpen }),
});
const layout = (noticeOpen = false) => renderToStaticMarkup(createElement(StudioLayout, {
  onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop, onBack: noop,
  assistant: assistant(noticeOpen), harness: { submitText: () => false, run: noop, stop: noop }, scan: { ensure: noop, run: noop, cancel: noop }, crew,
} as never));
afterEach(() => { studioStore.setState(initialState()); shellStore.setState(INITIAL_VIEW); });

describe('background map (picture px -> screen px)', () => {
  it('the picture size is the real file size', () => expect(SCREEN4_BG).toEqual({ w: 1376, h: 768 }));
  it('at the picture size it is one to one', () => expect(bgMap(1376, 768)).toEqual({ s: 1, x: 0, y: 0 }));
  it('landscape windows are cover-fitted and centred', () => {
    const m = bgMap(1920, 1080);
    expect(m.s).toBeCloseTo(1080 / 768, 6);
    // Centred, then moved 7.5 px so the picture's right edge (the Security count) stays on screen (F17.14).
    expect(m.x).toBeCloseTo(1920 - 1376 * m.s, 6);
    expect(m.y).toBe(0);
    // @node: F17.14 A very wide screen fits the safe box's height (the Return ring is never cut off the top).
    const w = bgMap(2560, 1080);
    expect(w.s).toBeCloseTo(1080 / (768 - 24), 6);
    expect(w.x).toBeGreaterThan(0);
  });
  it('narrow windows show the whole scene, smaller (F17.14: the card and every window stay on screen)', () => {
    const m = bgMap(375, 812);
    expect(m.s).toBeCloseTo(375 / (1376 - 30), 6);
    const card = rectOf(m, SCREEN4_FRAMES.preview);
    expect(card.x).toBeGreaterThan(0);
    expect(card.x + card.w).toBeLessThan(375);
  });
  it('maps points, rects and circles, and writes the CSS variables', () => {
    const m = { s: 2, x: 10, y: -4 };
    expect(toScreen(m, 5, 6)).toEqual({ x: 20, y: 8 });
    expect(rectOf(m, { x0: 1, y0: 2, x1: 4, y1: 6 })).toEqual({ x: 12, y: 0, w: 6, h: 8 });
    expect(circleOf(m, { cx: 10, cy: 10, r: 5 })).toEqual({ x: 20, y: 6, w: 20, h: 20 });
    expect(bgVars(m)).toEqual({ '--bg-s': '2.00000', '--bg-x': '10.00px', '--bg-y': '-4.00px' });
  });
  it('the painted frames lie inside the picture', () => {
    const { ret, preview, portal, ground, watcher, topFrame } = SCREEN4_FRAMES;
    for (const c of [ret, topFrame]) { expect(c.cx - c.r).toBeGreaterThan(0); expect(c.cy - c.r).toBeGreaterThan(0); }
    for (const r of [preview, portal]) { expect(r.x0).toBeLessThan(r.x1); expect(r.y0).toBeLessThan(r.y1); expect(r.x1).toBeLessThanOrEqual(1376); expect(r.y1).toBeLessThanOrEqual(768); }
    expect(ground.y1).toBe(768);
    expect(watcher.cx).toBeGreaterThan(1200);
    expect(portal.y0).toBeGreaterThan(preview.y1); // the portal stands under the preview box
  });
});

describe('Escape', () => {
  const base: EscapeInput = { key: 'Escape', defaultPrevented: false, targetTag: 'BODY', editable: false, dialogOpen: false, menuOpen: false, picked: false };
  it('leaves the screen', () => expect(escapeLeaves(base)).toBe(true));
  it('not for another key, a handled key, typing, an open pop-up or menu, or a picked skeleton', () => {
    expect(escapeLeaves({ ...base, key: 'Enter' })).toBe(false);
    expect(escapeLeaves({ ...base, defaultPrevented: true })).toBe(false);
    for (const t of ['INPUT', 'TEXTAREA', 'SELECT']) expect(escapeLeaves({ ...base, targetTag: t })).toBe(false);
    expect(escapeLeaves({ ...base, editable: true })).toBe(false);
    expect(escapeLeaves({ ...base, dialogOpen: true })).toBe(false);
    expect(escapeLeaves({ ...base, menuOpen: true })).toBe(false);
    expect(escapeLeaves({ ...base, picked: true })).toBe(false);
  });
});

describe('leaving saves first', () => {
  it('saves, then moves; a failing save still moves', () => {
    const calls: string[] = [];
    leave(() => calls.push('move'), () => calls.push('save'));
    expect(calls).toEqual(['save', 'move']);
    const after: string[] = [];
    expect(() => leave(() => after.push('move'), () => { throw new Error('x'); })).toThrow();
    expect(after).toEqual(['move']);
  });
});

describe('Screen 4 is minimal', () => {
  const m = renderToStaticMarkup(createElement(Screen4));
  it('draws the picture through the map and the hollow Return button on the painted ring', () => {
    expect(m).toContain('class="s4-root"');
    expect(m).toContain('src="/asset/screen4/screen4-bg.webp"');
    expect(m).toContain('aria-label="Return to Studio"');
    expect(m).toContain('--cx:65.5;--cy:60.5;--r:25');
    expect(m).toContain('--bg-s:1.00000');
  });
  it('has nothing else: no run controls, pop-up buttons, Stop bar, or global Stop / Complete', () => {
    // Only the four window frames (F17.4), the four skeletons (F17.6) and the Return button; Stop and Complete appear only on a lit window.
    const names = [...m.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((x) => x[1]);
    expect(names).toEqual(['Frontend: place a skeleton here first', 'Backend: place a skeleton here first', 'APIs &amp; Data: place a skeleton here first', 'Security: place a skeleton here first', 'Skeleton 1', 'Skeleton 2', 'Skeleton 3', 'Skeleton 4', 'Return to Studio']);
    for (const t of ['stop-bar', 'run-panel-heading', 'Crew narration', 'Resume', 'What was', 'Approve', 'Complete', 'Command', 'Worker slots', 'class="sandbox']) expect(m).not.toContain(t);
    expect(m).not.toMatch(/>Preview</); // the card is labelled "Preview of ...", but there is no Preview button
  });
  it('has a polite live region and no emoji', () => {
    expect(m).toContain('aria-live="polite"');
    expect(read('src/components/screen4/Screen4.tsx')).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('the Studio shell: Screen 4 lazy and bare, the run controls on Screen 5', () => {
  it('Screen 4: no Stop bar, no run controls, the lazy screen part', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    shellStore.setState({ screen: 'skeleton' });
    const m = layout();
    expect(m).not.toContain('stop-bar');
    expect(m).not.toContain('run-panel-heading');
    expect(m).toContain('aria-label="Loading Skeleton Crew"');
    expect(m).toContain('studio-root s4-host');
  });
  it('Screen 4 shows the first-live-request notice only while a request is held (A14)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    shellStore.setState({ screen: 'skeleton' });
    expect(layout(true)).toContain('class="s4-notice"');
    expect(layout(true)).toContain('Before the first live request');
    expect(layout(false)).not.toContain('s4-notice');
  });
  // F17.3 moved every run control from Screen 4 to Screen 5's inline side panel; Phase 5 E3/E4 then moved them again,
  // off the side panel and behind the compact dashboard's icon dock and its one automatic Start/Stop icon.
  it('Screen 5 carries the crew experience that left Screen 4 (R17), now through the compact dashboard (Phase 5 E3/E4)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    // F17.11: the new Screen 5 (rendered with the props the shell passes); its Stop / Complete menu replaces the Stop bar.
    const m = renderScreen5('frontend', { harness: { submitText: () => false, run: noop, stop: noop }, scan: { ensure: noop, run: noop, cancel: noop }, crew: crew as never });
    expect(m).not.toContain('stop-bar');
    expect(m).toContain('aria-label="Stop or Complete"');
    expect(m).not.toContain('id="run-panel-heading"'); // the ticks and pickers left with the Run panel (Phase 5 E4: automatic by default)
    expect(m).toContain('aria-label="Start the automatic crew"');
    expect(m).not.toContain('Worker slots');
    expect(m).toContain('aria-label="Area Links"'); // Links between areas is now the Area Links drawer
    expect(m).toContain('aria-label="Run Summary"'); // What was and was not checked's run-facing sibling, Run Summary, is a drawer
    expect(m).toContain('aria-label="Crew Narration"');
    expect(m).not.toContain('Type a command');
    expect(m).not.toContain('Open Skeleton Crew and press Scan again');
  });
});

describe('loading the Screen 4 code, and Loading A from the left', () => {
  it('Loading A loads the Screen 4 chunk as a real task part', () => {
    const code = partsFor(4).find((p) => p.id === 's4-code');
    expect(code).toMatchObject({ kind: 'task', label: 'Screen 4 code' });
    expect(typeof code?.run).toBe('function');
    expect(read('src/components/StudioLayout.tsx')).toContain("load={() => import('./screen4/Screen4')}");
  });
  it('the warrior enters from the left only when asked; Loading A and B both ask for the right (Phase 5 L1)', () => {
    expect(entryOf('left', 1376, 200)).toEqual({ stageX: -80, yaw: Math.PI / 2, step: 1 });
    expect(entryOf('right', 1376, 200)).toEqual({ stageX: 1456, yaw: -Math.PI / 2, step: -1 });
    expect(read('src/components/loading/TransitionLoading.tsx')).toContain("enterFrom: 'right'");
    expect(read('src/components/screen2/LoadingStreet.tsx')).not.toContain('enterFrom');
  });
});
