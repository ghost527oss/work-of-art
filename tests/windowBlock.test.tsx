// @node: F17.4
// The four wooden windows: staggered placement on the web, dim and lit markup, Stop and Complete only on a lit window,
// the count lines, the sill line, and the CSS rules for the halo, the hover lift, reduced motion, and touch screens.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import Screen4 from '../src/components/screen4/Screen4';
import { DIM_HINT, WindowBlock } from '../src/components/screen4/WindowBlock';
import { clearWindowData, windowData } from '../src/components/screen4/windowData';
import { frameBox, sillOf, windowLine, windowName } from '../src/components/screen4/windowModel';
import { SCREEN4_FRAMES, SCREEN4_WINDOWS, WINDOW_FRAME_PICTURE } from '../src/config/screen4Limits';
import { initialState, studioStore } from '../src/store/useStudioStore';
import { partsFor } from '../src/three/scenePrep';
import { BAD_JS, FIXED_JS, scannedState } from './helpers/crewWorld';

const noop = () => undefined;
const block = (lit: boolean, line = '3 bugs') => renderToStaticMarkup(createElement(WindowBlock, {
  place: SCREEN4_WINDOWS[0]!, lit, line, onOpen: noop, onDim: noop, onStop: noop, onComplete: noop,
}));
const css = readFileSync('src/styles/screen4.css', 'utf8');
const rule = (sel: string) => { const i = css.indexOf(`${sel} {`); return i < 0 ? '' : css.slice(i, css.indexOf('}', i)); };

afterEach(() => { studioStore.setState(initialState()); clearWindowData(); });

describe('placement', () => {
  it('four windows in reading order, staggered (not a grid), inside the picture, clear of the painted controls', () => {
    expect(SCREEN4_WINDOWS.map((w) => w.area)).toEqual(['frontend', 'backend', 'api_data', 'security']);
    const xs = new Set(SCREEN4_WINDOWS.map((w) => w.cx));
    const ys = new Set(SCREEN4_WINDOWS.map((w) => w.cy));
    expect(xs.size).toBe(4);
    expect(ys.size).toBe(4);
    const boxes = SCREEN4_WINDOWS.map(frameBox);
    const p = SCREEN4_FRAMES.preview;
    for (const b of boxes) {
      expect(b.x0).toBeGreaterThan(p.x1); // right of the preview box (middle-right and right)
      expect(b.y0 - 26).toBeGreaterThan(0); // the title fits above
      expect(b.y1 + 22).toBeLessThan(SCREEN4_FRAMES.ground.y0); // the count line stays above the ground band
      expect(b.x1).toBeLessThan(1376);
      expect(b.x1 < SCREEN4_FRAMES.watcher.cx - 40 || b.y0 > SCREEN4_FRAMES.watcher.cy + 60).toBe(true); // the watcher's corner
    }
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!, b = boxes[j]!;
      expect(a.x1 < b.x0 || b.x1 < a.x0 || a.y1 + 30 < b.y0 || b.y1 + 30 < a.y0).toBe(true); // no overlap (with room for labels)
    }
  });
  it('the sill line is the top of the wooden plank', () => {
    const w = SCREEN4_WINDOWS[0]!;
    const s = sillOf(w);
    expect(s.y).toBeCloseTo(w.cy - w.w / 2 + w.w * (411 / 512), 6);
    expect(s.x0).toBeLessThan(w.cx);
    expect(s.x1).toBeGreaterThan(w.cx);
    expect(WINDOW_FRAME_PICTURE.sillTop).toBeGreaterThan(WINDOW_FRAME_PICTURE.opening.y1);
  });
});

describe('count lines and names', () => {
  it('plain words for every state', () => {
    expect(windowLine({ scanStatus: 'idle', count: 0 })).toBe('Not scanned yet');
    expect(windowLine({ scanStatus: 'running', count: 0 })).toBe('Scanning');
    expect(windowLine({ scanStatus: 'failed', count: 0 })).toBe('No scan result');
    expect(windowLine({ scanStatus: 'done', count: 0 })).toBe('No bugs found');
    expect(windowLine({ scanStatus: 'done', count: 1 })).toBe('1 bug');
    expect(windowLine({ scanStatus: 'done', count: 7 })).toBe('7 bugs');
    expect(windowLine({ scanStatus: 'done', count: 7, state: 'waiting' })).toBe('Waiting for you: open this window');
    expect(windowLine({ scanStatus: 'done', count: 7, state: 'stopped' })).toBe('Stopped');
    expect(windowLine({ scanStatus: 'done', count: 7, state: 'pending' })).toBe('Waiting for the current run');
    expect(windowLine({ scanStatus: 'done', count: 7, state: { complete: true, left: 2 } })).toBe('Complete, 2 left');
    expect(windowLine({ scanStatus: 'done', count: 0, state: { complete: true, left: 0 } })).toBe('Complete');
  });
  it('the name says active when lit (not by colour alone)', () => {
    expect(windowName('api_data', false)).toBe('APIs & Data window');
    expect(windowName('api_data', true)).toBe('APIs & Data window, active');
  });
});

