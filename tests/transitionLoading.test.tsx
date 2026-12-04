// @node: F17.2
// Loading A and B: the Screen 2 layout, a bar that tracks the target screen's real parts and never moves back,
// the part list with Back, the memory order, and no loading picture requested while none is chosen.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { progressLine, progressShare, screenOf, screensToFree } from '../src/components/loading/loadingProgress';
import { TransitionLoading } from '../src/components/loading/TransitionLoading';
import { SCREEN4_ASSETS } from '../src/config/screen4Limits';
import type { LoadingView } from '../src/store/shellView';
import { partsFor, type PrepView } from '../src/three/scenePrep';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const pub = (url: string) => fileURLToPath(new URL(`../public${url}`, import.meta.url));
const toA: LoadingView = { screen: 'loading', to: { screen: 'skeleton' }, from: { screen: 'studio' } };
const toB: LoadingView = { screen: 'loading', to: { screen: 'domain', area: 'security' }, from: { screen: 'skeleton' } };
const view = (o: Partial<PrepView>): PrepView => ({ status: 'active', done: 0, total: 2, skipped: 0, parts: [], ...o });
const html = (v: LoadingView, initial?: PrepView) => renderToStaticMarkup(createElement(TransitionLoading, { view: v, initial }));

describe('which screen is loading and what is freed first', () => {
  it('Skeleton Crew is Screen 4, a domain is Screen 5; the other screens are freed', () => {
    expect(screenOf(toA.to)).toBe(4);
    expect(screenOf(toB.to)).toBe(5);
    expect(screensToFree(4)).toEqual([3, 5]);
    expect(screensToFree(5)).toEqual([3, 4]);
  });
});

describe('progress share (real parts only)', () => {
  it('is finished parts over all parts, done or skipped', () => {
    expect(progressShare(view({ done: 1 })).share).toBe(0.5);
    expect(progressShare(view({ done: 2, skipped: 1, status: 'done' })).share).toBe(1);
  });
  it('is full only when every part is finished', () => {
    expect(progressShare(view({ done: 1, total: 2 })).share).toBeLessThan(1);
    expect(progressShare(view({ done: 0, total: 0, status: 'pending' })).share).toBe(0);
    expect(progressShare(view({ done: 0, total: 0, status: 'done' })).share).toBe(1); // a screen with no parts yet
  });
  it('never moves backward', () => {
    let highest = 0;
    for (const done of [0, 1, 0, 2, 1]) {
      const p = progressShare(view({ done }), highest);
      expect(p.share).toBeGreaterThanOrEqual(highest);
      highest = p.share;
    }
    expect(highest).toBe(1);
  });
  it('says plain counts, never a percentage', () => {
    expect(progressLine(view({ done: 1 }))).toBe('1 of 2 parts ready.');
    expect(progressLine(view({ done: 2, skipped: 1, status: 'done' }))).toBe('1 of 2 parts ready, 1 skipped.');
    expect(progressLine(view({ total: 0, status: 'done' }))).toBe('Nothing to load for this screen yet.');
    expect(progressLine(view({ total: 0, status: 'pending' }))).toBe('Getting ready.');
    expect(progressLine(view({ done: 1 }))).not.toContain('%');
  });
});

describe('the parts are real', () => {
  it('Screen 4 decodes its two pictures, loads its code (F17.3), computes its window data (F17.4) and the preview card (F17.5), and prepares the 3D kit (F17.7); the files exist; Screen 5 loads its code (F17.11) and the fight kit (F17.12)', () => {
    const four = partsFor(4);
    expect(four.map((p) => [p.id, p.kind])).toEqual([['s4-bg', 'image'], ['s4-window', 'image'], ['s4-code', 'task'], ['s4-data', 'task'], ['s4-card', 'task'], ['s4-portal', 'task'], ['s4-skeleton', 'task'], ['s4-moves', 'task'], ['s4-walk', 'task'], ['s4-spider', 'task'], ['s4-shaders', 'task']]);
    for (const p of four.filter((x) => x.kind !== 'task')) expect(existsSync(pub(p.url))).toBe(true);
    expect(partsFor(5).map((p) => [p.id, p.kind, p.label])).toEqual([['s5-code', 'task', 'Screen 5 code'], ['s5-skeleton', 'task', 'Skeleton model'], ['s5-moves', 'task', 'Fight moves'], ['s5-walk', 'task', 'Run moves'], ['s5-spider', 'task', 'Spider and fur'], ['s5-shaders', 'task', '3D shaders']]);
  });
});

