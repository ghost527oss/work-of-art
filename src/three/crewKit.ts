// @node: F17.7
// The four Screen 4 skeletons: one decoded Skeleton_Warrior.glb, copied four times with SkeletonUtils.clone (the
// copies share its geometry, materials and texture; each has its own bones and animation mixer), and the clips read
// from the two rig files (their meshes are disposed as soon as the clips are taken). The model is scaled to height 1
// with its feet at y 0, as Screen 2 does, and its glowing eyes are brightened once on the shared material.
import { AnimationMixer, Box3, Group, Vector3, type AnimationAction, type AnimationClip, type Bone, type Material, type Mesh, type MeshStandardMaterial, type Object3D } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export const SKELETON_CLIPS = ['Idle_A', 'Idle_B', 'Interact', 'Throw', 'Hit_A', 'Hit_B', 'Walking_A', 'Running_A', 'Jump_Start', 'Jump_Idle', 'Jump_Land'] as const;
export type SkeletonClip = (typeof SKELETON_CLIPS)[number];

export interface SkeletonCopy {
  /** Feet at the origin, height 1, facing +z (the camera). */
  holder: Group;
  mixer: AnimationMixer;
  actions: Map<string, AnimationAction>;
  head?: Bone;
  chest?: Bone;
}

export interface SkeletonKit {
  clips: Map<string, AnimationClip>;
  /** Names that were asked for but not found (the screen uses an idle pose there). */
  missing: string[];
  make(): SkeletonCopy;
  dispose(): void;
}

/** Disposes every geometry and material under `root` (used for the rigs, whose meshes are not shown). */
export function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as Material[]) {
      for (const v of Object.values(mat)) if (v && typeof v === 'object' && (v as { isTexture?: boolean }).isTexture) (v as { dispose(): void }).dispose();
      mat.dispose();
    }
  });
}

/** Takes the named clips from the rigs; later rigs do not replace a clip already found. */
export function pickClips(rigs: ReadonlyArray<{ animations: AnimationClip[] }>, names: readonly string[]): { clips: Map<string, AnimationClip>; missing: string[] } {
  const all = new Map<string, AnimationClip>();
  for (const r of rigs) for (const c of r.animations) if (!all.has(c.name)) all.set(c.name, c);
  const clips = new Map<string, AnimationClip>();
  const missing: string[] = [];
  for (const n of names) { const c = all.get(n); if (c) clips.set(n, c); else missing.push(n); }
  return { clips, missing };
}

export function buildSkeletonKit(model: Object3D, rigs: ReadonlyArray<{ scene: Object3D; animations: AnimationClip[] }>, names: readonly string[] = SKELETON_CLIPS): SkeletonKit {
  const { clips, missing } = pickClips(rigs, names);
  for (const r of rigs) disposeTree(r.scene);
  const box = new Box3().setFromObject(model);
  const size = box.getSize(new Vector3());
  const scale = 1 / Math.max(1e-4, size.y);
  const center = box.getCenter(new Vector3());
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  const materials = new Set<Material>();
  model.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.frustumCulled = false; // skinned bounds do not follow the animation
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as Material[]) materials.add(mat);
  });
  const eyes = model.getObjectByName('Skeleton_Warrior_Eyes') as Mesh | undefined;
  if (eyes?.isMesh) for (const mat of (Array.isArray(eyes.material) ? eyes.material : [eyes.material]) as MeshStandardMaterial[]) if (mat.isMeshStandardMaterial) mat.emissiveIntensity = 1.4;
  const copies: SkeletonCopy[] = [];
  return {
    clips,
    missing,
    make() {
      const inner = cloneSkinned(model);
      const holder = new Group();
      holder.add(inner);
      const mixer = new AnimationMixer(inner);
      const actions = new Map<string, AnimationAction>();
      for (const [n, c] of clips) actions.set(n, mixer.clipAction(c));
      const bones = new Map<string, Bone>();
      inner.traverse((o) => { if ((o as Bone).isBone) bones.set(o.name, o as Bone); });
      const copy: SkeletonCopy = { holder, mixer, actions, head: bones.get('head'), chest: bones.get('chest') };
      copies.push(copy);
      return copy;
    },
    dispose() {
      for (const c of copies) {
        c.mixer.stopAllAction();
        c.mixer.uncacheRoot(c.holder.children[0]!);
        // Each copy has its own bones; free their bone texture (the shared geometry and materials are freed below).
        c.holder.traverse((o) => { const sm = o as Mesh & { isSkinnedMesh?: boolean; skeleton?: { dispose(): void } }; if (sm.isSkinnedMesh) sm.skeleton?.dispose(); });
        c.holder.clear();
      }
      copies.length = 0;
      model.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.geometry.dispose(); });
      for (const mat of materials) {
        for (const v of Object.values(mat)) if (v && typeof v === 'object' && (v as { isTexture?: boolean }).isTexture) (v as { dispose(): void }).dispose();
        mat.dispose();
      }
    },
  };
}
