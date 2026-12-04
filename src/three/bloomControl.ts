// @node: F17.7 (the composer, its shaders prepared during Loading A)
// @node: F17.8 (the timeline: when bloom is on)
// Timed Unreal Bloom for Screen 4, kept 4 GB safe. Normally Screen 4 renders directly (no post-processing). Bloom is
// on only while the skeletons come out of the portal: from 1000 ms after the screen first shows until the fourth one
// has landed, on the visit that plays the emergence, never with reduced motion. While on, the render targets are
// 8-bit and the bloom runs at half size; when it ends they are freed.
import { UnsignedByteType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SCREEN4_3D } from '../config/screen4Limits';

const B = SCREEN4_3D.bloom;

export interface BloomInput {
  /** Milliseconds since Screen 4 first showed. */
  ms: number;
  /** Skeletons that have landed on the ground (0 to 4). */
  landed: number;
  /** This visit plays the emergence (it came from Screen 3, or a refresh). */
  emergeVisit: boolean;
  reduced: boolean;
}

/** Pure: should bloom be on now? */
export function bloomWanted(i: BloomInput): boolean {
  return i.emergeVisit && !i.reduced && i.ms >= B.startMs && i.landed < 4;
}

export interface BloomHandle {
  /** Renders one frame with bloom at this CSS size (the renderer's pixel ratio applies). */
  render(width: number, height: number): void;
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
  // The composer copies the renderer's pixel ratio when it is made (the Loading screen's 1.25 or more); bloom frames
  // are drawn at ratio 1.
  composer.setPixelRatio(1);
  const passes = [new RenderPass(scene, camera), new UnrealBloomPass(new Vector2(32, 32), B.strength, B.radius, B.threshold), new OutputPass()] as const;
  const bloom = passes[1];
  for (const p of passes) composer.addPass(p);
  let size = { w: 64, h: 64 };
  let gone = false;
  return {
    renderer,
    get disposed() { return gone; },
    render(width, height) {
      if (gone) return;
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      if (w !== size.w || h !== size.h) {
        composer.setSize(w, h);
        bloom.setSize(Math.round(w / 2), Math.round(h / 2));
        size = { w, h };
      }
      composer.renderToScreen = true;
      composer.render();
    },
    warm() {
      if (gone) return;
      composer.renderToScreen = false;
      composer.setSize(64, 64);
      composer.render();
      size = { w: 64, h: 64 };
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