describe('the screen (static markup)', () => {
  it('has the Screen 2 layers, the word, the # button, the pop-up and the black fade', () => {
    const m = html(toA);
    for (const c of ['class="s1 s2 ld"', 'class="s2-stage"', 'class="s2-shadow"', 'class="s2-warrior-host"', 'class="s2-word"', 's2-hash', 's2-pop', 'class="s2-dark"']) expect(m).toContain(c);
    expect(m).toContain('>Loading</p>');
    expect(m).toContain('data-screen="4"');
  });
  it('the bar is a progressbar with real counts', () => {
    const m = html(toA, view({ done: 1, parts: [{ id: 's4-bg', label: 'Screen 4 background', status: 'done' }, { id: 's4-window', label: 'Window frame picture', status: 'active' }] }));
    expect(m).toContain('role="progressbar"');
    expect(m).toContain('aria-label="Loading Screen 4"');
    expect(m).toContain('aria-valuemax="2"');
    expect(m).toContain('aria-valuenow="1"');
    expect(m).toContain('scaleX(0.500)');
    expect(m).toContain('Screen 4 background: ready');
    expect(m).toContain('Window frame picture: in progress');
    expect(m).toContain('1 of 2 parts ready.');
  });
  it('a skipped part shows its reason and the red count on #', () => {
    const m = html(toA, view({ done: 2, skipped: 1, status: 'done', parts: [{ id: 's4-bg', label: 'Screen 4 background', status: 'skipped', reason: 'the server answered 404' }] }));
    expect(m).toContain('(the server answered 404)');
    expect(m).toContain('Open loading progress: 1 problem');
    expect(m).toContain('class="s2-badge"');
  });
  it('Loading B is labelled for Screen 5 and has a Back button', () => {
    const m = html(toB, view({ total: 0, status: 'done' }));
    expect(m).toContain('Loading Screen 5');
    expect(m).toContain('data-screen="5"');
    expect(m).toContain('>Back</button>');
    expect(m).toContain('Nothing to load for this screen yet.');
  });
  it('Loading A and B show the Screen 2 street picture (Phase 5 L1), the same file Screen 2 uses', () => {
    expect(SCREEN4_ASSETS.loadingBg).toBe('assets/screen2/bg-street.webp');
    expect(existsSync(pub(`/${SCREEN4_ASSETS.loadingBg as string}`))).toBe(true);
    for (const m of [html(toA), html(toB)]) {
      expect(m).toContain('class="s2-bg"');
      expect(m).toContain('assets/screen2/bg-street.webp');
    }
  });
});

describe('wiring (source checks)', () => {
  const src = read('../src/components/loading/TransitionLoading.tsx');
  it('frees the other screens first, waits one frame, then prepares the target', () => {
    const free = src.indexOf('releaseScreen(s)');
    const frame = src.indexOf('requestAnimationFrame(');
    const prep = src.indexOf('prepareScreen(target');
    expect(free).toBeGreaterThan(0);
    expect(frame).toBeGreaterThan(free);
    expect(prep).toBeGreaterThan(frame);
    expect(src).toContain('ctl.abort()');
  });
  it('shows the target after the fade, and Back cancels and returns', () => {
    // Loading A notes where it came from (only Studio plays the emergence, F17.8) and then shows the screen.
    expect(src).toContain('onDark: () => { if (target === 4) setArrivedFrom(view.from.screen); shellActions.loadingDone(); }');
    expect(src).toMatch(/function back\(\) \{\s*abortRef\.current\?\.abort\(\);\s*releaseScreen\(target\);/);
    expect(src).toContain('shellActions.loadingBack()');
  });
  it('StudioLayout draws it for the loading view and closes the Screen 4 pictures on arrival', () => {
    const layout = read('../src/components/StudioLayout.tsx');
    expect(layout).toContain("if (view.screen === 'loading') return <TransitionLoading");
    expect(layout).toContain("if (view.screen === 'skeleton') releasePictures(4)");
    expect(layout).toContain('className="s2-reveal"');
  });
  it('uses no emoji and imports no three.js at load time', () => {
    expect(src).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(src).not.toMatch(/from 'three'/);
    expect(read('../src/components/screen2/useStreetStage.ts')).toMatch(/import\('\.\/warriorScene'\)/);
  });
});
