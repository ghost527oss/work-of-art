// @node: F1.7
// Phase 4: one WebGL renderer (one canvas, one GL context) for the whole app. Browsers cap
// how many WebGL contexts a page may hold, and creating a fresh one per screen is a common
// cause of blank or crashed 3D views, so every 3D screen borrows this renderer instead.
// - acquire(className) hands the canvas to one owner at a time; a new acquire revokes the
//   previous lease first (its onRevoke runs, so it can stop its loop).
// - release() takes the canvas out of the page and drops cached render lists. Each owner
//   still disposes its own geometries, materials and textures (that frees their GPU memory).
// - A lost context is replaced on the next acquire.
// Only lazy (dynamic-import) 3D modules import this file, so three.js stays out of the
// main bundle.
import { NoToneMapping, WebGLRenderer } from 'three';

export interface RendererLease {
  renderer: WebGLRenderer;
  canvas: HTMLCanvasElement;
  /** False once released or revoked; a stale owner must stop drawing. */
  readonly active: boolean;
  release(): void;
}

let shared: WebGLRenderer | null = null;
let current: { lease: RendererLease; revoke(): void } | null = null;

function create(): WebGLRenderer {
  const r = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' });
  r.setClearColor(0x000000, 0);
  return r;
}

function usable(r: WebGLRenderer | null): r is WebGLRenderer {
  if (!r) return false;
  try {
    return !r.getContext().isContextLost();
  } catch {
    return false;
  }
}

/** Reset the settings an earlier owner may have changed, so every lease starts clean. */
function resetState(r: WebGLRenderer) {
  r.setClearColor(0x000000, 0);
  r.toneMapping = NoToneMapping;
  r.toneMappingExposure = 1;
  r.shadowMap.enabled = false;
  r.setPixelRatio(1);
  const c = r.domElement;
  c.removeAttribute('style');
  c.removeAttribute('data-ready');
  c.hidden = false;
}

/** Borrow the shared renderer. The canvas is detached; the caller puts it in the page. */
export function acquireRenderer(className: string, onRevoke?: () => void): RendererLease {
  if (current) {
    const prev = current;
    current = null;
    prev.revoke();
  }
  if (!usable(shared)) {
    // A lost context: drop the old renderer (the type guard narrows it away here).
    (shared as WebGLRenderer | null)?.dispose();
    shared = create();
  }
  const renderer: WebGLRenderer = shared;
  resetState(renderer);
  renderer.domElement.className = className;
  let active = true;
  const lease: RendererLease = {
    renderer,
    canvas: renderer.domElement,
    get active() {
      return active;
    },
    release() {
      if (!active) return;
      active = false;
      if (current?.lease === lease) current = null;
      renderer.domElement.remove();
      renderer.renderLists.dispose();
      renderer.info.reset();
    },
  };
  current = {
    lease,
    revoke() {
      onRevoke?.();
      lease.release();
    },
  };
  return lease;
}

/** The renderer if one exists and is healthy (used to compile shaders ahead of time). */
export function peekRenderer(): WebGLRenderer | null {
  return usable(shared) ? shared : null;
}

/** True when a WebGL context can be created (cheap probe, released immediately). */
export function hasWebGL(): boolean {
  if (usable(shared)) return true;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') ?? c.getContext('webgl');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}
