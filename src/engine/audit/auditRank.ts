// @node: F14.4
// Deep Audit step 1: which windows of which files to send. Pure and deterministic: the same input always gives the same chunks.
// Imports no React, no store, and nothing from engine/live. Returns paths and line numbers only, never file text.
import { AI_LIMITS } from '../../config/aiLimits';
import { AUDIT_LIMITS } from '../../config/auditLimits';
import type { RepoFile } from '../../types/contracts';
import { normalizeEol } from '../contextEngine';
import { containsSecret } from '../redact';
import { isSafeRepoPath } from '../repoUrl';
import type { Finding } from '../scanFindingTypes';
import { extOf } from '../sourceScan';
import { AREA_OF_LABEL } from '../understandingView';
import type { Edge } from '../understandTypes';

export type AuditArea = Finding['primary'];
export const AUDIT_AREAS: readonly AuditArea[] = ['frontend', 'backend', 'security', 'api_data'];

/** One request: a window of one file. `endLine` is the last line the window may reach (the request builder may stop earlier to fit the byte limit). */
export interface AuditChunk {
  path: string;
  area: AuditArea;
  startLine: number;
  endLine?: number;
}

/** Files bigger than this (in the practice copy) are not audited. Five times the largest single file a normal AI request may carry. */
export const AUDIT_MAX_FILE_BYTES = 5 * AI_LIMITS.maxContextFileBytes;
/** A line longer than this marks a file as minified (or generated) and it is not audited. */
export const AUDIT_MAX_LINE_CHARS = 500;

export type AuditSkip = 'not_loaded' | 'truncated' | 'ignored' | 'unsafe_path' | 'secret_path' | 'asset' | 'not_code' | 'binary' | 'minified' | 'too_large' | 'secret_content' | 'no_content';

const AUDIT_EXT = new Set('js jsx ts tsx mjs cjs py html htm vue'.split(' '));
const ASSET_EXT = new Set('png jpg jpeg gif webp svg ico bmp avif woff woff2 ttf otf eot mp3 mp4 webm ogg wav pdf zip gz'.split(' '));
const ENTRY_NAMES = new Set(['index', 'main', 'app', 'server', 'manage', 'wsgi', 'asgi']);
const SECURITY_NAME = /(?:^|[/._-])(?:auth|authn|authz|login|logout|session|token|crypto|password|passwd|permission|permissions|guard|jwt|csrf|cors|sanitize|sanitise|secret|secrets|oauth|acl)(?:[/._-]|$)/i;
const SERVER_DIR = /(?:^|\/)(?:api|routes?|server|controllers?|handlers?|endpoints?|backend)\//i;

const encoder = new TextEncoder();
const bytesOf = (s: string): number => encoder.encode(s).length;
const nameOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

export interface AuditInput {
  /** `snapshot.files`. */
  files: readonly RepoFile[];
  /** The practice copy of a path (the loaded text plus approved changes); `undefined` when not available. */
  contentOf: (path: string) => string | undefined;
  /** The current offline findings. Findings with `origin: 'ai'` are ignored. */
  findings: readonly Finding[];
  /** The connection map's edges (`understanding.result.edges`), for the "many connections" signal. */
  edges?: readonly Edge[] | undefined;
  /** The effective labels of a path (corrections applied). Used by the file-to-area rule. */
  labelsOf?: ((path: string) => readonly string[] | undefined) | undefined;
  /** True for a file the user left out on purpose. */
  ignored?: ((path: string) => boolean) | undefined;
}

function offline(findings: readonly Finding[]): Finding[] {
  return findings.filter((f) => f.origin !== 'ai');
}

/**
 * PatchBay's own file-to-area rule. Never read from an AI answer.
 * 1. A file with a Security finding, or with a security word in its path (auth, login, session, token, ...): `security`.
 * 2. Otherwise its labels (the same label-to-area table the Project understanding screen uses): API and data, then backend, then frontend.
 * 3. Otherwise (shared, unknown, no labels) by the file type: page and style types are `frontend`, a path inside a server folder is `backend`, the rest `backend`.
 */
