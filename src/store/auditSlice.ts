// @node: F14.4
// Pure, in-memory state for AI-found bugs (Deep Audit). Never saved, logged, exported, or put in the Journal.
// Imports only types and limits, so useStudioStore can import `idleAudit` without a cycle.
import { AUDIT_LIMITS } from '../config/auditLimits';
import type { Finding } from '../engine/scanFindingTypes';

export interface AuditState {
  /** AI-found bugs (origin `ai`), at most AUDIT_LIMITS.maxAiBugs. Memory only. */
  aiFindings: readonly Finding[];
}

const NONE: readonly Finding[] = Object.freeze([]);

export function idleAudit(): AuditState {
  return { aiFindings: NONE };
}

/** Replaces the list. Only `origin: 'ai'` findings are kept, at most AUDIT_LIMITS.maxAiBugs. An empty result returns the idle state. */
export function setAiFindings(a: AuditState, findings: readonly Finding[]): AuditState {
  const kept = findings.filter((f) => f.origin === 'ai').slice(0, AUDIT_LIMITS.maxAiBugs);
  if (kept.length === 0) return a.aiFindings.length === 0 ? a : idleAudit();
  return { aiFindings: kept };
}

/** Empties the list. Returns the SAME object when it is already empty. */
export function clearAiFindings(a: AuditState): AuditState {
  return a.aiFindings.length === 0 ? a : idleAudit();
}
