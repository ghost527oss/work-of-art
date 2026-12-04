// @node: F6.11
// @node: F14.12 (the Run panel, when the crew run controller is given)
// @node: F17.3 (the run controls that left Screen 4: shown on Screen 5, and still used by the older SkeletonCrewScreen)
// The crew run controls, unchanged, as one block: the scan status line (Cancel / Scan again), the area map with the
// links between areas, the worker slots with Start Crew, the first-live-request notice, the Run panel (Resume run,
// Review / Autopilot, the consent and Deep Audit ticks, Start crew run, Stop, Undo this run), and What was checked.
// `children` are drawn between the Run panel and What was checked (the older page puts its narration there).
// Starts the scan when shown (idempotent), as Screen 4 did.
import { useEffect, type ReactNode } from 'react';
import { CHECK_COUNT } from '../engine/scanProject';
import { areaCounts, crewStartState, linksBetweenAreas, mergedFindings, workerSlots } from '../engine/scanView';
import { applyCorrections, summarize } from '../engine/understandingView';
import type { HarnessActions } from '../hooks/useHarness';
import { useLayout } from '../hooks/useLayout';
import { isScanStale, type ScanActions } from '../hooks/useScan';
import type { AreaId } from '../store/shellView';
import { studioStore, useStudioStore } from '../store/useStudioStore';
import { AreaMap } from './AreaMap';
import { CrewRunPanel, type CrewRunLive } from './CrewRunPanel';
import { WhatWasChecked } from './WhatWasChecked';
import { WorkerSlots } from './WorkerSlots';

export interface LiveCrewControls {
  harness: HarnessActions;
  scan: ScanActions;
  /** 3B-3: the crew run controller and Resume run, mounted once in App. When absent the Run panel is not shown. */
  crew?: CrewRunLive;
  /** The first-live-request notice (A14 gate fix), shown above the Run panel while a crew AI request waits for it. */
  notice?: ReactNode;
}

/** Runs the `undo run` command and returns what it said (the plain refusal reason, or the result), so the Run panel can show it inline. */
export function undoThisRun(harness: HarnessActions): { ok: boolean; text: string } | null {
  const lastId = () => studioStore.getState().work.chat.at(-1)?.id ?? 0;
  const before = lastId();
  harness.run('undo', 'run');
  const line = studioStore.getState().work.chat.at(-1);
  return line && line.id !== before && line.command === 'undo run' ? { ok: line.ok, text: line.reply } : null;
}

export interface CrewControlsProps {
  live: LiveCrewControls;
  onOpenArea(area: AreaId): void;
  children?: ReactNode;
}

export function CrewControls({ live, onOpenArea, children }: CrewControlsProps) {
  const state = useStudioStore((s) => s);
  const selfEditing = useLayout((l) => l.openPanel === 'edit');
  const understanding = state.understanding;
  useEffect(() => {
    live.scan.ensure();
  }, [live.scan, understanding.status, state.snapshot?.id]);
  const scan = state.scan;
  const result = scan.result;
  const stale = isScanStale(state);
  const files = understanding.result ? applyCorrections(understanding.result, understanding.corrections) : [];
  const sum = summarize(files);
  const merged = mergedFindings(state);
  const counts = areaCounts(merged);
  const start = crewStartState(state, selfEditing);
  const line =
    scan.status === 'running' ? <p role="status">Scanning {scan.progress?.done ?? 0} of {scan.progress?.total ?? 0} files. <button type="button" onClick={live.scan.cancel}>Cancel</button></p>
    : scan.status === 'failed' ? <p role="alert">Scan failed: {scan.error ?? 'unknown problem'} <button type="button" onClick={live.scan.run}>Scan again</button></p>
    : understanding.status !== 'done' ? <p>Project understanding is not ready, so the scan cannot start.</p>
    : scan.status === 'done' && result ? (
      <p>{stale ? 'Out of date: labels changed. ' : `Scan is up to date: ${merged.length} findings from ${CHECK_COUNT} checks over ${result.coverage.filesScanned} files. `}
        {stale && <button type="button" onClick={live.scan.run}>Scan again</button>}</p>)
    : <p>Scan was cancelled. <button type="button" onClick={live.scan.run}>Scan again</button></p>;
  return (
    <>
      {line}
      {result?.partial && <p className="partial">Partial result: {result.partialReasons.join(' ')}</p>}
      <AreaMap
        counts={counts.byArea}
        files={{ frontend: sum.areas[0]!.count, backend: sum.areas[1]!.count, api_data: sum.areas[2]!.count, security: null }}
        links={understanding.result ? linksBetweenAreas(understanding.result, files) : []}
        helpers={sum.helpers.map((h) => ({ name: h.name, count: h.count }))}
        scanDone={scan.status === 'done'}
        onOpen={onOpenArea}
      />
      <WorkerSlots slots={workerSlots(state)} start={start} onStart={() => live.harness.run('start', 'crew')} />
      {live.notice}
      {live.crew && (
        <CrewRunPanel
          crew={live.crew}
          startState={start}
          canUndoRun={state.work.applied.some((e) => e.runId !== undefined)}
          onStop={live.harness.stop}
          onUndoRun={() => undoThisRun(live.harness)}
        />
      )}
      {children}
      {result && <WhatWasChecked result={result} />}
    </>
  );
}