export function areaForFile(path: string, labels?: readonly string[] | undefined, hasSecurityFinding = false): AuditArea {
  if (hasSecurityFinding || SECURITY_NAME.test(path)) return 'security';
  const mapped = new Set<AuditArea>();
  for (const l of labels ?? []) {
    const a = (AREA_OF_LABEL as Record<string, AuditArea | undefined>)[l];
    if (a) mapped.add(a);
  }
  if (mapped.has('api_data')) return 'api_data';
  if (mapped.has('backend')) return 'backend';
  if (mapped.has('frontend')) return 'frontend';
  const ext = extOf(path);
  if (ext === 'html' || ext === 'htm' || ext === 'vue' || ext === 'jsx' || ext === 'tsx' || ext === 'css') return 'frontend';
  if (ext === 'py') return 'backend';
  return SERVER_DIR.test(path) ? 'backend' : 'frontend';
}

/** Why a file is not audited, or `null` when it can be. Looks at the file entry and its practice copy only. */
export function auditSkipReason(file: RepoFile, content: string | undefined, ignored = false): AuditSkip | null {
  if (!isSafeRepoPath(file.path)) return 'unsafe_path';
  if (containsSecret(file.path)) return 'secret_path';
  if (ignored) return 'ignored';
  if (file.truncated) return 'truncated';
  if (file.loadStatus !== 'loaded') return 'not_loaded';
  if (typeof content !== 'string' || content.length === 0) return 'no_content';
  const ext = extOf(file.path);
  if (ASSET_EXT.has(ext)) return 'asset';
  if (content.includes('\u0000')) return 'binary';
  if (!AUDIT_EXT.has(ext)) return 'not_code';
  if (/\.min\.[a-z0-9]+$/i.test(file.path)) return 'minified';
  if (bytesOf(content) > AUDIT_MAX_FILE_BYTES) return 'too_large';
  for (const line of content.split('\n')) if (line.length > AUDIT_MAX_LINE_CHARS) return 'minified';
  // The same rule as AI-fix eligibility (A14 review fix 9): a file whose practice copy holds a likely secret is never sent, not even redacted.
  if (containsSecret(content)) return 'secret_content';
  return null;
}

