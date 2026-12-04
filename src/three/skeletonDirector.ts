// @node: F17.8
// What each Screen 4 skeleton does, frame by frame: pure state and numbers (no three.js objects), so tests can step
// it with a fixed dt. Positions are the feet point in picture px of screen4-bg.webp, plus a depth `z` in picture px
// (+ toward the camera). The scene turns them into 3D.
//
// Emergence (the visit from Screen 3): skeleton i appears at 1000 + 800 i ms in the portal's arch, behind the
// violet vortex, steps out onto the top step, jumps down the stairs to the ground, and walks to its waiting slot at
// the bottom centre. Waiting, it plays Idle_A and looks around now and then (left, right, up toward the windows,
// back to the centre). Placed on a window, it walks under it and jumps up onto the wooden sill (Idle_B there).
// Sent back, it jumps down and walks home. Dragged, it hangs under the pointer. With reduced motion every move ends
// at once in its final place. Picking or dragging stops the look-around. The states are updated in place; only the look-around returns two small numbers.
// @node: F17.13 Victory on a window (design 13.2): a skeleton on the sill steps out toward the sill's front edge
// (Walking_A, 0.4 s), stands tall looking down at the ground (Idle_B, 0.6 s), then jumps down to the ground in front
// onto its own bottom slot (Jump_Start, Jump_Idle on a parabola, Jump_Land), 0.25 s after the one before it. It reports the
// landing (`vLanded`, for that one frame) and then goes wherever its home is (the caller sends it back).
import { SCREEN4_3D } from '../config/screen4Limits';
import { seeded } from './seeded';
import { GROUND_FEET_Y } from '../components/screen4/crewSlots';

const E = SCREEN4_3D.emerge;
const K = SCREEN4_3D.skeleton;
const L = SCREEN4_3D.look;
const V = SCREEN4_3D.victory;
const R = SCREEN4_3D.roam;

export type Phase = 'hidden' | 'door' | 'step' | 'stairs' | 'walk' | 'idle' | 'climb' | 'sill' | 'drop' | 'drag' | 'stepOut' | 'stand' | 'leap';
export type Clip = 'Idle_A' | 'Idle_B' | 'Walking_A' | 'Jump_Start' | 'Jump_Idle' | 'Jump_Land';

export interface P3 { x: number; y: number; z: number }

/** Where the emergence goes, in picture px (+ depth): the arch, the top step, and the ground in front of the stairs. */
export interface PortalPath { door: P3; step: P3; ground: P3 }

export interface Home { x: number; y: number; onSill: boolean }

export interface SkelState {
  id: number;
  phase: Phase;
  /** Seconds in this phase. */
  t: number;
  x: number; y: number; z: number;
  scale: number;
  /** Body turn: 0 faces the camera, +PI/2 walks right, -PI/2 walks left. */
  yaw: number;
  clip: Clip;
  /** Head and chest turn added after the animation (look-around): yaw and pitch, radians. */
  lookYaw: number;
  lookPitch: number;
  /** Jump / climb / drop start and end. */
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number;
  /** Where it is heading (its home); `onSill` when the home is a sill. */
  hx: number; hy: number; hSill: boolean;
  /** Look-around: seconds waiting, and the seed of its schedule. */
  wait: number;
  seed: number;
  /** @node: F17.13 Its place in the window's victory (0 jumps first), or -1. */
  vOrder: number;
  /** The window's frame width in picture px (how far it steps out). */
  vFrameW: number;
  /** Where its jump lands (picture x on the ground band: its own bottom slot). */
  vLandX: number;
  /** True for the one frame its victory jump lands. */
  vLanded: boolean;
  /** @node: F17.8 Phase 5 D2: the roam while waiting: walking to (rx, ry) or resting `rest` more seconds; its own seed. */
  roaming: boolean;
  rx: number; ry: number;
  rest: number;
  roamSeed: number;
}

/** A longer sideways leap takes a little longer (1 s straight down, at most 1.5 s). */
export function leapSeconds(dx: number): number {
  return V.leapS + Math.min(0.5, Math.abs(dx) / 1200);
}

/** The victory moves a skeleton can be in (the director does not send them home until they land). */
export function inVictory(s: SkelState): boolean {
  return s.phase === 'stepOut' || s.phase === 'stand' || s.phase === 'leap';
}

/**
 * @node: F17.13 Starts the window victory for one skeleton of that window. One on the sill steps out now; one still
 * climbing or walking to its sill steps out once it stands there. Returns false (nothing to do) for one that is not on
 * its way to a sill.
 */
