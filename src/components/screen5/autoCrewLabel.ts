// @node: F17.11
// Phase 5 E4: the single Start/Stop icon on Screen 5 runs the crew fully automatic (Autopilot, Deep Audit, and the
// code-lines consent are all on from the first click; there is no picker). This module is pure: it only turns a
// `CrewRunState | null` into the one-line status text shown under the icon dock, and the icon's visual state
// (idle, running with the sweep ring, or done). No React, no store, no timers.
import type { CrewRunState } from '../../store/crewRunState';
import { currentItem } from '../../store/crewRunState';

export type AutoCrewVisual = 'idle' | 'running' | 'done';

/** Pure: which face the Start/Stop icon shows. `null` (no run yet, or a run from a previous area) reads as idle. */
export function autoCrewVisual(crew: CrewRunState | null): AutoCrewVisual {
  if (crew === null) return 'idle';
  if (crew.status === 'finished' || crew.status === 'stopped') return 'done';
  return 'running';
}

/** Pure: the one `.note` line under the dock. Mirrors CrewRunPanelView's StatusLine wording, without the countdown (no clock here). */
export function autoCrewStatusLine(crew: CrewRunState | null): string {
  if (crew === null) return 'Automatic crew: idle. Press the Start/Stop icon to run it.';
  switch (crew.status) {
    case 'measuring':
      return 'Measuring the preview…';
    case 'auditing': {
      const a = crew.audit;
      return a && a.chunksTotal > 0 ? `Auditing file ${Math.min(a.chunksDone + 1, a.chunksTotal)} of ${a.chunksTotal}…` : 'Auditing…';
    }
    case 'running': {
      const total = crew.items.length;
      if (total === 0) return 'Running.';
      const cur = currentItem(crew);
      const at = Math.min(crew.index + 1, total);
      return cur ? `Item ${at} of ${total}: ${cur.path}` : `Item ${at} of ${total}.`;
    }
    case 'waiting':
      return 'The free AI is busy. Retrying…';
    case 'paused_quota':
      return 'Paused: today\'s free AI limit was reached.';
    case 'stopped':
      return 'Stopped.';
    case 'finished': {
      const s = crew.summary;
      return s ? `Done: ${s.kept} kept, ${s.undone} undone, ${s.rejected} rejected, ${s.skipped} skipped.` : 'Done.';
    }
  }
}

/** Pure: is a crew run under way right now (so the icon shows Stop, not Start)? */
export function autoCrewActive(crew: CrewRunState | null): boolean {
  return crew !== null && crew.status !== 'stopped' && crew.status !== 'finished';
}