function linesOf(content: string): string[] {
  const lines = normalizeEol(content).split('\n');
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

const SEVERITY_WEIGHT = { high: 12, medium: 8, low: 4 } as const;

interface Candidate {
  path: string;
  area: AuditArea;
  score: number;
  total: number;
  /** The first line of the file's first offline finding (the lowest line number), when it has one and the line exists. */
  focus: number | undefined;
}

function candidates(input: AuditInput): { list: Candidate[]; skipped: Record<AuditSkip, number> } {
  const skipped: Record<AuditSkip, number> = { not_loaded: 0, truncated: 0, ignored: 0, unsafe_path: 0, secret_path: 0, asset: 0, not_code: 0, binary: 0, minified: 0, too_large: 0, secret_content: 0, no_content: 0 };
  const byPath = new Map<string, Finding[]>();
  for (const f of offline(input.findings)) {
    const a = byPath.get(f.path);
    if (a) a.push(f); else byPath.set(f.path, [f]);
  }
  const connections = new Map<string, number>();
  for (const e of input.edges ?? []) {
    connections.set(e.from, (connections.get(e.from) ?? 0) + 1);
    if (e.targetPath !== undefined && e.targetPath !== e.from) connections.set(e.targetPath, (connections.get(e.targetPath) ?? 0) + 1);
  }
  const list: Candidate[] = [];
  const seen = new Set<string>();
  for (const file of input.files) {
    if (seen.has(file.path)) continue;
    seen.add(file.path);
    const content = input.contentOf(file.path);
    const why = auditSkipReason(file, content, input.ignored?.(file.path) === true);
    if (why) { skipped[why]++; continue; }
    const mine = byPath.get(file.path) ?? [];
    const area = areaForFile(file.path, input.labelsOf?.(file.path), mine.some((f) => f.primary === 'security'));
    const lines = linesOf(content!);
    const ext = extOf(file.path);
    const base = nameOf(file.path).replace(/\.[^.]*$/, '').toLowerCase();
    let score = 0;
    if (ENTRY_NAMES.has(base) && (AUDIT_EXT.has(ext))) score += 40;
    score += Math.min(60, mine.reduce((n, f) => n + SEVERITY_WEIGHT[f.severity], 0));
    score += Math.min(10, connections.get(file.path) ?? 0) * 3;
    if (area === 'backend' || area === 'api_data' || SERVER_DIR.test(file.path)) score += 20;
    const firstFinding = mine.map((f) => f.firstLine).filter((n) => Number.isInteger(n) && n >= 1 && n <= lines.length).sort((a, b) => a - b)[0];
    list.push({ path: file.path, area, score, total: lines.length, focus: firstFinding });
  }
  list.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { list, skipped };
}

/** The first window of a file: centred on its first finding line, else the first lines. */
function firstWindow(c: Candidate): { startLine: number; endLine: number } {
  const w = AUDIT_LIMITS.maxWindowLines;
  const start = c.focus === undefined ? 1 : Math.min(Math.max(1, c.focus - Math.floor(w / 2)), Math.max(1, c.total - w + 1));
  return { startLine: start, endLine: Math.min(c.total, start + w - 1) };
}

/** Counts of files that cannot be audited, by plain reason (no paths, no text). Use it for the summary. */
export function auditSkipCounts(input: AuditInput): Record<AuditSkip, number> {
  return candidates(input).skipped;
}

/**
 * Picks at most AUDIT_LIMITS.maxChunks windows. One window per ranked file first, at most AUDIT_LIMITS.perArea per area; empty
 * slots are then filled from the strongest-ranked files of other areas; only when every eligible file already has a window do
 * big files get their next windows (the following AUDIT_LIMITS.maxWindowLines lines). Ties are broken by path.
 */
export function rankAuditChunks(input: AuditInput): AuditChunk[] {
  const { list } = candidates(input);
  const max = AUDIT_LIMITS.maxChunks;
  const picked = new Set<string>();
  const perArea = new Map<AuditArea, number>();
  const first: Candidate[] = [];
  for (const c of list) {
    if (first.length >= max) break;
    const n = perArea.get(c.area) ?? 0;
    if (n >= AUDIT_LIMITS.perArea) continue;
    perArea.set(c.area, n + 1);
    picked.add(c.path);
    first.push(c);
  }
  for (const c of list) {
    if (first.length >= max) break;
    if (!picked.has(c.path)) { picked.add(c.path); first.push(c); }
  }
  first.sort((a, b) => b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const chunks: AuditChunk[] = [];
  const reached = new Map<string, Candidate & { end: number }>();
  for (const c of first) {
    const w = firstWindow(c);
    chunks.push({ path: c.path, area: c.area, startLine: w.startLine, endLine: w.endLine });
    reached.set(c.path, { ...c, end: w.endLine });
  }
  // Extra windows only when every eligible file already has one and slots remain.
  if (first.length === list.length) {
    let progress = true;
    while (chunks.length < max && progress) {
      progress = false;
      for (const c of first) {
        if (chunks.length >= max) break;
        const r = reached.get(c.path)!;
        if (r.end >= r.total) continue;
        const startLine = r.end + 1;
        const endLine = Math.min(r.total, startLine + AUDIT_LIMITS.maxWindowLines - 1);
        chunks.push({ path: c.path, area: c.area, startLine, endLine });
        r.end = endLine;
        progress = true;
      }
    }
  }
  return chunks;
}
