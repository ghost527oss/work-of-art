// @node: F1.7
// Phase 4 Screen 1: the 3D Skeleton Mage. Loaded on demand (dynamic import), so three.js is
// a separate chunk and the Start screen never waits for it.
// Budget: one small canvas around the mage (not full screen), devicePixelRatio <= 1.25,
// drawn with the app's one shared WebGL renderer (src/three/sharedRenderer.ts),
// no shadow maps, no post-processing.
// Light: no moon and no cursor light. A faint night-sky fill keeps his silhouette; the real
// lights are his own eyes (two additive glow sprites fixed to the head bone, so they turn with
// his gaze), a faint warm point light inside the hat, and one yellow-green point light placed
// at the fireflies near him, whose strength follows how many bright ones are close.
// Gaze: after the Idle_A pose is applied, the chest takes 30% and the head the rest of a
// world-space yaw/pitch toward the target, clamped to natural neck limits and eased with a
// critically damped spring. dispose() frees every GPU resource and the WebGL context.
import {
  AdditiveBlending,
  AmbientLight,
  AnimationMixer,
  Box3,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  PointLight,
  Quaternion,
  Scene,
  SkinnedMesh,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  ACESFilmicToneMapping,
  type Bone,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { smoothDamp, type Point, type SceneLayout } from './sceneLayout';
import { acquireRenderer } from '../../three/sharedRenderer';

const MAX_DPR = 1.25;
/** Firefly light on the mage: intensity per unit of strength, and the cap. */
const FLY_LIGHT_GAIN = 0.55;
const FLY_LIGHT_MAX = 1.3;
/** The model's own eye colour (emissive of its "Glow" material). */
const EYE_COLOR = 0xf2ff5e;
const BODY_YAW = -0.32; // body turned a little toward the pumpkin (screen left)
const YAW_LIMIT = (62 * Math.PI) / 180;
const PITCH_UP = (30 * Math.PI) / 180;
const PITCH_DOWN = (24 * Math.PI) / 180;
const CHEST_SHARE = 0.3;
const CAM_FOV = 28;

export interface MageFrame {
  dt: number;
  animate: boolean;
  /** Viewport px the mage should look at. */
  gaze: Point;
  /** Smoothing time for the gaze spring (short while following the cursor, longer on return). */
  gazeSmooth: number;
  /** Combined firefly light near the mage, in viewport px (strength 0 = none). */
  fireflyLight: { x: number; y: number; strength: number } | null;
}

export interface MageHandle {
  /** The shared renderer's canvas while this screen holds it (placed in `host`). */
  canvas: HTMLCanvasElement;
  setLayout(layout: SceneLayout): void;
  frame(f: MageFrame): void;
  dispose(): void;
}

export interface MageAssets {
  model: string;
  rig: string;
  clip: string;
}

/** Soft round glow for the eyes: bright centre, smooth falloff, nothing outside the circle. */
function makeGlowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.2, 'rgba(255,255,255,0.75)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.22)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export async function createMage(host: HTMLElement, assets: MageAssets): Promise<MageHandle> {
  const lease = acquireRenderer('s1-mage');
  const { renderer, canvas } = lease;
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAM_FOV, 1, 0.1, 20);

  // Night fill only (no moon): a dim cool sky light so the silhouette reads in the dark.
  scene.add(new HemisphereLight(0x5c70a0, 0x0c140a, 0.5));
  scene.add(new AmbientLight(0x1c2640, 0.22));
  const front = new DirectionalLight(0x7f93c4, 0.2);
  front.position.set(-0.6, 1.2, 2.5);
  scene.add(front);
  const flyLight = new PointLight(0xe9ff70, 0, 0, 2);
  scene.add(flyLight);
  let flyLevel = 0;
  const flyVel = { v: 0 };

  const loader = new GLTFLoader();
  let modelGltf;
  let rigGltf;
  try {
    [modelGltf, rigGltf] = await Promise.all([loader.loadAsync(assets.model), loader.loadAsync(assets.rig)]);
  } catch (err) {
    lease.release();
    throw err;
  }

  const mage: Object3D = modelGltf.scene;
  // Normalise to 1 unit tall, feet on y = 0, centred on x/z.
  const box = new Box3().setFromObject(mage);
  const size = box.getSize(new Vector3());
  const scale = 1 / Math.max(0.0001, size.y);
  mage.scale.setScalar(scale);
  const center = box.getCenter(new Vector3());
  mage.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  const holder = new Group();
  holder.add(mage);
  holder.rotation.y = BODY_YAW;
  scene.add(holder);

  const bones = new Map<string, Bone>();
  mage.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
  });
  const head = bones.get('head');
  const chest = bones.get('chest');

  const mixer = new AnimationMixer(mage);
  const clip = rigGltf.animations.find((a) => a.name === assets.clip);
  if (clip) mixer.clipAction(clip).play();
  else console.warn(`[screen1] animation "${assets.clip}" not found in rig; the mage stays in its rest pose.`);
  mixer.update(0);
  holder.updateMatrixWorld(true);

  // Eyes: brighten the model's own emissive eye material, then fix two glow sprites and a warm
  // hat light to the head bone at the eye centres (found from the skinned eye vertices).
  const glowTex = makeGlowTexture();
  const eyeSprites: Sprite[] = [];
  let hatLight: PointLight | null = null;
  const eyes = mage.getObjectByName('Skeleton_Mage_Eyes') as SkinnedMesh | undefined;
  if (eyes?.isMesh && head) {
    const mats = (Array.isArray(eyes.material) ? eyes.material : [eyes.material]) as Material[];
    for (const mat of mats) {
      const std = mat as MeshStandardMaterial;
      if (std.isMeshStandardMaterial) std.emissiveIntensity = 1.3;
    }
    const pos = eyes.geometry.getAttribute('position');
    const pts: Vector3[] = [];
    const step = Math.max(1, Math.floor(pos.count / 400));
    for (let i = 0; i < pos.count; i += step) {
      const v = new Vector3().fromBufferAttribute(pos, i);
      if (eyes.isSkinnedMesh) eyes.applyBoneTransform(i, v);
      pts.push(eyes.localToWorld(v));
    }
    if (pts.length > 1) {
      const midX = pts.reduce((sum, v) => sum + v.x, 0) / pts.length;
      const sides = [pts.filter((v) => v.x < midX), pts.filter((v) => v.x >= midX)];
      for (const side of sides) {
        if (side.length === 0) continue;
        const c = side.reduce((acc, v) => acc.add(v), new Vector3()).multiplyScalar(1 / side.length);
        const sprite = new Sprite(
          new SpriteMaterial({ map: glowTex, color: EYE_COLOR, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0.35 }),
        );
        head.add(sprite);
        sprite.position.copy(head.worldToLocal(c.clone()));
        // Sprite size is in the head's local units: convert 0.07 world units (mage = 1 tall).
        const headScale = new Vector3();
        head.getWorldScale(headScale);
        sprite.scale.setScalar(0.06 / Math.max(1e-6, headScale.x));
        eyeSprites.push(sprite);
      }
      const between = pts.reduce((acc, v) => acc.add(v), new Vector3()).multiplyScalar(1 / pts.length);
      hatLight = new PointLight(0xffc27a, 0.06, 0, 2);
      hatLight.distance = 0.22;
      head.add(hatLight);
      // Slightly in front of and above the eyes, under the brim.
      hatLight.position.copy(head.worldToLocal(between.add(new Vector3(0, 0.12, 0.02))));
    }
  }
  let glowClock = 0;

  let layout: SceneLayout | null = null;
  const yawVel = { v: 0 };
  const pitchVel = { v: 0 };
  let yaw = 0;
  let pitch = 0;
  let first = true;

  const tmpV = new Vector3();
  const qParent = new Quaternion();
  const qParentInv = new Quaternion();
  const qDelta = new Quaternion();
  const qYaw = new Quaternion();
  const qPitch = new Quaternion();
  const qBodyInv = new Quaternion();
  const qChest = new Quaternion();
  const qChestInv = new Quaternion();
  const qFull = new Quaternion();
  const Y = new Vector3(0, 1, 0);
  const X = new Vector3(1, 0, 0);

  /** World rotation that turns the body's forward by (relYaw, pitch). */
  function gazeRotation(out: Quaternion, relYaw: number, p: number) {
    qYaw.setFromAxisAngle(Y, BODY_YAW + relYaw);
    qPitch.setFromAxisAngle(X, -p);
    qBodyInv.setFromAxisAngle(Y, -BODY_YAW);
    return out.copy(qYaw).multiply(qPitch).multiply(qBodyInv);
  }

  /** Apply a world-space rotation to a bone, on top of its animated pose. */
  function rotateBoneWorld(bone: Bone, worldRot: Quaternion) {
    if (!bone.parent) return;
    bone.parent.getWorldQuaternion(qParent);
    qParentInv.copy(qParent).invert();
    qDelta.copy(qParentInv).multiply(worldRot).multiply(qParent);
    bone.quaternion.premultiply(qDelta);
    bone.updateMatrixWorld(true);
  }

  /** Viewport px -> world point on the plane z = zPlane (1 world unit = layout.mage.unit px). */
  function viewportToWorld(p: Point, zPlane: number): Vector3 {
    if (!layout) return tmpV.set(0, 0.6, zPlane);
    const m = layout.mage;
    const u = m.unit;
    const cx = m.left + m.width / 2;
    const cy = m.top + m.height / 2;
    return tmpV.set((p.x - cx) / u, camera.position.y - (p.y - cy) / u, zPlane);
  }

  function setLayout(l: SceneLayout) {
    layout = l;
    const m = l.mage;
    canvas.style.left = `${m.left}px`;
    canvas.style.top = `${m.top}px`;
    canvas.style.width = `${m.width}px`;
    canvas.style.height = `${m.height}px`;
    renderer.setSize(m.width, m.height, false);
    camera.aspect = m.width / m.height;
    // 1 world unit = m.unit px at z = 0: fit the canvas height (in units) to the FOV.
    const hUnits = m.height / m.unit;
    const dist = hUnits / 2 / Math.tan(((CAM_FOV / 2) * Math.PI) / 180);
    const bottom = -0.1; // feet sit 0.1 unit above the canvas bottom
    camera.position.set(0, bottom + hUnits / 2, dist);
    camera.lookAt(0, bottom + hUnits / 2, 0);
    camera.updateProjectionMatrix();
  }

  function frame(f: MageFrame) {
    if (!layout) return;
    mixer.update(f.animate ? Math.min(f.dt, 0.1) : 0);
    holder.updateMatrixWorld(true);

    if (head && chest) {
      // Head position on screen (before the gaze offset) -> angles to the target.
      head.getWorldPosition(tmpV);
      tmpV.project(camera);
      const m = layout.mage;
      const hx = m.left + ((tmpV.x + 1) / 2) * m.width;
      const hy = m.top + ((1 - tmpV.y) / 2) * m.height;
      // Treat the screen as a glass plane in front of the mage, about half a screen away.
      const depth = Math.max(260, layout.vw * 0.55);
      const absYaw = Math.atan2(f.gaze.x - hx, depth);
      const tYaw = Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, absYaw - BODY_YAW));
      const tPitch = Math.max(-PITCH_DOWN, Math.min(PITCH_UP, Math.atan2(hy - f.gaze.y, depth)));
      if (first || !f.animate) {
        yaw = tYaw;
        pitch = tPitch;
        yawVel.v = pitchVel.v = 0;
        first = false;
      } else {
        yaw = smoothDamp(yaw, tYaw, yawVel, f.gazeSmooth, f.dt);
        pitch = smoothDamp(pitch, tPitch, pitchVel, f.gazeSmooth, f.dt);
      }
      gazeRotation(qChest, yaw * CHEST_SHARE, pitch * CHEST_SHARE);
      rotateBoneWorld(chest, qChest);
      gazeRotation(qFull, yaw, pitch);
      qChestInv.copy(qChest).invert();
      rotateBoneWorld(head, qFull.multiply(qChestInv));
    }

    // Firefly light: sits at the light-weighted centre of the nearby fireflies, a little in
    // front of him, and eases its strength so a passing swarm brightens and fades smoothly.
    const fl = f.fireflyLight;
    const target = fl ? Math.min(FLY_LIGHT_MAX, fl.strength * FLY_LIGHT_GAIN) : 0;
    flyLevel = f.animate ? smoothDamp(flyLevel, target, flyVel, 0.18, f.dt) : target;
    if (fl) {
      const wp = viewportToWorld(fl, 0.45);
      flyLight.position.set(wp.x, Math.max(0.05, wp.y), wp.z);
    }
    flyLight.intensity = flyLevel;

    // Eyes breathe very slowly (about a 4.5 s cycle); steady with reduced motion.
    if (f.animate) glowClock += f.dt;
    const pulse = f.animate ? 0.85 + 0.15 * Math.sin(glowClock * 1.4) : 1;
    for (const sp of eyeSprites) sp.material.opacity = 0.35 * pulse;
    if (hatLight) hatLight.intensity = 0.06 * pulse;

    if (lease.active) renderer.render(scene, camera);
  }

  function dispose() {
    mixer.stopAllAction();
    mixer.uncacheRoot(mage);
    const textures = new Set<Texture>();
    scene.traverse((o) => {
      const mesh = o as Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const mats = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
        for (const mat of mats) {
          for (const v of Object.values(mat)) if (v && (v as Texture).isTexture) textures.add(v as Texture);
          mat.dispose();
        }
      }
    });
    for (const t of textures) t.dispose();
    for (const sp of eyeSprites) sp.material.dispose();
    glowTex.dispose();
    scene.clear();
    lease.release();
  }

  return { canvas, setLayout, frame, dispose };
}

/** True when a WebGL context can be created (cheap probe, released immediately). */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    const lose = gl?.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
