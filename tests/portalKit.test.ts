// @node: F17.7
// The portal kit, built from the real portal.glb in Node: 153 parts merged into 5 meshes (one per glTF material),
// the triangle total unchanged, the portal viewer's look on the materials (Phase 5 D3: the Arcane Violet vortex shader
// at 0.7 speed and 0.5 intensity, the rock glowing through its vertex colours, the lava multipliers at v 0.8 and 1.2),
// and dispose.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BoxGeometry, Color, Group, DataTexture, Matrix4, Mesh, MeshStandardMaterial, ShaderMaterial, Texture, type BufferGeometry, type Material } from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SCREEN4_3D } from '../src/config/screen4Limits';
import { buildPortalKit, mergeByMaterial, uniformPart, type PortalKit } from '../src/three/portalKit';
import { ROCK_GLOW, applyRockGlow, makeLavaUniforms } from '../src/three/portalShaders';
import { flamePixels, makeFlameTexture } from '../src/three/textures';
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
    // Only the rock keeps its lava mask (COLOR_0, three floats a vertex); every other mesh stays position / normal / uv.
    for (const [i, m] of kit.meshes) expect(Object.keys(m.geometry.attributes).sort()).toEqual(i === 1 ? ['color', 'normal', 'position', 'uv'] : ['normal', 'position', 'uv']);
  });
  it('frees every source part after the merge', () => {
    expect(sourceDisposed.size).toBe(sourceCount);
  });
  it('the rock keeps its vertex colours (a real lava mask: some vertices glow, most do not) and glows through them', () => {
    const rock = kit.meshes.get(1)!;
    const color = rock.geometry.getAttribute('color');
    expect(color.itemSize).toBe(3);
    expect(color.count).toBe(rock.geometry.getAttribute('position').count);
    let lit = 0;
    for (let i = 0; i < color.count; i++) if (color.getX(i) > 0.05) lit++;
    expect(lit).toBeGreaterThan(color.count * 0.01);
    expect(lit).toBeLessThan(color.count);
    const m = rock.material as MeshStandardMaterial;
    expect(m.vertexColors).toBe(true);
    expect(typeof m.onBeforeCompile).toBe('function');
  });
  it('materials 0, 2 and 3 glow by 1.9, 2.0 and 2.6 x v: v = 0.8 at rest, 1.2 at the spike (the file\'s own emissive colours stay)', () => {
    const e = (i: number) => (kit.meshes.get(i)!.material as MeshStandardMaterial).emissiveIntensity;
    expect([e(0), e(2), e(3)].map((x) => +x.toFixed(6))).toEqual([1.52, 1.6, 2.08]);
    for (const i of [0, 2, 3]) expect((kit.meshes.get(i)!.material as MeshStandardMaterial).emissive.getHex()).not.toBe(0xff9a3c);
    kit.setGlow(1.2);
    expect([e(0), e(2), e(3)].map((x) => +x.toFixed(6))).toEqual([2.28, 2.4, 3.12]);
    kit.setGlow(SCREEN4_3D.portal.lava.normal);
    expect(+e(0).toFixed(6)).toBe(1.52);
  });
  it('the vortex (material 4) is the viewer\'s Arcane Violet shader at 0.7 speed and 0.5 intensity, see-through, drawn after the stone', () => {
    const v = kit.meshes.get(4)!;
    const m = v.material as ShaderMaterial;
    expect(m).toBeInstanceOf(ShaderMaterial);
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.uniforms.uSpeed!.value).toBe(0.7);
    expect(m.uniforms.uIntensity!.value).toBe(0.5);
    expect((m.uniforms.uColorCore!.value as Color).getHex()).toBe(new Color(0x0b031f).getHex());
    expect((m.uniforms.uColorMid!.value as Color).getHex()).toBe(new Color(0x7c2ae8).getHex());
    expect((m.uniforms.uColorRim!.value as Color).getHex()).toBe(new Color(0xdcb4ff).getHex());
    expect(m.uniforms.uHalfW!.value).toBe(0.7);
    expect(m.uniforms.uStraightH!.value).toBe(1.14);
    expect(m.fragmentShader).toContain('float spiralArms');
    expect(m.fragmentShader).toContain('float rimBand');
    expect(m.vertexShader).toContain('vLocalPos = uv;');
    expect(v.renderOrder).toBe(2);
  });
  it('the vortex reads the arch shape from the uv: they span the viewer\'s arch (about -0.7 to 0.7 across, 0.02 up to 1.84)', () => {
    const uv = kit.meshes.get(4)!.geometry.getAttribute('uv');
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < uv.count; i++) { x0 = Math.min(x0, uv.getX(i)); x1 = Math.max(x1, uv.getX(i)); y0 = Math.min(y0, uv.getY(i)); y1 = Math.max(y1, uv.getY(i)); }
    expect(x0).toBeCloseTo(-0.7, 1);
    expect(x1).toBeCloseTo(0.7, 1);
    expect(y0).toBeCloseTo(0.02, 1);
    expect(y1).toBeCloseTo(1.84, 1);
  });
  it('spin(seconds) moves the vortex clock on', () => {
    kit.spin(2);
    expect((kit.meshes.get(4)!.material as ShaderMaterial).uniforms.uTime!.value).toBe(2);
    kit.spin(0);
    expect((kit.meshes.get(4)!.material as ShaderMaterial).uniforms.uTime!.value).toBe(0);
  });
  it('knows its width in model units (for scaling to picture px)', () => {
    expect(kit.modelWidth).toBeGreaterThan(1);
    expect(kit.modelWidth).toBeLessThan(20);
  });
  it('dispose frees the merged geometry, the materials and their textures', () => {
    const geos = [...kit.meshes.values()].map((m) => m.geometry);
    const mats = [...kit.meshes.values()].map((m) => m.material as MeshStandardMaterial);
    const freed = new Set<object>();
    for (const x of [...geos, ...mats]) x.addEventListener('dispose', () => freed.add(x));
    kit.dispose();
    expect(freed.size).toBe(geos.length + mats.length);
    expect(kit.group.children).toHaveLength(0);
  });
});

