// @node: F16.2
// One icon in the lava bar that starts or stops, and shows progress. Idle: a play shape ("Start").
// While a run is going: a square ("Stop") inside a ring that fills with the steps done. While only an AI
// answer is pending: a short turning arc. Click starts the practice run or stops whatever is running.
import { IconButton } from './IconButton';

export interface ToggleRun {
  kind?: 'practice' | 'crew';
  status: 'running' | 'paused' | 'awaiting_decision' | 'stopped' | 'finished';
  position: number;
  total: number;
}

export interface ToggleView {
  action: 'start' | 'stop';
  icon: 'play' | 'stop';
  label: string;
  hint: string;
  /** 0..1 for a run with steps, 'spin' while only an AI answer is pending, null when idle. */
  progress: number | 'spin' | null;
  disabled: boolean;
}

const ACTIVE = new Set(['running', 'paused', 'awaiting_decision']);

/** What the toggle shows and does, from the run and the AI request state. Pure. */
export function startStopView(run: ToggleRun | null, aiPending: boolean, available: boolean): ToggleView {
  if (run && ACTIVE.has(run.status)) {
    const total = Math.max(0, Math.floor(run.total));
    const done = Math.max(0, Math.min(total, Math.floor(run.position)));
    const where = total > 0 ? `, ${done} of ${total}` : '';
    const state = run.status === 'paused' ? 'Paused' : run.status === 'awaiting_decision' ? 'Waiting for you' : 'Running';
    return { action: 'stop', icon: 'stop', label: 'Stop', hint: `Stop. ${state}${where}`, progress: total > 0 ? done / total : 'spin', disabled: !available };
  }
  if (aiPending) return { action: 'stop', icon: 'stop', label: 'Stop', hint: 'Stop. The AI is answering', progress: 'spin', disabled: !available };
  return { action: 'start', icon: 'play', label: 'Start', hint: 'Start', progress: null, disabled: !available };
}

const R = 21;
const C = 2 * Math.PI * R;

export function ProgressRing({ progress }: { progress: number | 'spin' }) {
  const dash = progress === 'spin' ? C * 0.22 : Math.max(0.001, Math.min(1, progress)) * C;
  return (
    <svg className={progress === 'spin' ? 's3-ring s3-ring-spin' : 's3-ring'} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle cx="24" cy="24" r={R} fill="none" stroke="currentColor" strokeOpacity="0.22" strokeWidth="3" />
      <circle cx="24" cy="24" r={R} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${dash.toFixed(2)} ${C.toFixed(2)}`} transform="rotate(-90 24 24)" />
    </svg>
  );
}

export function StartStopToggle({ view, onStart, onStop }: { view: ToggleView; onStart(): void; onStop(): void }) {
  return (
    <IconButton
      icon={view.icon}
      label={view.label}
      hint={view.hint}
      size="lg"
      className={view.action === 'stop' ? 's3-toggle is-running' : 's3-toggle'}
      disabled={view.disabled}
      data-toggle={view.action}
      overlay={view.progress !== null ? <ProgressRing progress={view.progress} /> : undefined}
      onClick={() => (view.action === 'start' ? onStart() : onStop())}
    />
  );
}
