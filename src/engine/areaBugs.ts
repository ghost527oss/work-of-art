// @node: F17.4
// How many bugs each Screen 4 window shows, and how many burning spiders sit on its sill. Pure; reads only.
// A finding counts in every area it belongs to (its `areas`, as Screen 5 lists it). The Security window also counts
// every finding in a security-sensitive file (auth, login, env, configuration: config/securityMatch.ts). Each window
// counts a finding once.
import { isSecurityFile } from '../config/securityMatch';
import { SCREEN4_LIMITS } from '../config/screen4Limits';
import { AREAS, type AreaId } from '../store/shellView';
import type { Finding } from './scanFindingTypes';
import type { FileUnderstanding } from './understandTypes';

/** The files the Security window covers by name. */
export function securityPaths(files: readonly FileUnderstanding[]): Set<string> {
  return new Set(files.filter((f) => isSecurityFile(f.path, f.labels)).map((f) => f.path));
}

/** Ids of the findings the Security window covers: tagged security, or in a security-sensitive file. */
export function securityFindingIds(findings: readonly Finding[], files: readonly FileUnderstanding[]): Set<string> {
  const paths = securityPaths(files);
  const ids = new Set<string>();
  for (const f of findings) if (f.areas.includes('security') || isSecurityFile(f.path) || paths.has(f.path)) ids.add(f.id);
  return ids;
}

/**
 * @node: F17.10 Every window each finding counts in (the same rule as the counts): its own areas, plus Security for a
 * finding in a security-sensitive file. The crew run reads it to skip the items of a stopped window.
 */
export function windowsOfFindings(findings: readonly Finding[], files: readonly FileUnderstanding[]): Map<string, ReadonlySet<AreaId>> {
  const sec = securityFindingIds(findings, files);
  const out = new Map<string, ReadonlySet<AreaId>>();
  for (const f of findings) {
    const set = new Set<AreaId>(f.areas);
    if (sec.has(f.id)) set.add('security');
    out.set(f.id, set);
  }
  return out;
}

/** The findings of the given areas (each once). */
export function findingsInAreas(findings: readonly Finding[], areas: readonly AreaId[], files: readonly FileUnderstanding[]): Finding[] {
  const want = new Set(areas);
  const sec = want.has('security') ? securityFindingIds(findings, files) : null;
  return findings.filter((f) => f.areas.some((a) => want.has(a)) || (sec?.has(f.id) ?? false));
}

export function areaBugCounts(findings: readonly Finding[], files: readonly FileUnderstanding[]): Record<AreaId, number> {
  const out = Object.fromEntries(AREAS.map((a) => [a.id, 0])) as Record<AreaId, number>;
  const sec = securityFindingIds(findings, files);
  for (const f of findings) {
    for (const a of AREAS) {
      if (a.id === 'security') continue;
      if (f.areas.includes(a.id)) out[a.id]++;
    }
  }
  out.security = sec.size;
  return out;
}

/** Spiders on one sill: 0 bugs none; then 1 + floor(log2(bugs)), at most tinyPerBlock (8). */
export function spiderCount(bugs: number): number {
  if (!(bugs > 0)) return 0;
  return Math.min(SCREEN4_LIMITS.tinyPerBlock, 1 + Math.floor(Math.log2(bugs)));
}

/** Spiders on every sill, with the screen total capped at tinyTotal (32): over the cap, each keeps its share (at least 1 when it has bugs). */
export function spiderCounts(bugs: Record<AreaId, number>): Record<AreaId, number> {
  const raw = Object.fromEntries(AREAS.map((a) => [a.id, spiderCount(bugs[a.id] ?? 0)])) as Record<AreaId, number>;
  const total = AREAS.reduce((n, a) => n + raw[a.id], 0);
  const cap = SCREEN4_LIMITS.tinyTotal;
  if (total <= cap) return raw;
  const out = { ...raw };
  for (const a of AREAS) out[a.id] = raw[a.id] > 0 ? Math.max(1, Math.floor((cap * raw[a.id]) / total)) : 0;
  return out;
}
