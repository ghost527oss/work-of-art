// @node: F17.7
// The volcanic portal (portal.glb, root VolcanicPortalAltar), made light and set to the user's portal viewer look
// (Phase 5 D3, no bloom):
//   - its 153 mesh parts are merged once into one mesh per material (5 draw calls instead of 153): each part's world
//     transform is applied, only position / normal / uv are kept (the rock also keeps its COLOR_0 lava mask), and every
//     part is made non-indexed so they all merge;
//   - materials 0, 2 and 3 (magma bed, stair risers, white-hot cracks) glow by the viewer's multipliers times the glow v
//     (1.9, 2.0 and 2.6 x v; v is 0.8, and 1.2 for a split second as each skeleton comes out);
//   - material 1 (the basalt rock) keeps its bump map and its vertex colours, which glow through `applyRockGlow`;
//   - material 4 (the vortex) is the viewer's Arcane Violet GLSL shader (0.7 speed, 0.5 intensity).
// The source parts are disposed after the merge. Pure apart from the three.js objects it builds.
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material, type MeshStandardMaterial, type Object3D, type ShaderMaterial } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SCREEN4_3D } from '../config/screen4Limits';
import { applyRockGlow, makeLavaUniforms, makePortalUniforms, makeVortexMaterial } from './portalShaders';

const P = SCREEN4_3D.portal;

/** Places in the portal model (the source viewer's own coordinates, metres): where skeletons step out and land. */
export const PORTAL_PATH = {
  door: [0, 1.52, -0.82], // just behind the vortex plane (z -0.58), so the skeleton shows through it
  step: [0, 1.4, 0.55],
  ground: [0, 0, 3.35],
} as const;

export interface PortalKit {
  group: Group;
  /** The merged meshes, by glTF material index. */
  meshes: Map<number, Mesh>;
  /** Moves the vortex and the rock's pulse on: call with seconds since the screen showed. */
  spin(seconds: number): void;
  /** Sets the stair and lava glow `v` (0.8 normally, 1.2 at the spike) on every lava material. */
  setGlow(v: number): void;
  /** Model width in its own units (for scaling to picture px). */
  modelWidth: number;
  dispose(): void;
}

/**
 * One part ready to merge: world transform applied, only position / normal / uv (and, for the rock, `color` as three
 * floats), non-indexed.
 */
export function uniformPart(mesh: Mesh, keepColor = false): BufferGeometry {
  const src = mesh.geometry;
  const g = new BufferGeometry();
  g.setAttribute('position', src.getAttribute('position').clone());
  if (src.getAttribute('normal')) g.setAttribute('normal', src.getAttribute('normal').clone());
  const uv = src.getAttribute('uv');
  g.setAttribute('uv', uv ? uv.clone() : new BufferAttribute(new Float32Array(src.getAttribute('position').count * 2), 2));
  if (keepColor) {
    // Every rock part must carry the same attribute, so a part without colours gets none (zero lava).
    const n = src.getAttribute('position').count;
    const col = src.getAttribute('color');
    const out = new Float32Array(n * 3);
    if (col) for (let i = 0; i < n; i++) { out[i * 3] = col.getX(i); out[i * 3 + 1] = col.getY(i); out[i * 3 + 2] = col.getZ(i); }
    g.setAttribute('color', new BufferAttribute(out, 3));
  }
  if (src.index) g.setIndex(src.index.clone());
  g.applyMatrix4(mesh.matrixWorld);
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  if (!flat.getAttribute('normal')) flat.computeVertexNormals();
  return flat;
}

/**
 * Merges every mesh under `root` into one mesh per material index. `indexOf` tells the glTF material index of a
 * material (a vertex-colour clone maps back to its source index); unknown materials keep their own group.
 */
