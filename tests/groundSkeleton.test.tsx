// @node: F16.3
// Ground layer and the sitting skeleton: never take a click, use the user's files, follow the cursor, clean up.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GROUND_URL, GroundLayer } from '../src/components/screen3/GroundLayer';
import SkeletonGuard, { SKELETON_MINION_URL, SKELETON_URL } from '../src/components/screen3/SkeletonGuard';
import { partsFor, PREP_PARTS } from '../src/three/scenePrep';
import { approach, BODY_YAW, lookAngles, MAX_DOWN, MAX_UP, MAX_YAW } from '../src/three/studioSkeleton';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
const pub = (url: string) => fileURLToPath(new URL(`../public${url}`, import.meta.url));

describe('ground and pumpkin layer', () => {
  it('is a decorative picture from public/asset/screen3, hidden from screen readers', () => {
    const html = renderToStaticMarkup(createElement(GroundLayer));
    expect(GROUND_URL).toBe('/asset/screen3/pumpkin-ground.png');
    expect(existsSync(pub(GROUND_URL))).toBe(true);
    expect(html).toContain('class="s3-ground"');
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
  });
  it('lets every click and hover pass through, and sits above the frame', () => {
    const css = read('../src/styles/screen3.css');
    const block = css.match(/\.s3-ground \{([^}]*)\}/)![1]!;
    expect(block).toContain('pointer-events: none');
    expect(block).toContain('position: fixed');
    expect(block).toContain('object-position: left bottom');
  });
});

describe('sitting skeleton', () => {
  it('uses the user model files (Warrior by default, Minion available)', () => {
    expect(SKELETON_URL).toBe('/asset/screen3/Skeleton_Warrior.glb');
    expect(existsSync(pub(SKELETON_URL))).toBe(true);
    expect(existsSync(pub(SKELETON_MINION_URL))).toBe(true);
  });
  it('renders only an empty, aria-hidden host on the server (no canvas, nothing that takes a click)', () => {
    const html = renderToStaticMarkup(createElement(SkeletonGuard));
    expect(html).toBe('<div class="s3-skeleton" aria-hidden="true"></div>');
    const css = read('../src/styles/screen3.css');
    expect(css.match(/\.s3-skeleton \{([^}]*)\}/)![1]).toContain('pointer-events: none');
    expect(css.match(/\.s3-skeleton canvas \{([^}]*)\}/)![1]).toContain('pointer-events: none');
  });
  it('turns toward the cursor: left is a turn to the left, up is up, and both are capped', () => {
    const left = lookAngles(-500, 0);
    const right = lookAngles(500, 0);
    expect(left.yaw).toBeLessThan(right.yaw);
    expect(lookAngles(0, -400).up).toBeGreaterThan(0);
    expect(lookAngles(0, 400).up).toBeLessThan(0);
    expect(Math.abs(lookAngles(-1e6, 0).yaw)).toBeLessThanOrEqual(MAX_YAW);
    expect(lookAngles(0, -1e6).up).toBeLessThanOrEqual(MAX_UP);
    expect(lookAngles(0, 1e6).up).toBeGreaterThanOrEqual(-MAX_DOWN);
    // Straight ahead of the face (which is already turned by BODY_YAW) is no extra turn.
    expect(lookAngles(Math.tan(BODY_YAW) * 520, 0).yaw).toBeCloseTo(0, 5);
  });
  it('moves smoothly toward the target, whatever the frame time', () => {
    expect(approach(0, 1, 0)).toBe(0);
    expect(approach(0, 1, 10)).toBeCloseTo(1, 5);
    const half = approach(0, 1, 0.1);
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(1);
  });
  it('is prepared during loading (Screen 2 prepares Screen 3): the model, then the two pictures', () => {
    const parts = partsFor(3);
    expect(parts.map((p) => p.kind)).toEqual(['model', 'image', 'image']);
    for (const p of parts) expect(existsSync(pub(p.url))).toBe(true);
    expect(PREP_PARTS.every((p) => p.label.length > 0)).toBe(true);
  });
  it('cleans up: the loop stops, listeners go, GPU objects are freed and the shared renderer is released', () => {
    const scene = read('../src/three/studioSkeleton.ts');
    for (const s of ['acquireRenderer(', 'lease.release()', 'geometry.dispose()', 'mat.dispose()', 'cancelAnimationFrame(raf)', 'glowTex.dispose()', 'setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))']) {
      expect(scene).toContain(s);
    }
    expect(scene).not.toMatch(/AnimationMixer|loadAsync\([^)]*Rig_Medium/); // no animation file is loaded
    const guard = read('../src/components/screen3/SkeletonGuard.tsx');
    for (const s of ["removeEventListener('pointermove'", "removeEventListener('visibilitychange'", 'ro?.disconnect()', 'handle?.dispose()', 'hasWebGL()']) {
      expect(guard).toContain(s);
    }
  });
});
