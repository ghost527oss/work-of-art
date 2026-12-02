// @node: F16.2
// The lava bar: two text-free icons (Project and the Start/Stop toggle), the toggle's states and progress, the loop picture.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LAVA_URL, LavaBar, lavaSource } from '../src/components/screen3/LavaBar';
import { StartStopToggle, startStopView } from '../src/components/screen3/StartStopToggle';
import { initialState, studioStore } from '../src/store/useStudioStore';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const harness = () => ({ submitText: vi.fn(() => true), run: vi.fn(), stop: vi.fn() });

afterEach(() => studioStore.setState(initialState()));

describe('Start/Stop toggle view', () => {
  it('idle: a play shape that says Start', () => {
    const v = startStopView(null, false, true);
    expect(v).toMatchObject({ action: 'start', icon: 'play', label: 'Start', hint: 'Start', progress: null, disabled: false });
  });
  it('running: a square that says Stop, with the ring filled by steps done out of total', () => {
    const v = startStopView({ status: 'running', position: 3, total: 8 }, false, true);
    expect(v).toMatchObject({ action: 'stop', icon: 'stop', label: 'Stop', hint: 'Stop. Running, 3 of 8' });
    expect(v.progress).toBeCloseTo(3 / 8);
    expect(startStopView({ status: 'paused', position: 1, total: 4 }, false, true).hint).toBe('Stop. Paused, 1 of 4');
    expect(startStopView({ status: 'awaiting_decision', position: 2, total: 4 }, false, true).hint).toBe('Stop. Waiting for you, 2 of 4');
  });
  it('clamps odd numbers and uses the turning arc when the total is unknown', () => {
    expect(startStopView({ status: 'running', position: 99, total: 4 }, false, true).progress).toBe(1);
    expect(startStopView({ status: 'running', position: 0, total: 0 }, false, true).progress).toBe('spin');
  });
  it('an AI answer alone shows the turning arc and stops on click; finished or stopped runs go back to Start', () => {
    expect(startStopView(null, true, true)).toMatchObject({ action: 'stop', progress: 'spin' });
    expect(startStopView({ status: 'finished', position: 4, total: 4 }, false, true).action).toBe('start');
    expect(startStopView({ status: 'stopped', position: 1, total: 4 }, false, true).action).toBe('start');
  });
  it('is disabled when no run controller is connected', () => {
    expect(startStopView(null, false, false).disabled).toBe(true);
  });
  it('renders no text, and the ring only while a run or answer is going', () => {
    const idle = renderToStaticMarkup(createElement(StartStopToggle, { view: startStopView(null, false, true), onStart: vi.fn(), onStop: vi.fn() }));
    expect(idle.replace(/<[^>]+>/g, '')).toBe('');
    expect(idle).not.toContain('s3-ring');
    const busy = renderToStaticMarkup(createElement(StartStopToggle, { view: startStopView({ status: 'running', position: 3, total: 8 }, false, true), onStart: vi.fn(), onStop: vi.fn() }));
    expect(busy).toContain('class="s3-ring"');
    expect(busy).toContain('data-hint="Stop. Running, 3 of 8"');
  });
  it('clicking calls start or stop exactly once (the click handler of the rendered element)', () => {
    const onStart = vi.fn();
    const onStop = vi.fn();
    const el = StartStopToggle({ view: startStopView(null, false, true), onStart, onStop });
    (el.props as { onClick(): void }).onClick();
    expect(onStart).toHaveBeenCalledTimes(1);
    const el2 = StartStopToggle({ view: startStopView({ status: 'running', position: 1, total: 2 }, false, true), onStart, onStop });
    (el2.props as { onClick(): void }).onClick();
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});

describe('lava bar', () => {
  it('holds exactly two buttons (Project and Start/Stop), neither with visible text', () => {
    const html = renderToStaticMarkup(createElement(LavaBar, { harness: harness(), projectOpen: false, onProject: vi.fn() }));
    expect(html.match(/<button/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Project"');
    expect(html).toContain('aria-label="Start"');
    expect(html.replace(/<[^>]+>/g, '')).toBe('');
    expect(html).toContain(`background-image:url(&quot;${LAVA_URL}&quot;)`);
  });
  it('shows Stop while the store has a running run', () => {
    const s = initialState();
    studioStore.setState({ ...s, work: { ...s.work, run: { id: 'r1', kind: 'practice', status: 'running', autoAdvance: false, position: 2, steps: [{}, {}, {}, {}] as never } } });
    const html = renderToStaticMarkup(createElement(LavaBar, { harness: harness(), projectOpen: true, onProject: vi.fn() }));
    expect(html).toContain('aria-label="Stop"');
    expect(html).toContain('data-hint="Stop. Running, 2 of 4"');
    expect(html).toContain('aria-pressed="true"');
  });
  it('uses the user file in public/asset/screen3, and a still frame only when motion should stop', () => {
    expect(LAVA_URL).toBe('/asset/screen3/lava-header.gif');
    expect(existsSync(fileURLToPath(new URL('../public/asset/screen3/lava-header.gif', import.meta.url)))).toBe(true);
    expect(lavaSource({ hidden: false, reduced: false, still: 'data:x' })).toBe(LAVA_URL);
    expect(lavaSource({ hidden: true, reduced: false, still: 'data:x' })).toBe('data:x');
    expect(lavaSource({ hidden: false, reduced: true, still: 'data:x' })).toBe('data:x');
    // No still yet (or the capture failed): the loop keeps playing.
    expect(lavaSource({ hidden: true, reduced: true, still: null })).toBe(LAVA_URL);
  });
  it('the bar is an oval and its ring animation stops under reduced motion', () => {
    const css = read('../src/styles/screen3.css');
    expect(css).toMatch(/\.s3-lava \{[^}]*border-radius: 999px/);
    expect(css).toMatch(/\.s3-ring-spin \{[^}]*animation: s3-spin/);
  });
});
