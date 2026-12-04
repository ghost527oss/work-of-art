// @node: F17.7
// The portal kit, built from the real portal.glb in Node: 153 parts merged into 5 meshes (one per glTF material),
// the triangle total unchanged, the user's exact look on the materials, the spiral turning at 1.2x, and dispose.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BoxGeometry, Color, Group, DataTexture, Matrix4, Mesh, MeshStandardMaterial, Texture, type BufferGeometry, type Material } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { buildPortalKit, mergeByMaterial, uniformPart, vortexAngle, type PortalKit } from '../src/three/portalKit';
import { flamePixels, makeFlameTexture, makeSpiralTexture, spiralPixels } from '../src/three/textures';
import { fileBytes, restoreCrewAssets, stubCrewAssets } from './helpers/crewAssets';

const triangles = (g: BufferGeometry) => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

async function parsePortal(): Promise<GLTF> {
  const loader = new GLTFLoader();
  return loader.parseAsync(fileBytes('asset/screen4/portal.glb'), '');
}
const indexOf = (g: GLTF) => (m: Material) => (g.parser.associations.get(m) as { materials?: number } | undefined)?.materials;

beforeAll(() => stubCrewAssets());
afterAll(() => restoreCrewAssets());

describe('portal.glb as shipped', () => {
  it('has 153 mesh parts, 10,889 triangles and 5 materials', async () => {
    const g = await parsePortal();
    let parts = 0, tri = 0;
    const mats = new Set<Material>();
    g.scene.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; parts++; tri += triangles(m.geometry); mats.add(m.material as Material); });
    expect(parts).toBe(153);
    expect(tri).toBe(10889);
    expect(new Set([...mats].map(indexOf(g)))).toEqual(new Set([0, 1, 2, 3, 4]));
  });
});

describe('buildPortalKit', () => {
  let g: GLTF;
  let kit: PortalKit;
  const sourceDisposed = new Set<BufferGeometry>();
  let sourceCount = 0;
  beforeAll(async () => {
    g = await parsePortal();
    g.scene.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; sourceCount++; m.geometry.addEventListener('dispose', () => sourceDisposed.add(m.geometry)); });
    kit = buildPortalKit(g.scene, indexOf(g));
  });

  it('merges 153 parts into 5 meshes, one per material index, with the triangle total unchanged', () => {
    expect([...kit.meshes.keys()]).toEqual([0, 1, 2, 3, 4]);
    expect(kit.group.children).toHaveLength(5);
    let tri = 0;
    for (const m of kit.meshes.values()) tri += triangles(m.geometry);
    expect(tri).toBe(10889);
    for (const m of kit.meshes.values()) expect(Object.keys(m.geometry.attributes).sort()).toEqual(['normal', 'position', 'uv']);
  });
  it('frees every source part after the merge', () => {
    expect(sourceDisposed.size).toBe(sourceCount);
  });
  it('materials 0, 2 and 3 glow warm orange-gold at 0.65', () => {
    for (const i of [0, 2, 3]) {
      const m = kit.meshes.get(i)!.material as MeshStandardMaterial;
      expect(m.emissive.getHex()).toBe(0xff9a3c);
      expect(m.emissiveIntensity).toBe(0.65);
    }
    expect(SCREEN4_3D.portal.glowMaterials).toEqual([0, 2, 3]);
  });
  it('the rock (material 1) stops using vertex colours', () => {
    expect((kit.meshes.get(1)!.material as MeshStandardMaterial).vertexColors).toBe(false);
  });
  it('the vortex (material 4) is Arcane Violet #7c3aed with emissive #a855f7 at 0.56, see-through, drawn after the stone', () => {
    const v = kit.meshes.get(4)!;
    const m = v.material as MeshStandardMaterial;
    expect(m.color.getHex()).toBe(new Color(0x7c3aed).getHex());
    expect(m.emissive.getHex()).toBe(0xa855f7);
    expect(m.emissiveIntensity).toBe(0.56);
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.emissiveMap).toBeInstanceOf(DataTexture);
    expect(v.renderOrder).toBe(2);
  });
  it('the spiral turns around the arch centre at 1.45 x 1.2 = 1.74 rad/s', () => {
    expect(vortexAngle(1)).toBeCloseTo(-1.74, 10);
    expect(vortexAngle(0)).toBeCloseTo(0, 10);
    kit.spin(2);
    expect((kit.meshes.get(4)!.material as MeshStandardMaterial).emissiveMap!.rotation).toBeCloseTo(-3.48, 10);
  });
  it('knows its width in model units (for scaling to picture px)', () => {
    expect(kit.modelWidth).toBeGreaterThan(1);
    expect(kit.modelWidth).toBeLessThan(20);
  });
  it('dispose frees the merged geometry, the materials and their textures, and the spiral', () => {
    const geos = [...kit.meshes.values()].map((m) => m.geometry);
    const mats = [...kit.meshes.values()].map((m) => m.material as MeshStandardMaterial);
    const spiral = mats[4]!.emissiveMap!;
    const freed = new Set<object>();
    for (const x of [...geos, ...mats, spiral]) x.addEventListener('dispose', () => freed.add(x));
    kit.dispose();
    expect(freed.size).toBe(geos.length + mats.length + 1);
    expect(kit.group.children).toHaveLength(0);
  });
});

