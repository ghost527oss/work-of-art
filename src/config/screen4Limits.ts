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

/** @node: F17.4 Limits read by Screen 4's counts (later tasks add the 3D budgets here). */
export const SCREEN4_LIMITS = {
  /** Burning spiders on one sill. */
  tinyPerBlock: 8,
  /** Burning spiders on Screen 4 in total. */
  tinyTotal: 32,
} as const;

export interface WindowPlace {
  area: 'frontend' | 'backend' | 'api_data' | 'security';
  /** Frame centre and width in picture pixels. The frame picture is square (512 x 512). */
  cx: number;
  cy: number;
  w: number;
}

/**
 * @node: F17.4 The four broken wooden windows, staggered across the middle-right and right of the web (reading order
 * Frontend, Backend, APIs & Data, Security). Tuned on screenshots so no window covers the Return ring, the preview
 * box, the portal, the painted top frame, or the watcher's corner.
 */
export const SCREEN4_WINDOWS: readonly WindowPlace[] = [
  { area: 'frontend', cx: 590, cy: 240, w: 188 },
  { area: 'backend', cx: 1105, cy: 190, w: 176 },
  { area: 'api_data', cx: 835, cy: 475, w: 188 },
  { area: 'security', cx: 1195, cy: 528, w: 176 },
];

/**
 * Where the opening and the sill plank are inside window-frame.png (512 x 512), as shares of its size. Measured from
 * the picture's alpha channel (2026-12-03): the opening is x 152 to 359, y 97 to 383; the sill plank's top is y 411,
 * and it spans x 35 to 477.
 */
export const WINDOW_FRAME_PICTURE = {
  opening: { x0: 152 / 512, y0: 97 / 512, x1: 360 / 512, y1: 384 / 512 },
  sillTop: 411 / 512,
  sillX0: 35 / 512,
  sillX1: 477 / 512,
} as const;
