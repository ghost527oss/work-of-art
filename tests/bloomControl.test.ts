// @node: F17.7
// The bloom handle against a stub renderer whose pixel ratio is the Loading screen's 1.25: the composer draws at
// ratio 1, the handle names its renderer, and dispose frees every pass (OutputPass included) and the targets once.
import { describe, expect, it, vi } from 'vitest';
import { PerspectiveCamera, Scene, Vector2, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { createBloom } from '../src/three/bloomControl';

const stubRenderer = () => ({ getPixelRatio: () => 1.25, getSize: (v: Vector2) => v.set(1376, 768) }) as unknown as WebGLRenderer;

describe('createBloom', () => {
  it('sets the composer to pixel ratio 1 whatever the renderer had', () => {
    const ratio = vi.spyOn(EffectComposer.prototype, 'setPixelRatio');
    const b = createBloom(stubRenderer(), new Scene(), new PerspectiveCamera());
    expect(ratio).toHaveBeenCalledWith(1);
    const composer = ratio.mock.contexts[0] as unknown as { _pixelRatio: number; passes: unknown[] };
    expect(composer._pixelRatio).toBe(1);
    expect(composer.passes).toHaveLength(3);
    ratio.mockRestore();
    b.dispose();
  });
  it('names the renderer it was made with', () => {
    const r = stubRenderer();
    const b = createBloom(r, new Scene(), new PerspectiveCamera());
    expect(b.renderer).toBe(r);
    b.dispose();
  });
  it('dispose frees the render, bloom and output passes and the composer once; render and warm do nothing after', () => {
    const spies = [RenderPass, UnrealBloomPass, OutputPass, EffectComposer].map((C) => vi.spyOn(C.prototype, 'dispose'));
    const b = createBloom(stubRenderer(), new Scene(), new PerspectiveCamera());
    expect(b.disposed).toBe(false);
    b.dispose();
    b.dispose();
    expect(spies.map((s) => s.mock.calls.length)).toEqual([1, 1, 1, 1]);
    expect(b.disposed).toBe(true);
    expect(() => { b.render(800, 600); b.warm(); }).not.toThrow();
    for (const s of spies) s.mockRestore();
  });
});
