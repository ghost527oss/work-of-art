// @node: F1.7
// Phase 4 Screen 1: the cinematic landing scene. Layers, bottom to top, all inside one stage
// box that uses the background image's object-fit: cover geometry:
//   1. bg-moonlit-entrance.webp (moonless sky, ground, glowing pumpkin)
//   2. eight drifting clouds in three depths (CSS transform + opacity only)
//   3. plank-web-overlay.webp, so clouds always pass behind the web and the plank
//   4. the transparent plank button
// Above the stage: the fireflies' reflected light (screen-blended onto the art), the 3D
// Skeleton Mage, the fireflies, the menu circle. No moon, no cursor light, no cast shadows:
// the only lights are the pumpkin, the fireflies (which also light the art and the mage) and
// the mage's eyes.
// One requestAnimationFrame loop drives the JS parts (fireflies every display frame, the mage
// at most ~60 fps, paused while the tab is hidden); with reduced motion nothing moves and the
// scene redraws only on pointer moves.
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { IMG_H, IMG_W, PLANK, computeLayout, pctRect, type SceneLayout } from './sceneLayout';
import { createPointer } from './pointer';
import { createFireflies } from './fireflies';
import type { MageHandle } from './mageScene';

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/screen1/`;
/** Gaze returns to the pumpkin after this long without pointer movement. */
const GAZE_IDLE_MS = 1000;
/** The mage (the heavy WebGL part) renders at most this often; fireflies run every frame. */
const MAGE_FRAME_MS = 1000 / 62;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

type CloudDepth = 'far' | 'mid' | 'near';

interface CloudSpec {
  file: string;
  depth: CloudDepth;
  /** Width as % of the stage width; the image keeps its own aspect ratio. */
  w: number;
  /** Vertical centre as % of the stage height. */
  y: number;
  /** Seconds to cross the sky (far = slow, near = fast, so layers slide past each other). */
  dur: number;
  /** Starting point in the cycle, 0..1 (turned into a negative delay). */
  phase: number;
  /** Mirrored copy, so a reused image does not look repeated. */
  flip: boolean;
  /** Seconds for one gentle bob + breathe cycle. */
  bob: number;
  /** Reduced-motion resting x (left edge, % of the stage width). */
  rest: number;
}

// Bottom edges stay above ~43% of the stage height (bob included): the plank's wood is painted
// into the background (top at 49.5%), so a cloud must never drift across it.
const CLOUDS: readonly CloudSpec[] = [
  { file: 'cloud-5.webp', depth: 'far', w: 14, y: 9, dur: 170, phase: 0.1, flip: false, bob: 23, rest: 6 },
  { file: 'cloud-2.webp', depth: 'far', w: 16, y: 18, dur: 150, phase: 0.55, flip: true, bob: 19, rest: 60 },
  { file: 'cloud-4.webp', depth: 'far', w: 15, y: 27, dur: 185, phase: 0.8, flip: true, bob: 27, rest: 84 },
  { file: 'cloud-1.webp', depth: 'mid', w: 24, y: 21, dur: 110, phase: 0.3, flip: false, bob: 17, rest: 20 },
  { file: 'cloud-3.webp', depth: 'mid', w: 22, y: 32, dur: 100, phase: 0.7, flip: true, bob: 21, rest: 70 },
  { file: 'cloud-5.webp', depth: 'mid', w: 20, y: 12, dur: 120, phase: 0.92, flip: true, bob: 15, rest: 40 },
  { file: 'cloud-1.webp', depth: 'near', w: 32, y: 26, dur: 70, phase: 0.15, flip: true, bob: 13, rest: -6 },
  { file: 'cloud-4.webp', depth: 'near', w: 30, y: 14, dur: 78, phase: 0.6, flip: false, bob: 16, rest: 66 },
];

export interface LandingSceneProps {
  onEnterRepo(): void;
  onOpenMenu(): void;
}

const plankBox = pctRect(PLANK);

function placeStage(stage: HTMLElement, l: SceneLayout) {
  Object.assign(stage.style, { left: `${l.sx}px`, top: `${l.sy}px`, width: `${l.sw}px`, height: `${l.sh}px` });
}

export function LandingScene({ onEnterRepo, onOpenMenu }: LandingSceneProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fliesRef = useRef<HTMLCanvasElement>(null);
  const lightRef = useRef<HTMLCanvasElement>(null);
  const bgRef = useRef<HTMLImageElement>(null);
  const mageRef = useRef<HTMLDivElement>(null);
  const layoutRef = useRef<SceneLayout | null>(null);

  // Position the stage before the first paint so the overlay and plank button never drift.
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (!root || !stage) return;
    const l = computeLayout(root.clientWidth, root.clientHeight);
    layoutRef.current = l;
    placeStage(stage, l);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const fliesCanvas = fliesRef.current;
    const mageHost = mageRef.current;
    const lightCanvas = lightRef.current;
    const bg = bgRef.current;
    if (!root || !stage || !fliesCanvas || !mageHost || !lightCanvas || !bg) return;

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reduceQuery.matches;
    const pointer = createPointer();
    const flies = createFireflies(fliesCanvas, lightCanvas);
    let mage: MageHandle | null = null;
    let disposed = false;
    let raf = 0;
    let last = 0;
    let lastMage = 0;
    const t0 = performance.now();

    function layout() {
      if (!root || !stage) return;
      const l = computeLayout(root.clientWidth, root.clientHeight);
      layoutRef.current = l;
      placeStage(stage, l);
      flies.resize(l.vw, l.vh);
      if (bg) flies.setSurface(bg, l);
      mage?.setLayout(l);
      if (reduced) {
        flies.settle(0);
        drawOnce();
      }
    }

    function mageFrame(l: SceneLayout, dt: number, animate: boolean, now: number) {
      if (!mage) return;
      const p = pointer.state;
      const following = animate && p.inside && now - p.lastMove < GAZE_IDLE_MS;
      mage.frame({
        dt,
        animate,
        gaze: following ? { x: p.x, y: p.y } : l.pumpkin,
        gazeSmooth: following ? 0.16 : 0.55,
        // Firefly light reaching the mage's upper body (the swarm lights him as it passes).
        fireflyLight: flies.lightAt(l.mage.left + l.mage.width / 2, l.mage.top + l.mage.height * 0.45, l.mage.unit * 0.55),
      });
    }

    function drawOnce() {
      const l = layoutRef.current;
      if (!l) return;
      flies.draw(0);
      mageFrame(l, 0, false, performance.now());
    }

    function loop(ts: number) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
      last = ts;
      const l = layoutRef.current;
      if (!l) return;
      const t = (ts - t0) / 1000;
      // Fireflies: every display frame (60, 90 or 120 Hz), with small physics sub-steps inside.
      flies.step(dt, t, pointer.state, ts);
      flies.draw(t);
      // Mage: capped near 60 fps, so a 120 Hz screen does not double the WebGL work.
      if (ts - lastMage >= MAGE_FRAME_MS - 1) {
        const mdt = Math.min(0.05, lastMage ? (ts - lastMage) / 1000 : 0.016);
        lastMage = ts;
        mageFrame(l, mdt, true, ts);
      }
    }

    let pendingStatic = 0;
    function start() {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(pendingStatic);
      last = 0;
      lastMage = 0;
      if (reduced) {
        flies.settle(0);
        drawOnce();
        pointer.onMove = () => {
          cancelAnimationFrame(pendingStatic);
          pendingStatic = requestAnimationFrame(drawOnce);
        };
      } else {
        pointer.onMove = null;
        raf = requestAnimationFrame(loop);
      }
    }

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else start();
    };
    const onReduceChange = () => {
      reduced = reduceQuery.matches;
      start();
    };
    // The reflection needs the decoded background; re-bake once it has loaded.
    const onBgLoad = () => {
      const l = layoutRef.current;
      if (l) flies.setSurface(bg, l);
    };
    bg.addEventListener('load', onBgLoad);
    const ro = new ResizeObserver(() => layout());
    ro.observe(root);
    document.addEventListener('visibilitychange', onVisibility);
    reduceQuery.addEventListener('change', onReduceChange);
    layout();
    start();

    // Load three.js and the models only now, after the landing screen is on screen.
    import('./mageScene')
      .then(async (m) => {
        if (disposed) return;
        if (!m.hasWebGL()) return;
        const handle = await m.createMage(mageHost, {
          model: `${ASSET_BASE}Skeleton_Mage.glb`,
          rig: `${ASSET_BASE}Rig_Medium_General.glb`,
          clip: 'Idle_A',
        });
        if (disposed) {
          handle.dispose();
          return;
        }
        mage = handle;
        const l = layoutRef.current;
        if (l) handle.setLayout(l);
        handle.canvas.dataset.ready = 'true';
        if (reduced) drawOnce();
      })
      .catch((err: unknown) => {
        console.warn('[screen1] Skeleton Mage could not load; the landing screen works without it.', err);
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(pendingStatic);
      ro.disconnect();
      bg.removeEventListener('load', onBgLoad);
      document.removeEventListener('visibilitychange', onVisibility);
      reduceQuery.removeEventListener('change', onReduceChange);
      pointer.dispose();
      flies.dispose();
      mage?.dispose();
      mage = null;
    };
  }, []);

  return (
    <div className="s1-landing" ref={rootRef}>
      <div className="s1-stage" ref={stageRef}>
        <img className="s1-bg" ref={bgRef} src={`${ASSET_BASE}bg-moonlit-entrance.webp`} alt="" width={IMG_W} height={IMG_H} decoding="async" />
        <div className="s1-clouds" aria-hidden="true">
          {CLOUDS.map((c, i) => (
            <div
              key={`${c.file}-${i}`}
              className={`s1-cloud-track s1-cloud-track--${c.depth}`}
              style={
                {
                  top: `${c.y}%`,
                  '--cw': `${c.w}%`,
                  '--rest': `${c.rest}%`,
                  animationDuration: `${c.dur}s`,
                  animationDelay: `${-c.dur * c.phase}s`,
                } as CSSProperties
              }
            >
              <img
                className={`s1-cloud s1-cloud--${c.depth}${c.flip ? ' s1-cloud--flip' : ''}`}
                src={`${ASSET_BASE}${c.file}`}
                alt=""
                decoding="async"
                style={{ animationDuration: `${c.bob}s`, animationDelay: `${-c.bob * c.phase}s` }}
              />
            </div>
          ))}
        </div>
        <img className="s1-overlay" src={`${ASSET_BASE}plank-web-overlay.webp`} alt="" width={IMG_W} height={IMG_H} decoding="async" />
        <button type="button" className="s1-plank-hit" style={plankBox} aria-label="Enter repo" aria-haspopup="dialog" onClick={onEnterRepo} />
      </div>
      <canvas className="s1-firefly-light" ref={lightRef} aria-hidden="true" />
      {/* The shared WebGL canvas (class s1-mage) is placed in here while Screen 1 holds it. */}
      <div className="s1-mage-host" ref={mageRef} aria-hidden="true" />
      <canvas className="s1-fireflies" ref={fliesRef} aria-hidden="true" />
      <button type="button" className="s1-menu-btn" aria-label="Open menu: sample repositories and saved sessions" aria-haspopup="dialog" onClick={onOpenMenu}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </svg>
      </button>
    </div>
  );
}
