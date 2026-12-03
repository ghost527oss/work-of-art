// @node: F17.2
// Loading A (Screen 3 or 5 -> Screen 4) and Loading B (Screen 4 -> Screen 5). The exact Screen 2 street:
// the same stage, ground shadow, 3D Skeleton Warrior on the shared canvas, italic "Loading" word, "#" button
// with its pop-up, the leap at the camera, and the fade to black (shared through useStreetStage). What is
// different: the progress tracks the TARGET screen's parts loading into memory (scenePrep), shown as a bar
// that never moves back and a part list in the pop-up; the leap needs no minimum stand; and there is no
// street picture until the user chooses one (SCREEN4_ASSETS.loadingBg, Q5), so a dark gradient shows and
// nothing is requested. Memory order (R2.6): the other screens' decoded parts are freed first, one
// animation frame passes (the screen that was left has unmounted), then the target is prepared.
import { useEffect, useRef, useState, type MouseEvent } from 'react';
import { LOADING_LABELS, SCREEN4_ASSETS } from '../../config/screen4Limits';
import { shellActions } from '../../hooks/useShell';
import type { LoadingView } from '../../store/shellView';
import { prepareScreen, releaseScreen, type PrepView } from '../../three/scenePrep';
import { PART_TEXT } from '../LoadingScene';
import { STREET_H, STREET_W } from '../screen2/streetLayout';
import { useStreetStage, type StreetStageLive } from '../screen2/useStreetStage';
import { progressLine, progressShare, screenOf, screensToFree } from './loadingProgress';
import { setArrivedFrom } from '../screen4/screen4Ui';

const EMPTY_PREP: PrepView = { status: 'pending', done: 0, total: 0, skipped: 0, parts: [] };

function openDialog(d: HTMLDialogElement | null) {
  if (!d || d.open) return;
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
}

function closeOnBackdrop(e: MouseEvent<HTMLDialogElement>) {
  if (e.target === e.currentTarget) e.currentTarget.close();
}

export interface TransitionLoadingProps {
  view: LoadingView;
  /** Tests pass a fixed progress; the app leaves it out and the real preparation runs. */
  initial?: PrepView;
}

export function TransitionLoading({ view, initial }: TransitionLoadingProps) {
  const target = screenOf(view.to);
  const label = LOADING_LABELS[target];
  const [prep, setPrep] = useState<PrepView>(initial ?? EMPTY_PREP);
  const highest = useRef(0);
  const progress = progressShare(prep, highest.current);
  highest.current = progress.share;

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef<HTMLImageElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  const done = prep.status === 'done';
  const live = useRef<StreetStageLive>({ isDone: () => false, isFailed: () => false, onDark: () => undefined });
  // @node: F17.9 Screen 4 learns where the user came from (only a visit from Screen 3 plays the emergence).
  live.current = { isDone: () => done, isFailed: () => false, onDark: () => { if (target === 4) setArrivedFrom(view.from.screen); shellActions.loadingDone(); } };

  // Free the other screens first, let the screen that was left finish unmounting, then prepare the target.
  useEffect(() => {
    const ctl = new AbortController();
    abortRef.current = ctl;
    for (const s of screensToFree(target)) releaseScreen(s);
    const id = requestAnimationFrame(() => {
      if (ctl.signal.aborted) return;
      void prepareScreen(target, { signal: ctl.signal, onUpdate: (v) => { if (!ctl.signal.aborted) setPrep(v); } });
    });
    return () => {
      cancelAnimationFrame(id);
      ctl.abort();
      if (abortRef.current === ctl) abortRef.current = null;
    };
  }, [target]);

  // @node: F17.3 Loading A (to Screen 4) walks in from the left edge; Loading B from the right, as Screen 2.
  useStreetStage({ root: rootRef, stage: stageRef, shadow: shadowRef, host: hostRef, bg: bgRef }, live, { minStandMs: 0, enterFrom: target === 4 ? 'left' : 'right' });

  function back() {
    abortRef.current?.abort();
    releaseScreen(target);
    dialogRef.current?.close();
    shellActions.loadingBack();
  }

  const problems = prep.skipped;
  const hashLabel = problems > 0 ? `Open loading progress: ${problems} ${problems === 1 ? 'problem' : 'problems'}` : 'Open loading progress';
  const picture = SCREEN4_ASSETS.loadingBg;

  return (
    <div className={picture ? 's1 s2 ld' : 's1 s2 ld ld--plain'} ref={rootRef} data-screen={target}>
      <div className="s2-stage" ref={stageRef} aria-hidden="true">
        {picture && <img className="s2-bg" ref={bgRef} src={`${import.meta.env.BASE_URL}${picture}`} alt="" width={STREET_W} height={STREET_H} decoding="async" />}
      </div>
      <span className="s2-shadow" ref={shadowRef} aria-hidden="true" />
      {/* The shared WebGL canvas (class s2-warrior) is placed in here while this screen holds it. */}
      <div className="s2-warrior-host" ref={hostRef} aria-hidden="true" />

      <p className="s2-word">Loading</p>
      <div className="ld-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.finished} aria-valuetext={progressLine(prep)}>
        <span className="ld-bar__fill" style={{ transform: `scaleX(${progress.share.toFixed(3)})` }} />
      </div>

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
          <section className="screen loading" aria-labelledby="ld-heading">
            <h1 id="ld-heading">{label}</h1>
            <p className="ld-line">{progressLine(prep)}</p>
            {prep.parts.length > 0 && (
              <ol className="stages" aria-live="polite">
                {prep.parts.map((p) => (
                  <li key={p.id} data-part={p.id} data-status={p.status} className={p.status === 'skipped' ? 'problem' : undefined}>
                    {p.label}: {PART_TEXT[p.status]}
                    {p.reason && <span className="note"> ({p.reason})</span>}
                  </li>
                ))}
              </ol>
            )}
            <p>
              <button type="button" onClick={back}>
                Back
              </button>
            </p>
          </section>
        </div>
      </dialog>

      <div className="s2-dark" aria-hidden="true" />
    </div>
  );
}
