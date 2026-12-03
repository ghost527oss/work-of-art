// @node: F17.2
// Pure helpers for Loading A and B: which screen is loading, what to free first, and the progress bar's
// share. The share counts real parts only (done or skipped out of the total) and never moves backward.
import type { PrepScreen, PrepView } from '../../three/scenePrep';
import type { LoadTarget } from '../../store/shellView';

/** Screen 4 for Skeleton Crew, Screen 5 for a domain. */
export function screenOf(to: LoadTarget): 4 | 5 {
  return to.screen === 'skeleton' ? 4 : 5;
}

/** The screens whose decoded parts are freed before the target is prepared (R2.6). */
export function screensToFree(target: 4 | 5): PrepScreen[] {
  return ([3, 4, 5] as const).filter((s) => s !== target);
}

export interface Progress {
  /** 0..1, never lower than `highest`. */
  share: number;
  finished: number;
  total: number;
}

/** The bar's value: finished parts over all parts. Full when there are no parts. Never below `highest`. */
export function progressShare(view: PrepView, highest = 0): Progress {
  const total = view.total;
  const finished = Math.min(view.done, total);
  const raw = total === 0 ? (view.status === 'done' ? 1 : 0) : finished / total;
  return { share: Math.max(highest, Math.min(1, raw)), finished, total };
}

/** One plain line for the pop-up. */
export function progressLine(view: PrepView): string {
  if (view.status === 'done' && view.total === 0) return 'Nothing to load for this screen yet.';
  if (view.total === 0) return 'Getting ready.';
  const skipped = view.skipped ? `, ${view.skipped} skipped` : '';
  return `${view.done - view.skipped} of ${view.total} parts ready${skipped}.`;
}
