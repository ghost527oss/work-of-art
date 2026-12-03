// @node: F1.7
// @node: F17.2 (the loop now lives in useStreetStage and the finish rule in streetTimeline; behaviour unchanged)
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
import { STREET_H, STREET_W } from './streetLayout';
import { MIN_STAND_MS } from './streetTimeline';
import { useStreetStage, type StreetStageLive } from './useStreetStage';

const ASSETS = `${import.meta.env.BASE_URL}assets/`;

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
  const scenesDone = scenes.status === 'done';
  const live = useRef<StreetStageLive>({ isDone: () => false, isFailed: () => false, onDark });
  live.current = { isDone: () => finished && scenesDone, isFailed: () => failed, onDark };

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

  useStreetStage({ root: rootRef, stage: stageRef, shadow: shadowRef, host: hostRef, bg: bgRef }, live, { minStandMs: MIN_STAND_MS });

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
