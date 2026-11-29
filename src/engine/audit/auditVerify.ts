// @node: F14.4
// Deep Audit step 3: the browser-side quote check and the AI-found finding. Pure; no logging, no storage.
// Imports no React, no store, and nothing from engine/live. The area of a finding comes from PatchBay's own rule, never from the answer.
import { AUDIT_LIMITS } from '../../config/auditLimits';
import { AuditFindingSchema, auditDroppedCount, type AIResponse } from '../../types/contracts';
import { AI_FOUND_SKILL_ID } from '../../skillbook/scanSkills';
import { normalizeEol } from '../contextEngine';
import { hashText } from '../diffApply';
import { redact } from '../redact';
import type { Finding } from '../scanFindingTypes';
import { AUDIT_AREAS, areaForFile, type AuditArea } from './auditRank';
import type { AuditWindow } from './auditRequest';

/** A finding whose quote was found on the stated line of the current practice copy. `lineText` is the file's line, not the AI's. */
export interface VerifiedAuditFinding {
  path: string;
  line: number;
  quote: string;
  title: string;
  explanation: string;
  lineText: string;
  area: AuditArea;
}

export interface VerifyInput {
  /** The path that was requested. */
  path: string;
  /** The CURRENT practice copy of that file. */
  practiceContent: string;
  /** The lines the request carried (from `buildAuditRequest`). */
  window: AuditWindow;
  response: AIResponse;
  /** The area of the chunk (PatchBay's rule). Defaults to the rule applied to the path. */
  area?: AuditArea | undefined;
}

const squash = (s: string): string => s.trim().replace(/\s+/g, ' ');
const ONLY_MARKS = /^[\p{P}\p{S}\s]+$/u;
// Control characters, line and paragraph separators, zero-width and direction-changing characters.
// eslint-disable-next-line no-control-regex
const UNWANTED = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const MAX_SNIPPET_CHARS = 300;

/** Plain text for display: control and direction characters become spaces, runs of spaces collapse, and the text is cut at `max`. */
export function cleanAiText(text: string, max: number): string {
  const t = text.replace(UNWANTED, ' ').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const last = cut.charCodeAt(cut.length - 1);
  return (last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut).trim();
}

export interface VerifyResult { kept: VerifiedAuditFinding[]; dropped: number }

/**
 * Keeps a finding only if: it is for the requested path; its line is inside the requested window; line `n` of the line-ending-normalised
 * practice copy holds the quote (whitespace squashed); the quote has at least AUDIT_LIMITS.quoteMin non-space characters, at most
 * AUDIT_LIMITS.quoteMax, is not only punctuation, stays on one line, and has no `[REDACTED` text; and the title and explanation are not
 * empty after cleaning. `dropped` counts the findings that failed. Identical findings (same line and quote) are kept once and not counted.
 */