export function mergeByMaterial(root: Object3D, indexOf: (m: Material) => number | undefined): { meshes: Map<number, Mesh>; sourceGeometries: BufferGeometry[]; sourceMaterials: Set<Material> } {
  root.updateMatrixWorld(true);
  const parts = new Map<number, { material: Material; geos: BufferGeometry[] }>();
  const sourceGeometries: BufferGeometry[] = [];
  const sourceMaterials = new Set<Material>();
  let unknown = 1000;
  const keyOf = new Map<Material, number>();
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !mesh.geometry?.getAttribute('position')) return; // a part with no positions draws nothing
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as Material;
    sourceGeometries.push(mesh.geometry);
    sourceMaterials.add(mat);
    let k = indexOf(mat);
    if (k === undefined) { k = keyOf.get(mat) ?? unknown++; keyOf.set(mat, k); }
    const entry = parts.get(k) ?? { material: mat, geos: [] };
    entry.geos.push(uniformPart(mesh, k === P.rockMaterial));
    parts.set(k, entry);
  });
  const meshes = new Map<number, Mesh>();
  for (const [k, { material, geos }] of [...parts.entries()].sort((a, b) => a[0] - b[0])) {
    const merged = geos.length === 1 ? geos[0]! : mergeGeometries(geos, false);
    if (geos.length > 1) for (const g of geos) g.dispose();
    if (!merged) continue;
    const mesh = new Mesh(merged, material);
    mesh.name = `portal-material-${k}`;
    meshes.set(k, mesh);
  }
  return { meshes, sourceGeometries, sourceMaterials };
}

/** What the look needs to keep moving: the shader uniforms and the lava materials. */
export interface PortalLook {
  vortex: ShaderMaterial | null;
  time(seconds: number): void;
  glow(v: number): void;
}

/** Sets the viewer's look on the merged materials (see the header). */
export function applyPortalLook(meshes: Map<number, Mesh>): PortalLook {
  const lava = makeLavaUniforms();
  const portal = makePortalUniforms();
  const G = P.glow;
  const mat = (i: number) => meshes.get(i)?.material as MeshStandardMaterial | undefined;
  const rock = mat(P.rockMaterial);
  if (rock) applyRockGlow(rock, lava);
  let vortex: ShaderMaterial | null = null;
  const vortexMesh = meshes.get(P.vortexMaterial);
  if (vortexMesh) {
    // The glTF vortex (a flat baked colour and a texture) gives way to the viewer's shader.
    const old = vortexMesh.material as MeshStandardMaterial;
    old.emissiveMap?.dispose();
    old.dispose();
    vortex = makeVortexMaterial(portal);
    vortexMesh.material = vortex;
  }
  const glow = (v: number) => {
    lava.uLavaBoost.value = v;
    const magma = mat(P.magmaMaterial); if (magma) magma.emissiveIntensity = G.magmaBed * v;
    const riser = mat(P.riserMaterial); if (riser) riser.emissiveIntensity = G.riser * v;
    const crack = mat(P.crackMaterial); if (crack) crack.emissiveIntensity = G.crack * v;
  };
  glow(P.lava.normal);
  return { vortex, time(seconds) { portal.uTime.value = seconds; lava.uTime.value = seconds; }, glow };
}

export function buildPortalKit(sceneRoot: Object3D, indexOf: (m: Material) => number | undefined): PortalKit {
  const { meshes, sourceGeometries, sourceMaterials } = mergeByMaterial(sceneRoot, indexOf);
  const look = applyPortalLook(meshes);
  const kept = new Set([...meshes.values()].map((m) => m.material as Material));
  for (const g of sourceGeometries) g.dispose();
  for (const m of sourceMaterials) if (!kept.has(m)) m.dispose();
  const group = new Group();
  group.name = 'VolcanicPortalAltar';
  for (const m of meshes.values()) group.add(m);
  // Draw the see-through vortex after the stone.
  const vortex = meshes.get(P.vortexMaterial);
  if (vortex) vortex.renderOrder = 2;
  let width = 5.1;
  const box = { min: Infinity, max: -Infinity };
  for (const m of meshes.values()) {
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!;
    box.min = Math.min(box.min, b.min.x);
    box.max = Math.max(box.max, b.max.x);
  }
  if (Number.isFinite(box.min)) width = box.max - box.min;
  return {
    group,
    meshes,
    modelWidth: width,
    spin(seconds) { look.time(seconds); },
    setGlow(v) { look.glow(v); },
    dispose() {
      for (const m of meshes.values()) {
        m.geometry.dispose();
        const mat = m.material as MeshStandardMaterial;
        for (const t of [mat.map, mat.emissiveMap, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.bumpMap, mat.aoMap]) t?.dispose();
        mat.dispose();
      }
      group.clear();
    },
  };
}
