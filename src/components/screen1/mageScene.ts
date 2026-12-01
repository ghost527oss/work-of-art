// @node: F1.7
// Phase 4 Screen 1: the 3D Skeleton Mage. Loaded on demand (dynamic import), so three.js is
// a separate chunk and the Start screen never waits for it.
// Budget: one small canvas around the mage (not full screen), devicePixelRatio <= 1.5,
// no shadow maps, no post-processing. The contact shadow is one textured plane.
// Gaze: after the Idle_A pose is applied, the chest takes 30% and the head the rest of a
// world-space yaw/pitch toward the target, clamped to natural neck limits and eased with a
// critically damped spring. dispose() frees every GPU resource and the WebGL context.
import {
  AmbientLight,
  AnimationMixer,
  Box3,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Quaternion,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  ACESFilmicToneMapping,
  type Bone,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { smoothDamp, type Point, type SceneLayout } from './sceneLayout';

const MAX_DPR = 1.5;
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
  /** Cursor light in viewport px, or null when the pointer is outside the window. */
  light: Point | null;
}

export interface MageHandle {
  setLayout(layout: SceneLayout): void;
  frame(f: MageFrame): void;
  dispose(): void;
}

export interface MageAssets {
  model: string;
  rig: string;
  clip: string;
}

function makeShadowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(0,0,0,0.62)');
    grad.addColorStop(0.45, 'rgba(0,0,0,0.32)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export async function createMage(canvas: HTMLCanvasElement, assets: MageAssets): Promise<MageHandle> {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  renderer.setClearColor(0x000000, 0);

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAM_FOV, 1, 0.1, 20);

  // Night lighting: cool sky fill, moonlight rim from the top-right behind, warm cursor light.
  scene.add(new HemisphereLight(0x6f86b8, 0x101a0c, 0.42));
  scene.add(new AmbientLight(0x1c2640, 0.25));
  const moon = new DirectionalLight(0xdfe8ff, 2.2);
  moon.position.set(1.6, 2.6, -1.4);
  scene.add(moon);
  const front = new DirectionalLight(0x8ea4d8, 0.28);
  front.position.set(-0.6, 1.2, 2.5);
  scene.add(front);
  const cursorLight = new PointLight(0xffb764, 0, 0, 2);
  cursorLight.position.set(0, 0.8, 1);
  scene.add(cursorLight);

  const loader = new GLTFLoader();
  let modelGltf;
  let rigGltf;
  try {
    [modelGltf, rigGltf] = await Promise.all([loader.loadAsync(assets.model), loader.loadAsync(assets.rig)]);
  } catch (err) {
    renderer.dispose();
    renderer.forceContextLoss();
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

  const shadowTex = makeShadowTexture();
  const shadowGeo = new PlaneGeometry(0.62, 0.3);
  const shadowMat = new MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false });
  const shadow = new Mesh(shadowGeo, shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.002;
  scene.add(shadow);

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

  let layout: SceneLayout | null = null;
  const yawVel = { v: 0 };
  const pitchVel = { v: 0 };
  let yaw = 0;
  let pitch = 0;
  let lightLevel = 0;
  const lightVel = { v: 0 };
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

  /** Viewport px -> world point on the plane z = zPlane (approximate, orthographic-style). */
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
    const bottom = -0.1; // feet sit 0.1 unit above the canvas bottom, room for the shadow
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

    // Warm cursor light: follows the pointer in front of the mage, fades in/out softly.
    const targetLevel = f.light ? 1 : 0;
    lightLevel = f.animate ? smoothDamp(lightLevel, targetLevel, lightVel, 0.25, f.dt) : targetLevel;
    if (f.light) {
      const p = viewportToWorld(f.light, 0.9);
      cursorLight.position.set(p.x, Math.max(-0.2, p.y), p.z);
    }
    cursorLight.intensity = 1.4 * lightLevel;
    // Contact shadow leans slightly away from the cursor light.
    const lx = cursorLight.position.x;
    const lean = Math.max(-1, Math.min(1, lx / 2.5)) * lightLevel;
    shadow.position.x = -lean * 0.07;
    shadow.position.z = 0.02;

    renderer.render(scene, camera);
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
    shadowTex.dispose();
    scene.clear();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return { setLayout, frame, dispose };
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
