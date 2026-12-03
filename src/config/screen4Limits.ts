// @node: F17.2
// @node: F17.3 (the background picture's size and its painted frames, in picture pixels)
// Screen 4 and its loading screens: asset paths (relative to the site base) and limits, in one place.
// Plain values only: safe to import from any browser code, and imports nothing.
// Later tasks (F17.4 to F17.14) add their limits here (windows, budgets, bloom, spiders).

export const SCREEN4_ASSETS = {
  background: 'asset/screen4/screen4-bg.webp',
  windowFrame: 'asset/screen4/window-frame.png',
  portal: 'asset/screen4/portal.glb',
  spider: 'asset/screen4/AggressiveAnimal_Spider.fbx',
  spiderFur: 'asset/screen4/spider_fur.png',
  /** The loading screens keep the dark charcoal gradient (Q5 closed): no picture is requested, so no 404. */
  loadingBg: null as string | null,
};

export const LOADING_LABELS: Record<4 | 5, string> = { 4: 'Loading Screen 4', 5: 'Loading Screen 5' };

/** `screen4-bg.webp` is 1376 x 768. */
export const SCREEN4_BG = { w: 1376, h: 768 } as const;

/**
 * The painted shapes of `screen4-bg.webp`, in picture pixels, measured from the picture's own pixels (2026-12-03):
 * the bright ring and border lines were found by scanning rows and columns across each shape.
 */
export const SCREEN4_FRAMES = {
  /** Top-left round ring (with a painted arrow): the Return to Studio button sits exactly on it. */
  ret: { cx: 65.5, cy: 60.5, r: 25 },
  /** Left gold-bordered box: the preview card sits inside its border. */
  preview: { x0: 139.5, y0: 295.5, x1: 342, y1: 473, radius: 14 },
  /** Where the portal stands (F17.9): under the preview box, down to the ground line. */
  portal: { x0: 60, y0: 500, x1: 420, y1: 735 },
  /** The ground band along the bottom (the painted frame line is at y 700). */
  ground: { y0: 700, y1: 768 },
  /** The large still watcher spider (F17.9) sits here, in the top-right corner. */
  watcher: { cx: 1290, cy: 72 },
  /** The painted round frame at the top (with a pause mark). A painting only: no control sits in it (Q7 closed). */
  topFrame: { cx: 875.5, cy: 66, r: 33 },
} as const;
