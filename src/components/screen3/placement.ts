// @node: F16.1
// Where a hint or a small menu goes next to its button. Pure maths: it never reads the page.
export interface Box { left: number; top: number; width: number; height: number }
export type Side = 'right' | 'left' | 'below' | 'above';
export interface Placed { left: number; top: number; side: Side }

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Tries each side in `prefer` order and takes the first one where the box fits inside the viewport
 * (with `margin` to the edge). When none fits, it takes the side with the most room and clamps it.
 */
export function placeNext(anchor: Box, size: { width: number; height: number }, viewport: { width: number; height: number }, prefer: readonly Side[] = ['below', 'above', 'right', 'left'], gap = 8, margin = 6): Placed {
  const w = Math.max(0, size.width);
  const h = Math.max(0, size.height);
  const at = (side: Side): { left: number; top: number } => {
    switch (side) {
      case 'right': return { left: anchor.left + anchor.width + gap, top: anchor.top + anchor.height / 2 - h / 2 };
      case 'left': return { left: anchor.left - gap - w, top: anchor.top + anchor.height / 2 - h / 2 };
      case 'below': return { left: anchor.left + anchor.width / 2 - w / 2, top: anchor.top + anchor.height + gap };
      default: return { left: anchor.left + anchor.width / 2 - w / 2, top: anchor.top - gap - h };
    }
  };
  const room = (side: Side): number => {
    switch (side) {
      case 'right': return viewport.width - (anchor.left + anchor.width + gap) - w - margin;
      case 'left': return anchor.left - gap - w - margin;
      case 'below': return viewport.height - (anchor.top + anchor.height + gap) - h - margin;
      default: return anchor.top - gap - h - margin;
    }
  };
  const sides = prefer.length ? prefer : (['below'] as Side[]);
  const fits = sides.find((s) => room(s) >= 0);
  const side = fits ?? sides.reduce((best, s) => (room(s) > room(best) ? s : best), sides[0]!);
  const p = at(side);
  return {
    side,
    left: clamp(p.left, margin, Math.max(margin, viewport.width - w - margin)),
    top: clamp(p.top, margin, Math.max(margin, viewport.height - h - margin)),
  };
}