describe('a window (static markup)', () => {
  it('dim: the title, the frame picture, the count, a hint instead of opening, no Stop or Complete', () => {
    const m = block(false);
    expect(m).toContain('role="group"');
    expect(m).toContain('aria-label="Frontend window"');
    expect(m).toContain('data-lit="false"');
    expect(m).toContain('src="/asset/screen4/window-frame.png"');
    expect(m).toContain(`title="${DIM_HINT}"`);
    expect(m).toContain('>3 bugs</p>');
    expect(m).not.toContain('Stop');
    expect(m).not.toContain('Complete');
    expect(m).not.toContain('s4-win-flame');
  });
  it('lit: active name, flame mark, Open, and the two controls with inline SVG icons', () => {
    const m = block(true);
    expect(m).toContain('aria-label="Frontend window, active"');
    expect(m).toContain('data-lit="true"');
    expect(m).toContain('s4-win-flame');
    expect(m).toContain('aria-label="Open Frontend"');
    expect(m).toContain('aria-label="Stop Frontend"');
    expect(m).toContain('aria-label="Complete Frontend"');
    expect((m.match(/<svg /g) ?? []).length).toBe(3);
    expect(m).not.toMatch(/\p{Extended_Pictographic}/u);
  });
  it('the frame picture is placed by the background map', () => {
    expect(block(false)).toContain('--cx:590;--cy:240;--w:188');
    expect(rule('.s4-win')).toContain('calc(var(--bg-x) + (var(--cx) - var(--w) / 2) * var(--bg-s) * 1px)');
  });
});

