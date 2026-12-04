// @node: F1.7
// @node: F17.2 (the Screen 2 street loop, shared by Screen 2 and Loading A and B)
// @node: F17.3 (enterFrom: on Loading A he walks in from the left, and the camera starts at the left end)
// The loading street's one animation loop, moved out of LoadingStreet unchanged: the layout, the follow
// camera, the soft ground shadow, the 3D Skeleton Warrior (the app's one shared WebGL canvas), the leap at
// the camera, and the fade to black. When to leap and when to fade comes from the pure rule in
// streetTimeline.ts. The caller says when its work is done or failed through `live` (read every frame).
// Never blocks: without WebGL, or if the warrior cannot load, the screen fades as soon as the work is done;
// safety timers end a stuck leap. Paused while the tab is hidden. With reduced motion nothing moves.
import { useEffect, type RefObject } from 'react';
import { smoothDamp } from '../screen1/sceneLayout';
import { cameraFor, computeStreet, shadowFor, type StreetLayout } from './streetLayout';
import { DARK_MS, finishStep, leapAllowed, stoodLongEnough, type WarriorState } from './streetTimeline';
import type { WarriorHandle, WarriorInfo } from './warriorScene';

const ASSETS = `${import.meta.env.BASE_URL}assets/`;

export interface StreetStageRefs {
  root: RefObject<HTMLDivElement | null>;
  stage: RefObject<HTMLDivElement | null>;
  shadow: RefObject<HTMLSpanElement | null>;
  host: RefObject<HTMLDivElement | null>;
  /** The street picture, when there is one (Loading A and B have none while their picture is not chosen). */
  bg?: RefObject<HTMLImageElement | null>;
}

export interface StreetStageLive {
  /** Every piece of work is done and nothing failed. */
  isDone(): boolean;
  isFailed(): boolean;
  /** Called once the screen is fully dark. */
  onDark(): void;
}

export interface StreetStageOptions {
  /** Screen 2: MIN_STAND_MS (5 s). Loading A and B: 0. */
  minStandMs: number;
  /** Which edge he walks in from. Default 'right' (Screen 2 and Loading B); Loading A passes 'left'. */
  enterFrom?: 'left' | 'right';
}

export function useStreetStage(refs: StreetStageRefs, live: RefObject<StreetStageLive>, opts: StreetStageOptions): void {
  const { minStandMs } = opts;
  const enterFrom = opts.enterFrom ?? 'right';
  useEffect(() => {
    const root = refs.root.current;
    const stage = refs.stage.current;
    const bg = refs.bg?.current ?? null;
    const shadow = refs.shadow.current;
    const host = refs.host.current;
    if (!root || !stage || !shadow || !host) return;

    const reduceQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let reduced = reduceQuery.matches;
    let layout: StreetLayout = computeStreet(root.clientWidth, root.clientHeight);
    let warrior: WarriorHandle | null = null;
    let warriorState: WarriorState = 'loading';
    let info: WarriorInfo | null = null;
    const entryCam = () => (enterFrom === 'left' ? 0 : layout.camMax);
    let cam = entryCam(); // start at the end of the street he walks in from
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
      if (!root || !stage) return;
      layout = computeStreet(root.clientWidth, root.clientHeight);
      if (bg) {
        bg.style.width = `${layout.sw}px`;
        bg.style.height = `${layout.sh}px`;
      }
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

    function allDone(): boolean {
      return live.current.isDone() && !live.current.isFailed();
    }

    function stood(now: number): boolean {
      return stoodLongEnough({ now, reduced, warriorState, hasWarrior: warrior !== null, shownAt, standSince, minStandMs });
    }

    function checkFinish(now: number) {
      const r = finishStep({ now, allDone: allDone(), readyAt, reduced, warriorState, hasWarrior: warrior !== null, stood: stood(now), leapDone: info?.leapDone === true, leapAt });
      readyAt = r.readyAt;
      if (r.dark) goDark();
    }

    function tick(ts: number) {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, last ? (ts - last) / 1000 : 0.016);
      last = ts;
      let target: number;
      if (warrior && info) target = cameraFor(layout, info.stageX, info.arrived && !info.leaping ? info.look * layout.vw * 0.08 : 0);
      else if (warriorState === 'none') target = cameraFor(layout, layout.sw / 2);
      else target = entryCam();
      cam = smoothDamp(cam, target, camVel, 0.45, dt);
      placeStage();
      if (warrior) {
        warrior.setMood(live.current.isFailed() ? 'failed' : 'loading');
        if (!standSince && info?.arrived) standSince = ts;
        if (leapAllowed(allDone(), stood(ts))) {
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
        warrior.setMood(live.current.isFailed() ? 'failed' : 'loading');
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
        let wasFailed = live.current.isFailed();
        poll = window.setInterval(() => {
          if (live.current.isFailed() !== wasFailed) {
            wasFailed = live.current.isFailed();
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
          enterFrom,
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
        console.warn('[loading street] Skeleton Warrior could not load; the loading screen works without him.', err);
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
    // The refs and `live` are stable objects; the loop reads their current values.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [minStandMs, enterFrom]);
}
