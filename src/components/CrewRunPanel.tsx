// @node: F14.12
// @node: F13.7 (the Design upgrade select)
// The Run panel of the Skeleton Crew screen (3B-3, R13): Start, the Deep Audit and code-lines ticks, Autopilot with its confirmation,
// Resume run, the status line for every run status, the queue, Apply and Not now, Stop, Undo this run, Continue, and the summary.
// Black and white wireframe: plain labelled buttons, ticks, and text. No icons, no colours, no motion. A countdown is text that
// changes once per second.
// Privacy: only fixed phrases (run notes, queue notes), file paths, line numbers, and counts are shown. AI text (titles, notes,
// quotes) is NEVER rendered here; it appears only in the finding detail, labelled "Possible (AI)".
// Structure: `CrewRunPanelView` is a pure view (no hooks), `createPanelHandlers` holds the button logic (no React), and
// `CrewRunPanel` is the thin container that keeps the small local state and reads the controller. Tests drive the first two.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { RUN_CONSENT_LABEL, type CrewItem } from '../engine/crewQueue';
import type { CrewRunActions, CrewRunUi } from '../hooks/useCrewRun';
import type { ResumeUiState, RunResumeActions } from '../hooks/useRunResume';
import { CREW_NOTES, currentItem, type CrewRunState } from '../store/crewRunState';
import { offerLine, RESUME_CONSENT_HINT } from '../store/runResume';
import type { Store } from '../store/useStudioStore';
import { CrewRunSummary, ORIGIN_LABEL } from './CrewRunSummary';
import { DesignUpgradePick } from './DesignUpgradePick';
import { DESIGN_SKILL_ID } from '../skillbook/scanSkills';

// ---------------------------------------------------------------------------
// Fixed text
// ---------------------------------------------------------------------------

export const RUN_TEXT = {
  heading: 'Crew run',
  intro: 'Start works through the findings: free code fixes first, then free visual fixes, then AI fixes. You approve each change unless Autopilot is on. Only your practice copy changes. Nothing is pushed to GitHub.',
  start: 'Start crew run',
  stop: 'Stop',
  undoRun: 'Undo this run',
  proceed: 'Continue',
  apply: 'Apply',
  notNow: 'Not now',
  resumeRun: 'Resume run',
  dismiss: 'Dismiss',
  deepAudit: 'Deep Audit',
  deepAuditConsent: 'Deep Audit sends short, redacted parts of up to 12 files to the free AI to look for possible logic bugs. It never changes your files.',
  consentLabel: RUN_CONSENT_LABEL,
  consentNote: 'Deep Audit and AI fixes send short, redacted code lines to the free AI. Without this tick nothing is sent.',
  deepAuditNeedsConsent: `Tick '${RUN_CONSENT_LABEL}' to allow the Deep Audit.`,
  autopilot: 'Autopilot',
  autopilotConfirm: 'PatchBay will apply changes to your practice copy by itself. Each change is re-checked and undone if it did not help. Nothing is pushed to GitHub.',
  autopilotTurnOn: 'Turn on Autopilot',
  autopilotTurnOff: 'Turn off',
  autopilotCancel: 'Cancel',
  autopilotOnText: 'Autopilot is on.',
  autopilotChosenText: 'Autopilot is on for the next run.',
  idle: 'No run yet. Press Start crew run.',
  measuring: 'Measuring the preview…',
  running: 'Running.',
  waiting: 'The free AI is busy.',
  quota: CREW_NOTES.quotaPaused,
  stopped: 'Stopped.',
  finished: 'Finished.',
  empty: 'Nothing to work on.',
  current: 'Current',
  nextUp: 'Waiting for its turn.',
} as const;

export const DESIGN_ROW_LABEL = 'Design upgrade';
const STAGE_LABEL = { fix: 'Free code fix', recipe: 'Free visual fix', ai: 'AI fix' } as const;
const STATUS_LABEL: Record<CrewItem['status'], string> = {
  queued: 'queued', working: 'working', waiting: 'waiting', kept: 'kept', undone: 'undone', rejected: 'rejected', skipped: 'skipped', failed: 'failed',
};

const isOver = (c: CrewRunState | null): boolean => c === null || c.status === 'stopped' || c.status === 'finished';

// ---------------------------------------------------------------------------
// The countdown: text that changes once per second, computed from `resumeAt` and the clock (a sleeping tab is right on return)
// ---------------------------------------------------------------------------

export function secondsLeft(resumeAt: number, nowMs: number): number {
  return Math.max(0, Math.ceil((resumeAt - nowMs) / 1000));
}

export interface CountdownTimers {
  now(): number;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(handle: unknown): void;
}