describe('the merge pieces (synthetic meshes)', () => {
  it('uniformPart applies the world transform, drops extra attributes, fills a missing uv, and is non-indexed', () => {
    const geo = new BoxGeometry(1, 1, 1);
    geo.deleteAttribute('uv');
    geo.setAttribute('color', geo.getAttribute('position').clone());
    const mesh = new Mesh(geo, new MeshStandardMaterial());
    mesh.position.set(10, 0, 0);
    mesh.updateMatrixWorld(true);
    const part = uniformPart(mesh);
    expect(part.index).toBeNull();
    expect(Object.keys(part.attributes).sort()).toEqual(['normal', 'position', 'uv']);
    expect(part.getAttribute('uv').count).toBe(part.getAttribute('position').count);
    expect(part.getAttribute('position').count).toBe(geo.index!.count);
    part.computeBoundingBox();
    expect(part.boundingBox!.min.x).toBeCloseTo(9.5);
  });
  it('mergeByMaterial groups by index; a material with no index keeps its own group; a part with no positions is skipped', () => {
    const a = new MeshStandardMaterial();
    const b = new MeshStandardMaterial();
    const loose = new MeshStandardMaterial();
    const root = new Group();
    root.add(new Mesh());
    for (const [m, x] of [[a, 0], [a, 2], [b, 4], [loose, 6]] as const) {
      const mesh = new Mesh(new BoxGeometry(1, 1, 1), m);
      mesh.applyMatrix4(new Matrix4().makeTranslation(x, 0, 0));
      root.add(mesh);
    }
    const { meshes, sourceGeometries } = mergeByMaterial(root, (m) => (m === a ? 0 : m === b ? 4 : undefined));
    expect([...meshes.keys()]).toEqual([0, 4, 1000]);
    expect(meshes.get(0)!.material).toBe(a);
    expect(triangles(meshes.get(0)!.geometry)).toBe(24);
    expect(sourceGeometries).toHaveLength(4);
  });
});

describe('textures made in code (no canvas, no file)', () => {
  it('the spiral is deterministic, opaque, and has dark and bright arms', () => {
    const px = spiralPixels(64);
    expect(px).toHaveLength(64 * 64 * 4);
    expect(spiralPixels(64)).toEqual(px);
    let lo = 255, hi = 0;
    for (let i = 0; i < px.length; i += 4) { expect(px[i + 3]).toBe(255); lo = Math.min(lo, px[i]!); hi = Math.max(hi, px[i]!); }
    expect(lo).toBeLessThan(80);
    expect(hi).toBeGreaterThan(220);
  });
  it('the flame is transparent outside, solid near its base centre, and fades to the tip', () => {
    const w = 32, h = 64;
    const px = flamePixels(w, h);
    const alpha = (x: number, row: number) => px[(row * w + x) * 4 + 3]!; // row 0 is the bottom
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(w - 1, h - 1)).toBe(0);
    expect(alpha(w / 2, 10)).toBeGreaterThan(200);
    expect(alpha(w / 2, h - 2)).toBeLessThan(alpha(w / 2, 10));
  });
  it('both textures are small DataTextures without mipmaps', () => {
    for (const t of [makeSpiralTexture(), makeFlameTexture()] as Texture[]) {
      expect(t).toBeInstanceOf(DataTexture);
      expect(t.generateMipmaps).toBe(false);
      t.dispose();
    }
  });
});
