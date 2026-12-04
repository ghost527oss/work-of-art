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
  /** The FBX spider's own folder (the loader resolves the file names inside the model against it). */
  spiderFolder: 'asset/screen4/',
  /** @node: F17.14 The shared skeleton model and its two clip rigs (R14.8: every path in this one file). */
  skeleton: 'asset/screen3/Skeleton_Warrior.glb',
  generalRig: 'assets/screen1/Rig_Medium_General.glb',
  movementRig: 'assets/screen2/Rig_Medium_MovementBasic.glb',
  /** The loading screens keep the dark charcoal gradient (Q5 closed): no picture is requested, so no 404. */
  loadingBg: null as string | null,
};

export const LOADING_LABELS: Record<4 | 5, string> = { 4: 'Loading Screen 4', 5: 'Loading Screen 5' };

/** `screen4-bg.webp` is 1376 x 768. */
export const SCREEN4_BG = { w: 1376, h: 768 } as const;

/**
 * @node: F17.14 The part of the picture that must always be on screen (picture px): the Return ring, the preview box,
 * the portal, all four windows with their titles and counts (the right edge has room for the Security count at its
 * smallest), the watcher, and the ground band where the skeletons wait. The map
 * never scales the picture past the point where this box would be cut (design 5.1, R3.6).
 */
export const SCREEN4_SAFE = { x0: 30, y0: 24, x1: 1376, y1: 768 } as const;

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
  watcher: { cx: 1278, cy: 104 },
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

/**
 * @node: F17.7 The 3D scene of Screen 4: the portal's look and place, the timed bloom, the skeletons, the spiders and
 * their flames, and the 4 GB budgets. Picture px are pixels of screen4-bg.webp.
 */
export const SCREEN4_3D = {
  maxFps: 30,
  maxPixelRatio: 1.25,
  drawCallBudget: 100,
  triangleBudget: 200_000,
  portal: {
    /** Arcane Violet vortex (material 4). */
    vortexColor: 0x7c3aed,
    vortexEmissive: 0xa855f7,
    vortexIntensity: 0.56,
    /** The source viewer's base swirl rate (rad/s) times the asked portal speed. */
    baseSwirl: 1.45,
    speed: 1.2,
    /** Stair, lava and crack glow (materials 0, 2 and 3), at all times. */
    glowMaterials: [0, 2, 3] as readonly number[],
    glowEmissive: 0xff9a3c,
    glowIntensity: 0.65,
    vortexMaterial: 4,
    rockMaterial: 1,
    /** Where it stands: picture px of its centre line and foot, its width, and its turn (radians). */
    cx: 228,
    footY: 716,
    width: 330,
    yaw: 0.78,
    pitch: 0.12,
  },
  bloom: { startMs: 1000, strength: 0.85, radius: 0.4, threshold: 0.62 },
  emerge: { gapMs: 800, doorS: 0.45, stepS: 0.35, stairsS: 0.9, jumpArcPx: 46 },
  skeleton: { heightPx: 116, walkPxPerS: 140, climbS: 0.8, dropS: 0.7 },
  look: { yaw: 0.6, up: 0.45, easeS: 0.6, gapMinS: 2.5, gapMaxS: 4, chestShare: 0.35 },
  /**
   * @node: F17.13 The Screen 4 victory for one window (design 13.2): step out toward the sill's front edge (a share of the
   * frame width, toward the camera, and a little down onto the lip), stand looking down, then jump down 0.25 s apart.
   */
  victory: { stepOutS: 0.4, stepOutShare: 0.15, stepDownShare: 0.035, standS: 0.6, headPitch: -0.35, gapS: 0.25, leapS: 1.0, leapArcPx: 26 },
  spider: { tinyPx: 44, watcherPx: 132, flamesPerSpider: 3, crawlMinPxS: 18, crawlMaxPxS: 30, tilt: 0.95 },
} as const;