/** Calls `onTick(secondsLeft)` once per second until it reaches 0. The returned function clears the interval (safe to call twice). */
export function startCountdown(timers: CountdownTimers, resumeAt: number, onTick: (seconds: number) => void): () => void {
  let handle: unknown = null;
  const stop = (): void => {
    if (handle === null) return;
    timers.clearInterval(handle);
    handle = null;
  };
  handle = timers.setInterval(() => {
    const n = secondsLeft(resumeAt, timers.now());
    onTick(n);
    if (n <= 0) stop();
  }, CREW_RUN_LIMITS.countdownTickMs);
  return stop;
}

const realTimers = (now: () => number): CountdownTimers => ({
  now,
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
});

/** The number of seconds left, as text. The interval is cleared when this unmounts or `resumeAt` changes. */
export function Countdown({ resumeAt, now = Date.now }: { resumeAt: number; now?: () => number }) {
  const [seconds, setSeconds] = useState(() => secondsLeft(resumeAt, now()));
  useEffect(() => {
    setSeconds(secondsLeft(resumeAt, now()));
    return startCountdown(realTimers(now), resumeAt, setSeconds);
  }, [resumeAt, now]);
  return <>{String(seconds)}</>;
}

// ---------------------------------------------------------------------------
// Local state and the button logic (no React)
// ---------------------------------------------------------------------------

export interface PanelLocal {
  /** The Deep Audit tick (off by default; only possible with the consent tick). */
  deepAudit: boolean;
  /** The code-lines consent tick (off by default; never saved). */
  consent: boolean;
  /** The inline Autopilot confirmation is open. */
  confirming: boolean;
  /** Autopilot was confirmed before Start, so the next run starts in Autopilot. Never remembered after that run starts. */
  autopilotChosen: boolean;
  /** 3B-2: the chosen template id for the Design upgrade, or '' for none. Never remembered after the run starts. */
  design?: string;
  /** A plain reason a start, a mode change, or a resume was refused. */
  notice: string | null;
  /** The result of the last Undo this run click. */
  undoNote: { ok: boolean; text: string } | null;
}

export const INITIAL_LOCAL: PanelLocal = { deepAudit: false, consent: false, confirming: false, autopilotChosen: false, notice: null, undoNote: null };

export interface PanelHandlers {
  toggleDeepAudit(): void;
  toggleConsent(): void;
  setDesign(templateId: string): void;
  askAutopilot(): void;
  confirmAutopilot(): void;
  cancelAutopilot(): void;
  turnOffAutopilot(): void;
  start(): Promise<void>;
  stop(): void;
  undoRun(): void;
  applyRecipe(itemId: string): void;
  rejectRecipe(itemId: string): void;
  continueRun(): void;
  resume(): Promise<void>;
  dismissResume(): void;
  dismissNotice(): void;
}

export interface PanelHandlerDeps {
  crew: Pick<CrewRunActions, 'start' | 'setMode' | 'applyRecipe' | 'rejectRecipe' | 'continueAfterQuota'>;
  resume: RunResumeActions;
  getLocal(): PanelLocal;
  setLocal(next: PanelLocal): void;
  /** The crew run now, or null. */
  getCrew(): CrewRunState | null;
  /** The Stop path of the Stop bar (the harness `stop`). */
  onStop(): void;
  /** The `undo run` command path: returns what the command said (a refusal reason or the result), or null. */
  onUndoRun(): { ok: boolean; text: string } | null;
}

