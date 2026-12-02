// @node: F16.3
// The Screen 3 skeleton in the bottom-right corner. It sits (legs and arms posed by bone rotation once, no
// animation file is loaded), its head and upper body turn toward the mouse cursor, and its eyes glow: the
// eye material is bright and two small warm lights sit in front of the eye sockets, so their light falls on
// the skull, ribs and arms and the body reads clearly against the dark screen.
// Budget: the app's one shared WebGL renderer, a small canvas, pixel ratio <= 1.5, at most 30 frames a second,
// nothing drawn while the tab is hidden, and every GPU object freed on dispose.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  Box3,
  CanvasTexture,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  MathUtils,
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
  type Bone,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { acquireRenderer } from './sharedRenderer';
import { takeDecoded } from './scenePrep';

/** Warm amber, matching the pumpkin. */
export const EYE_COLOR = 0xffa63a;
/** Screen pixels at which a cursor offset of the same size turns the head 45 degrees. */
export const LOOK_DEPTH_PX = 520;
export const MAX_YAW = 1.1;
export const MAX_UP = 0.6;
export const MAX_DOWN = 0.35;
/** Share of the turn taken by the chest (the head takes the rest). */
export const CHEST_SHARE = 0.35;
/** The body faces a little to the left, toward the workspace. */
export const BODY_YAW = -0.42;
const FRAME_S = 1 / 30;

/** Turn angles (radians) from where the cursor is relative to the head on screen. Pure. */
export function lookAngles(dx: number, dy: number, bodyYaw = BODY_YAW): { yaw: number; up: number } {
  const yaw = MathUtils.clamp(Math.atan2(dx, LOOK_DEPTH_PX) - bodyYaw, -MAX_YAW, MAX_YAW);
  const up = MathUtils.clamp(Math.atan2(-dy, LOOK_DEPTH_PX), -MAX_DOWN, MAX_UP);
  return { yaw, up };
}

/** Exponential approach, frame-rate independent. Pure. */
export function approach(current: number, target: number, dt: number, rate = 7): number {
  return target + (current - target) * Math.exp(-rate * Math.max(0, dt));
}

export interface StudioSkeletonHandle {
  canvas: HTMLCanvasElement;
  /** Cursor position in page (client) pixels. */
  setPointer(x: number, y: number): void;
  resize(width: number, height: number): void;
  /** Start or stop the drawing loop (stopped while the tab is hidden). */
  setRunning(on: boolean): void;
  setReducedMotion(on: boolean): void;
  /** False once the 3D view was lost (GPU context lost, renderer taken) or disposed: the caller makes a new one. */
  alive(): boolean;
  dispose(): void;
}

export interface StudioSkeletonOptions {
  /** Called once when the 3D view is lost (GPU context lost or the renderer taken by another screen). */
  onLost?(): void;
}

function makeGlowTexture(): CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.22, 'rgba(255,255,255,0.7)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.18)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

const tmpA = new Vector3();
const tmpB = new Vector3();
const qParent = new Quaternion();
const qInv = new Quaternion();
const qWorld = new Quaternion();

/** Rotate `bone` by a rotation given in world space (keeps its children attached). */
function rotateWorld(bone: Object3D, q: Quaternion): void {
  const parent = bone.parent;
  if (parent) parent.getWorldQuaternion(qParent);
  else qParent.identity();
  qInv.copy(qParent).invert();
  // local delta = parent^-1 * q * parent, applied before the bone's own rotation
  const local = qInv.multiply(q).multiply(qParent);
  bone.quaternion.premultiply(local);
  bone.updateMatrixWorld(true);
}

/** Turn `bone` so that the direction from it to `child` points along `dir` (world space). */
function aim(root: Object3D, bone: Object3D | undefined, child: Object3D | undefined, dir: Vector3): void {
  if (!bone || !child) return;
  root.updateMatrixWorld(true);
  bone.getWorldPosition(tmpA);
  child.getWorldPosition(tmpB);
  const now = tmpB.sub(tmpA);
  if (now.lengthSq() < 1e-10) return;
  qWorld.setFromUnitVectors(now.normalize(), dir.clone().normalize());
  rotateWorld(bone, qWorld);
}

