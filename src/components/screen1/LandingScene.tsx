// @node: F1.7
// Phase 4 Screen 1: the cinematic landing scene. Shows only the starry background with its
// painted "enter repo" plank (a transparent button sits exactly over it), the 3D Skeleton
// Mage, the fireflies, and the small menu circle. One requestAnimationFrame loop drives
// everything (capped near 60 fps, paused while the tab is hidden); with reduced motion
// nothing moves and the scene redraws only when the pointer moves (for the cursor light).
import { useEffect, useLayoutEffect, useRef } from 'react';
import { CORNER_MARK, IMG_H, IMG_W, PLANK, computeLayout, pctRect, type SceneLayout } from './sceneLayout';
import { createPointer } from './pointer';
import { createFireflies } from './fireflies';
import type { MageHandle } from './mageScene';

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/screen1/`;
/** Gaze returns to the pumpkin after this long without pointer movement. */
const GAZE_IDLE_MS = 1000;
const MIN_FRAME_MS = 1000 / 62;

const useIsoLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export interface LandingSceneProps {
  onEnterRepo(): void;
  onOpenMenu(): void;
}

const plankBox = pctRect(PLANK);
const cornerStyle = {
  left: `${(CORNER_MARK.x / IMG_W) * 100}%`,
  top: `${(CORNER_MARK.y / IMG_H) * 100}%`,
};

export function LandingScene({ onEnterRepo, onOpenMenu }: LandingSceneProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const starsRef = useRef<HTMLCanvasElement>(null);
  const fliesRef = useRef<HTMLCanvasElement>(null);
  const mageRef = useRef<HTMLCanvasElement>(null);
  const glowRef = useRef<HTMLSpanElement>(null);
  const shadePlankRef = useRef<HTMLSpanElement>(null);
  const shadePumpkinRef = useRef<HTMLSpanElement>(null);
  const layoutRef = useRef<SceneLayout | null>(null);

  // Position the stage before the first paint so the plank button never lands off the plank.
  useIsoLayoutEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    if (!root || !stage) return;
    const l = computeLayout(root.clientWidth, root.clientHeight);
    layoutRef.current = l;
    Object.assign(stage.style, { left: `${l.sx}px`, top: `${l.sy}px`, width: `${l.sw}px`, height: `${l.sh}px` });
    stage.dataset.portrait = String(l.portrait);
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const stars = starsRef.current;
    const fliesCanvas = fliesRef.current;
    const mageCanvas = mageRef.current;
    const glow = glowRef.current;
    const shadePlank = shadePlankRef.current;
    const shadePumpkin = shadePumpkinRef.current;
    if (!root || !stage || !stars || !fliesCanvas || !mageCanvas || !glow || !shadePlank || !shadePumpkin) return;

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reduceQuery.matches;
    const pointer = createPointer();
    const flies = createFireflies(fliesCanvas, stars);
    let mage: MageHandle | null = null;
    let disposed = false;
    let raf = 0;
    let last = 0;
    const t0 = performance.now();

    function layout() {
      if (!root || !stage || !shadePlank || !shadePumpkin) return;
      const l = computeLayout(root.clientWidth, root.clientHeight);
      layoutRef.current = l;
      Object.assign(stage.style, { left: `${l.sx}px`, top: `${l.sy}px`, width: `${l.sw}px`, height: `${l.sh}px` });
      stage.dataset.portrait = String(l.portrait);
      // Shades scale with the art: plank-shaped under the plank, round under the pumpkin.
      const k = l.sw / IMG_W;
      shadePlank.style.width = `${PLANK.w * k * 1.08}px`;
      shadePlank.style.height = `${PLANK.h * k * 1.5}px`;
      shadePumpkin.style.width = `${150 * k}px`;
      shadePumpkin.style.height = `${110 * k}px`;
      flies.resize(l.vw, l.vh, Math.max(0, l.sy + l.sh * 0.12));
      mage?.setLayout(l);
      if (reduced) {
        flies.settle(0);
        drawOnce();
      }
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
      mageFrame(l, dt, true, ts);
    }

    let pendingStatic = 0;
    function start() {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(pendingStatic);
      last = 0;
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
      <canvas className="s1-stars" ref={starsRef} aria-hidden="true" />
      <div className="s1-stage" ref={stageRef}>
        <img className="s1-bg" src={`${ASSET_BASE}bg-starry-night.webp`} alt="" width={IMG_W} height={IMG_H} decoding="async" />
        <span className="s1-corner" style={cornerStyle} aria-hidden="true" />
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
