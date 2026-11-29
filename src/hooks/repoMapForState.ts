// @node: F13.5
// Builds the lazy Repo Map builder from the Studio state: the loaded project, the understanding result (with the user's corrections),
// and the practice copy. Returns null when no project scan exists yet. Pure given its arguments; reads no clock or storage.
import { applyCorrections } from '../engine/understandingView';
import { buildRepoMapFor } from '../engine/repoMap/fromSnapshot';
import type { RepoMapResult } from '../engine/repoMap/buildRepoMap';
import type { StudioState } from '../store/useStudioStore';

export type RepoMapBuilder = (focus: readonly string[]) => RepoMapResult;

export function repoMapBuilderFor(state: StudioState, contentOf: (path: string) => string | undefined): RepoMapBuilder | null {
  const snapshot = state.snapshot;
  const u = state.understanding;
  if (!snapshot || !u.result) return null;
  const result = u.result;
  const files = applyCorrections(result, u.corrections);
  return (focus) => buildRepoMapFor(snapshot, files, result.edges, focus, contentOf);
}