export async function createStudioSkeleton(host: HTMLElement, url: string, opts: StudioSkeletonOptions = {}): Promise<StudioSkeletonHandle> {
  let raf = 0;
  let running = false;
  let disposed = false;
  let lost = false;
  const markLost = () => { if (lost) return; lost = true; running = false; if (raf) cancelAnimationFrame(raf); raf = 0; opts.onLost?.(); };
  const lease = acquireRenderer('s3-skeleton-canvas', markLost);
  const { renderer, canvas } = lease;
  canvas.setAttribute('aria-hidden', 'true');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  let gltf: { scene: Group };
  try {
    const pre = takeDecoded(url);
    gltf = pre && pre.kind === 'model' ? (pre.gltf as { scene: Group }) : ((await new GLTFLoader().loadAsync(url)) as { scene: Group });
  } catch (err) {
    lease.release();
    throw err;
  }
  if (!lease.active) throw new Error('the 3D view was taken by another screen');
  host.appendChild(canvas);
  // A lost GPU context (common under memory pressure on small laptops) would leave a blank canvas: say so, so
  // the caller rebuilds the skeleton on a fresh context instead of showing nothing.
  const onContextLost = (e: Event) => { e.preventDefault(); markLost(); };
  canvas.addEventListener('webglcontextlost', onContextLost);

  const scene = new Scene();
  const camera = new PerspectiveCamera(26, 1, 0.05, 30);

  // Dark night: a faint purple sky fill and a purple rim from behind, so the eyes are the main light.
  scene.add(new HemisphereLight(0x6b4bb8, 0x0d0614, 0.32));
  const rim = new DirectionalLight(0x9a6bff, 0.9);
  rim.position.set(-1.5, 1.6, -2.5);
  scene.add(rim);
  const fill = new DirectionalLight(0xff8a3d, 0.18);
  fill.position.set(-2, 0.4, 2);
  scene.add(fill);

  const model: Object3D = gltf.scene;
  const box0 = new Box3().setFromObject(model);
  const size0 = box0.getSize(new Vector3());
  const scale = 1 / Math.max(0.0001, size0.y);
  model.scale.setScalar(scale);
  const holder = new Group();
  holder.add(model);
  scene.add(holder);

  const bones = new Map<string, Bone>();
  model.traverse((o) => { if ((o as Bone).isBone) bones.set(o.name, o as Bone); });
  // three.js removes dots from node names when it loads a glTF ("upperleg.l" becomes "upperlegl"), so look up both.
  const b = (n: string) => bones.get(n) ?? bones.get(n.replace(/\./g, ''));

  // ---- Sitting pose (model faces +Z, its left side is +X). Missing bones keep the standing pose.
  const pose: Array<[string, string, [number, number, number]]> = [
    ['upperleg.l', 'lowerleg.l', [0.22, -0.12, 1]],
    ['upperleg.r', 'lowerleg.r', [-0.22, -0.12, 1]],
    ['lowerleg.l', 'foot.l', [0.06, -1, 0.18]],
    ['lowerleg.r', 'foot.r', [-0.06, -1, 0.18]],
    ['upperarm.l', 'lowerarm.l', [0.42, -1, 0.3]],
    ['upperarm.r', 'lowerarm.r', [-0.42, -1, 0.3]],
    ['lowerarm.l', 'wrist.l', [0.08, -0.45, 1]],
    ['lowerarm.r', 'wrist.r', [-0.08, -0.45, 1]],
  ];
  for (const [bone, child, d] of pose) aim(holder, b(bone), b(child), new Vector3(...d));
  const spine = b('spine');
  if (spine) rotateWorld(spine, new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.14));

  // Sit on the floor line: the hips go down to where the bent knees are.
  holder.updateMatrixWorld(true);
  const sat = new Box3().setFromObject(model);
  const center = sat.getCenter(new Vector3());
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= sat.min.y;
  holder.rotation.y = BODY_YAW;
  holder.updateMatrixWorld(true);

  const head = b('head');
  const chest = b('chest');
  const headRest = head ? head.quaternion.clone() : null;
  const chestRest = chest ? chest.quaternion.clone() : null;

  // ---- Eyes: bright emissive material, two additive glow sprites, two small lights in front of the sockets.
  const glowTex = makeGlowTexture();
  const sprites: Sprite[] = [];
  const lights: PointLight[] = [];
  let eyes: SkinnedMesh | undefined;
  model.traverse((o) => { if (!eyes && /_Eyes$/.test(o.name) && (o as SkinnedMesh).isMesh) eyes = o as SkinnedMesh; });
  model.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
      const std = m as MeshStandardMaterial;
      if (std.isMeshStandardMaterial && std.name === 'Glow') {
        std.emissive = new Color(EYE_COLOR);
        std.emissiveIntensity = 3.2;
        std.toneMapped = false;
      }
    }
  });
  if (eyes && head) {
    const pos = eyes.geometry.getAttribute('position');
    const pts: Vector3[] = [];
    const step = Math.max(1, Math.floor(pos.count / 300));
    for (let i = 0; i < pos.count; i += step) {
      const v = new Vector3().fromBufferAttribute(pos, i);
      eyes.applyBoneTransform(i, v);
      pts.push(eyes.localToWorld(v));
    }
    const mid = pts.reduce((a, v) => a.add(v), new Vector3()).multiplyScalar(1 / Math.max(1, pts.length));
    // The two sides in the model's own across direction (holder is turned by BODY_YAW).
    const across = new Vector3(Math.cos(BODY_YAW), 0, -Math.sin(BODY_YAW));
    const forward = new Vector3(Math.sin(BODY_YAW), 0, Math.cos(BODY_YAW));
    const headScale = new Vector3();
    head.getWorldScale(headScale);
    for (const side of [pts.filter((v) => v.clone().sub(mid).dot(across) < 0), pts.filter((v) => v.clone().sub(mid).dot(across) >= 0)]) {
      if (side.length === 0) continue;
      const c = side.reduce((a, v) => a.add(v), new Vector3()).multiplyScalar(1 / side.length);
      const sprite = new Sprite(new SpriteMaterial({ map: glowTex, color: EYE_COLOR, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0.55 }));
      head.add(sprite);
      sprite.position.copy(head.worldToLocal(c.clone()));
      sprite.scale.setScalar(0.075 / Math.max(1e-6, headScale.x));
      sprites.push(sprite);
      const light = new PointLight(EYE_COLOR, 0.16, 0, 2);
      head.add(light);
      light.position.copy(head.worldToLocal(c.clone().addScaledVector(forward, 0.05).add(new Vector3(0, -0.015, 0))));
      lights.push(light);
    }
  }
  // A soft spill below the face, as if the eye light falls on the ribs and arms.
  const spill = new PointLight(EYE_COLOR, 0.12, 0, 2);
  if (head) {
    head.add(spill);
    spill.position.set(0, -0.06 / scale, 0.12 / scale);
  } else scene.add(spill);

  // ---- Camera: frame the sitting body, with the lower legs cut by the bottom edge (sitting on the frame).
  holder.updateMatrixWorld(true);
  const box = new Box3().setFromObject(model);
  const bodyH = box.max.y - box.min.y;
  const target = new Vector3(0, box.min.y + bodyH * 0.58, 0);
  const bodyHalfW = (box.max.x - box.min.x) / 2;
  const bodyMidX = (box.max.x + box.min.x) / 2;
  /** Frame the sitting body with its right side near the canvas's right edge, so the empty left part of the
   *  canvas (which takes no clicks) is what overlaps the panel, not the figure. */
  function placeCamera(): void {
    const fov = MathUtils.degToRad(camera.fov);
    const need = bodyH * 1.04;
    const dist = need / 2 / Math.tan(fov / 2) / Math.min(1, camera.aspect * 1.25);
    const halfW = Math.tan(fov / 2) * dist * camera.aspect;
    const shift = Math.max(0, halfW - bodyHalfW * 1.08 - halfW * 0.04);
    const cx = bodyMidX - shift;
    camera.position.set(cx, target.y + bodyH * 0.05, target.z + dist);
    camera.lookAt(cx, target.y, target.z);
    camera.updateProjectionMatrix();
  }

  let width = 1;
  let height = 1;
  let px = window.innerWidth * 0.35;
  let py = window.innerHeight * 0.35;
  let yaw = 0;
  let up = 0;
  let reduced = false;
  let last = 0;
  let acc = 0;
  let clock = 0;
  const headPos = new Vector3();
  const qYaw = new Quaternion();
  const qUp = new Quaternion();
  const axisY = new Vector3(0, 1, 0);
  const axisR = new Vector3();

  function headOnScreen(): { x: number; y: number } {
    const r = canvas.getBoundingClientRect();
    if (!head) return { x: r.left + r.width / 2, y: r.top + r.height * 0.3 };
    head.getWorldPosition(headPos);
    headPos.project(camera);
    return { x: r.left + ((headPos.x + 1) / 2) * r.width, y: r.top + ((1 - headPos.y) / 2) * r.height };
  }

  function pose3(dt: number): void {
    const h = headOnScreen();
    const want = lookAngles(px - h.x, py - h.y);
    yaw = approach(yaw, want.yaw, dt);
    up = approach(up, want.up, dt);
    const lookYaw = BODY_YAW + yaw;
    axisR.set(Math.cos(lookYaw), 0, -Math.sin(lookYaw));
    if (chest && chestRest) {
      chest.quaternion.copy(chestRest);
      chest.updateMatrixWorld(true);
      qYaw.setFromAxisAngle(axisY, yaw * CHEST_SHARE);
      qUp.setFromAxisAngle(axisR, -up * CHEST_SHARE);
      rotateWorld(chest, qUp.multiply(qYaw));
    }
    if (head && headRest) {
      head.quaternion.copy(headRest);
      head.updateMatrixWorld(true);
      qYaw.setFromAxisAngle(axisY, yaw * (1 - CHEST_SHARE));
      qUp.setFromAxisAngle(axisR, -up * (1 - CHEST_SHARE));
      rotateWorld(head, qUp.multiply(qYaw));
    }
    // A slow, small flicker of the eye light (off under reduced motion).
    const flicker = reduced ? 1 : 0.92 + 0.08 * Math.sin(clock * 2.3) + 0.04 * Math.sin(clock * 7.1);
    for (const l of lights) l.intensity = 0.16 * flicker;
    for (const s of sprites) s.material.opacity = 0.55 * flicker;
  }

  function draw(): void {
    if (!lease.active || disposed) return;
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
  }

  function tick(t: number): void {
    raf = 0;
    if (!running || disposed || !lease.active) return;
    const dt = last ? Math.min(0.1, (t - last) / 1000) : FRAME_S;
    last = t;
    acc += dt;
    clock += dt;
    if (acc >= FRAME_S) {
      pose3(acc);
      acc = 0;
      draw();
    }
    raf = requestAnimationFrame(tick);
  }

  const handle: StudioSkeletonHandle = {
    canvas,
    setPointer(x, y) { if (Number.isFinite(x) && Number.isFinite(y)) { px = x; py = y; } },
    resize(w, h) {
      if (!(w > 0 && h > 0)) return; // mid-layout: keep the last good size
      width = Math.max(1, Math.round(w));
      height = Math.max(1, Math.round(h));
      camera.aspect = width / height;
      placeCamera();
      if (!running) { pose3(1); draw(); }
    },
    setRunning(on) {
      if (disposed) return;
      running = on && lease.active;
      if (running && !raf) { last = 0; raf = requestAnimationFrame(tick); }
      if (!running && raf) { cancelAnimationFrame(raf); raf = 0; }
    },
    setReducedMotion(on) { reduced = on; },
    alive: () => !disposed && !lost && lease.active,
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      running = false;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      const textures = new Set<Texture>();
      scene.traverse((o) => {
        const mesh = o as Mesh;
        if (mesh.isMesh) {
          mesh.geometry.dispose();
          for (const mat of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
            for (const v of Object.values(mat)) if (v && (v as Texture).isTexture) textures.add(v as Texture);
            mat.dispose();
          }
        }
      });
      for (const t of textures) t.dispose();
      for (const s of sprites) s.material.dispose();
      for (const l of [...lights, spill]) l.dispose();
      glowTex.dispose();
      scene.clear();
      lease.release();
    },
  };
  placeCamera();
  return handle;
}
