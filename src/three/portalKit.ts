// @node: F17.7
// The volcanic portal (portal.glb, root VolcanicPortalAltar), made light and set to the user's look:
//   - its 153 mesh parts are merged once into one mesh per material (5 draw calls instead of 153): each part's world
//     transform is applied, only position / normal / uv are kept (the unused COLOR_0 lava mask is dropped, and a
//     missing uv is filled with zeros), and every part is made non-indexed so they all merge;
//   - materials 0, 2 and 3 (lava channels, stair risers, white-hot cracks) glow warm orange-gold at 0.65, always;
//   - material 1 (the basalt rock) keeps its bump map and stops using vertex colours (they would darken it);
//   - material 4 (the vortex, BLEND) is Arcane Violet (#7c3aed, emissive #a855f7) at 0.56, and its emissive map is
//     replaced by a spiral made in code that turns around the arch centre at 1.2x the base speed.
// The source parts are disposed after the merge. Pure apart from the three.js objects it builds.
import { BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, type Material, type Object3D, type Texture } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SCREEN4_3D } from '../config/screen4Limits';
import { makeSpiralTexture } from './textures';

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
  /** Turns the vortex: call with seconds since the screen showed. */
  spin(seconds: number): void;
  /** Model width in its own units (for scaling to picture px). */
  modelWidth: number;
  dispose(): void;
}

/** One part ready to merge: world transform applied, only position / normal / uv, non-indexed. */
export function uniformPart(mesh: Mesh): BufferGeometry {
  const src = mesh.geometry;
  const g = new BufferGeometry();
  g.setAttribute('position', src.getAttribute('position').clone());
  if (src.getAttribute('normal')) g.setAttribute('normal', src.getAttribute('normal').clone());
  const uv = src.getAttribute('uv');
  g.setAttribute('uv', uv ? uv.clone() : new BufferAttribute(new Float32Array(src.getAttribute('position').count * 2), 2));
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
    entry.geos.push(uniformPart(mesh));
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

/** Sets the user's look on the merged materials (see the header). Returns the spiral texture it made. */
export function applyPortalLook(meshes: Map<number, Mesh>): Texture | null {
  for (const i of P.glowMaterials) {
    const m = meshes.get(i)?.material as MeshStandardMaterial | undefined;
    if (!m) continue;
    m.emissive = new Color(P.glowEmissive);
    m.emissiveIntensity = P.glowIntensity;
  }
  const rock = meshes.get(P.rockMaterial)?.material as MeshStandardMaterial | undefined;
  if (rock && rock.vertexColors) { rock.vertexColors = false; rock.needsUpdate = true; }
  const vortexMesh = meshes.get(P.vortexMaterial);
  const v = vortexMesh?.material as MeshStandardMaterial | undefined;
  if (!vortexMesh || !v) return null;
  v.color = new Color(P.vortexColor);
  v.emissive = new Color(P.vortexEmissive);
  v.emissiveIntensity = P.vortexIntensity;
  v.transparent = true;
  v.depthWrite = false;
  v.vertexColors = false;
  v.emissiveMap?.dispose();
  const spiral = makeSpiralTexture();
  // The vortex's uv are the arch shape's own x and y: centre the spiral on the arch and fit its height.
  const uv = vortexMesh.geometry.getAttribute('uv');
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < uv.count; i++) { const x = uv.getX(i), y = uv.getY(i); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cx = Number.isFinite(x0) ? (x0 + x1) / 2 : 0.5;
  const cy = Number.isFinite(y0) ? (y0 + y1) / 2 : 0.5;
  const span = Math.max(1e-6, Number.isFinite(y0) ? Math.max(y1 - y0, x1 - x0) : 1);
  spiral.center.set(cx, cy);
  spiral.repeat.set(1 / span, 1 / span);
  spiral.offset.set(0.5 - cx, 0.5 - cy);
  v.emissiveMap = spiral;
  v.needsUpdate = true;
  return spiral;
}

/** The radians the vortex has turned after `seconds`: base swirl x the asked speed (1.45 x 1.2 = 1.74 rad/s). */
export function vortexAngle(seconds: number): number {
  return -seconds * P.baseSwirl * P.speed;
}

export function buildPortalKit(sceneRoot: Object3D, indexOf: (m: Material) => number | undefined): PortalKit {
  const { meshes, sourceGeometries, sourceMaterials } = mergeByMaterial(sceneRoot, indexOf);
  const spiral = applyPortalLook(meshes);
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
    spin(seconds) { if (spiral) spiral.rotation = vortexAngle(seconds); },
    dispose() {
      for (const m of meshes.values()) {
        m.geometry.dispose();
        const mat = m.material as MeshStandardMaterial;
        for (const t of [mat.map, mat.emissiveMap, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.bumpMap, mat.aoMap]) t?.dispose();
        mat.dispose();
      }
      spiral?.dispose();
      group.clear();
    },
  };
}
