// @node: F13.4
// The one place that turns PatchBay's loaded project and its understanding result into the map builder's plain input.
// Ignored files (for example node_modules) are left out. Text comes from the practice copy through `contentOf`.
import type { RepoSnapshot } from '../../types/contracts';
import type { Edge, FileUnderstanding } from '../understandTypes';
import { buildRepoMap, type RepoMapInput, type RepoMapResult } from './buildRepoMap';

export function repoMapInputFor(
  snapshot: RepoSnapshot,
  files: readonly FileUnderstanding[],
  edges: readonly Edge[],
  focus: readonly string[],
  contentOf?: (path: string) => string | undefined,
): RepoMapInput {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const mapFiles = snapshot.files
    .filter((f) => byPath.get(f.path)?.ignored !== true)
    .map((f) => ({
      path: f.path,
      labels: byPath.get(f.path)?.labels ?? f.classifications,
      read: f.loadStatus === 'loaded' && !f.truncated,
    }));
  const text = contentOf ?? ((p: string): string | undefined => snapshot.files.find((f) => f.path === p)?.content);
  return { files: mapFiles, edges, focus, contentOf: text };
}

export function buildRepoMapFor(
  snapshot: RepoSnapshot,
  files: readonly FileUnderstanding[],
  edges: readonly Edge[],
  focus: readonly string[],
  contentOf?: (path: string) => string | undefined,
): RepoMapResult {
  return buildRepoMap(repoMapInputFor(snapshot, files, edges, focus, contentOf));
}
