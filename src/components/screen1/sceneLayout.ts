// @node: F1.7
// Phase 4 Screen 1: maps the background image (1672x941) onto the viewport with object-fit:
// cover semantics and gives the screen positions of the parts painted into it (plank, moon,
// pumpkin) plus the box the 3D Skeleton Mage is drawn in. Every image layer (background,
// clouds, plank-web overlay) and the plank button share this one stage box, so they can never
// drift apart. Pure math, no DOM access.

export const IMG_W = 1672;
export const IMG_H = 941;
const IMG_AR = IMG_W / IMG_H;

/** Image-pixel positions of things painted into bg-moonlit-entrance.webp. */
export const PLANK = { x: 628, y: 470, w: 425, h: 103 } as const;
export const MOON = { x: 1435, y: 295, r: 86 } as const;
export const PUMPKIN = { x: 214, y: 838 } as const;
/** Where the mage would stand in the art; clamped into the viewport below. */
const MAGE_FOOT = { x: 1505, y: 905 } as const;

export interface Point {
  x: number;
  y: number;
}

export interface SceneLayout {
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
  /** Moon centre and radius in viewport px. */
  moon: Point & { r: number };
  /** Mage drawing box (canvas) and the px size of one model unit (= mage height). */
  mage: { left: number; top: number; width: number; height: number; unit: number; foot: Point };
}

/**
 * Cover the viewport. Wide screens anchor the image to the bottom so the grass never crops
 * away; narrow screens keep the plank horizontally centred (clamped so the image still
 * covers the whole viewport).
 */
export function computeLayout(vw: number, vh: number): SceneLayout {
  const sw = Math.max(vw, vh * IMG_AR);
  const sh = sw / IMG_AR;
  const plankX = (PLANK.x + PLANK.w / 2) / IMG_W;
  const sx = Math.min(0, Math.max(vw - sw, vw / 2 - plankX * sw));
  const sy = vh - sh;
  const k = sw / IMG_W;
  const map = (p: Point): Point => ({ x: sx + p.x * k, y: sy + p.y * k });

  // Mage: ~25% of the viewport height (width-capped on narrow screens so the hat never
  // reaches the plank), standing in the grass at the bottom-right.
  // MAGE_SCALE 1.05: the mage drawn 5% larger than the original 25%-of-height size.
  const MAGE_SCALE = 1.05;
  const unit = Math.min(vh * 0.25, vw * 0.3) * MAGE_SCALE;
  const width = unit * 1.1;
  const height = unit * 1.45;
  const art = map(MAGE_FOOT);
  const foot = {
    // 0.42 unit = half the hat brim's width, so the brim never clips the right edge.
    x: Math.min(art.x, vw - unit * 0.42 - Math.max(8, vw * 0.02)),
    y: Math.min(art.y, vh - vh * 0.03),
  };
  const moon = map(MOON);
  return {
    vw,
    vh,
    sx,
    sy,
    sw,
    sh,
    plankCenter: map({ x: PLANK.x + PLANK.w / 2, y: PLANK.y + PLANK.h / 2 }),
    pumpkin: map(PUMPKIN),
    moon: { ...moon, r: MOON.r * k },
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
