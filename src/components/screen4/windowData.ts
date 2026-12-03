// @node: F17.4
// The numbers the four windows show: bug counts per area (the Security set included) and the spiders per sill.
// Computed once per input change and kept in a one-entry cache, so Loading A's "Window data" part does the work
// before Screen 4 shows and the first render only reads it. Pure apart from that cache.
import { areaBugCounts, spiderCounts } from '../../engine/areaBugs';
import { mergedFindings } from '../../engine/scanView';
import { applyCorrections } from '../../engine/understandingView';
import type { AreaId } from '../../store/shellView';
import { studioStore, type StudioState } from '../../store/useStudioStore';

export interface WindowData {
  bugs: Record<AreaId, number>;
  spiders: Record<AreaId, number>;
}

let cache: { keys: readonly unknown[]; data: WindowData } | null = null;

function keysOf(s: StudioState): readonly unknown[] {
  return [s.scan.result, s.preview.layout, s.audit.aiFindings, s.understanding.result, s.understanding.corrections];
}

export function windowData(s: StudioState): WindowData {
  const keys = keysOf(s);
  if (cache && cache.keys.length === keys.length && cache.keys.every((k, i) => k === keys[i])) return cache.data;
  const files = s.understanding.result ? applyCorrections(s.understanding.result, s.understanding.corrections) : [];
  const bugs = areaBugCounts(mergedFindings(s), files);
  const data = { bugs, spiders: spiderCounts(bugs) };
  cache = { keys, data };
  return data;
}

/** Loading A's "Window data" part. */
export function prepareWindowData(): void {
  windowData(studioStore.getState());
}

/** Tests: forget the cached entry. */
export function clearWindowData(): void {
  cache = null;
}
