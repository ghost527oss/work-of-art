// @node: F1.7
// Phase 4 Screen 1: maps the background image (1440x804) onto the viewport and gives the
// screen positions of the parts painted into it (plank, pumpkin, corner mark) plus the
// box the 3D Skeleton Mage is drawn in. Pure math, no DOM access.

export const IMG_W = 1440;
export const IMG_H = 804;
const IMG_AR = IMG_W / IMG_H;

/** Image-pixel positions of things painted into bg-starry-night.webp. */
export const PLANK = { x: 525, y: 378, w: 407, h: 92 } as const;
export const PUMPKIN = { x: 152, y: 718 } as const;
/** Small corner mark in the art, hidden under a soft vignette. */
export const CORNER_MARK = { x: 1383, y: 745 } as const;
/** Where the mage would stand in the art; clamped into the viewport below. */
const MAGE_FOOT = { x: 1290, y: 772 } as const;

export interface Point {
  x: number;
  y: number;
}

export interface SceneLayout {
  portrait: boolean;
  /** Viewport size in CSS px. */
  vw: number;
  vh: number;
  /** Stage = the background image box, CSS px relative to the viewport. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  plankCenter: Point;
  pumpkin: Point;
  /** Mage drawing box (canvas) and the px size of one model unit (= mage height). */
  mage: { left: number; top: number; width: number; height: number; unit: number; foot: Point };
}

/**
 * Landscape: cover the viewport, anchored to the bottom so the grass never crops away.
 * Portrait: a 1.4x-wide strip at the bottom, shifted left so the plank stays near the centre
 * and part of the pumpkin stays visible; the sky above is filled with drawn stars.
 */
export function computeLayout(vw: number, vh: number): SceneLayout {
  const portrait = vw / vh < 1;
  let sw: number;
  let sx: number;
  if (portrait) {
    sw = vw * 1.4;
    sx = -0.1 * sw;
  } else {
    sw = Math.max(vw, vh * IMG_AR);
    sx = (vw - sw) / 2;
  }
  const sh = sw / IMG_AR;
  const sy = vh - sh;
  const map = (p: Point): Point => ({ x: sx + (p.x / IMG_W) * sw, y: sy + (p.y / IMG_H) * sh });

  // Mage: ~25% of the viewport height, standing in the grass at the bottom-right.
  // On narrow portrait screens the width limit wins, so the hat never covers the plank.
  const unit = Math.min(vh * 0.25, vw * 0.3);
  const width = unit * 1.1;
  const height = unit * 1.45;
  const art = map(MAGE_FOOT);
  const foot = {
    x: Math.min(art.x, vw - unit * 0.27 - Math.max(8, vw * 0.02)),
    y: Math.min(art.y, vh - vh * 0.025),
  };
  return {
    portrait,
    vw,
    vh,
    sx,
    sy,
    sw,
    sh,
    plankCenter: map({ x: PLANK.x + PLANK.w / 2, y: PLANK.y + PLANK.h / 2 }),
    pumpkin: map(PUMPKIN),
    mage: { left: foot.x - width / 2, top: foot.y + unit * 0.1 - height, width, height, unit, foot },
  };
}

/** Percent box of an image-pixel rect inside the stage (for CSS left/top/width/height). */
export function pctRect(r: { x: number; y: number; w: number; h: number }) {
  return {
    left: `${(r.x / IMG_W) * 100}%`,
    top: `${(r.y / IMG_H) * 100}%`,
    width: `${(r.w / IMG_W) * 100}%`,
    height: `${(r.h / IMG_H) * 100}%`,
  };
}

/** Critically damped spring (Unity-style SmoothDamp): eased motion with no overshoot. */
export function smoothDamp(current: number, target: number, vel: { v: number }, smoothTime: number, dt: number): number {
  const st = Math.max(0.0001, smoothTime);
  const omega = 2 / st;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (vel.v + omega * change) * dt;
  vel.v = (vel.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}