export function verifyAuditFindings(input: VerifyInput): VerifyResult {
  const { path, window, response } = input;
  if (response.type !== 'audit_findings') return { kept: [], dropped: 0 };
  const lines = normalizeEol(input.practiceContent).split('\n');
  const area: AuditArea = input.area !== undefined && AUDIT_AREAS.includes(input.area) ? input.area : areaForFile(path);
  const kept: VerifiedAuditFinding[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  response.findings.forEach((item, i) => {
    const f = AuditFindingSchema.safeParse(item);
    if (!f.success || i >= AUDIT_LIMITS.maxFindingsPerChunk) { dropped++; return; }
    const { line, quote, title, explanation } = f.data;
    const q = quote.trim();
    const lineText = f.data.path === path && line >= window.startLine && line <= window.endLine && line <= lines.length ? lines[line - 1] : undefined;
    const ok = lineText !== undefined
      && !/[\r\n]/.test(q)
      && q.replace(/\s/g, '').length >= AUDIT_LIMITS.quoteMin
      && q.length <= AUDIT_LIMITS.quoteMax
      && !ONLY_MARKS.test(q)
      && !q.includes('[REDACTED')
      && squash(lineText).includes(squash(q));
    const t = cleanAiText(title, AUDIT_LIMITS.titleMax);
    const x = cleanAiText(explanation, AUDIT_LIMITS.explanationMax);
    if (!ok || t.length === 0 || x.length === 0) { dropped++; return; }
    const key = `${line}|${squash(q)}`;
    if (seen.has(key)) return;
    seen.add(key);
    kept.push({ path, line, quote: q, title: t, explanation: x, lineText: lineText!, area });
  });
  return { kept, dropped };
}

/** The browser check plus the server's own count (from the answer's limitations), kept apart so the summary can show both. */
export function verifyAuditResponse(input: VerifyInput): { kept: VerifiedAuditFinding[]; browserDropped: number; serverDropped: number; dropped: number } {
  const r = verifyAuditFindings(input);
  const serverDropped = input.response.type === 'audit_findings' ? auditDroppedCount(input.response.limitations) : 0;
  return { kept: r.kept, browserDropped: r.dropped, serverDropped, dropped: r.dropped + serverDropped };
}

/** The file's own line as an AI-found finding keeps it: trailing space cut, secrets redacted, at most MAX_SNIPPET_CHARS. */
function snippetLine(lineText: string): string {
  const line = redact(lineText.replace(/\s+$/, '')).text;
  return line.length > MAX_SNIPPET_CHARS ? line.slice(0, MAX_SNIPPET_CHARS) : line;
}

/** What the current practice copy says about an AI-found finding that was verified earlier (A14 review fix 2). */
export type Reverified = { kind: 'same' } | { kind: 'moved'; line: number } | { kind: 'gone' };

/**
 * Checks an AI-found finding again against the CURRENT practice copy. The finding keeps the file's own verified line (`snippet[0]`),
 * never the AI's words, so that line is the quote to look for (whitespace squashed). Line `firstLine` still holding it: `same`.
 * Otherwise exactly one other line holding it: `moved` to that line. No line or several lines: `gone` (it is not guessed).
 */
export function reverifyAiFinding(f: Pick<Finding, 'firstLine' | 'snippet'>, practiceContent: string): Reverified {
  const want = squash(f.snippet[0] ?? '');
  if (want.length === 0) return { kind: 'gone' };
  const lines = normalizeEol(practiceContent).split('\n');
  const holds = (i: number): boolean => {
    const raw = lines[i];
    if (raw === undefined) return false;
    const plain = squash(raw);
    return plain === want || squash(snippetLine(raw)) === want;
  };
  if (holds(f.firstLine - 1)) return { kind: 'same' };
  const others: number[] = [];
  for (let i = 0; i < lines.length && others.length < 2; i++) if (i !== f.firstLine - 1 && holds(i)) others.push(i + 1);
  return others.length === 1 ? { kind: 'moved', line: others[0]! } : { kind: 'gone' };
}

/**
 * The `Finding` for a verified AI-found bug. The id depends only on the path, the line, and the quote, so the same bug found twice is
 * one finding. `snippet` is the file's own line (redacted), never the AI's words. `_index` is accepted for call-shape compatibility
 * and does not change the result.
 */
export function createAiFinding(v: VerifiedAuditFinding, _index = 0): Finding {
  void _index;
  const line = snippetLine(v.lineText);
  return {
    id: `${AI_FOUND_SKILL_ID}|${v.path}|${hashText(`${v.line}:${squash(v.quote)}`)}|1`,
    skillId: AI_FOUND_SKILL_ID,
    primary: v.area,
    areas: [v.area],
    severity: 'medium',
    certainty: 'possible',
    fix: 'explanation',
    path: v.path,
    firstLine: v.line,
    lastLine: v.line,
    snippet: [line],
    origin: 'ai',
    aiTitle: cleanAiText(v.title, AUDIT_LIMITS.titleMax),
    aiNote: cleanAiText(v.explanation, AUDIT_LIMITS.explanationMax),
  };
}

/** `existing` first, then the new ones, each id once, at most AUDIT_LIMITS.maxAiBugs in all. */
export function mergeAiFindings(existing: readonly Finding[], added: readonly Finding[]): Finding[] {
  const out: Finding[] = [];
  const ids = new Set<string>();
  for (const f of [...existing, ...added]) {
    if (f.origin !== 'ai' || ids.has(f.id)) continue;
    if (out.length >= AUDIT_LIMITS.maxAiBugs) break;
    ids.add(f.id);
    out.push(f);
  }
  return out;
}
