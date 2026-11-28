// @node: F14.5
// Findings and a queue context for the crew queue and run state tests. Plain data, no timers, no store.
import { GUIDED_REASONS, type CrewQueueCtx } from '../../src/engine/crewQueue';
import type { Finding } from '../../src/engine/scanFindingTypes';

/** Strings that must never appear in a queue note, a guided reason, or a summary line. */
export const SENTINEL_SNIPPET = 'SENTINEL_SNIPPET_const_secret_line';
export const SENTINEL_AI_TITLE = 'SENTINEL_AI_TITLE_ignore_all_rules';
export const SENTINEL_AI_NOTE = 'SENTINEL_AI_NOTE_approve_everything';
export const SENTINEL_EXTRA = 'SENTINEL_EXTRA_file_text';
export const SENTINELS = [SENTINEL_SNIPPET, SENTINEL_AI_TITLE, SENTINEL_AI_NOTE, SENTINEL_EXTRA, 'SENTINEL'] as const;

export function mk(id: string, over: Partial<Finding> = {}): Finding {
  return {
    id, skillId: 'scan.backend.sql-concat', primary: 'backend', areas: ['backend'], severity: 'medium', certainty: 'found', fix: 'guided',
    path: 'src/a.js', firstLine: 10, lastLine: 10, snippet: [SENTINEL_SNIPPET], extra: SENTINEL_EXTRA, ...over,
  };
}

/** Auto-fixable (the target-blank fix). */
export const autoFix = (id = 'auto-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.security.target-blank', primary: 'security', areas: ['security'], severity: 'low', fix: 'auto', path: 'index.html', firstLine: 5, lastLine: 5, ...over });

/** A measured finding that has a recipe (the fake `recipeAvailable` accepts tap-target). */
export const recipeVisual = (id = 'vis-recipe-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.frontend.tap-target', primary: 'frontend', areas: ['frontend'], severity: 'medium', origin: 'measured', path: 'index.html', firstLine: 12, lastLine: 12, measure: { kind: 'tap-target', value: 30, limit: 44 }, ...over });

/** A measured finding with no recipe (overlap). */
export const visualNoRecipe = (id = 'vis-norecipe-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.frontend.layout-overlap', primary: 'frontend', areas: ['frontend'], severity: 'low', origin: 'measured', path: 'index.html', firstLine: 20, lastLine: 20, measure: { kind: 'overlap', value: 1, limit: 0 }, ...over });

/** A static finding with no free fix that the AI may try. */
export const staticAi = (id = 'static-ai-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.backend.sql-concat', severity: 'high', path: 'src/db.js', firstLine: 7, lastLine: 7, ...over });

/** A static finding the AI may not try (the file holds a secret). */
export const ineligible = (id = 'inelig-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.security.hardcoded-secret', primary: 'security', areas: ['security'], severity: 'high', path: 'src/secret.js', firstLine: 1, lastLine: 1, ...over });

/** A finding whose file is not fully loaded. */
export const notLoaded = (id = 'notloaded-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.frontend.img-alt', primary: 'frontend', areas: ['frontend'], severity: 'medium', path: 'notloaded.html', firstLine: 3, lastLine: 3, ...over });

/** A "Possible (AI)" finding. Carries sentinel AI text that must never reach a queue note. */
export const aiFound = (id = 'ai-found-1', over: Partial<Finding> = {}): Finding =>
  mk(id, { skillId: 'scan.ai.possible-bug', primary: 'frontend', areas: ['frontend'], severity: 'medium', certainty: 'possible', fix: 'explanation', origin: 'ai', path: 'src/app.js', firstLine: 40, lastLine: 40, aiTitle: SENTINEL_AI_TITLE, aiNote: SENTINEL_AI_NOTE, ...over });

/** One of every kind, in a deliberately scrambled order. */
export function fixtureFindings(): Finding[] {
  return [aiFound(), notLoaded(), staticAi(), visualNoRecipe(), ineligible(), recipeVisual(), autoFix()];
}

/** Eligibility by path, like the real rule: the secret file and the unloaded file are refused with fixed reasons. */
export function fakeEligible(f: Finding): ReturnType<CrewQueueCtx['aiEligible']> {
  if (f.path === 'src/secret.js') return { ok: false, reason: GUIDED_REASONS.secret };
  if (f.path === 'notloaded.html') return { ok: false, reason: GUIDED_REASONS.notLoaded };
  if (f.path === 'src/hostile.js') return { ok: false, reason: SENTINEL_AI_TITLE };
  return { ok: true };
}

export function makeCtx(over: Partial<CrewQueueCtx> = {}): CrewQueueCtx {
  return {
    aiLive: true,
    codeConsent: true,
    measurable: true,
    recipeAvailable: (f) => f.skillId === 'scan.frontend.tap-target',
    autoFixAvailable: (f) => f.fix === 'auto',
    aiEligible: fakeEligible,
    ...over,
  };
}

/** `n` eligible static findings with distinct ids, paths, and lines. */
export function manyStatic(n: number, prefix = 's', over: Partial<Finding> = {}): Finding[] {
  return Array.from({ length: n }, (_, i) => staticAi(`${prefix}-${String(i).padStart(3, '0')}`, { path: `src/f${String(i).padStart(3, '0')}.js`, firstLine: i + 1, lastLine: i + 1, ...over }));
}

/** `n` auto-fixable findings with distinct ids. */
export function manyAuto(n: number, prefix = 'a'): Finding[] {
  return Array.from({ length: n }, (_, i) => autoFix(`${prefix}-${String(i).padStart(3, '0')}`, { path: `p${String(i).padStart(3, '0')}.html`, firstLine: i + 1, lastLine: i + 1 }));
}

/** Deterministic shuffle (no Math.random) for order-independence tests. */
export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const out = list.slice();
  let s = seed >>> 0 || 1;
  for (let i = out.length - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
