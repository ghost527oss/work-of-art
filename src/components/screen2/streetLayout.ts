// @node: F1.7
// Phase 4 Screen 2: maps the street background (1679x937) onto the viewport with cover
// sizing anchored to the bottom (the road never crops away), plus the follow-camera range.
// On wide screens the image is about the viewport's width, so the camera cannot pan; on a
// portrait phone the image is much wider than the screen and the camera slides along it
// with the skeleton. Pure math, no DOM access.

export const STREET_W = 1679;
export const STREET_H = 937;
const STREET_AR = STREET_W / STREET_H;

/** Where the skeleton's feet touch the road, as a share of the viewport height. */
export const FOOT_Y = 0.95;
/** Skeleton height, as a share of the viewport height. */
export const SKELETON_H = 0.3;
/** The street lamp's head in the painting (share of image width / height). */
const LAMP = { x: 0.593, y: 0.33 } as const;

export interface StreetLayout {
  vw: number;
  vh: number;
  /** Stage = the background image box in CSS px; its left edge is -camX. */
  sw: number;
  sh: number;
  sy: number;
  /** Camera range: the stage's left edge sits at -camX, with 0 <= camX <= camMax. */
  camMax: number;
  /** Feet y in viewport px and the skeleton's height in px. */
  footY: number;
  unit: number;
  /** Street lamp head in stage px (x) and viewport px (y). */
  lampX: number;
  lampY: number;
}

export function computeStreet(vw: number, vh: number): StreetLayout {
  const sw = Math.max(vw, vh * STREET_AR);
  const sh = sw / STREET_AR;
  return {
    vw,
    vh,
    sw,
    sh,
    sy: vh - sh,
    camMax: Math.max(0, sw - vw),
    footY: vh * FOOT_Y,
    unit: vh * SKELETON_H,
    lampX: sw * LAMP.x,
    lampY: vh - sh + sh * LAMP.y,
  };
}

/** Camera position (stage px of the screen's left edge) that centres `stageX`, clamped. */
export function cameraFor(l: StreetLayout, stageX: number, lead = 0): number {
  return Math.min(l.camMax, Math.max(0, stageX - l.vw / 2 + lead));
}

/**
 * Soft shadow under the feet, cast away from the street lamp: offset (px, + = right),
 * stretch along the road, and opacity. `lift` 0..1 shrinks and fades it as the feet leave
 * the ground.
 */
export function shadowFor(l: StreetLayout, stageX: number, lift: number): { offset: number; stretch: number; opacity: number } {
  const dx = stageX - l.lampX;
  const dist = Math.min(2.5, Math.abs(dx) / l.unit);
  const dir = dx === 0 ? 1 : Math.sign(dx);
  const lifted = Math.min(1, Math.max(0, lift));
  return {
    offset: dir * l.unit * (0.04 + 0.07 * dist) * (1 - lifted),
    stretch: (1 + 0.28 * dist) * (1 - 0.6 * lifted),
    opacity: (0.8 - 0.1 * dist) * (1 - lifted),
  };
}