describe('the rock glow patch', () => {
  it('replaces the colour chunk with the lava mask and adds the pulsing emissive light, exactly as in the viewer', () => {
    const rock = new MeshStandardMaterial();
    const u = makeLavaUniforms();
    applyRockGlow(rock, u);
    expect(rock.vertexColors).toBe(true);
    const shader = { uniforms: {} as Record<string, unknown>, fragmentShader: '#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n' };
    rock.onBeforeCompile(shader as never, null as never);
    expect(shader.uniforms.uLavaBoost).toBe(u.uLavaBoost);
    expect(shader.uniforms.uTime).toBe(u.uTime);
    expect(shader.fragmentShader).toContain('uniform float uLavaBoost;');
    expect(shader.fragmentShader).toContain('uniform float uTime;');
    expect(shader.fragmentShader).toContain('vec3 lavaMask = vColor.rgb;');
    expect(shader.fragmentShader).not.toContain('#include <color_fragment>');
    expect(shader.fragmentShader).toContain('float pulse = 0.92 + 0.08 * sin(uTime * 2.4 + vColor.r * 6.0);');
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += lavaMask * 2.55 * uLavaBoost * pulse;');
    expect(ROCK_GLOW.emissive).toContain('2.55');
    expect(u.uLavaBoost.value).toBe(0.8);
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
    // The rock keeps its colour as three floats a vertex; a part with no colour gets zeros so every rock part merges.
    const withColor = uniformPart(mesh, true);
    expect(withColor.getAttribute('color').itemSize).toBe(3);
    expect(withColor.getAttribute('color').count).toBe(withColor.getAttribute('position').count);
    const bare = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    bare.updateMatrixWorld(true);
    const zeros = uniformPart(bare, true).getAttribute('color');
    for (let i = 0; i < zeros.count; i++) expect([zeros.getX(i), zeros.getY(i), zeros.getZ(i)]).toEqual([0, 0, 0]);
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
  it('the flame is transparent outside, solid near its base centre, and fades to the tip', () => {
    const w = 32, h = 64;
    const px = flamePixels(w, h);
    const alpha = (x: number, row: number) => px[(row * w + x) * 4 + 3]!; // row 0 is the bottom
    expect(alpha(0, 0)).toBe(0);
    expect(alpha(w - 1, h - 1)).toBe(0);
    expect(alpha(w / 2, 10)).toBeGreaterThan(200);
    expect(alpha(w / 2, h - 2)).toBeLessThan(alpha(w / 2, 10));
  });
  it('the flame is a small DataTexture without mipmaps', () => {
    for (const t of [makeFlameTexture()] as Texture[]) {
      expect(t).toBeInstanceOf(DataTexture);
      expect(t.generateMipmaps).toBe(false);
      t.dispose();
    }
  });
});