export function createPanelHandlers(deps: PanelHandlerDeps): PanelHandlers {
  const patch = (change: Partial<PanelLocal>): void => deps.setLocal({ ...deps.getLocal(), ...change });
  const runActive = (): boolean => !isOver(deps.getCrew());
  const report = (r: { ok: boolean; reason?: string }): void => { if (!r.ok && r.reason) patch({ notice: r.reason }); };
  return {
    toggleConsent() {
      const l = deps.getLocal();
      // Without the consent no code line may go to the AI, so the Deep Audit tick goes off with it.
      patch({ consent: !l.consent, deepAudit: l.consent ? false : l.deepAudit, design: l.consent ? '' : l.design });
    },
    setDesign(templateId) {
      const l = deps.getLocal();
      if (!l.consent) return;
      patch({ design: templateId });
    },
    toggleDeepAudit() {
      const l = deps.getLocal();
      if (!l.consent) return;
      patch({ deepAudit: !l.deepAudit });
    },
    askAutopilot() {
      const crew = deps.getCrew();
      if (deps.getLocal().autopilotChosen || (runActive() && crew?.mode === 'autopilot')) return;
      if (runActive() && crew?.autopilotCapReached) return;
      patch({ confirming: true, notice: null });
    },
    cancelAutopilot() {
      patch({ confirming: false });
    },
    confirmAutopilot() {
      if (!deps.getLocal().confirming) return;
      if (runActive()) {
        const r = deps.crew.setMode('autopilot', { confirmed: true });
        patch({ confirming: false, notice: r.ok ? null : (r.reason ?? null) });
        return;
      }
      patch({ confirming: false, autopilotChosen: true, notice: null });
    },
    turnOffAutopilot() {
      if (runActive()) report(deps.crew.setMode('review'));
      patch({ autopilotChosen: false, confirming: false });
    },
    async start() {
      const l = deps.getLocal();
      const consent = l.consent;
      const r = await deps.crew.start({
        mode: l.autopilotChosen ? 'autopilot' : 'review',
        ...(l.autopilotChosen ? { confirmed: true } : {}),
        deepAudit: l.deepAudit && consent,
        codeConsent: consent,
        ...(consent && l.design ? { design: { templateId: l.design } } : {}),
      });
      // A started run forgets the Autopilot choice: it is never remembered between runs.
      patch(r.ok ? { notice: null, undoNote: null, autopilotChosen: false, confirming: false, design: '' } : { notice: r.reason ?? 'The run could not start.' });
    },
    stop() {
      deps.onStop();
    },
    undoRun() {
      patch({ undoNote: deps.onUndoRun() });
    },
    applyRecipe(itemId) {
      report(deps.crew.applyRecipe(itemId));
    },
    rejectRecipe(itemId) {
      report(deps.crew.rejectRecipe(itemId));
    },
    continueRun() {
      report(deps.crew.continueAfterQuota());
    },
    async resume() {
      // The consent comes from this panel's own tick (off after a refresh), never from the saved run.
      report(await deps.resume.resume({ codeConsent: deps.getLocal().consent }));
    },
    dismissResume() {
      deps.resume.dismiss();
    },
    dismissNotice() {
      deps.resume.dismissNotice();
      patch({ notice: null });
    },
  };
}

// ---------------------------------------------------------------------------
// The pure view
// ---------------------------------------------------------------------------

export interface CrewRunPanelViewProps {
  crew: CrewRunState | null;
  /** A fixed sentence about why the last run stopped (from the controller), or null. */
  stopReason: string | null;
  /** The id of the recipe item that waits for Apply, or null. */
  recipeWaiting: string | null;
  startState: { enabled: boolean; reason: string | null };
  /** History holds at least one change made by a run. */
  canUndoRun: boolean;
  resume: ResumeUiState;
  local: PanelLocal;
  on: PanelHandlers;
  /** The clock for the countdown (tests pass a fake). */
  now?: () => number;
}

function StatusLine({ crew, stopReason, now }: { crew: CrewRunState | null; stopReason: string | null; now?: () => number }) {
  if (crew === null) return <p role="status" className="run-status">{RUN_TEXT.idle}</p>;
  switch (crew.status) {
    case 'measuring':
      return <p role="status" className="run-status">{RUN_TEXT.measuring}</p>;
    case 'auditing': {
      const a = crew.audit;
      const text = a && a.chunksTotal > 0 ? `Auditing file ${Math.min(a.chunksDone + 1, a.chunksTotal)} of ${a.chunksTotal}…` : 'Auditing…';
      return <p role="status" className="run-status">{text}</p>;
    }
    case 'running': {
      const total = crew.items.length;
      return <p role="status" className="run-status">{total === 0 ? RUN_TEXT.running : `${RUN_TEXT.running} Item ${Math.min(crew.index + 1, total)} of ${total}.`}</p>;
    }
    case 'waiting':
      return (
        <p role="status" className="run-status">
          {`${RUN_TEXT.waiting} Retrying in `}
          {crew.resumeAt !== null ? <Countdown resumeAt={crew.resumeAt} now={now} /> : '0'}
          {' s.'}
        </p>
      );
    case 'paused_quota':
      return <p role="status" className="run-status">{RUN_TEXT.quota}</p>;
    case 'stopped':
      return <p role="status" className="run-status">{`${RUN_TEXT.stopped}${stopReason ? ` ${stopReason}` : ''}`}</p>;
    case 'finished':
      return <p role="status" className="run-status">{RUN_TEXT.finished}</p>;
  }
}

