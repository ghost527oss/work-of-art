// @node: F14.11
// "Resume run" (R17): after a refresh, once the repository is loaded, the saved work is restored, and a scan exists, the saved bookmark
// is checked. A bookmark that fits is OFFERED (the Run panel shows it); one that does not is removed and its plain reason is shown once.
// Nothing starts by itself: only `resume()` (a click) starts a run, with the same run id, in Review, and never resumes an AI request.
// This file never touches browser storage itself: it takes the bookmark port (runStorage.ts) as a dependency.
import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import { evaluateResume, type ResumeEvaluation, type ResumeOffer } from '../store/runResume';
import { browserRunPort, RUN_REASONS, type RunBookmarkPort } from '../store/runStorage';
import type { SessionStoreState } from '../store/sessionStore';
import { createStore, studioStore, type Store, type StudioState } from '../store/useStudioStore';
import { repoKeyOf } from '../store/workStorage';
import type { ActionResult, StartOptions } from './useCrewRun';
import { sessionStore } from './useSessionRestore';

/** What the Run panel reads: nothing, an offer to resume, or a plain reason the saved run was removed (shown once). */
export type ResumeUiState = { kind: 'none' } | ResumeOffer | { kind: 'refused'; reason: string };

export interface RunResumeDeps {
  studio: Store<StudioState>;
  session: Store<SessionStoreState>;
  bookmark: RunBookmarkPort;
  /** The crew run controller's `start`. */
  start(opts: StartOptions): Promise<ActionResult>;
  now(): number;
}

/** What the click brings: the Run panel's own code-lines consent tick. Nothing about consent is read from the saved run. */
export interface ResumeOptions { codeConsent: boolean }

export interface RunResumeController {
  ui: Store<ResumeUiState>;
  /**
   * Starts the resumed run (Review, same run id). Only after the offer; a click. `codeConsent` is the state of the Run panel's own
   * tick at the click (off after a refresh): the consent saved in the bookmark is only a hint and is never used.
   */
  resume(opts: ResumeOptions): Promise<ActionResult>;
  /** The user does not want the saved run: the bookmark is removed. */
  dismiss(): void;
  /** The refusal reason was read: hide it. */
  dismissNotice(): void;
  attach(): () => void;
  dispose(): void;
}

const NONE: ResumeUiState = { kind: 'none' };
const NO_OFFER: ActionResult = { ok: false, reason: 'No saved run is waiting.' };

export function createRunResumeController(deps: RunResumeDeps): RunResumeController {
  const { studio, session } = deps;
  const ui = createStore<ResumeUiState>(NONE);
  let offs: Array<() => void> = [];
  /** The snapshot the bookmark was already checked for (once per loaded project). */
  let handledFor: StudioState['snapshot'] = undefined;
  let resuming = false;

  const setUi = (next: ResumeUiState): void => { if (ui.getState() !== next) ui.setState(next); };

  /** `none` when nothing is saved; a stored record that cannot be read is a damaged one (refused). */
  function evaluate(snap: NonNullable<StudioState['snapshot']>, s: StudioState, scanReady: boolean, bookmark = deps.bookmark.load()): ResumeEvaluation {
    if (bookmark === null) return deps.bookmark.present() ? { kind: 'refused', reason: RUN_REASONS.damaged } : { kind: 'none' };
    return evaluateResume({ bookmark, repoKey: repoKeyOf(snap), work: s.work, scanReady, now: deps.now() });
  }

  function check(): void {
    const s = studio.getState();
    const snap = s.snapshot;
    if (!snap || s.experience !== 'studio') {
      // Back to Start or Reset: the offer for the old project goes away (the bookmark itself is not touched here).
      handledFor = undefined;
      if (ui.getState().kind === 'offer') setUi(NONE);
      return;
    }
    // A run of this page has begun (Start or Resume): the offer is over. The controller keeps its own bookmark.
    if (s.crewRun !== null && ui.getState().kind === 'offer') setUi(NONE);
    if (handledFor === snap) return;
    const restoring = session.getState().status;
    if (restoring === 'pending' || restoring === 'applying') return;
    // A finished scan of THIS project. The saved work is restored when the project appears (before any scan can finish).
    if (s.scan.status !== 'done' || !s.scan.result || s.scan.snapshotId !== snap.id) return;
    handledFor = snap;
    if (s.crewRun !== null) return;
    const ev = evaluate(snap, s, true);
    if (ev.kind === 'refused') deps.bookmark.clear();
    setUi(ev);
  }

  return {
    ui,
    async resume(opts) {
      const cur = ui.getState();
      if (cur.kind !== 'offer' || resuming) return NO_OFFER;
      const s = studio.getState();
      const snap = s.snapshot;
      if (!snap) return NO_OFFER;
      // Check again now: the History or the project may have changed since the offer was made.
      const bookmark = deps.bookmark.load();
      const ev = evaluate(snap, s, s.scan.status === 'done' && !!s.scan.result, bookmark);
      if (ev.kind !== 'offer' || bookmark === null) {
        if (ev.kind === 'refused') deps.bookmark.clear();
        setUi(ev);
        return { ok: false, reason: ev.kind === 'refused' ? ev.reason : NO_OFFER.reason };
      }
      resuming = true;
      try {
        const r = await deps.start({
          resumeFrom: { runId: bookmark.runId, remainingIds: [...bookmark.remaining], resumeAt: bookmark.resumeAt, deepAudit: bookmark.deepAudit },
          mode: 'review',
          deepAudit: false,
          codeConsent: opts.codeConsent === true,
        });
        if (r.ok) setUi(NONE);
        return r;
      } finally {
        resuming = false;
      }
    },
    dismiss() {
      if (ui.getState().kind !== 'offer') return;
      deps.bookmark.clear();
      setUi(NONE);
    },
    dismissNotice() {
      if (ui.getState().kind === 'refused') setUi(NONE);
    },
    attach() {
      for (const off of offs) off();
      offs = [studio.subscribe(check), session.subscribe(check)];
      check();
      return () => { for (const off of offs) off(); offs = []; };
    },
    dispose() { for (const off of offs) off(); offs = []; },
  };
}

export interface RunResumeActions {
  resume(opts: ResumeOptions): Promise<ActionResult>;
  dismiss(): void;
  dismissNotice(): void;
}

/**
 * Mount ONCE, in the same component as `useCrewRun`, and pass its `actions` (only `start` is used). The offer appears after a refresh
 * once a scan of the restored project exists, whichever screen is open.
 */
export function useRunResume(crew: { start(opts?: StartOptions): Promise<ActionResult> }): { state: ResumeUiState; actions: RunResumeActions } {
  const crewRef = useRef(crew);
  crewRef.current = crew;
  const controller = useMemo(() => createRunResumeController({
    studio: studioStore,
    session: sessionStore,
    bookmark: browserRunPort(),
    start: (opts) => crewRef.current.start(opts),
    now: () => Date.now(),
  }), []);
  useEffect(() => controller.attach(), [controller]);
  useEffect(() => () => controller.dispose(), [controller]);
  const state = useSyncExternalStore(controller.ui.subscribe, controller.ui.getState, controller.ui.getState);
  const actions = useMemo<RunResumeActions>(() => ({
    resume: (opts) => controller.resume(opts),
    dismiss: () => controller.dismiss(),
    dismissNotice: () => controller.dismissNotice(),
  }), [controller]);
  return { state, actions };
}
