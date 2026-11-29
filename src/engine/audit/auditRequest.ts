// @node: F14.4
// @node: F13.5 (an optional Repo Map for the chunk's file; dropped, not fatal, if it is refused)
// Deep Audit step 2: builds ONE audit request (one file, one window). Pure. Imports no React, no store, and nothing from engine/live.
// What leaves the browser: the path, a fixed instruction for the area, and at most 100 numbered-by-startLine, redacted lines.
import { AUDIT_LIMITS } from '../../config/auditLimits';
import { type AIRequest } from '../../types/contracts';
import { validateAIRequest } from '../aiValidate';
import { normalizeEol } from '../contextEngine';
import { redact } from '../redact';
import type { AuditArea, AuditChunk } from './auditRank';

/** One fixed sentence per area. No file text, no path, no model text. */
export const AUDIT_INSTRUCTIONS: Readonly<Record<AuditArea, string>> = {
  frontend: 'Look for possible logic bugs in this frontend file. Report only problems you can quote exactly.',
  backend: 'Look for possible logic bugs in this backend file. Report only problems you can quote exactly.',
  security: 'Look for possible logic bugs in this security-related file. Report only problems you can quote exactly.',
  api_data: 'Look for possible logic bugs in this API or data file. Report only problems you can quote exactly.',
};

export interface AuditWindow { startLine: number; endLine: number }

export type AuditRequestResult =
  | { ok: true; request: AIRequest; window: AuditWindow; redactions: number }
  | { ok: false; reason: string };

const encoder = new TextEncoder();
const bytesOf = (s: string): number => encoder.encode(s).length;

/** Keeps the first lines of `lines` that fit in `maxBytes` when joined with newlines (always at least one line if it alone fits). */
function fitLines(lines: readonly string[], maxBytes: number): number {
  let used = 0;
  let n = 0;
  for (const l of lines) {
    const add = bytesOf(l) + (n > 0 ? 1 : 0);
    if (used + add > maxBytes) break;
    used += add;
    n++;
  }
  return n;
}

export function buildAuditRequest(input: { chunk: AuditChunk; content: string; requestId: string; repoMap?: string | undefined }): AuditRequestResult {
  const { chunk, content, requestId, repoMap } = input;
  const instruction = AUDIT_INSTRUCTIONS[chunk.area];
  if (instruction === undefined) return { ok: false, reason: 'The audit area is not known.' };
  const all = normalizeEol(content).split('\n');
  if (all.length > 1 && all[all.length - 1] === '') all.pop();
  const start = chunk.startLine;
  if (!Number.isInteger(start) || start < 1 || start > all.length) return { ok: false, reason: 'The audit window starts outside the file.' };
  const lastAllowed = Math.min(all.length, start + AUDIT_LIMITS.maxWindowLines - 1, chunk.endLine !== undefined && chunk.endLine >= start ? chunk.endLine : Infinity);
  const raw = all.slice(start - 1, lastAllowed);
  const rawFit = fitLines(raw, AUDIT_LIMITS.maxWindowBytes);
  if (rawFit === 0) return { ok: false, reason: 'The first line of the window is too long to send.' };
  const r = redact(raw.slice(0, rawFit).join('\n'));
  const redacted = r.text.split('\n');
  // A redaction that joins or splits lines would make the line numbers wrong, so such a window is not sent.
  if (redacted.length !== rawFit) return { ok: false, reason: 'The window could not be hidden line by line, so it was not sent.' };
  const fit = fitLines(redacted, AUDIT_LIMITS.maxWindowBytes);
  if (fit === 0) return { ok: false, reason: 'The first line of the window is too long to send.' };
  const text = redacted.slice(0, fit).join('\n');
  const window: AuditWindow = { startLine: start, endLine: start + fit - 1 };
  const base = {
    requestId,
    instruction,
    taskType: 'audit' as const,
    selectedPaths: [chunk.path],
    sourceContext: [{ filePath: chunk.path, content: text, startLine: start }],
  };
  // A map that is refused (for example it looks like it holds a secret) never stops the audit: the window goes without it.
  let v = repoMap !== undefined ? validateAIRequest({ ...base, repoMap }) : validateAIRequest(base);
  if (!v.ok && repoMap !== undefined) v = validateAIRequest(base);
  if (!v.ok) return { ok: false, reason: v.message };
  return { ok: true, request: v.request, window, redactions: r.count };
}
