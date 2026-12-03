// @node: F17.6
// Where each skeleton stands, in picture pixels of screen4-bg.webp (feet point): a slot on the ground band at the
// bottom centre, or a slot on its window's wooden sill. Shared by the skull tray (no 3D) and the 3D scene (F17.9).
// Also the drop test: which window a picture-pixel point is over. Pure.
import { SCREEN4_WINDOWS, type WindowPlace } from '../../config/screen4Limits';
import type { AssignState, SkeletonId } from '../../store/crewAssign';
import { onWindow } from '../../store/crewAssign';
import type { AreaId } from '../../store/shellView';
import type { BgMap } from './bgMap';
import { frameBox, sillOf } from './windowModel';

/** Feet y of the waiting skeletons (on the ground band, y 700 to 768). */
export const GROUND_FEET_Y = 742;
/** Bottom-centre waiting slots, in skeleton id order. */
export const BOTTOM_SLOTS: Record<SkeletonId, number> = { 1: 560, 2: 650, 3: 740, 4: 830 };
/** Sill slots for one to four skeletons, as shares of the frame width from its centre. */
export const SILL_SLOTS: readonly (readonly number[])[] = [[0], [-0.16, 0.16], [-0.26, 0, 0.26], [-0.3, -0.1, 0.1, 0.3]];

export interface Feet { x: number; y: number }

export function windowOf(area: AreaId): WindowPlace {
  return SCREEN4_WINDOWS.find((w) => w.area === area)!;
}

export function bottomSlot(id: SkeletonId): Feet {
  return { x: BOTTOM_SLOTS[id], y: GROUND_FEET_Y };
}

/** Where skeleton `id` stands now: its sill slot when assigned, else its bottom slot. */
export function homeOf(s: AssignState, id: SkeletonId): Feet {
  const area = s.place[id];
  if (!area) return bottomSlot(id);
  const w = windowOf(area);
  const on = onWindow(s, area);
  const slots = SILL_SLOTS[Math.min(on.length, 4) - 1]!;
  const i = Math.max(0, on.indexOf(id));
  return { x: w.cx + slots[Math.min(i, slots.length - 1)]! * w.w, y: sillOf(w).y };
}

/** The window under a picture-pixel point (the frame box, grown a little so the sill and title count too). */
export function windowAt(px: number, py: number, pad = 14): AreaId | null {
  for (const w of SCREEN4_WINDOWS) {
    const b = frameBox(w);
    if (px >= b.x0 - pad && px <= b.x1 + pad && py >= b.y0 - pad - 24 && py <= b.y1 + pad) return w.area;
  }
  return null;
}

/** Screen px -> picture px (the inverse of the background map). */
export function toPicture(m: BgMap, x: number, y: number): Feet {
  return { x: (x - m.x) / m.s, y: (y - m.y) / m.s };
}