function QueueRow({ item, current, recipeWaiting, on }: { item: CrewItem; current: boolean; recipeWaiting: string | null; on: PanelHandlers }) {
  return (
    <li className={current ? 'run-row run-current-row' : 'run-row'}>
      {current && <strong className="run-current">{RUN_TEXT.current}</strong>}{current && ' '}
      {item.skillId === DESIGN_SKILL_ID ? (
        // 3B-2: the Design upgrade is not a finding of the page: it is named plainly and has no "measured" or "found" label.
        <>
          <span>{`${DESIGN_ROW_LABEL}. `}</span>
          <code>{item.path}</code>
          <span>{`. Status: ${STATUS_LABEL[item.status]}. ${item.note}`}</span>
        </>
      ) : (
        <>
          <span>{`${STAGE_LABEL[item.stage]}. `}</span>
          <code>{item.path}</code>
          <span>{`, line ${item.line}. `}</span>
          {item.origin === 'ai' ? <strong>{ORIGIN_LABEL.ai}</strong> : <span>{ORIGIN_LABEL[item.origin]}</span>}
          <span>{`. Status: ${STATUS_LABEL[item.status]}. ${item.note}`}</span>
        </>
      )}
      {recipeWaiting === item.id && (
        <span className="button-row">
          {' '}
          <button type="button" aria-label={`Apply the visual fix to ${item.path}`} onClick={() => on.applyRecipe(item.id)}>{RUN_TEXT.apply}</button>{' '}
          <button type="button" aria-label={`Not now: skip the visual fix to ${item.path}`} onClick={() => on.rejectRecipe(item.id)}>{RUN_TEXT.notNow}</button>
        </span>
      )}
    </li>
  );
}

export function CrewRunPanelView({ crew, stopReason, recipeWaiting, startState, canUndoRun, resume, local, on, now }: CrewRunPanelViewProps) {
  const active = !isOver(crew);
  const autopilotOn = active ? crew?.mode === 'autopilot' : local.autopilotChosen;
  const cur = crew && active ? currentItem(crew) : undefined;
  const queueShown = crew !== null && crew.status !== 'measuring' && crew.status !== 'auditing';
  const capped = crew?.autopilotCapReached === true;
  const canStart = startState.enabled && !active;
  return (
    <section className="run-panel" aria-labelledby="run-panel-heading">
      <h2 id="run-panel-heading">{RUN_TEXT.heading}</h2>
      <p className="note">{RUN_TEXT.intro}</p>

      {resume.kind === 'offer' && !active && (
        <div className="run-resume" role="group" aria-label="Resume run">
          <p>{offerLine(resume.left)}</p>
          {resume.codeConsent && !local.consent && <p className="note">{RESUME_CONSENT_HINT}</p>}
          <p className="button-row">
            <button type="button" onClick={() => void on.resume()}>{RUN_TEXT.resumeRun}</button>{' '}
            <button type="button" onClick={on.dismissResume}>{RUN_TEXT.dismiss}</button>
          </p>
        </div>
      )}
      {resume.kind === 'refused' && (
        <div className="run-resume" role="group" aria-label="Saved run">
          <p role="status">{resume.reason}</p>
          <p className="button-row"><button type="button" onClick={on.dismissNotice}>{RUN_TEXT.dismiss}</button></p>
        </div>
      )}

      <div className="run-controls">
        <label className="check">
          <input type="checkbox" checked={local.consent} disabled={active} onChange={on.toggleConsent} />{' '}
          {RUN_TEXT.consentLabel}
        </label>
        <p className="note">{RUN_TEXT.consentNote}</p>
        <label className="check">
          <input type="checkbox" checked={local.deepAudit} disabled={active || !local.consent} onChange={on.toggleDeepAudit} />{' '}
          {RUN_TEXT.deepAudit}
        </label>
        <p className="note">{RUN_TEXT.deepAuditConsent}</p>
        {!local.consent && <p className="note">{RUN_TEXT.deepAuditNeedsConsent}</p>}
        <DesignUpgradePick value={local.design ?? ''} disabled={active} consent={local.consent} onChange={on.setDesign} />

        <p className="run-autopilot">
          {autopilotOn ? (
            <>
              <strong>{active ? RUN_TEXT.autopilotOnText : RUN_TEXT.autopilotChosenText}</strong>{' '}
              <button type="button" onClick={on.turnOffAutopilot}>{RUN_TEXT.autopilotTurnOff}</button>
            </>
          ) : (
            <button type="button" role="switch" aria-checked={false} disabled={capped} onClick={on.askAutopilot}>{`${RUN_TEXT.autopilot}: off`}</button>
          )}
        </p>
        {local.confirming && !autopilotOn && (
          <div className="run-confirm" role="alertdialog" aria-label="Turn on Autopilot">
            <p>{RUN_TEXT.autopilotConfirm}</p>
            <p className="button-row">
              <button type="button" onClick={on.confirmAutopilot}>{RUN_TEXT.autopilotTurnOn}</button>{' '}
              <button type="button" onClick={on.cancelAutopilot}>{RUN_TEXT.autopilotCancel}</button>
            </p>
          </div>
        )}
        {capped && <p className="note">{CREW_NOTES.autopilotCap}</p>}

        <p className="button-row">
          <button type="button" disabled={!canStart} onClick={() => void on.start()}>{RUN_TEXT.start}</button>{' '}
          <button type="button" disabled={!active} onClick={on.stop}>{RUN_TEXT.stop}</button>{' '}
          <button type="button" disabled={!canUndoRun} onClick={on.undoRun}>{RUN_TEXT.undoRun}</button>
          {crew?.status === 'paused_quota' && <> <button type="button" onClick={on.continueRun}>{RUN_TEXT.proceed}</button></>}
        </p>
        {!canStart && !active && startState.reason && <p className="note">{startState.reason}</p>}
      </div>

      {local.notice && <p className="error" role="alert">{local.notice}</p>}
      {local.undoNote && <p role={local.undoNote.ok ? 'status' : 'alert'} className="run-undo-note">{local.undoNote.text}</p>}

      <StatusLine crew={crew} stopReason={stopReason} now={now} />
      {crew?.audit?.note && <p className="note">{crew.audit.note}</p>}
      {cur && <p className="run-now">{`${RUN_TEXT.current}: `}<code>{cur.path}</code>{`, line ${cur.line}. ${cur.note}`}</p>}

      {queueShown && crew.items.length === 0 && <p className="run-empty">{RUN_TEXT.empty}</p>}
      {queueShown && crew.items.length > 0 && (
        <ol className="run-queue" aria-label="Run queue">
          {crew.items.slice(0, 60).map((item, i) => (
            <QueueRow key={item.id} item={item} current={active && i === crew.index} recipeWaiting={recipeWaiting} on={on} />
          ))}
        </ol>
      )}

      {crew && crew.summary !== null && <CrewRunSummary crew={crew} />}
    </section>
  );
}

