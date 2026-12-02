// @node: F1.7
// Phase 4 Screen 2: the loading street. Layers, bottom to top:
//   1. bg-street.webp, cover-sized and bottom-anchored, slid by the follow-camera
//   2. the skeleton's soft ground shadow (CSS, cast away from the painted street lamp)
//   3. the 3D Skeleton Warrior (the app's one shared WebGL canvas)
//   4. the italic "Loading" word, the "#" button with a red problem count, the pop-up
//   5. a black layer that fades in at the end, before Screen 3
// The pop-up holds the real progress (LoadingScene) plus the next screens' preparation
// (scenePrep). It grows from the "#" button and opens by itself when loading fails.
// The warrior reacts only to real state: walking in, looking at the houses while work runs,
// flinching and throwing on failure, and when every step is done (repo loaded and scenes
// prepared) and he has stood in the middle for at least MIN_STAND_MS, he faces the viewer
// and leaps at the camera (without motion or 3D, the fade waits MIN_STAND_MS from the start); the screen then fades to black
// and the app shows Screen 3. Never blocks: without WebGL, or if the warrior cannot load,
// the screen fades on as soon as the work is done; a safety timer ends a stuck leap.
// One requestAnimationFrame loop drives everything (paused while the tab is hidden). With
// reduced motion nothing moves: he stands in the middle and the screen just fades.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { LoadingScene, type LoadingSceneProps } from '../LoadingScene';
import { useStudioStore } from '../../store/useStudioStore';
import { prepareScreen, type PrepView } from '../../three/scenePrep';
import { smoothDamp } from '../screen1/sceneLayout';
import { STREET_H, STREET_W, cameraFor, computeStreet, shadowFor, type StreetLayout } from './streetLayout';
import type { WarriorHandle, WarriorInfo } from './warriorScene';

const ASSETS = `${import.meta.env.BASE_URL}assets/`;
/** Black fade before Screen 3, ms (matches .s2-dark's transition). */
const DARK_MS = 420;
/** After all work is done, wait at most this long for the warrior to finish loading. */
const WAIT_FOR_WARRIOR_MS = 3000;
/** He stands on the street at least this long before the leap (or the fade, without motion). */
const MIN_STAND_MS = 5000;
/** After the leap is allowed, go dark after this long whatever happens (stuck leap). */
const FINISH_SAFETY_MS = 9000;
/** After all work is done, go dark after this long whatever happens (he never arrived). */
const STUCK_MS = 20000;

const EMPTY_PREP: PrepView = { status: 'pending', done: 0, total: 0, skipped: 0, parts: [] };

export interface LoadingStreetProps extends LoadingSceneProps {
  /** True once the repository is loaded (the store has moved on to the Studio). */
  finished: boolean;
  /** Called once the screen is fully dark; the app then shows Screen 3. */
  onDark(): void;
}

function openDialog(d: HTMLDialogElement | null) {
  if (!d || d.open) return;
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
}

function closeOnBackdrop(e: MouseEvent<HTMLDialogElement>) {
  if (e.target === e.currentTarget) e.currentTarget.close();
}

