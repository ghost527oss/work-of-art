// @node: F1.7
// Phase 4 Screen 1: the cinematic landing scene. Layers, bottom to top, all inside one stage
// box that uses the background image's object-fit: cover geometry:
//   1. bg-moonlit-entrance.webp (sky, moon, ground)
//   2. five drifting clouds (CSS transform only), then a moon-dimming layer
//   3. plank-web-overlay.webp, so clouds always pass behind the web and the plank
//   4. the transparent plank button
// Above the stage: cursor light cues, the 3D Skeleton Mage, the fireflies, the menu circle.
// One requestAnimationFrame loop drives the JS parts (capped near 60 fps, paused while the tab
// is hidden); with reduced motion nothing moves and the scene redraws only on pointer moves.
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { IMG_H, IMG_W, MOON, PLANK, computeLayout, pctRect, smoothDamp, type SceneLayout } from './sceneLayout';
import { createPointer } from './pointer';
import { createFireflies } from './fireflies';
import type { MageHandle } from './mageScene';

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/screen1/`;
/** Gaze returns to the pumpkin after this long without pointer movement. */
const GAZE_IDLE_MS = 1000;
const MIN_FRAME_MS = 1000 / 62;
/** How often cloud positions are sampled for the moon-dimming layer. */
const MOON_SAMPLE_MS = 100;
const MOON_DIM_MAX = 0.62;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

interface CloudSpec {
  file: string;
  /** Width as % of the stage width; the image keeps its own aspect ratio. */
  w: number;
  /** Vertical centre as % of the stage height. */
  y: number;
  dur: number;
  /** Starting point in the cycle, 0..1 (turned into a negative delay). */
  phase: number;
  opacity: number;
  /** Reduced-motion resting x (left edge, % of the stage width), clear of the moon. */
  rest: number;
}

/** Moon centre is at about x 85.8%, y 31.3% of the stage; clouds 1 and 2 cross it. */
const CLOUDS: readonly CloudSpec[] = [
  { file: 'cloud-1.webp', w: 30, y: 31, dur: 96, phase: 0.6, opacity: 0.92, rest: 4 },
  { file: 'cloud-4.webp', w: 23, y: 27, dur: 72, phase: 0.16, opacity: 0.88, rest: 33 },
  { file: 'cloud-2.webp', w: 21, y: 11, dur: 115, phase: 0.42, opacity: 0.72, rest: 56 },
  { file: 'cloud-3.webp', w: 26, y: 47, dur: 86, phase: 0.83, opacity: 0.8, rest: 50 },
  { file: 'cloud-5.webp', w: 17, y: 18, dur: 55, phase: 0.05, opacity: 0.7, rest: 16 },
];

export interface LandingSceneProps {
  onEnterRepo(): void;
  onOpenMenu(): void;
}

const plankBox = pctRect(PLANK);
const moonDimStyle: CSSProperties = {
  left: `${(MOON.x / IMG_W) * 100}%`,
  top: `${(MOON.y / IMG_H) * 100}%`,
  width: `${((MOON.r * 6) / IMG_W) * 100}%`,
};

function placeStage(stage: HTMLElement, l: SceneLayout) {
  Object.assign(stage.style, { left: `${l.sx}px`, top: `${l.sy}px`, width: `${l.sw}px`, height: `${l.sh}px` });
}

export function LandingScene({ onEnterRepo, onOpenMenu }: LandingSceneProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cloudRefs = useRef<(HTMLImageElement | null)[]>([]);
  const moonDimRef = useRef<HTMLSpanElement>(null);
  const fliesRef = useRef<HTMLCanvasElement>(null);
  const mageRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const shadePlankRef = useRef<HTMLSpanElement>(null);
  const shadePumpkinRef = useRef<HTMLSpanElement>(null);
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
    const mageCanvas = mageRef.current;
    const glow = glowRef.current;
    const shadePlank = shadePlankRef.current;
    const shadePumpkin = shadePumpkinRef.current;
    const moonDim = moonDimRef.current;
    if (!root || !stage || !fliesCanvas || !mageCanvas || !glow || !shadePlank || !shadePumpkin || !moonDim) return;

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reduceQuery.matches;
    const pointer = createPointer();
    const flies = createFireflies(fliesCanvas);
    let mage: MageHandle | null = null;
    let disposed = false;
    let raf = 0;
    let last = 0;
    const t0 = performance.now();
    let moonSampleAt = 0;
    let moonTarget = 0;
    let moonLevel = 0;
    const moonVel = { v: 0 };

    function layout() {
      if (!root || !stage || !shadePlank || !shadePumpkin) return;
      const l = computeLayout(root.clientWidth, root.clientHeight);
      layoutRef.current = l;
      placeStage(stage, l);
      // Shades scale with the art: plank-shaped under the plank, round under the pumpkin.
      const k = l.sw / IMG_W;
      shadePlank.style.width = `${PLANK.w * k * 1.08}px`;
      shadePlank.style.height = `${PLANK.h * k * 1.5}px`;
      shadePumpkin.style.width = `${160 * k}px`;
      shadePumpkin.style.height = `${110 * k}px`;
      flies.resize(l.vw, l.vh);
      mage?.setLayout(l);
      if (reduced) {
        flies.settle(0);
        drawOnce();
      }
    }

    /** 0..1: how much cloud core currently covers the moon disc. */
    function moonCover(l: SceneLayout): number {
      const m = l.moon;
      const mx0 = m.x - m.r;
      const my0 = m.y - m.r;
      const side = m.r * 2;
      let cover = 0;
      CLOUDS.forEach((c, i) => {
        const el = cloudRefs.current[i];
        if (!el) return;
        const b = el.getBoundingClientRect();
        // The soft fringe barely blocks light: count only the denser middle of each cloud.
        const x0 = b.left + b.width * 0.16;
        const x1 = b.right - b.width * 0.16;
        const y0 = b.top + b.height * 0.24;
        const y1 = b.bottom - b.height * 0.2;
        const ix = Math.max(0, Math.min(x1, mx0 + side) - Math.max(x0, mx0));
        const iy = Math.max(0, Math.min(y1, my0 + side) - Math.max(y0, my0));
        cover += ((ix * iy) / (side * side)) * c.opacity;
      });
      return Math.min(1, cover);
    }

    function updateMoon(l: SceneLayout, dt: number, now: number) {
      if (!moonDim) return;
      if (now >= moonSampleAt) {
        moonSampleAt = now + MOON_SAMPLE_MS;
        moonTarget = moonCover(l) * MOON_DIM_MAX;
      }
      moonLevel = smoothDamp(moonLevel, moonTarget, moonVel, 0.7, dt);
      moonDim.style.opacity = moonLevel.toFixed(3);
    }

    /** Cursor glow on the 2D art, plus a faint shade on the far side of the plank and pumpkin. */
    function updateLightCues(l: SceneLayout) {
      const p = pointer.state;
      const on = p.inside && p.lastMove > -Infinity;
      if (!glow || !shadePlank || !shadePumpkin) return;
      glow.style.transform = `translate3d(${p.x}px, ${p.y}px, 0)`;
      glow.style.opacity = on ? '1' : '0';
      const near = Math.max(260, Math.min(l.vw, l.vh) * 0.6);
      const place = (el: HTMLElement, c: { x: number; y: number }) => {
        const dx = c.x - p.x;
        const dy = c.y - p.y;
        const d = Math.hypot(dx, dy) || 1;
        const k = on ? Math.max(0, 1 - d / near) : 0;
        const off = 10 + 16 * k;
        el.style.transform = `translate3d(${c.x + (dx / d) * off}px, ${c.y + (dy / d) * off}px, 0)`;
        el.style.opacity = (k * k * 0.9).toFixed(3);
      };
      place(shadePlank, l.plankCenter);
      place(shadePumpkin, l.pumpkin);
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
        light: p.inside && p.lastMove > -Infinity ? { x: p.x, y: p.y } : null,
      });
    }

    function drawOnce() {
      const l = layoutRef.current;
      if (!l) return;
      flies.draw(0);
      updateLightCues(l);
      mageFrame(l, 0, false, performance.now());
    }

    function loop(ts: number) {
      raf = requestAnimationFrame(loop);
      if (ts - last < MIN_FRAME_MS) return;
      const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
      last = ts;
      const l = layoutRef.current;
      if (!l) return;
      const t = (ts - t0) / 1000;
      flies.step(dt, t, pointer.state, ts);
      flies.draw(t);
      updateLightCues(l);
      updateMoon(l, dt, ts);
      mageFrame(l, dt, true, ts);
    }

    let pendingStatic = 0;
    function start() {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(pendingStatic);
      last = 0;
      if (reduced) {
        // Clouds rest clear of the moon, so the moon is never dimmed.
        if (moonDim) moonDim.style.opacity = '0';
        moonLevel = moonTarget = 0;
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
        if (!m.hasWebGL()) {
          mageCanvas.hidden = true;
          return;
        }
        const handle = await m.createMage(mageCanvas, {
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
        mageCanvas.dataset.ready = 'true';
        if (reduced) drawOnce();
      })
      .catch((err: unknown) => {
        mageCanvas.hidden = true;
        console.warn('[screen1] Skeleton Mage could not load; the landing screen works without it.', err);
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(pendingStatic);
      ro.disconnect();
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
        <img className="s1-bg" src={`${ASSET_BASE}bg-moonlit-entrance.webp`} alt="" width={IMG_W} height={IMG_H} decoding="async" />
        <div className="s1-clouds" aria-hidden="true">
          {CLOUDS.map((c, i) => (
            <div
              key={c.file}
              className="s1-cloud-track"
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
                ref={(el) => {
                  cloudRefs.current[i] = el;
                }}
                className="s1-cloud"
                src={`${ASSET_BASE}${c.file}`}
                alt=""
                decoding="async"
                style={{ opacity: c.opacity }}
              />
            </div>
          ))}
        </div>
        <span className="s1-moon-dim" ref={moonDimRef} style={moonDimStyle} aria-hidden="true" />
        <img className="s1-overlay" src={`${ASSET_BASE}plank-web-overlay.webp`} alt="" width={IMG_W} height={IMG_H} decoding="async" />
        <button type="button" className="s1-plank-hit" style={plankBox} aria-label="Enter repo" aria-haspopup="dialog" onClick={onEnterRepo} />
      </div>
      <span className="s1-glow" ref={glowRef} aria-hidden="true" />
      <span className="s1-shade" ref={shadePlankRef} aria-hidden="true" />
      <span className="s1-shade s1-shade--small" ref={shadePumpkinRef} aria-hidden="true" />
      <canvas className="s1-mage" ref={mageRef} aria-hidden="true" />
      <canvas className="s1-fireflies" ref={fliesRef} aria-hidden="true" />
      <button type="button" className="s1-menu-btn" aria-label="Open menu: sample repositories and saved sessions" aria-haspopup="dialog" onClick={onOpenMenu}>
        <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
          <path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        </svg>
      </button>
    </div>
  );
}
