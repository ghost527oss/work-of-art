// @node: F17.14
// The Screen 4 and 5 limits (R14) and the background map at every screen shape (R3.6): the whole safe box (the Return
// ring, the preview box, the portal, all four windows with their labels, the watcher, the ground band) is on screen
// from a 320 px phone to a 2560 px ultra-wide; shaped like the picture it is plain cover; the object caps; the dev-only
// budget check; every asset path lives in the one config file.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bgMap, rectOf, circleOf } from '../src/components/screen4/bgMap';
import { SCREEN4_3D, SCREEN4_ASSETS, SCREEN4_BG, SCREEN4_FRAMES, SCREEN4_SAFE, SCREEN4_WINDOWS } from '../src/config/screen4Limits';
import { createBudgetCheck } from '../src/three/budgetCheck';
import { ARENA } from '../src/three/fightScene';
import { frameBox } from '../src/components/screen4/windowModel';

const SIZES: Array<[number, number]> = [
  [320, 640], [360, 780], [375, 812], [414, 896], [600, 960], [768, 1024], [820, 1180], [1024, 768], [1024, 1366],
  [1280, 720], [1280, 800], [1366, 768], [1376, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1080], [2560, 1440], [3440, 1440],
];
const inside = (w: number, h: number, r: { x: number; y: number; w: number; h: number }) =>
  r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= w + 0.5 && r.y + r.h <= h + 0.5;

describe('the background map at every screen shape (R3.6)', () => {
  it('the whole safe box is on screen, and nothing needs scrolling', () => {
    for (const [w, h] of SIZES) {
      const m = bgMap(w, h);
      const safe = rectOf(m, SCREEN4_SAFE);
      expect(inside(w, h, safe), `${w}x${h}`).toBe(true);
      expect(m.s).toBeGreaterThan(0);
    }
  });
  it('every painted frame and every window (with its title above and count below) lies in the safe box', () => {
    const { ret, preview, portal, ground, watcher } = SCREEN4_FRAMES;
    const S = SCREEN4_SAFE;
    expect(ret.cx - ret.r).toBeGreaterThanOrEqual(S.x0);
    expect(ret.cy - ret.r).toBeGreaterThanOrEqual(S.y0);
    for (const r of [preview, portal]) { expect(r.x0).toBeGreaterThanOrEqual(S.x0); expect(r.x1).toBeLessThanOrEqual(S.x1); expect(r.y1).toBeLessThanOrEqual(S.y1); }
    expect(ground.y1).toBeLessThanOrEqual(S.y1);
    expect(watcher.cx).toBeLessThan(S.x1);
    for (const p of SCREEN4_WINDOWS) {
      const b = frameBox(p);
      expect(b.x0, p.area).toBeGreaterThanOrEqual(S.x0);
      expect(b.x1 + 40, p.area).toBeLessThanOrEqual(S.x1); // room for the widest count line under it
      expect(b.y0 - 26, p.area).toBeGreaterThanOrEqual(S.y0); // the title pill above it
    }
  });
  it('the longest count line stays on screen at its real size (nowrap on wide screens, wrapped under the frame on phones)', () => {
    const longest = 'Waiting for you: open this window';
    for (const [vw, vh] of SIZES) {
      const m = bgMap(vw, vh);
      const font = Math.min(18, Math.max(9, 12.5 * m.s));
      for (const p of SCREEN4_WINDOWS) {
        const frame = p.w * m.s;
        const natural = longest.length * 0.56 * font + 1.2 * font; // text plus the pill's padding
        const width = vw <= 900 || vh > vw ? Math.min(natural, frame + 16) : natural;
        const cx = m.x + p.cx * m.s;
        expect(cx - width / 2, `${p.area} at ${vw}x${vh}`).toBeGreaterThanOrEqual(-1);
        expect(cx + width / 2, `${p.area} at ${vw}x${vh}`).toBeLessThanOrEqual(vw + 1);
      }
    }
  });
  it('the skeleton buttons never overlap at the bottom (as wide as the slot gap allows, 36 px or more when it fits)', async () => {
    const { skeletonBox } = await import('../src/three/crewSceneLayout');
    const { BOTTOM_SLOTS, GROUND_FEET_Y } = await import('../src/components/screen4/crewSlots');
    for (const [vw, vh] of SIZES) {
      const v = { w: vw, h: vh, map: bgMap(vw, vh) };
      const boxes = ([1, 2, 3, 4] as const).map((id) => skeletonBox(v, BOTTOM_SLOTS[id], GROUND_FEET_Y, 40, SCREEN4_3D.skeleton.heightPx, 1));
      for (let i = 1; i < 4; i++) expect(boxes[i]!.x, `${vw}x${vh}`).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.w - 0.5);
      for (const b of boxes) expect(b.w).toBeGreaterThanOrEqual(Math.min(36, 90 * v.map.s) - 1e-9);
    }
  });
  it('on screens shaped like the picture it is plain cover (nothing lost, nothing letterboxed)', () => {
    expect(bgMap(1376, 768)).toEqual({ s: 1, x: 0, y: 0 });
    expect(bgMap(2752, 1536)).toEqual({ s: 2, x: 0, y: 0 });
    const m = bgMap(1280, 720);
    expect(m.s).toBeCloseTo(Math.max(1280 / SCREEN4_BG.w, 720 / SCREEN4_BG.h), 9);
  });
  it('on 4:3, portrait and phone screens the scene shrinks to fit its width and sits centred on the dark ground', () => {
    for (const [w, h] of [[1024, 768], [768, 1024], [375, 812]] as const) {
      const m = bgMap(w, h);
      expect(m.s, `${w}x${h}`).toBeCloseTo(w / (SCREEN4_SAFE.x1 - SCREEN4_SAFE.x0), 9);
      const pic = rectOf(m, { x0: 0, y0: 0, x1: SCREEN4_BG.w, y1: SCREEN4_BG.h });
      expect(pic.y + pic.h / 2).toBeCloseTo(h / 2, 6);
    }
  });
  it('on ultra-wide screens it fits the safe box\'s height, centred', () => {
    const m = bgMap(3440, 1440);
    expect(m.s).toBeCloseTo(1440 / (SCREEN4_SAFE.y1 - SCREEN4_SAFE.y0), 9);
    expect(m.x).toBeCloseTo((3440 - SCREEN4_BG.w * m.s) / 2, 6);
    expect(circleOf(m, SCREEN4_FRAMES.ret).y).toBeGreaterThanOrEqual(0);
  });
  it('degenerate sizes do not divide by zero', () => {
    const m = bgMap(0, 0);
    expect(Number.isFinite(m.s) && Number.isFinite(m.x) && Number.isFinite(m.y)).toBe(true);
  });
});

