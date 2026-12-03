// @node: F17.6
// The skeleton controls: four real buttons with names and states, where each stands (bottom slot or sill slot), the
// drop test, picking a window, and the drag / tap / keyboard paths in the source (Node has no DOM to click).
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { bottomSlot, GROUND_FEET_Y, homeOf, toPicture, windowAt, windowOf } from '../src/components/screen4/crewSlots';
import Screen4 from '../src/components/screen4/Screen4';
import { skeletonState, SkeletonHits, tapAction } from '../src/components/screen4/SkeletonHits';
import { sillOf } from '../src/components/screen4/windowModel';
import { SCREEN4_FRAMES, SCREEN4_WINDOWS } from '../src/config/screen4Limits';
import { assignStore } from '../src/hooks/useCrewAssign';
import { assign, INITIAL_ASSIGN, pick } from '../src/store/crewAssign';
import { initialState, studioStore } from '../src/store/useStudioStore';

const noop = () => undefined;
const hits = (a = INITIAL_ASSIGN) => renderToStaticMarkup(createElement(SkeletonHits, { mode: 'tray', assign: a, map: { s: 1, x: 0, y: 0 }, onPick: noop, onPlace: noop, onSendBack: noop, onCancelPick: noop }));
afterEach(() => { assignStore.setState(INITIAL_ASSIGN); studioStore.setState(initialState()); });

describe('where skeletons stand', () => {
  it('waiting: four slots on the ground band at the bottom centre, right of the portal', () => {
    const xs = [1, 2, 3, 4].map((id) => bottomSlot(id as 1).x);
    expect(new Set(xs).size).toBe(4);
    expect(Math.min(...xs)).toBeGreaterThan(SCREEN4_FRAMES.portal.x1);
    expect(GROUND_FEET_Y).toBeGreaterThan(SCREEN4_FRAMES.ground.y0);
    expect(GROUND_FEET_Y).toBeLessThan(SCREEN4_FRAMES.ground.y1);
  });
  it('placed: on the window sill, spread when several share it', () => {
    const one = assign(INITIAL_ASSIGN, 2, 'frontend').state;
    const w = windowOf('frontend');
    expect(homeOf(one, 2)).toEqual({ x: w.cx, y: sillOf(w).y });
    const two = assign(one, 4, 'frontend').state;
    expect(homeOf(two, 2).x).toBeLessThan(homeOf(two, 4).x);
    expect(homeOf(two, 2).y).toBe(sillOf(w).y);
  });
  it('the drop test finds the window under a point, and nothing over the bare web', () => {
    for (const w of SCREEN4_WINDOWS) expect(windowAt(w.cx, w.cy)).toBe(w.area);
    expect(windowAt(200, 600)).toBeNull();
    expect(toPicture({ s: 2, x: 10, y: 4 }, 30, 24)).toEqual({ x: 10, y: 10 });
  });
});

describe('the four buttons', () => {
  it('are named Skeleton 1 to 4 with their state, and use the inline skull icon (tray)', () => {
    const m = hits(pick(assign(INITIAL_ASSIGN, 3, 'api_data').state, 1));
    for (const id of [1, 2, 3, 4]) expect(m).toContain(`aria-label="Skeleton ${id}"`);
    expect(m).toContain('aria-description="Picked: choose a window"');
    expect(m).toContain('aria-description="On APIs &amp; Data"');
    expect(m).toContain('aria-description="At the bottom"');
    expect(m).toContain('aria-pressed="true"');
    expect((m.match(/<svg /g) ?? []).length).toBe(4);
    expect(skeletonState(INITIAL_ASSIGN, 2)).toBe('At the bottom');
  });
  it('in 3D mode they draw nothing themselves (the scene moves them)', () => {
    const m = renderToStaticMarkup(createElement(SkeletonHits, { mode: '3d', assign: INITIAL_ASSIGN, map: { s: 1, x: 0, y: 0 }, onPick: noop, onPlace: noop, onSendBack: noop, onCancelPick: noop }));
    expect(m).not.toContain('<svg');
    expect(m).toContain('class="s4-hits"');
  });
  it('drag, tap and keyboard are handled in the source; one click after a drag is swallowed', () => {
    const src = readFileSync('src/components/screen4/SkeletonHits.tsx', 'utf8');
    for (const s of ['setPointerCapture', 'releasePointerCapture', 'onPointerCancel', 'DRAG_START_PX', "e.key === 'Delete' || e.key === 'Backspace'", "e.key === 'Escape'", 'afterDrag.current = true', 'windowAt(p.x, p.y)'])
      expect(src).toContain(s);
    expect(readFileSync('src/styles/screen4.css', 'utf8')).toMatch(/\.s4-skel \{[^}]*touch-action: none/);
  });
});

describe('Screen 4 with skeletons', () => {
  it('lit windows follow the store; a picked skeleton turns every frame into "Place Skeleton N on ..."', () => {
    assignStore.setState(pick(assign(INITIAL_ASSIGN, 2, 'security').state, 1));
    const m = renderToStaticMarkup(createElement(Screen4));
    expect(m).toContain('aria-label="Security window, active"');
    expect((m.match(/data-lit="true"/g) ?? []).length).toBe(1);
    expect(m).toContain('aria-label="Place Skeleton 1 on Frontend"');
    expect((m.match(/class="s4-skel"/g) ?? []).length).toBe(4);
  });
  it('the shell loads and saves the places', () => {
    expect(readFileSync('src/components/StudioLayout.tsx', 'utf8')).toContain('useCrewAssignPersistence();');
  });
});

// @node: F17.9 A sill skeleton's button covers its window's opening in 3D mode.
describe('tapAction (a tap on a skeleton button)', () => {
  it('with nothing picked, or the same one picked: picks (or unpicks) it', () => {
    expect(tapAction(INITIAL_ASSIGN, 2)).toEqual({ kind: 'pick', id: 2 });
    const onSill = assign(INITIAL_ASSIGN, 2, 'frontend').state;
    expect(tapAction(onSill, 2)).toEqual({ kind: 'pick', id: 2 });
    expect(tapAction(pick(onSill, 2), 2)).toEqual({ kind: 'pick', id: 2 });
  });
  it('with ANOTHER skeleton picked and this one on a sill: places the picked one on that window', () => {
    const s = pick(assign(INITIAL_ASSIGN, 2, 'frontend').state, 3);
    expect(tapAction(s, 2)).toEqual({ kind: 'place', id: 3, area: 'frontend' });
  });
  it('with another picked and this one at the bottom: picks this one instead', () => {
    const s = pick(INITIAL_ASSIGN, 3);
    expect(tapAction(s, 1)).toEqual({ kind: 'pick', id: 1 });
  });
});
