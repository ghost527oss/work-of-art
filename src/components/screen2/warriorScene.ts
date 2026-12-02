// @node: F1.7
// Phase 4 Screen 2: the 3D Skeleton Warrior on the street. Loaded on demand (dynamic import),
// drawn with the app's one shared WebGL renderer on one viewport-sized canvas.
// Clips: Walking_A, Jump_Start, Jump_Idle (Rig_Medium_MovementBasic.glb) and Idle_A, Idle_B,
// Hit_A, Throw (Rig_Medium_General.glb). Both rigs use the warrior's 23 bone names.
// Story, driven only by real loading state (no timer pretends to be progress):
//   enter - walks in from the right edge to the middle of the street (walk speed is measured
//           from the walk clip's foot motion, so the feet do not slide)
//   look  - stands and turns toward the houses, left and right, never toward the viewer
//   fail  - turns three-quarters to the viewer, flinches (Hit_A), throws (Throw), waits
//   leap  - when everything is done: turns to face the viewer and jumps at the camera until
//           the eyes fill the screen (the caller then fades to black)
// Budget: no shadow maps, no post-processing, devicePixelRatio <= 1.25 (1 on phones), and
// it drops to 1 if frames run slow. The ground shadow is a CSS layer drawn by the caller.
import {
  ACESFilmicToneMapping,
  AdditiveBlending,
  AnimationMixer,
  Box3,
  CanvasTexture,
  DirectionalLight,
  Group,
  HemisphereLight,
  LoopOnce,
  LoopRepeat,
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
  type AnimationAction,
  type AnimationClip,
  type Bone,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { acquireRenderer } from '../../three/sharedRenderer';
import { smoothDamp } from '../screen1/sceneLayout';
import { FOOT_Y, SKELETON_H, type StreetLayout } from './streetLayout';

const CAM_FOV = 28;
/** World units per viewport height: the 1-unit-tall warrior is SKELETON_H of the screen. */
const H = 1 / SKELETON_H;
const EYE_COLOR = 0xf2ff5e;
const TAU = Math.PI * 2;
/** Seconds the leap takes from take-off until the eyes fill the screen. */
const LEAP_SECONDS = 1.05;
/** Seconds of crouch (Jump_Start) before the body leaves the ground. */
const TAKE_OFF = 0.22;
/** Eyes end up this far (world units) in front of the camera. */
const EYE_STOP = 0.24;

export type WarriorMood = 'loading' | 'failed';

export interface WarriorAssets {
  model: string;
  general: string;
  movement: string;
}

export interface WarriorInfo {
  /** Feet position in stage px. */
  stageX: number;
  /** -1..1: where he is looking along the street (+ = right), for the camera's drift. */
  look: number;
  /** 0..1: how far the feet are off the ground (fades the CSS shadow). */
  lift: number;
  arrived: boolean;
  leaping: boolean;
  /** True once the eyes fill the screen. */
  leapDone: boolean;
}

export interface WarriorHandle {
  canvas: HTMLCanvasElement;
  setLayout(l: StreetLayout): void;
  setMood(m: WarriorMood): void;
  /** Ask for the final leap; it starts once he has reached the middle of the street. */
  leap(): void;
  /** Advance by dt seconds and draw; camX = stage px of the screen's left edge. */
  frame(dt: number, camX: number): WarriorInfo;
  /** Reduced motion: stand still in the middle of the street and draw one frame. */
  still(camX: number): WarriorInfo;
  dispose(): void;
}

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

function rand(a: number, b: number) {
  return a + Math.random() * (b - a);
}

/** `target` moved by whole turns so it is the closest equivalent angle to `from`. */
function nearest(from: number, target: number): number {
  return target + TAU * Math.round((from - target) / TAU);
}

function pickDpr(): number {
  const small = Math.min(window.innerWidth, window.innerHeight) < 560 || window.matchMedia('(pointer: coarse)').matches;
  return Math.min(window.devicePixelRatio || 1, small ? 1 : 1.25);
}

export async function createWarrior(host: HTMLElement, assets: WarriorAssets): Promise<WarriorHandle> {
  const lease = acquireRenderer('s2-warrior');
  const { renderer, canvas } = lease;
  canvas.setAttribute('aria-hidden', 'true');
  let dpr = pickDpr();
  renderer.setPixelRatio(dpr);
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  host.appendChild(canvas);

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAM_FOV, 1, 0.05, 40);
  const camDist = H / 2 / Math.tan(((CAM_FOV / 2) * Math.PI) / 180);

  // Night street light: a cool sky fill, a soft front key so his face reads, and the warm
  // street lamp (placed at the painted lamp, a little behind him).
  scene.add(new HemisphereLight(0x8fa3d6, 0x3a2a1c, 1.0));
  const key = new DirectionalLight(0xc4d0f0, 0.85);
  key.position.set(-1.5, 2.5, 4);
  scene.add(key);
  const lamp = new PointLight(0xffc27a, 7, 0, 2);
  scene.add(lamp);

  const loader = new GLTFLoader();
  let modelGltf;
  let generalGltf;
  let movementGltf;
  try {
    [modelGltf, generalGltf, movementGltf] = await Promise.all([
      loader.loadAsync(assets.model),
      loader.loadAsync(assets.general),
      loader.loadAsync(assets.movement),
    ]);
  } catch (err) {
    lease.release();
    throw err;
  }

  const model: Object3D = modelGltf.scene;
  const box = new Box3().setFromObject(model);
  const size = box.getSize(new Vector3());
  const scale = 1 / Math.max(0.0001, size.y);
  model.scale.setScalar(scale);
  const center = box.getCenter(new Vector3());
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  const holder = new Group();
  holder.add(model);
  scene.add(holder);

  const bones = new Map<string, Bone>();
  model.traverse((o) => {
    if ((o as Bone).isBone) bones.set(o.name, o as Bone);
  });
  const head = bones.get('head');

  const clips = new Map<string, AnimationClip>();
  for (const c of [...generalGltf.animations, ...movementGltf.animations]) clips.set(c.name, c);
  const mixer = new AnimationMixer(model);
  const actions = new Map<string, AnimationAction>();
  for (const name of ['Walking_A', 'Jump_Start', 'Jump_Idle', 'Idle_A', 'Idle_B', 'Hit_A', 'Throw']) {
    const clip = clips.get(name);
    if (clip) actions.set(name, mixer.clipAction(clip));
    else console.warn(`[screen2] animation "${name}" not found; the warrior uses his idle pose there.`);
  }

  // Walk speed from the walk clip itself: the planted foot slides back by the stride while
  // the body moves forward, so matching that speed keeps the feet still on the road.
  let walkSpeed = 0.8;
  const walk = actions.get('Walking_A');
  const footL = bones.get('foot.l');
  if (walk && footL) {
    walk.play();
    const dur = walk.getClip().duration;
    const p = new Vector3();
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i <= 40; i++) {
      mixer.setTime((i / 40) * dur);
      holder.updateMatrixWorld(true);
      footL.getWorldPosition(p);
      lo = Math.min(lo, p.z);
      hi = Math.max(hi, p.z);
    }
    walk.stop();
    if (hi > lo) walkSpeed = Math.min(2, Math.max(0.45, (hi - lo) / (dur * 0.55)));
  }
  mixer.stopAllAction();
  mixer.setTime(0);

  // Eyes: brighten the model's own emissive eye material, add two glow sprites on the head
  // bone, and remember where the eyes sit relative to the feet (for the final close-up).
  holder.updateMatrixWorld(true);
  const glowTex = makeGlowTexture();
  const eyeSprites: Sprite[] = [];
  const eyeLocal = new Vector3(0, 0.62, 0.12);
  const eyes = model.getObjectByName('Skeleton_Warrior_Eyes') as SkinnedMesh | undefined;
  if (eyes?.isMesh && head) {
    const mats = (Array.isArray(eyes.material) ? eyes.material : [eyes.material]) as Material[];
    for (const mat of mats) {
      const std = mat as MeshStandardMaterial;
      if (std.isMeshStandardMaterial) std.emissiveIntensity = 1.4;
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
      eyeLocal.copy(pts.reduce((acc, v) => acc.add(v), new Vector3()).multiplyScalar(1 / pts.length));
      const midX = eyeLocal.x;
      const headScale = new Vector3();
      head.getWorldScale(headScale);
      for (const side of [pts.filter((v) => v.x < midX), pts.filter((v) => v.x >= midX)]) {
        if (side.length === 0) continue;
        const c = side.reduce((acc, v) => acc.add(v), new Vector3()).multiplyScalar(1 / side.length);
        const sprite = new Sprite(
          new SpriteMaterial({ map: glowTex, color: EYE_COLOR, blending: AdditiveBlending, transparent: true, depthWrite: false, depthTest: false, opacity: 0.38 }),
        );
        head.add(sprite);
        sprite.position.copy(head.worldToLocal(c.clone()));
        sprite.scale.setScalar(0.06 / Math.max(1e-6, headScale.x));
        eyeSprites.push(sprite);
      }
    }
  }

  let layout: StreetLayout | null = null;
  let stageX = 0;
  type Phase = 'enter' | 'look' | 'fail' | 'turn' | 'jump';
  let phase: Phase = 'enter';
  let mood: WarriorMood = 'loading';
  let wantLeap = false;
  let current: AnimationAction | null = null;
  let clock = 0;
  let yaw = -Math.PI / 2;
  let yawTarget = yaw;
  const yawVel = { v: 0 };
  let headOff = 0;
  let headTarget = 0;
  const headVel = { v: 0 };
  let nextLook = 0;
  let failT = 0;
  let leapT = 0;
  let leapDone = false;
  const leapFrom = new Vector3();
  const leapTo = new Vector3();
  let slowFrames = 0;
  let glowClock = 0;

  const Y = new Vector3(0, 1, 0);
  const qParent = new Quaternion();
  const qInv = new Quaternion();
  const qWorld = new Quaternion();
  const qDelta = new Quaternion();

  function k(): number {
    return layout ? H / layout.vh : 0;
  }
  function worldX(px: number): number {
    return layout ? (px - layout.sw / 2) * k() : 0;
  }

  function play(name: string, opts: { once?: boolean; fade?: number; timeScale?: number } = {}) {
    const next = actions.get(name) ?? actions.get('Idle_A');
    if (!next || next === current) return;
    next.reset();
    next.setLoop(opts.once ? LoopOnce : LoopRepeat, Infinity);
    next.clampWhenFinished = !!opts.once;
    next.timeScale = opts.timeScale ?? 1;
    next.setEffectiveWeight(1);
    next.play();
    if (current) next.crossFadeFrom(current, opts.fade ?? 0.25, false);
    current = next;
  }

  function clipLength(name: string): number {
    return actions.get(name)?.getClip().duration ?? 0.6;
  }

  function startLook() {
    phase = 'look';
    play('Idle_A');
    nextLook = clock + 0.5;
  }

  function startFail() {
    phase = 'fail';
    failT = 0;
    yawTarget = 0.35;
    headTarget = 0;
    play('Hit_A', { once: true, fade: 0.15 });
  }

  function startJump() {
    phase = 'jump';
    leapT = 0;
    headTarget = 0;
    play('Jump_Start', { once: true, fade: 0.12 });
    leapFrom.copy(holder.position);
    // Final pose: the eyes right in front of the camera, facing it.
    leapTo.set(camera.position.x, camera.position.y, camera.position.z - EYE_STOP).sub(eyeLocal);
  }

  function turnHead(angle: number) {
    if (!head?.parent || Math.abs(angle) < 1e-3) return;
    head.parent.getWorldQuaternion(qParent);
    qInv.copy(qParent).invert();
    qWorld.setFromAxisAngle(Y, angle);
    qDelta.copy(qInv).multiply(qWorld).multiply(qParent);
    head.quaternion.premultiply(qDelta);
  }

  function placeCamera(camX: number) {
    if (!layout) return;
    camera.position.set(worldX(camX + layout.vw / 2), H * (FOOT_Y - 0.5), camDist);
    camera.lookAt(camera.position.x, camera.position.y, 0);
    lamp.position.set(worldX(layout.lampX), H * (FOOT_Y - layout.lampY / layout.vh), -0.8);
  }

  function info(lift: number): WarriorInfo {
    return { stageX, look: Math.sin(yaw), lift, arrived: phase !== 'enter', leaping: phase === 'jump', leapDone };
  }

  function setLayout(l: StreetLayout) {
    const first = !layout;
    if (layout && layout.sw > 0) stageX *= l.sw / layout.sw;
    layout = l;
    if (first) stageX = l.sw + l.unit * 0.4;
    renderer.setSize(l.vw, l.vh, false);
    canvas.style.width = `${l.vw}px`;
    canvas.style.height = `${l.vh}px`;
    camera.aspect = l.vw / Math.max(1, l.vh);
    camera.updateProjectionMatrix();
  }

  function setMood(m: WarriorMood) {
    if (m === mood) return;
    mood = m;
    if (phase === 'enter' || phase === 'jump' || phase === 'turn') return;
    if (m === 'failed') startFail();
    else startLook();
  }

  function leap() {
    wantLeap = true;
  }

  function frame(dt: number, camX: number): WarriorInfo {
    if (!layout || !lease.active) return info(0);
    clock += dt;
    let lift = 0;
    const mid = layout.sw / 2;

    if (phase === 'enter') {
      play('Walking_A');
      yawTarget = -Math.PI / 2;
      stageX -= walkSpeed * layout.unit * dt;
      if (stageX <= mid) {
        stageX = mid;
        if (wantLeap && mood === 'loading') phase = 'turn';
        else if (mood === 'failed') startFail();
        else startLook();
      }
    } else if (phase === 'look') {
      if (wantLeap) phase = 'turn';
      else if (clock >= nextLook) {
        // Toward the houses: anywhere from facing right, through his back, to facing left.
        let t = rand(Math.PI / 2 + 0.25, (3 * Math.PI) / 2 - 0.25);
        if (Math.abs(nearest(yaw, t) - yaw) < 0.5) t += t > Math.PI ? -0.7 : 0.7;
        yawTarget = t;
        headTarget = rand(-0.45, 0.45);
        nextLook = clock + rand(1.6, 3.0);
        if (Math.random() < 0.25) play(current === actions.get('Idle_A') ? 'Idle_B' : 'Idle_A', { fade: 0.4 });
      }
    } else if (phase === 'fail') {
      failT += dt;
      const hit = clipLength('Hit_A');
      if (failT > hit && failT - dt <= hit) play('Throw', { once: true, fade: 0.15 });
      if (failT > hit + clipLength('Throw') * 0.95 && current !== actions.get('Idle_B')) play('Idle_B', { fade: 0.35 });
    } else if (phase === 'turn') {
      play('Idle_A', { fade: 0.2 });
      yawTarget = 0;
      headTarget = 0;
      if (Math.abs(nearest(yawTarget, yaw) - yawTarget) < 0.08) startJump();
    } else {
      leapT += dt;
      if (leapT > clipLength('Jump_Start') * 0.7 && current === actions.get('Jump_Start')) play('Jump_Idle', { fade: 0.2 });
      const u = Math.min(1, Math.max(0, (leapT - TAKE_OFF) / LEAP_SECONDS));
      const e = u * u * (3 - 2 * u);
      holder.position.lerpVectors(leapFrom, leapTo, e);
      holder.position.y += Math.sin(Math.PI * u) * 0.35 * (1 - u);
      lift = Math.min(1, u * 3);
      if (u >= 1) leapDone = true;
    }

    const tgt = nearest(yaw, yawTarget);
    yaw = smoothDamp(yaw, tgt, yawVel, phase === 'turn' || phase === 'jump' ? 0.2 : 0.45, dt);
    headOff = smoothDamp(headOff, headTarget, headVel, 0.5, dt);
    holder.rotation.y = yaw;
    if (phase !== 'jump') holder.position.set(worldX(stageX), 0, 0);

    mixer.update(Math.min(dt, 0.1));
    holder.updateMatrixWorld(true);
    turnHead(headOff);

    glowClock += dt;
    const pulse = 0.85 + 0.15 * Math.sin(glowClock * 1.4);
    for (const sp of eyeSprites) sp.material.opacity = 0.38 * pulse;

    // Slow device: after a run of long frames, render fewer pixels.
    if (dt > 1 / 40) slowFrames++;
    else slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames > 30 && dpr > 1) {
      dpr = 1;
      renderer.setPixelRatio(1);
      renderer.setSize(layout.vw, layout.vh, false);
    }

    placeCamera(camX);
    renderer.render(scene, camera);
    return info(lift);
  }

  function still(camX: number): WarriorInfo {
    if (!layout || !lease.active) return info(0);
    stageX = layout.sw / 2;
    phase = 'look';
    yaw = mood === 'failed' ? 0.35 : Math.PI * 0.78;
    holder.rotation.y = yaw;
    holder.position.set(worldX(stageX), 0, 0);
    if (!current) play('Idle_A', { fade: 0 });
    mixer.update(0);
    holder.updateMatrixWorld(true);
    placeCamera(camX);
    renderer.render(scene, camera);
    return info(0);
  }

  function dispose() {
    mixer.stopAllAction();
    mixer.uncacheRoot(model);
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

  return { canvas, setLayout, setMood, leap, frame, still, dispose };
}

export { hasWebGL } from '../../three/sharedRenderer';
