// @node: F1.7
// @node: F5.8 (Classify files is listed after Load source files and shows its own progress)
// @node: F10.7 (restore heading, Reset session, kept-session sentence)
// Loading progress. Every status shown here comes from real pipeline events held in the
// store. Counts appear only when both numbers are known, and there is no percentage
// anywhere. Phase 4 Screen 2 shows this inside the "#" pop-up over the street and passes
// `scenes`, which adds the real "Prepare scenes (X of Y parts)" step for the next screens.
import { useState } from 'react';
import { SAMPLES } from '../data/sampleRepos';
import { describeTarget, useStudioStore, type StageStatus } from '../store/useStudioStore';
import type { IngestStage } from '../types/contracts';
import type { SessionRecord } from '../store/sessionRecord';
import { KEPT_LINE, RestoreHeading } from './RestoreNotice';
import { ResetSessionButton } from './ResetSessionButton';
import type { PartStatus, PrepView } from '../three/scenePrep';

const STAGES: ReadonlyArray<{ id: IngestStage; label: string }> = [
  { id: 'resolving_ref', label: 'Resolve branch' },
  { id: 'fetching_tree', label: 'Fetch file tree' },
  { id: 'loading_sources', label: 'Load source files' },
  { id: 'classifying', label: 'Classify files' },
  { id: 'preparing_preview', label: 'Prepare preview' },
];

const STATUS_TEXT: Record<StageStatus, string> = {
  pending: 'pending',
  active: 'in progress',
  done: 'done',
  skipped: 'skipped',
  failed: 'failed',
  not_available: 'not available yet',
};

/** @node: F17.2 Also used by Loading A and B for their part lists. */
export const PART_TEXT: Record<PartStatus, string> = {
  pending: 'pending',
  active: 'in progress',
  done: 'ready',
  skipped: 'skipped',
};

/** Words for the Prepare scenes step: real part counts only. */
export function describeScenes(v: PrepView): string {
  if (v.total === 0) return 'nothing to prepare yet';
  const counts = `(${v.done} of ${v.total} parts${v.skipped ? `, ${v.skipped} skipped` : ''})`;
  if (v.status === 'done') return `done ${counts}`;
  if (v.status === 'active') return `in progress ${counts}`;
  return 'pending';
}

export function formatResetTime(iso: string | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleString();
}

export interface LoadingSceneProps {
  onCancel(): void;
  onRetry(): void;
  onSample(id: string): void;
  onBack(): void;
  /** Sub-phase 2G: set while a session restore is pending or has failed. */
  restore?: { record: SessionRecord; onReset(): void };
  /** Phase 4 Screen 2: preparation of the next screens' parts. Absent: not shown. */
  scenes?: PrepView;
}

export function LoadingScene({ onCancel, onRetry, onSample, onBack, restore, scenes }: LoadingSceneProps) {
  const ingestion = useStudioStore((s) => s.ingestion);
  const [sampleId, setSampleId] = useState<string>(SAMPLES[0]?.id ?? '');
  const target = ingestion.target;
  const running = ingestion.status === 'running';
  const failed = ingestion.status === 'failed';
  const resetTime = formatResetTime(ingestion.error?.resetAt);

  return (
    <main className="screen loading">
      {restore ? <RestoreHeading record={restore.record} /> : <h1>Loading repository</h1>}
      {!restore && target && (
        <p>
          {describeTarget(target)}
          {target.source === 'sample' ? ' (sample)' : ''}
        </p>
      )}

      {scenes && <h2 className="stages-heading">Analysing the repo</h2>}
      <ol className="stages" aria-live="polite">
        {STAGES.map(({ id, label }) => {
          const status = ingestion.stages[id];
          const detail = ingestion.stageDetails[id];
          const progress =
            id === 'loading_sources' && status === 'active'
              ? ingestion.progress && { loaded: ingestion.progress.loaded, total: ingestion.progress.total }
              : id === 'classifying' && status === 'active' && ingestion.classifyProgress
                ? { loaded: ingestion.classifyProgress.done, total: ingestion.classifyProgress.total }
                : undefined;
          return (
            <li key={id} data-stage={id} data-status={status}>
              <strong>{label}</strong>: {STATUS_TEXT[status]}
              {status === 'active' && !progress && ' ...'}
              {progress && ` (${progress.loaded} of ${progress.total} files)`}
              {detail && status !== 'active' && <span className="note"> {detail}</span>}
            </li>
          );
        })}
      </ol>

      {scenes && (
        <>
          <h2 className="stages-heading">Preparing the next screens</h2>
          <ol className="stages" aria-live="polite">
            <li data-stage="preparing_scenes" data-status={scenes.status === 'done' && scenes.total > 0 && scenes.skipped === scenes.total ? 'skipped' : scenes.status}>
              <strong>Prepare scenes</strong>: {describeScenes(scenes)}
            </li>
            {scenes.parts.map((p) => (
              <li key={p.id} data-part={p.id} data-status={p.status} className={p.status === 'skipped' ? 'problem' : undefined}>
                {p.label}: {PART_TEXT[p.status]}
                {p.reason && <span className="note"> ({p.reason})</span>}
              </li>
            ))}
          </ol>
        </>
      )}

      {ingestion.notices.length > 0 && (
        <ul className="notices" role="status">
          {ingestion.notices.map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {running && (
        <p>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          {restore && <> <ResetSessionButton onReset={restore.onReset} /></>}
        </p>
      )}

      {failed && ingestion.error && (
        <section className="error-panel" role="alert">
          <h2>Could not load the repository</h2>
          <p>
            <strong>{ingestion.error.code}</strong>: {ingestion.error.message}
          </p>
          {resetTime && <p>The rate limit resets at {resetTime}.</p>}
          {restore && <p>{KEPT_LINE}</p>}
          <p>
            <button type="button" onClick={onRetry}>
              Retry
            </button>{' '}
            {restore && <><ResetSessionButton onReset={restore.onReset} />{' '}</>}
            <button type="button" onClick={onBack}>
              Back to Start
            </button>
          </p>
          <p className="secondary">
            <label htmlFor="loading-sample">Use a sample repository instead</label>{' '}
            <select id="loading-sample" value={sampleId} onChange={(e) => setSampleId(e.target.value)}>
              {SAMPLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>{' '}
            <button type="button" onClick={() => onSample(sampleId)}>
              Use sample
            </button>
          </p>
        </section>
      )}
    </main>
  );
}