export function startVictory4(s: SkelState, order: number, frameW: number, landX: number = s.x): boolean {
  const toSill = s.phase === 'sill' || s.phase === 'climb' || (s.hSill && (s.phase === 'walk' || s.phase === 'idle'));
  if (!toSill || inVictory(s)) return false;
  s.vOrder = Math.max(0, Math.trunc(order));
  s.vFrameW = Math.max(0, frameW);
  s.vLandX = Number.isFinite(landX) ? landX : s.x;
  return true;
}

export interface DirectorInput {
  dt: number;
  /** Milliseconds since the screen showed. */
  ms: number;
  emergeVisit: boolean;
  reduced: boolean;
  homes: readonly Home[];
  drag: { index: number; x: number; y: number } | null;
  /** The picked skeleton's index (0 to 3): it stops looking around and faces front until the pick ends. */
  picked: number | null;
  path: PortalPath | null;
  /** Phase 5 D2: waiting skeletons wander a little around their slot (the scene asks for it; tests leave it off). */
  roam?: boolean;
}

export const GROUND_Z = 40;

export function emergeStartMs(i: number): number {
  return E.startMs + i * E.gapMs;
}

/** Start states. On the emergence visit everyone starts hidden; without a portal (path null at that time) the hidden
 * phase sends each straight home on the first step. */