// ---------------------------------------------------------------------------
// The container
// ---------------------------------------------------------------------------

/** What the screen passes: the crew run hook result and the resume hook result (both mounted once, in App). */
export interface CrewRunLive {
  run: { actions: CrewRunActions; crewRun: CrewRunState | null; stopReason: string | null; ui: Store<CrewRunUi> };
  resume: { state: ResumeUiState; actions: RunResumeActions };
}

export interface CrewRunPanelProps {
  crew: CrewRunLive;
  startState: { enabled: boolean; reason: string | null };
  canUndoRun: boolean;
  onStop(): void;
  onUndoRun(): { ok: boolean; text: string } | null;
}

export function CrewRunPanel({ crew, startState, canUndoRun, onStop, onUndoRun }: CrewRunPanelProps) {
  const [local, setLocalState] = useState<PanelLocal>(INITIAL_LOCAL);
  const localRef = useRef(local);
  const latest = useRef({ crew, onStop, onUndoRun });
  latest.current = { crew, onStop, onUndoRun };
  const ui = crew.run.ui;
  const recipeWaiting = useSyncExternalStore(ui.subscribe, () => ui.getState().recipeWaiting, () => null);
  const on = useMemo(() => createPanelHandlers({
    crew: {
      start: (o) => latest.current.crew.run.actions.start(o),
      setMode: (m, o) => latest.current.crew.run.actions.setMode(m, o),
      applyRecipe: (id) => latest.current.crew.run.actions.applyRecipe(id),
      rejectRecipe: (id) => latest.current.crew.run.actions.rejectRecipe(id),
      continueAfterQuota: () => latest.current.crew.run.actions.continueAfterQuota(),
    },
    resume: {
      resume: (opts) => latest.current.crew.resume.actions.resume(opts),
      dismiss: () => latest.current.crew.resume.actions.dismiss(),
      dismissNotice: () => latest.current.crew.resume.actions.dismissNotice(),
    },
    getLocal: () => localRef.current,
    setLocal: (next) => { localRef.current = next; setLocalState(next); },
    getCrew: () => latest.current.crew.run.crewRun,
    onStop: () => latest.current.onStop(),
    onUndoRun: () => latest.current.onUndoRun(),
  }), []);
  return (
    <CrewRunPanelView
      crew={crew.run.crewRun}
      stopReason={crew.run.stopReason}
      recipeWaiting={recipeWaiting}
      startState={startState}
      canUndoRun={canUndoRun}
      resume={crew.resume.state}
      local={local}
      on={on}
    />
  );
}