export function LoadingStreet({ finished, onDark, ...loading }: LoadingStreetProps) {
  const failed = useStudioStore((s) => s.ingestion.status === 'failed');
  const stageProblems = useStudioStore((s) => {
    const n = Object.values(s.ingestion.stages).filter((x) => x === 'failed').length;
    return s.ingestion.status === 'failed' && n === 0 ? 1 : n;
  });
  const [scenes, setScenes] = useState<PrepView>(EMPTY_PREP);
  const problems = stageProblems + scenes.skipped;

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLImageElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Latest values for the animation loop (it lives outside React's render cycle).
  const live = useRef({ finished, failed, scenesDone: false, onDark });
  live.current = { finished, failed, scenesDone: scenes.status === 'done', onDark };

  // Prepare the next screen's parts while the repository loads.
  useEffect(() => {
    const ctl = new AbortController();
    void prepareScreen(3, { signal: ctl.signal, onUpdate: setScenes });
    return () => ctl.abort();
  }, []);

  // A failed load opens the progress pop-up by itself (Retry and Back live there).
  useEffect(() => {
    if (!failed) return;
    openDialog(dialogRef.current);
    // The pop-up is shorter than its content: bring the error and its buttons into view.
    const id = requestAnimationFrame(() => {
      dialogRef.current?.querySelector('.error-panel')?.scrollIntoView({ block: 'end' });
    });
    return () => cancelAnimationFrame(id);
  }, [failed]);

  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const bg = bgRef.current;
    const shadow = shadowRef.current;
    const host = hostRef.current;
    if (!root || !stage || !bg || !shadow || !host) return;

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reduceQuery.matches;
    let layout: StreetLayout = computeStreet(root.clientWidth, root.clientHeight);
    let warrior: WarriorHandle | null = null;
    let warriorState: 'loading' | 'ready' | 'none' = 'loading';
    let info: WarriorInfo | null = null;
    let cam = layout.camMax; // start at the right end of the street, where he walks in
    const camVel = { v: 0 };
    let raf = 0;
    let poll = 0;
    let last = 0;
    let readyAt = 0;
    const shownAt = performance.now();
    let standSince = 0; // when he reached the middle of the street (0 = not yet)
    let leapAt = 0; // when the leap was allowed (0 = not yet)
    let dark = false;
    let darkTimer = 0;
    let disposed = false;

    function applyLayout() {
      if (!root || !stage || !bg) return;
      layout = computeStreet(root.clientWidth, root.clientHeight);
      bg.style.width = `${layout.sw}px`;
      bg.style.height = `${layout.sh}px`;
      cam = Math.min(cam, layout.camMax);
      warrior?.setLayout(layout);
      if (shadow) {
        shadow.style.width = `${layout.unit * 0.56}px`;
        shadow.style.height = `${layout.unit * 0.12}px`;
      }
      placeStage();
      if (reduced) drawStill();
    }

    function placeStage() {
      if (stage) stage.style.transform = `translate3d(${-cam}px, ${layout.sy}px, 0)`;
    }

    function placeShadow(i: WarriorInfo | null) {
      if (!shadow) return;
      if (!i) {
        shadow.style.opacity = '0';
        return;
      }
      const sh = shadowFor(layout, i.stageX, i.lift);
      const w = layout.unit * 0.56;
      const h = layout.unit * 0.12;
      const x = i.stageX - cam + sh.offset - w / 2;
      const y = layout.footY - h * 0.35;
      shadow.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${sh.stretch}, 1)`;
      shadow.style.opacity = sh.opacity.toFixed(3);
    }

    function goDark() {
      if (dark || !root) return;
      dark = true;
      root.classList.add('s2--dark');
      darkTimer = window.setTimeout(() => live.current.onDark(), DARK_MS);
    }

    /** Everything done: the repository is loaded and the next screen's parts are ready. */
    function allDone(): boolean {
      return live.current.finished && live.current.scenesDone && !live.current.failed;
    }

    /** True once he has stood still long enough (without motion or 3D, counted from the start). */
    function stoodLongEnough(now: number): boolean {
      const since = reduced || warriorState === 'none' || (!warrior && warriorState === 'loading') ? shownAt : standSince;
      return since > 0 && now - since >= MIN_STAND_MS;
    }

    function checkFinish(now: number) {
      if (!allDone()) {
        readyAt = 0;
        return;
      }
      if (!readyAt) readyAt = now;
      const waited = now - readyAt;
      if (reduced || warriorState === 'none') {
        if (stoodLongEnough(now)) goDark();
      } else if (!warrior && waited > WAIT_FOR_WARRIOR_MS) {
        if (stoodLongEnough(now)) goDark();
      } else if (info?.leapDone) goDark();
      else if (leapAt && now - leapAt > FINISH_SAFETY_MS) goDark();
      else if (waited > STUCK_MS) goDark();
    }

    function tick(ts: number) {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
      last = ts;
      let target: number;
      if (warrior && info) target = cameraFor(layout, info.stageX, info.arrived && !info.leaping ? info.look * layout.vw * 0.08 : 0);
      else if (warriorState === 'none') target = cameraFor(layout, layout.sw / 2);
      else target = layout.camMax;
      cam = smoothDamp(cam, target, camVel, 0.45, dt);
      placeStage();
      if (warrior) {
        warrior.setMood(live.current.failed ? 'failed' : 'loading');
        if (!standSince && info?.arrived) standSince = ts;
        if (allDone() && stoodLongEnough(ts)) {
          if (!leapAt) leapAt = ts;
          warrior.leap();
        }
        info = warrior.frame(dt, cam);
        placeShadow(info);
      }
      checkFinish(ts);
    }

    function drawStill() {
      cam = cameraFor(layout, layout.sw / 2);
      placeStage();
      if (warrior) {
        warrior.setMood(live.current.failed ? 'failed' : 'loading');
        info = warrior.still(cam);
        placeShadow(info);
      }
    }

    function start() {
      cancelAnimationFrame(raf);
      window.clearInterval(poll);
      last = 0;
      if (reduced) {
        drawStill();
        // Nothing moves: only watch for failure (pose) and the end of the work, 4 times a second.
        let wasFailed = live.current.failed;
        poll = window.setInterval(() => {
          if (live.current.failed !== wasFailed) {
            wasFailed = live.current.failed;
            drawStill();
          }
          checkFinish(performance.now());
        }, 250);
      } else {
        raf = requestAnimationFrame(tick);
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        cancelAnimationFrame(raf);
        window.clearInterval(poll);
      } else start();
    };
    const onReduceChange = () => {
      reduced = reduceQuery.matches;
      start();
    };
    const ro = new ResizeObserver(() => applyLayout());
    ro.observe(root);
    document.addEventListener('visibilitychange', onVisibility);
    reduceQuery.addEventListener('change', onReduceChange);
    applyLayout();
    start();

    import('./warriorScene')
      .then(async (m) => {
        if (disposed) return;
        if (!m.hasWebGL()) {
          warriorState = 'none';
          return;
        }
        const handle = await m.createWarrior(host, {
          model: `${ASSETS}screen2/Skeleton_Warrior.glb`,
          general: `${ASSETS}screen1/Rig_Medium_General.glb`,
          movement: `${ASSETS}screen2/Rig_Medium_MovementBasic.glb`,
        });
        if (disposed) {
          handle.dispose();
          return;
        }
        warrior = handle;
        handle.setLayout(layout);
        handle.canvas.dataset.ready = 'true';
        warriorState = 'ready';
        if (reduced) drawStill();
      })
      .catch((err: unknown) => {
        warriorState = 'none';
        console.warn('[screen2] Skeleton Warrior could not load; the loading screen works without him.', err);
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.clearInterval(poll);
      window.clearTimeout(darkTimer);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      reduceQuery.removeEventListener('change', onReduceChange);
      warrior?.dispose();
      warrior = null;
    };
  }, []);

  const hashLabel = problems > 0 ? `Open loading progress: ${problems} ${problems === 1 ? 'problem' : 'problems'}` : 'Open loading progress';

  return (
    <div className="s1 s2" ref={rootRef}>
      <div className="s2-stage" ref={stageRef} aria-hidden="true">
        <img className="s2-bg" ref={bgRef} src={`${ASSETS}screen2/bg-street.webp`} alt="" width={STREET_W} height={STREET_H} decoding="async" />
      </div>
      <span className="s2-shadow" ref={shadowRef} aria-hidden="true" />
      {/* The shared WebGL canvas (class s2-warrior) is placed in here while Screen 2 holds it. */}
      <div className="s2-warrior-host" ref={hostRef} aria-hidden="true" />

      <p className="s2-word">Loading</p>

      <button type="button" className="s1-menu-btn s2-hash" aria-label={hashLabel} aria-haspopup="dialog" onClick={() => openDialog(dialogRef.current)}>
        <span className="s2-hash__mark" aria-hidden="true">
          #
        </span>
        {problems > 0 && (
          <span className="s2-badge" aria-hidden="true">
            {problems}
          </span>
        )}
      </button>

      <dialog ref={dialogRef} className="s1-pop s2-pop" aria-label="Loading progress" onClick={closeOnBackdrop}>
        <div className="s1-pop__body">
          <button type="button" className="s1-pop__close" aria-label="Close" onClick={() => dialogRef.current?.close()}>
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
            </svg>
          </button>
          <LoadingScene {...loading} scenes={scenes} />
        </div>
      </dialog>

      <div className="s2-dark" aria-hidden="true" />
    </div>
  );
}