export function initialStates(homes: readonly Home[], emergeVisit: boolean, reduced: boolean): SkelState[] {
  return homes.map((h, i) => {
    const emerge = emergeVisit && !reduced;
    const s: SkelState = {
      id: i + 1, phase: emerge ? 'hidden' : h.onSill ? 'sill' : 'idle', t: 0, x: h.x, y: h.y, z: GROUND_Z, scale: 1, yaw: 0,
      clip: h.onSill ? 'Idle_B' : 'Idle_A', lookYaw: 0, lookPitch: 0,
      ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, hx: h.x, hy: h.y, hSill: h.onSill, wait: 0, seed: 101 + i * 37,
      vOrder: -1, vFrameW: 0, vLandX: h.x, vLanded: false,
      roaming: false, rx: h.x, ry: h.y, rest: R.restMinS, roamSeed: 7001 + i * 53,
    };
    return s;
  });
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const ease = (u: number) => u * u * (3 - 2 * u);

function setJump(s: SkelState, toX: number, toY: number, toZ: number, phase: Phase) {
  s.ax = s.x; s.ay = s.y; s.az = s.z; s.bx = toX; s.by = toY; s.bz = toZ;
  s.phase = phase;
  s.t = 0;
}

/** Jump clips over a jump of `dur` seconds: crouch, air, land. */
export function jumpClip(t: number, dur: number): Clip {
  if (t < 0.25) return 'Jump_Start';
  if (t > dur - 0.3) return 'Jump_Land';
  return 'Jump_Idle';
}

/** A parabola from a to b with an arc of `arc` px above the higher end. */
function arcAt(s: SkelState, u: number, arc: number) {
  const e = ease(u);
  s.x = s.ax + (s.bx - s.ax) * e;
  s.z = s.az + (s.bz - s.az) * e;
  const top = Math.min(s.ay, s.by) - arc;
  // y goes a -> top -> b (screen y grows downward)
  s.y = (1 - u) * (1 - u) * s.ay + 2 * (1 - u) * u * top + u * u * s.by;
}

/** The look-around schedule: which look (0 left, 1 right, 2 up, 3 centre) is current after `wait` seconds, and how far into it. */
export function lookAt(wait: number, seed: number): { yaw: number; pitch: number } {
  const r = seeded(seed);
  let t = 1 + r() * 1.5; // the first look comes 1 to 2.5 s after it stops
  let prev = { yaw: 0, pitch: 0 };
  for (let k = 0; k < 64; k++) {
    const kind = k % 4;
    const target = kind === 0 ? { yaw: -L.yaw, pitch: 0.08 } : kind === 1 ? { yaw: L.yaw, pitch: 0.08 } : kind === 2 ? { yaw: 0.15, pitch: L.up } : { yaw: 0, pitch: 0 };
    if (wait < t) return prev;
    if (wait < t + L.easeS) {
      const u = ease((wait - t) / L.easeS);
      return { yaw: prev.yaw + (target.yaw - prev.yaw) * u, pitch: prev.pitch + (target.pitch - prev.pitch) * u };
    }
    prev = target;
    t += L.easeS + L.gapMinS + r() * (L.gapMaxS - L.gapMinS);
  }
  return prev;
}

function towardHome(s: SkelState, h: Home, reduced: boolean) {
  const moved = h.x !== s.hx || h.y !== s.hy || h.onSill !== s.hSill;
  const wasSill = s.hSill;
  const wasY = s.hy;
  s.hx = h.x; s.hy = h.y; s.hSill = h.onSill;
  if (!moved) return;
  // A new home cancels a victory that has not started (the skeleton was moved or sent back first).
  s.vOrder = -1;
  s.roaming = false;
  if (reduced) { s.x = h.x; s.y = h.y; s.z = GROUND_Z; s.phase = h.onSill ? 'sill' : 'idle'; s.clip = h.onSill ? 'Idle_B' : 'Idle_A'; s.yaw = 0; return; }
  // @node: F17.8 Phase 5 D6: the slots of one window re-spread when another skeleton joins or leaves it. A skeleton that
  // is on (or climbing to) that same sill slides along the plank to its new slot; it no longer drops to the ground and
  // climbs back, which looked like jumping back and forth.
  if ((s.phase === 'sill' || s.phase === 'climb') && h.onSill && wasSill && h.y === wasY) return;
  if (s.phase === 'sill' || s.phase === 'climb') setJump(s, s.x, groundY(), GROUND_Z, 'drop');
  else if (s.phase === 'idle' || s.phase === 'walk') { s.phase = 'walk'; s.t = 0; }
}

/** Feet y on the ground band. */
export function groundY(): number {
  return GROUND_FEET_Y;
}

/** A repeatable number in 0..1 from the skeleton's own roam seed (never the look-around seed). */
function roamRand(s: SkelState): number {
  s.roamSeed = (Math.imul(s.roamSeed, 1103515245) + 12345) & 0x7fffffff;
  return s.roamSeed / 0x7fffffff;
}

/**
 * @node: F17.8 Phase 5 D2: a waiting skeleton rests 2.2 to 5.5 s, then walks (Walking_A) to a spot within 34 px of its slot
 * and 12 px in depth, and rests again; its slot stays its home, so the look-around and the walk to a window are unchanged.
 */
export function roamStep(s: SkelState, h: Home, dt: number, all: readonly SkelState[] = []): void {
  if (s.roaming) {
    const dx = s.rx - s.x;
    const dy = s.ry - s.y;
    const d = Math.hypot(dx, dy);
    const stepLen = R.pxPerS * dt;
    if (d <= Math.max(0.5, stepLen)) {
      s.x = s.rx; s.y = s.ry; s.roaming = false; s.rest = R.restMinS + roamRand(s) * (R.restMaxS - R.restMinS);
      s.clip = 'Idle_A'; s.yaw = 0;
    } else {
      s.x += (dx / d) * stepLen; s.y += (dy / d) * stepLen;
      s.clip = 'Walking_A'; s.yaw = Math.atan2(dx, Math.abs(dy) * 0.4);
    }
    return;
  }
  s.rest -= dt;
  if (s.rest > 0) return;
  // Pick a spot that keeps about a body width from every other skeleton on the ground (where it stands or is heading),
  // so two neighbours never overlap. After a few tries it rests again instead.
  for (let tries = 0; tries < 6; tries++) {
    const x = h.x + (roamRand(s) * 2 - 1) * R.rangePx;
    const y = h.y + (roamRand(s) * 2 - 1) * R.depthPx;
    let free = true;
    for (const o of all) {
      if (o === s || o.phase === 'hidden' || o.y < SCREEN4_3D.ground.topY) continue;
      if (Math.abs(x - o.x) < R.minGapPx || (o.roaming && Math.abs(x - o.rx) < R.minGapPx)) { free = false; break; }
    }
    if (free) { s.rx = x; s.ry = y; s.roaming = true; return; }
  }
  s.rest = 1;
}

/** One frame for every skeleton. Mutates the states in place (no allocation) and returns how many have landed. */
export function stepDirector(states: SkelState[], i: DirectorInput): number {
  let landed = 0;
  for (let k = 0; k < states.length; k++) {
    const s = states[k]!;
    const h = i.homes[k]!;
    s.vLanded = false;
    // Dragged: hang under the pointer; the drop decides where it goes next.
    if (i.drag && i.drag.index === k) {
      s.vOrder = -1;
      s.phase = 'drag'; s.t = 0; s.x = i.drag.x; s.y = i.drag.y + 30; s.z = GROUND_Z + 20; s.clip = 'Jump_Idle'; s.yaw = 0; s.scale = 1;
      s.lookYaw = 0; s.lookPitch = 0;
      landed++;
      continue;
    }
    // Reduced motion: a victory lands at once (on the ground in front of the window; the caller sends it home).
    if (i.reduced && (inVictory(s) || (s.vOrder >= 0 && s.phase === 'sill'))) {
      s.phase = 'idle'; s.t = 0; s.x = s.vLandX; s.y = groundY(); s.z = GROUND_Z; s.scale = 1; s.yaw = 0; s.clip = 'Idle_A';
      s.vOrder = -1; s.vLanded = true; s.hx = Number.NaN; // from the next frame it goes to its home (as after a leap)
    }
    // Reduced motion (also when it is turned on midway): any move ends at once in its final place.
    if (i.reduced && s.phase !== 'idle' && s.phase !== 'sill' && s.phase !== 'drag') {
      s.x = h.x; s.y = h.y; s.z = GROUND_Z; s.scale = 1; s.yaw = 0; s.t = 0;
      s.hx = h.x; s.hy = h.y; s.hSill = h.onSill;
      s.phase = h.onSill ? 'sill' : 'idle';
      s.clip = h.onSill ? 'Idle_B' : 'Idle_A';
    }
    if (s.phase === 'drag') {
      // Released: jump onto its sill, or drop to the ground and walk home.
      s.hx = h.x; s.hy = h.y; s.hSill = h.onSill;
      if (i.reduced) { s.x = h.x; s.y = h.y; s.z = GROUND_Z; s.phase = h.onSill ? 'sill' : 'idle'; }
      else if (h.onSill) setJump(s, h.x, h.y, GROUND_Z, 'climb');
      else setJump(s, s.x, Math.max(s.y, groundY()), GROUND_Z, 'drop');
    } else if (s.phase !== 'hidden' && s.phase !== 'door' && s.phase !== 'step' && s.phase !== 'stairs' && !inVictory(s) && !s.vLanded) {
      towardHome(s, h, i.reduced);
    }
    s.t += i.dt;
    switch (s.phase) {
      case 'hidden': {
        if (!i.path) { s.phase = h.onSill ? 'sill' : 'idle'; break; }
        if (i.ms >= emergeStartMs(k)) { s.phase = 'door'; s.t = 0; s.x = i.path.door.x; s.y = i.path.door.y; s.z = i.path.door.z; s.scale = 0.75; }
        break;
      }
      case 'door': {
        const p = i.path!;
        s.clip = 'Walking_A';
        s.yaw = Math.atan2(p.step.x - p.door.x, p.step.z - p.door.z);
        if (s.t >= E.doorS) { s.phase = 'step'; s.t = 0; s.ax = p.door.x; s.ay = p.door.y; s.az = p.door.z; s.bx = p.step.x; s.by = p.step.y; s.bz = p.step.z; }
        break;
      }
      case 'step': {
        const u = clamp01(s.t / E.stepS);
        s.x = s.ax + (s.bx - s.ax) * u; s.y = s.ay + (s.by - s.ay) * u; s.z = s.az + (s.bz - s.az) * u;
        s.scale = 0.75 + 0.25 * u;
        s.clip = 'Walking_A';
        if (u >= 1) setJump(s, i.path!.ground.x, i.path!.ground.y, i.path!.ground.z, 'stairs');
        break;
      }
      case 'stairs': {
        const u = clamp01(s.t / E.stairsS);
        arcAt(s, u, E.jumpArcPx);
        s.scale = 1;
        s.clip = jumpClip(s.t, E.stairsS);
        if (u >= 1) { s.phase = 'walk'; s.t = 0; s.z = GROUND_Z; s.hx = h.x; s.hy = h.y; s.hSill = h.onSill; }
        break;
      }
      case 'drop': {
        const u = clamp01(s.t / K.dropS);
        arcAt(s, u, 18);
        s.clip = jumpClip(s.t, K.dropS);
        s.yaw = 0;
        if (u >= 1) { s.phase = 'walk'; s.t = 0; }
        break;
      }
      case 'walk': {
        const targetX = h.x;
        const targetY = h.onSill ? groundY() : h.y;
        const dx = targetX - s.x;
        const dy = targetY - s.y;
        const d = Math.hypot(dx, dy);
        const stepLen = K.walkPxPerS * i.dt;
        s.clip = 'Walking_A';
        s.z += (GROUND_Z - s.z) * Math.min(1, i.dt * 3); // from the stairs' depth back to the ground line
        if (d <= Math.max(1, stepLen)) {
          s.x = targetX; s.y = targetY;
          if (h.onSill) setJump(s, h.x, h.y, GROUND_Z, 'climb');
          else { s.phase = 'idle'; s.t = 0; s.wait = 0; s.yaw = 0; s.clip = 'Idle_A'; s.roaming = false; s.rest = R.restMinS; }
        } else {
          s.x += (dx / d) * stepLen;
          s.y += (dy / d) * stepLen;
          s.yaw = Math.atan2(dx, Math.abs(dy) * 0.4);
        }
        break;
      }
      case 'climb': {
        const u = clamp01(s.t / K.climbS);
        arcAt(s, u, 30);
        s.clip = jumpClip(s.t, K.climbS);
        s.yaw = 0;
        if (u >= 1) { s.phase = 'sill'; s.t = 0; s.clip = 'Idle_B'; }
        break;
      }
      case 'sill': {
        s.y = h.y;
        const slide = h.x - s.x;
        if (Math.abs(slide) > 0.5 && !i.reduced && s.vOrder < 0) {
          // @node: F17.8 Phase 5 D6: a new slot on the same sill: a slow walk along the plank (facing the way it goes).
          const stepLen = K.walkPxPerS * K.slideFactor * i.dt;
          s.x = Math.abs(slide) <= stepLen ? h.x : s.x + Math.sign(slide) * stepLen;
          s.clip = 'Walking_A'; s.yaw = slide > 0 ? Math.PI / 2 : -Math.PI / 2;
        } else { s.x = h.x; s.clip = 'Idle_B'; s.yaw = 0; }
        // @node: F17.13 The victory: forward toward the camera and a little down, onto the sill's front lip.
        if (s.vOrder >= 0) {
          s.ax = s.x; s.ay = s.y; s.az = s.z;
          s.bx = s.x; s.by = s.y + V.stepDownShare * s.vFrameW; s.bz = GROUND_Z + V.stepOutShare * s.vFrameW;
          s.phase = 'stepOut'; s.t = 0; s.clip = 'Walking_A';
        }
        break;
      }
      case 'stepOut': {
        const u = clamp01(s.t / V.stepOutS);
        s.x = s.ax + (s.bx - s.ax) * u; s.y = s.ay + (s.by - s.ay) * u; s.z = s.az + (s.bz - s.az) * u;
        s.clip = 'Walking_A'; s.yaw = 0;
        if (u >= 1) { s.phase = 'stand'; s.t = 0; s.clip = 'Idle_B'; }
        break;
      }
      case 'stand': {
        // Tall, arms down (Idle_B), the head turned down toward the ground; the next one jumps 0.25 s later.
        s.clip = 'Idle_B'; s.yaw = 0;
        if (s.t >= V.standS + s.vOrder * V.gapS) { setJump(s, s.vLandX, groundY(), GROUND_Z, 'leap'); s.clip = 'Jump_Start'; }
        break;
      }
      case 'leap': {
        const dur = leapSeconds(s.bx - s.ax);
        const u = clamp01(s.t / dur);
        arcAt(s, u, V.leapArcPx);
        s.clip = jumpClip(s.t, dur);
        s.yaw = 0;
        if (u >= 1) {
          s.phase = 'idle'; s.t = 0; s.wait = 0; s.clip = 'Idle_A'; s.z = GROUND_Z; s.roaming = false; s.rest = R.restMinS;
          s.vOrder = -1; s.vLanded = true;
          // Go to its home from here on the next frame (the caller has sent it back by then; if not, it climbs back).
          s.hx = Number.NaN;
        }
        break;
      }
      case 'idle': {
        s.clip = 'Idle_A';
        s.yaw = 0;
        // Picked: the schedule starts again from the beginning once the pick ends.
        s.wait = i.picked === k ? 0 : s.wait + i.dt;
        if (i.roam && !i.reduced && i.picked !== k && !h.onSill) roamStep(s, h, i.dt, states);
        break;
      }
      default:
        break;
    }
    // Look around only while waiting at the bottom, not while picked, and never with reduced motion.
    if (s.phase === 'idle' && !i.reduced && i.picked !== k && !s.roaming) {
      const l = lookAt(s.wait, s.seed);
      s.lookYaw = l.yaw; s.lookPitch = l.pitch;
    } else if (s.phase === 'stand') {
      // Eases down over the first 0.25 s of standing (chest 35%, head the rest, as the scene splits it).
      s.lookYaw = 0; s.lookPitch = V.headPitch * ease(clamp01(s.t / 0.25));
    } else { s.lookYaw = 0; s.lookPitch = 0; }
    if (s.phase !== 'hidden' && s.phase !== 'door' && s.phase !== 'step' && s.phase !== 'stairs') landed++;
  }
  return landed;
}

