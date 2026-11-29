// @node: F14.4
// A small multi-area fixture repo for the Deep Audit engine tests (ranking, request, quote check). Plain data, no timers.
import type { AuditInput } from '../../src/engine/audit/auditRank';
import type { Finding } from '../../src/engine/scanFindingTypes';
import type { Edge } from '../../src/engine/understandTypes';
import type { AIResponse, RepoFile } from '../../src/types/contracts';

/** `n` plain code lines. Line k reads `const <tag>k = k;`. */
export function code(n: number, tag = 'v'): string {
  return Array.from({ length: n }, (_, i) => `const ${tag}${i + 1} = ${i + 1};`).join('\n') + '\n';
}

export function makeFile(path: string, content: string | undefined, over: Partial<RepoFile> = {}): RepoFile {
  return {
    path, language: 'text', loadStatus: content === undefined ? 'indexed_not_loaded' : 'loaded', classifications: [], classificationConfidence: 'high',
    classificationEvidence: [], needsUserReview: false, truncated: false, ...(content === undefined ? {} : { content }), ...over,
  };
}

export function finding(path: string, firstLine: number, over: Partial<Finding> = {}): Finding {
  return {
    id: `scan.frontend.img-alt|${path}|${firstLine}|1`, skillId: 'scan.frontend.img-alt', primary: 'frontend', areas: ['frontend'], severity: 'medium',
    certainty: 'found', fix: 'guided', path, firstLine, lastLine: firstLine, snippet: [], ...over,
  };
}

export function edge(from: string, targetPath: string): Edge {
  return { id: `${from}>${targetPath}`, kind: 'imports', from, target: targetPath, targetPath, certainty: 'confirmed', line: 1 };
}

export const FRONTEND = ['index.html', 'src/app.js', 'src/ui/menu.js', 'src/ui/form.js', 'src/ui/cart.js'];
export const BACKEND = ['server.js', 'src/db.js', 'src/jobs.js', 'src/mailer.js'];
export const SECURITY = ['src/auth/login.js', 'src/auth/token.js', 'src/session.js', 'src/crypto-util.js'];
export const API_DATA = ['api/users.js', 'api/orders.js', 'api/items.js', 'api/health.js'];

/** 17 eligible files over four areas (more than the 12-chunk cap and more than 3 per area). */
export function fixtureFiles(lines = 30): Map<string, string> {
  const m = new Map<string, string>();
  for (const p of [...FRONTEND, ...BACKEND, ...SECURITY, ...API_DATA]) m.set(p, code(lines, 'f'));
  return m;
}

export function labelsFor(path: string): string[] | undefined {
  if (FRONTEND.includes(path)) return ['frontend'];
  if (BACKEND.includes(path)) return ['backend'];
  if (API_DATA.includes(path)) return ['api_data'];
  return undefined;
}

/** An input over the given contents (path to text). Every file is `loaded` unless `files` is given. */
export function inputFor(contents: ReadonlyMap<string, string>, extra: Partial<AuditInput> & { files?: readonly RepoFile[] } = {}): AuditInput {
  const files = extra.files ?? [...contents].map(([p, c]) => makeFile(p, c));
  return { files, contentOf: (p) => contents.get(p), findings: [], labelsOf: labelsFor, ...extra };
}

/** A well-formed `audit_findings` answer. */
export function auditAnswer(findings: Array<{ path: string; line: number; quote: string; title?: string; explanation?: string }>, limitations: string[] = []): AIResponse {
  return {
    type: 'audit_findings',
    findings: findings.map((f) => ({ path: f.path, line: f.line, quote: f.quote, title: f.title ?? 'A title', explanation: f.explanation ?? 'An explanation.' })),
    limitations,
  };
}