describe('the limits (R14)', () => {
  it('30 frames a second, pixel ratio 1.25, 100 draw calls, 200,000 triangles', () => {
    expect(SCREEN4_3D).toMatchObject({ maxFps: 30, maxPixelRatio: 1.25, drawCallBudget: 100, triangleBudget: 200_000 });
  });
  it('object caps: Screen 4 eight tiny spiders per sill (32), three flames each; Screen 5 four skeletons, eight tiny spiders', () => {
    const scene = readFileSync(resolve(__dirname, '../src/three/crewScene.ts'), 'utf8');
    expect(scene).toContain('const want = Math.min(8, held.get(wnd.area)?.count ?? counts[wnd.area] ?? 0);');
    expect(scene).toContain('createFlameField(SCREEN4_3D.spider.flamesPerSpider * 32)');
    expect(SCREEN4_WINDOWS).toHaveLength(4);
    expect(SCREEN4_3D.spider.flamesPerSpider).toBe(3);
    expect(ARENA.maxTinies).toBe(8);
    expect(Object.keys(ARENA.arcs).map(Number)).toEqual([1, 2, 3, 4]);
  });
  it('the victory timings live with the others', () => {
    expect(SCREEN4_3D.victory).toMatchObject({ stepOutS: 0.4, standS: 0.6, gapS: 0.25, headPitch: -0.35 });
  });
  it('every Screen 4 and 5 asset path is in the one config file (R14.8)', () => {
    const files: string[] = [];
    const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
    for (const d of ['src/components/screen4', 'src/components/screen5', 'src/three']) walk(resolve(__dirname, '..', d));
    for (const f of files) expect(readFileSync(f, 'utf8'), f).not.toMatch(/['"`]assets?\/screen\d\//);
    // Every configured file is shipped.
    for (const [k, p] of Object.entries(SCREEN4_ASSETS)) if (p) expect(existsSync(resolve(__dirname, '../public', p)), k).toBe(true);
  });
});

describe('the dev-only budget check (design 16)', () => {
  it('warns once when a frame goes over, and reports the numbers once at 3 s', () => {
    const lines: string[] = [];
    const b = createBudgetCheck('screen4', (level, line) => lines.push(`${level} ${line}`));
    b.frame(80, 60_000, 100);
    expect(lines).toEqual([]);
    b.frame(101, 60_000, 200);
    b.frame(120, 300_000, 300);
    expect(lines).toEqual(['warn [screen4] over the 3D budget: 101 draw calls (max 100), 60000 triangles (max 200000)']);
    b.frame(70, 50_000, 3000);
    b.frame(70, 50_000, 6000);
    expect(lines.at(-1)).toBe('info [screen4] budget 70 draw calls, 50000 triangles');
    expect(lines).toHaveLength(2);
  });
  it('both scenes call it only in development builds', () => {
    for (const f of ['src/three/crewScene.ts', 'src/three/fightScene.ts']) {
      const src = readFileSync(resolve(__dirname, '..', f), 'utf8');
      expect(src, f).toMatch(/const budget = import\.meta\.env\.DEV \? createBudgetCheck\('screen[45]', consoleBudgetLog\) : null;/);
      expect(src, f).toContain('budget?.frame(renderer.info.render.calls, renderer.info.render.triangles,');
    }
  });
});
