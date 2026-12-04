// @node: F17.7
// The 3D spider: AggressiveAnimal_Spider.fbx (one skinned mesh, 942 triangles, 28 bones, clips idle / walk / run /
// attack1 / attack2 / dodge / hit / die) with spider_fur.png. Parsed ONCE per visit; every spider is a
// SkeletonUtils.clone that shares the one geometry, the one material and the one fur texture. Crawling spiders get
// their own mixer; the watcher gets its pose once (idle at time 0) and then never updates.
import { AnimationMixer, Box3, Color, Group, Vector3, type AnimationAction, type AnimationClip, type Material, type Mesh, type MeshPhongMaterial, type Object3D, type Texture } from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';

export const SPIDER_CLIPS = ['idle', 'walk', 'run', 'attack1', 'attack2', 'dodge', 'hit', 'die'] as const;
/** Empty helper groups the model carries (effects anchors); they hold no mesh and are removed. */
export const SPIDER_HELPERS = ['DamageTextPosition', 'PerimeterDetection', 'StunEffect', 'CFXM2_BloodPuddle', 'CFXM2_BloodSimple'] as const;

export interface SpiderCopy {
  /** Body length 1, feet at y 0, head toward +z. */
  holder: Group;
  mixer: AnimationMixer | null;
  actions: Map<string, AnimationAction>;
}

export interface SpiderKit {
  clips: Map<string, AnimationClip>;
  make(moving: boolean): SpiderCopy;
  /** A copy posed once (idle at time 0) with every matrix frozen: it costs nothing per frame. */
  makeStill(): SpiderCopy;
  dispose(): void;
}

export function buildSpiderKit(source: Object3D, clipList: readonly AnimationClip[], fur: Texture | null): SpiderKit {
  for (const name of SPIDER_HELPERS) { const o = source.getObjectByName(name); o?.parent?.remove(o); }
  const materials = new Set<Material>();
  source.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh) return;
    m.frustumCulled = false;
    for (const mat of (Array.isArray(m.material) ? m.material : [m.material]) as MeshPhongMaterial[]) {
      if (fur) {
        if (mat.map && mat.map !== fur) mat.map.dispose(); // the placeholder the loader made
        mat.map = fur;
      }
      if ('shininess' in mat) { mat.shininess = 38; mat.specular = new Color(0x2a1a1a); }
      mat.needsUpdate = true;
      materials.add(mat);
    }
  });
  // Normalise: body length 1 (the longer of x and z), feet on y 0, centred.
  source.updateMatrixWorld(true);
  const box = new Box3().setFromObject(source);
  const size = box.getSize(new Vector3());
  const k = 1 / Math.max(1e-4, size.x, size.z);
  const center = box.getCenter(new Vector3());
  const base = new Group();
  base.add(source);
  source.position.set(-center.x, -box.min.y, -center.z).multiplyScalar(1);
  base.scale.setScalar(k);
  const clips = new Map<string, AnimationClip>();
  for (const c of clipList) clips.set(c.name, c);
  const copies: SpiderCopy[] = [];

  function cloneOne(): Group {
    const holder = new Group();
    holder.add(cloneSkinned(base));
    return holder;
  }

  return {
    clips,
    make(moving) {
      const holder = cloneOne();
      const mixer = moving ? new AnimationMixer(holder.children[0]!) : null;
      const actions = new Map<string, AnimationAction>();
      if (mixer) for (const [n, c] of clips) actions.set(n, mixer.clipAction(c));
      const copy = { holder, mixer, actions };
      copies.push(copy);
      return copy;
    },
    makeStill() {
      const holder = cloneOne();
      const idle = clips.get('idle');
      if (idle) {
        // Pose once, then drop the mixer: the bones keep the pose, and nothing updates them again.
        const m = new AnimationMixer(holder.children[0]!);
        m.clipAction(idle).play();
        m.update(0);
      }
      holder.updateMatrixWorld(true);
      holder.traverse((o) => { o.matrixAutoUpdate = false; });
      const copy = { holder, mixer: null, actions: new Map() };
      copies.push(copy);
      return copy;
    },
    dispose() {
      for (const c of copies) {
        if (c.mixer) { c.mixer.stopAllAction(); c.mixer.uncacheRoot(c.holder.children[0]!); }
        c.holder.traverse((o) => { const sm = o as Mesh & { isSkinnedMesh?: boolean; skeleton?: { dispose(): void } }; if (sm.isSkinnedMesh) sm.skeleton?.dispose(); });
        c.holder.clear();
      }
      copies.length = 0;
      source.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.geometry.dispose(); });
      for (const mat of materials) mat.dispose();
      fur?.dispose();
    },
  };
}
