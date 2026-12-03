// @node: F17.2
// Screen 4 and its loading screens: asset paths (relative to the site base) and limits, in one place.
// Plain values only: safe to import from any browser code, and imports nothing.
// Later tasks (F17.3 to F17.14) add their limits here (frames, windows, budgets, bloom, spiders).

export const SCREEN4_ASSETS = {
  background: 'asset/screen4/screen4-bg.webp',
  windowFrame: 'asset/screen4/window-frame.png',
  portal: 'asset/screen4/portal.glb',
  spider: 'asset/screen4/AggressiveAnimal_Spider.fbx',
  spiderFur: 'asset/screen4/spider_fur.png',
  /**
   * The loading screens' picture (requirements R2.2, open question Q5). Null: no picture is requested (so no 404)
   * and Loading A and B show a dark gradient in the Screen 3 colours.
   */
  loadingBg: null as string | null,
};

export const LOADING_LABELS: Record<4 | 5, string> = { 4: 'Loading Screen 4', 5: 'Loading Screen 5' };