describe('the look (CSS rules)', () => {
  it('dim darkens the wood; lit adds the golden-amber halo along the wood and the golden inner light', () => {
    expect(rule('.s4-win-img')).toContain('brightness(0.45)');
    expect(css).toMatch(/\.s4-win\[data-lit='true'\] \.s4-win-img \{\s*filter: drop-shadow\([^;]*rgba\(255, 186, 72/);
    expect(css).toMatch(/\.s4-win\[data-lit='true'\] \.s4-win-light \{\s*background: radial-gradient\(ellipse at 50% 55%, #ffe9a8/);
  });
  it('hover and keyboard focus lift a lit window and show its controls; never a dim one', () => {
    // A margin lift, not a transform: a transform would make a stacking context and trap Stop and Complete under the 3D layer.
    expect(css).toMatch(/\.s4-win\[data-lit='true'\]:hover,\s*\.s4-win\[data-lit='true'\]:focus-within \{\s*margin-top: -6px;/);
    expect(rule('.s4-win')).toContain('transition: margin-top 180ms ease-out');
    expect(rule('.s4-win')).not.toMatch(/transform|z-index/);
    expect(rule('.s4-windows')).not.toContain('z-index');
    expect(rule('.s4-win-actions')).toContain('visibility: hidden');
    expect(css).not.toMatch(/\.s4-win:hover/);
  });
  it('reduced motion: no lift and no transition; touch screens: the controls always show', () => {
    const blocks = css.split('@media (prefers-reduced-motion: reduce)').slice(1);
    const reduced = blocks.find((b) => b.includes('.s4-win,')) ?? '';
    expect(reduced).toContain('margin-top: 0');
    expect(reduced).toContain('transition: none');
    expect(css).toMatch(/@media \(hover: none\) \{\s*\.s4-win\[data-lit='true'\] \.s4-win-actions \{\s*opacity: 1;\s*visibility: visible;/);
  });
});

describe('Screen 4 with its windows', () => {
  it('shows the four windows with real counts; none is lit before skeletons are placed (F17.6)', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = renderToStaticMarkup(createElement(Screen4));
    expect((m.match(/class="s4-win"/g) ?? []).length).toBe(4);
    expect(m).not.toContain('data-lit="true"');
    const bugs = windowData(studioStore.getState()).bugs;
    expect(bugs.backend).toBeGreaterThan(0);
    expect(m).toContain(bugs.backend === 1 ? '>1 bug</p>' : `>${bugs.backend} bugs</p>`);
  });
  it('lit windows come from the lit prop, with their state lines', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const m = renderToStaticMarkup(createElement(Screen4, { lit: ['backend'], states: { backend: 'waiting' } }));
    expect(m).toContain('aria-label="Backend window, active"');
    expect(m).toContain('Waiting for you: open this window');
    expect((m.match(/data-lit="true"/g) ?? []).length).toBe(1);
  });
  it('the counts are computed during Loading A ("Window data") and reused by the screen', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    expect(partsFor(4).find((p) => p.id === 's4-data')).toMatchObject({ kind: 'task', label: 'Window data' });
    const a = windowData(studioStore.getState());
    expect(windowData(studioStore.getState())).toBe(a); // cached
    studioStore.update((s) => ({ ...s, scan: { ...s.scan, result: undefined } }));
    expect(windowData(studioStore.getState())).not.toBe(a); // a new scan result is counted again
  });
});

// @node: F17.4 Phase 5 D5: the counts follow the scan live. A fix is followed by a rescan that replaces `scan.result`;
// the window numbers and the sill spiders are read again from it and fall as findings are resolved.
describe('live bug counts (Phase 5 D5)', () => {
  it('a resolved finding lowers its window count and its sill spiders at once, and the screen shows the new line', async () => {
    studioStore.setState(await scannedState({ 'app.js': BAD_JS }));
    const before = windowData(studioStore.getState());
    expect(before.bugs.backend).toBeGreaterThan(0);
    expect(before.spiders.backend).toBeGreaterThan(0);
    const fixed = await scannedState({ 'app.js': FIXED_JS });
    // exactly what a fix does: the scan result is replaced (sRefresh keeps a finished scan and swaps its result)
    studioStore.update((s) => ({ ...s, scan: { ...s.scan, result: fixed.scan.result } }));
    const after = windowData(studioStore.getState());
    expect(after).not.toBe(before);
    expect(after.bugs.backend).toBeLessThan(before.bugs.backend);
    expect(after.spiders.backend).toBeLessThanOrEqual(before.spiders.backend);
    const m = renderToStaticMarkup(createElement(Screen4));
    expect(m).toContain(after.bugs.backend === 0 ? 'No bugs found' : after.bugs.backend === 1 ? '>1 bug</p>' : `>${after.bugs.backend} bugs</p>`);
  });
});

// @node: F17.10 The window's crew state on Screen 4.
describe('stopped and complete windows (F17.10)', () => {
  const withState = (state: Parameters<typeof WindowBlock>[0]['state'], lit = true) => renderToStaticMarkup(createElement(WindowBlock, {
    place: SCREEN4_WINDOWS[0]!, lit, line: 'x', onOpen: noop, onDim: noop, onStop: noop, onComplete: noop, state,
  }));
  it('working (no state): Stop and Complete, the flame mark, no mode', () => {
    const m = withState(null);
    expect(m).toContain('aria-label="Stop Frontend"');
    expect(m).toContain('aria-label="Complete Frontend"');
    expect(m).toContain('s4-win-flame');
    expect(m).not.toContain('data-mode');
    expect(withState('pending')).not.toContain('data-mode');
    expect(withState('waiting')).not.toContain('data-mode');
  });
  it('stopped: only Complete, a stop mark instead of the flame', () => {
    const m = withState('stopped');
    expect(m).toContain('data-mode="stopped"');
    expect(m).not.toContain('aria-label="Stop Frontend"');
    expect(m).toContain('aria-label="Complete Frontend"');
    expect(m).not.toContain('s4-win-flame');
    expect(m).toContain('s4-win-mark');
  });
  it('complete: neither control, a check mark', () => {
    const m = withState({ complete: true, left: 2 });
    expect(m).toContain('data-mode="complete"');
    expect(m).not.toContain('s4-win-actions');
    expect(m).toContain('s4-win-mark');
  });
  it('a dim window never shows a mode', () => {
    expect(withState('stopped', false)).not.toContain('data-mode');
  });
  it('the CSS: a banked light when stopped, a quiet charcoal opening when complete, and a complete window does not lift', () => {
    expect(css).toMatch(/\.s4-win\[data-lit='true'\]\[data-mode='stopped'\] \.s4-win-light \{\s*background: radial-gradient/);
    expect(css).toMatch(/\.s4-win\[data-lit='true'\]\[data-mode='complete'\] \.s4-win-light \{\s*background: radial-gradient/);
    expect(css).toMatch(/\.s4-win\[data-lit='true'\]\[data-mode='complete'\]:hover,\s*\.s4-win\[data-lit='true'\]\[data-mode='complete'\]:focus-within \{\s*margin-top: 0;/);
  });
});

describe('the spoken line after Stop (review fix)', () => {
  it('says what really happened', async () => {
    const { stopLine } = await import('../src/components/screen4/Screen4');
    expect(stopLine('Frontend', 'window')).toBe('Frontend stopped. The other windows keep working.');
    expect(stopLine('Frontend', 'run')).toBe('Frontend stopped. The run stopped: no other window was in it.');
    expect(stopLine('Frontend', 'none')).toBe('Frontend stopped.');
    expect(stopLine('Frontend', undefined)).toBe('Frontend stopped.');
  });
});
