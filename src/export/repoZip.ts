// @node: F16.11
// The whole updated repository as a .zip: every file PatchBay loaded, with the session's changes applied (the
// practice copy), the loaded pictures, and a PATCHBAY_NOT_INCLUDED.txt that lists every file that could not be
// included (never fetched, too large, skipped, or only partly read), so the user knows what to copy from their
// own checkout before committing.
import { practiceContent, type AppliedDiff } from '../engine/practiceScript';
import { buildProjectView } from '../project/projectModel';
import type { RepoSnapshot } from '../types/contracts';
import { base64Bytes, buildZip, type ZipEntry, type ZipResult } from './zipWriter';

export const NOT_INCLUDED_NAME = 'PATCHBAY_NOT_INCLUDED.txt';

export function repoZipName(snapshot: RepoSnapshot): string {
  const base = (snapshot.source === 'sample' ? snapshot.name : snapshot.name).replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 80) || 'repository';
  return `${base}-updated.zip`;
}

export interface RepoZip { result: ZipResult; included: number; notIncluded: string[]; changed: number }

export function buildRepoZip(snapshot: RepoSnapshot, applied: readonly AppliedDiff[], when = new Date()): RepoZip {
  const enc = new TextEncoder();
  const root = repoZipName(snapshot).replace(/-updated\.zip$/, '');
  const entries: ZipEntry[] = [];
  const changedPaths = new Set(applied.map((a) => (a as { path?: string }).path).filter((p): p is string => typeof p === 'string'));
  const partial = new Set<string>();
  for (const f of snapshot.files) {
    if (typeof f.content !== 'string') continue;
    const text = practiceContent(snapshot, applied, f.path) ?? f.content;
    if (f.truncated) partial.add(f.path);
    entries.push({ name: `${root}/${f.path}`, data: enc.encode(text) });
  }
  for (const m of snapshot.media ?? []) {
    const bytes = base64Bytes(m.base64);
    if (bytes) entries.push({ name: `${root}/${m.path}`, data: bytes });
  }
  const view = buildProjectView(snapshot);
  const included = new Set(entries.map((e) => e.name.slice(root.length + 1)));
  const notIncluded = view.missed.filter((m) => !included.has(m.path) || partial.has(m.path)).map((m) => `${m.path}: ${m.reason} (missed ${m.where})`);
  for (const p of partial) if (!notIncluded.some((l) => l.startsWith(`${p}:`))) notIncluded.push(`${p}: only the first part was loaded, so this copy is cut short`);
  const head = [
    `PatchBay export of ${snapshot.source === 'sample' ? snapshot.name : `${snapshot.owner}/${snapshot.name}`} at ${snapshot.ref}`,
    `Made ${when.toISOString()}. ${entries.length} files included, ${changedPaths.size} changed in this session.`,
    notIncluded.length ? 'These files are NOT in this zip (or are cut short). Keep your own copies of them when you commit:' : 'Every file of the repository is in this zip.',
    '',
  ];
  entries.push({ name: `${root}/${NOT_INCLUDED_NAME}`, data: enc.encode(`${[...head, ...notIncluded].join('\n')}\n`) });
  return { result: buildZip(entries, when), included: entries.length - 1, notIncluded, changed: changedPaths.size };
}
