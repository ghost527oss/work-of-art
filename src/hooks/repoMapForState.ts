// @node: F13.5
// Builds the lazy Repo Map builder from the Studio state: the loaded project, the understanding result (with the user's corrections),
// and the practice copy. Returns null when no project scan exists yet. Pure given its arguments; reads no clock or storage.
import { applyCorrections } from '../engine/understandingView';
import { practiceContent } from '../engine/practiceScript';
import { buildRepoMapFor } from '../engine/repoMap/fromSnapshot';
import type { RepoMapResult } from '../engine/repoMap/buildRepoMap';
import type { StudioState } from '../store/useStudioStore';

export type RepoMapBuilder = (focus: readonly string[]) => RepoMapResult;

/**
 * One small cache: the maps already built for the same project, the same understanding result, the same corrections, and the same
 * practice copy (the History list). A crew run asks for many maps, so the same focus is built once. Memory only; replaced as soon as
 * any of those four things changes, and never holds more than `MAX_FOCUS` maps.
 */
const MAX_FOCUS = 16;
let memo: { snapshot: unknown; result: unknown; corrections: unknown; applied: unknown; byFocus: Map<string, RepoMapResult> } | null = null;

/**
 * `contentOf` omitted: the text is the practice copy of `state` itself, and the maps are remembered (see above).
 * `contentOf` given (a test, or a caller with its own text): nothing is remembered, so a map can never be stale.
 */
export function repoMapBuilderFor(state: StudioState, contentOf?: (path: string) => string | undefined): RepoMapBuilder | null {
  const snapshot = state.snapshot;
  const u = state.understanding;
  if (!snapshot || !u.result) return null;
  const result = u.result;
  const files = applyCorrections(result, u.corrections);
  if (contentOf !== undefined) return (focus) => buildRepoMapFor(snapshot, files, result.edges, focus, contentOf);
  const own = (p: string): string | undefined => practiceContent(snapshot, state.work.applied, p);
  return (focus) => {
    const same = memo !== null && memo.snapshot === snapshot && memo.result === result && memo.corrections === u.corrections && memo.applied === state.work.applied;
    if (!same) memo = { snapshot, result, corrections: u.corrections, applied: state.work.applied, byFocus: new Map() };
    const key = focus.join('\n');
    const hit = memo!.byFocus.get(key);
    if (hit) return hit;
    const made = buildRepoMapFor(snapshot, files, result.edges, focus, own);
    if (memo!.byFocus.size >= MAX_FOCUS) memo!.byFocus.clear();
    memo!.byFocus.set(key, made);
    return made;
  };
}

/** For tests only: forget the saved maps. */
export function resetRepoMapMemo(): void {
  memo = null;
}
