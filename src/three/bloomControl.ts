// @node: F17.7 (the composer, its shaders prepared during Loading A)
// Phase 5: Unreal Bloom on Screen 4, ON the whole time the screen is up (the portal viewer's values: strength 0.58,
// radius 0.42, threshold 0.72) at the viewer's own resolution (the glow spreads as it does there). Kept 4 GB safe: the
// render targets are 8-bit (about 11 MB at 1366 x 768), the composer follows the renderer's pixel ratio (never above
// 1.25), and every pass and target is freed on dispose. If the composer cannot draw, the scene falls back to direct rendering.
import { UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SCREEN4_3D } from '../config/screen4Limits';

const B = SCREEN4_3D.bloom;

export interface BloomHandle {
  /** Renders one frame with bloom at this CSS size and pixel ratio (at most 1.25). */
  render(width: number, height: number, pixelRatio: number): void;
  /** Prepares every bloom shader with a 64 x 64 frame drawn into its own target (never on screen). */
  warm(): void;
  /** Frees every render target and pass. Safe to call twice. */
  dispose(): void;
  readonly disposed: boolean;
  /** The renderer it was made with (a scene on a newer renderer drops it). */
  readonly renderer: WebGLRenderer;
}

export function createBloom(renderer: WebGLRenderer, scene: Scene, camera: Camera): BloomHandle {
  const target = new WebGLRenderTarget(64, 64, { type: UnsignedByteType });
  const composer = new EffectComposer(renderer, target);
  const passes = [new RenderPass(scene, camera), new UnrealBloomPass(new Vector2(32, 32), B.strength, B.radius, B.threshold), new OutputPass()] as const;
  const bloom = passes[1];
  for (const p of passes) composer.addPass(p);
  let size = { w: 64, h: 64, r: 1 };
  composer.setPixelRatio(1);
  let gone = false;
  return {
    renderer,
    get disposed() { return gone; },
    render(width, height, pixelRatio) {
      if (gone) return;
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      const r = Math.min(1.25, Math.max(1, pixelRatio || 1));
      if (w !== size.w || h !== size.h || r !== size.r) {
        composer.setPixelRatio(r);
        composer.setSize(w, h);
        bloom.setSize(Math.round(w * r), Math.round(h * r));
        size = { w, h, r };
      }
      composer.renderToScreen = true;
      composer.render();
    },
    warm() {
      if (gone) return;
      composer.renderToScreen = false;
      composer.setPixelRatio(1);
      composer.setSize(64, 64);
      composer.render();
      size = { w: 64, h: 64, r: 1 };
    },
    dispose() {
      if (gone) return;
      gone = true;
      for (const p of passes) p.dispose(); // composer.dispose() frees only its own targets and copy pass
      composer.dispose();
      target.dispose();
    },
  };
}
