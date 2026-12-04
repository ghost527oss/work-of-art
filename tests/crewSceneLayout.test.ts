// @node: F17.9
// The Screen 4 camera and the picture <-> world <-> screen mapping: the plane z = 0 shows exactly W x H CSS px, so a
// picture point lands where the CSS layers put it; depth toward the camera grows on screen; the skeleton button box
// stands on the feet point and has a usable minimum size.
import { describe, expect, it } from 'vitest';
import { bgMap, toScreen } from '../src/components/screen4/bgMap';
import { cameraDistance, FOV_DEG, pictureToWorld, project, skeletonBox, worldToPicture, type View } from '../src/three/crewSceneLayout';

const views: View[] = [
  { w: 1376, h: 768, map: bgMap(1376, 768) },
  { w: 1280, h: 800, map: bgMap(1280, 800) },
  { w: 1920, h: 1080, map: bgMap(1920, 1080) },
  { w: 390, h: 844, map: bgMap(390, 844) },
];

describe('the camera', () => {
  it('uses a 30 degree view at the distance where z = 0 is exactly H px tall', () => {
    expect(FOV_DEG).toBe(30);
    for (const h of [768, 800, 1080]) expect(2 * cameraDistance(h) * Math.tan((15 * Math.PI) / 180)).toBeCloseTo(h, 6);
  });
});

describe('the mapping', () => {
  it('a picture point at depth 0 shows exactly where the CSS layers put it (toScreen)', () => {
    for (const v of views) {
      for (const [px, py] of [[0, 0], [228, 716], [1278, 104], [1376, 768], [688, 384]] as const) {
        const w = pictureToWorld(v, px, py);
        const s = project(v, w.x, w.y, w.z);
        const css = toScreen(v.map, px, py);
        expect(s.x).toBeCloseTo(css.x, 6);
        expect(s.y).toBeCloseTo(css.y, 6);
        expect(s.k).toBe(1);
      }
    }
  });
  it('worldToPicture undoes pictureToWorld, depth included', () => {
    for (const v of views) {
      const w = pictureToWorld(v, 512, 300, 40);
      const p = worldToPicture(v, w.x, w.y, w.z);
      expect(p.x).toBeCloseTo(512, 9);
      expect(p.y).toBeCloseTo(300, 9);
      expect(p.z).toBeCloseTo(40, 9);
    }
  });
  it('depth toward the camera makes things larger and pushes them out from the centre', () => {
    const v = views[0]!;
    const near = pictureToWorld(v, 1200, 700, 100);
    const p = project(v, near.x, near.y, near.z);
    expect(p.k).toBeGreaterThan(1);
    expect(p.x).toBeGreaterThan(toScreen(v.map, 1200, 700).x);
  });
});

describe('skeletonBox', () => {
  it('stands on the feet point, is as tall as the skeleton, and never smaller than 36 x 44 px', () => {
    const v = views[0]!;
    const b = skeletonBox(v, 560, 742, 0, 116, 1);
    const feet = toScreen(v.map, 560, 742);
    expect(b.y + b.h).toBeCloseTo(feet.y, 6);
    expect(b.x + b.w / 2).toBeCloseTo(feet.x, 6);
    expect(b.h).toBeCloseTo(116 * v.map.s, 6);
    const small = skeletonBox(views[3]!, 560, 742, 0, 116, 0.2);
    // F17.14: at least 36 px wide, unless the bottom slots are closer than that (then the slot gap, so none overlap).
    expect(small.w).toBeGreaterThanOrEqual(Math.min(36, 90 * views[3]!.map.s) - 1e-9);
    expect(small.w).toBeLessThanOrEqual(90 * views[3]!.map.s + 1e-9);
    expect(small.h).toBeGreaterThanOrEqual(44);
  });
});
