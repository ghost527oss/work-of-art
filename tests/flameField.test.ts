// @node: F17.7
// The spiders' fire: one instanced mesh (one draw call) for every flame, capacity 96 (3 flames x 32 spiders), each
// flame with its own seeded scale, tilt, flicker speed and phase; a billboard shader; freed in one call.
import { describe, expect, it } from 'vitest';
import { AdditiveBlending, InstancedBufferAttribute, InstancedMesh, Matrix4, ShaderMaterial, Vector3, type Texture } from 'three';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { createFlameField, flameLooks, seeded } from '../src/three/flameField';

describe('seeded looks', () => {
  it('seeded() repeats for a seed and differs between seeds, always in 0..1', () => {
    const a = seeded(7), b = seeded(7), c = seeded(8);
    const xs = Array.from({ length: 200 }, () => a());
    expect(Array.from({ length: 200 }, () => b())).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
    for (const x of xs) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });
  it('flame looks stay in their ranges and vary', () => {
    const looks = flameLooks(96);
    for (const l of looks) {
      expect(l.scale).toBeGreaterThanOrEqual(0.7); expect(l.scale).toBeLessThanOrEqual(1.3);
      expect(Math.abs(l.tilt)).toBeLessThanOrEqual(0.35);
      expect(l.speed).toBeGreaterThanOrEqual(6); expect(l.speed).toBeLessThanOrEqual(14);
      expect(l.phase).toBeGreaterThanOrEqual(0); expect(l.phase).toBeLessThan(Math.PI * 2);
    }
    expect(new Set(looks.map((l) => l.scale.toFixed(4))).size).toBeGreaterThan(80);
  });
});

describe('createFlameField', () => {
  const capacity = SCREEN4_3D.spider.flamesPerSpider * 32;
  it('the screen asks for 96 flames: 3 per spider, 8 per sill on 4 sills', () => {
    expect(capacity).toBe(96);
  });
  it('is ONE instanced mesh with additive, see-through, no-depth-write shader material', () => {
    const f = createFlameField(capacity);
    expect(f.mesh).toBeInstanceOf(InstancedMesh);
    expect(f.mesh.count).toBe(0);
    expect(f.mesh.frustumCulled).toBe(false);
    const m = f.mesh.material as ShaderMaterial;
    expect(m).toBeInstanceOf(ShaderMaterial);
    expect(m.blending).toBe(AdditiveBlending);
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.vertexShader).toContain('instanceMatrix');
    f.dispose();
  });
  it('carries per-flame scale, tilt, speed and phase that vary between flames', () => {
    const f = createFlameField(capacity);
    for (const name of ['aScale', 'aTilt', 'aSpeed', 'aPhase']) {
      const a = f.mesh.geometry.getAttribute(name) as InstancedBufferAttribute;
      expect(a).toBeInstanceOf(InstancedBufferAttribute);
      expect(a.count).toBe(capacity);
      expect(new Set(Array.from(a.array as Float32Array, (v) => v.toFixed(4))).size).toBeGreaterThan(capacity * 0.8);
    }
    f.dispose();
  });
  it('the same seed gives the same flames', () => {
    const a = createFlameField(8, 3), b = createFlameField(8, 3);
    expect(a.mesh.geometry.getAttribute('aPhase').array).toEqual(b.mesh.geometry.getAttribute('aPhase').array);
    a.dispose(); b.dispose();
  });
  it('place() writes a scaled matrix; out-of-range indexes are ignored; setCount is clamped; tick sets the time', () => {
    const f = createFlameField(4);
    f.place(1, 10, 20, 30, 5);
    f.place(9, 1, 1, 1, 1);
    f.place(-1, 1, 1, 1, 1);
    const m = new Matrix4();
    f.mesh.getMatrixAt(1, m);
    const p = new Vector3().setFromMatrixPosition(m);
    expect([p.x, p.y, p.z]).toEqual([10, 20, 30]);
    expect(new Vector3().setFromMatrixScale(m).x).toBeCloseTo(5);
    f.place(2, 0, 0, 0, -3);
    f.mesh.getMatrixAt(2, m);
    expect(new Vector3().setFromMatrixScale(m).x).toBe(0);
    f.setCount(99); expect(f.mesh.count).toBe(4);
    f.setCount(-2); expect(f.mesh.count).toBe(0);
    f.tick(1.5);
    expect((f.mesh.material as ShaderMaterial).uniforms.uTime!.value).toBe(1.5);
    const v = f.mesh.instanceMatrix.version;
    f.commit();
    expect(f.mesh.instanceMatrix.version).toBe(v + 1);
    f.dispose();
  });
  it('dispose frees the geometry, the material and the flame texture', () => {
    const f = createFlameField(4);
    const mat = f.mesh.material as ShaderMaterial;
    const map = mat.uniforms.uMap!.value as Texture;
    const freed: string[] = [];
    f.mesh.geometry.addEventListener('dispose', () => freed.push('geo'));
    mat.addEventListener('dispose', () => freed.push('mat'));
    map.addEventListener('dispose', () => freed.push('tex'));
    f.dispose();
    expect(freed.sort()).toEqual(['geo', 'mat', 'tex']);
  });
});
