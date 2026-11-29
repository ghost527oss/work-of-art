// @node: F14.5
// @node: F13.7 (the Design upgrade item: last in the queue, its own note and guided reason)
// @node: F14.12 (the notes name the Run panel's own code-lines consent tick, RUN_CONSENT_LABEL)
// The queue of one autonomous crew run (3B-3). Pure and deterministic: the same findings and context always give the same
// frozen result, in any input order. No store, no DOM, no network: every question about the world (is the AI live, is the
// Sandbox measurable, does a recipe exist) is answered by a predicate the caller passes in.
// Privacy: every `note` and `reason` here is a fixed phrase from QUEUE_NOTES or GUIDED_REASONS. No file text, snippet,
// AI title, or AI note can enter, and a reason string from a predicate is accepted only if it is already one of the fixed ones.
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { scanSkillById } from '../skillbook';
import { DESIGN_SKILL_ID } from '../skillbook/scanSkills';
import type { AreaId } from '../store/shellView';
import type { Finding, Severity } from './scanFindingTypes';

export type CrewStage = 'fix' | 'recipe' | 'ai';
export type CrewOrigin = 'scan' | 'measured' | 'ai';
export type ItemStatus = 'queued' | 'working' | 'waiting' | 'kept' | 'undone' | 'rejected' | 'skipped' | 'failed';
/** What the re-check covered: nothing yet, a re-scan only, or a re-scan and a three-width re-measure. */
export type RecheckState = 'none' | 'scanned' | 'measured';

export interface CrewItem {
  readonly id: string;
  readonly stage: CrewStage;
  readonly skillId: string;
  readonly path: string;
  readonly line: number;
  readonly area: AreaId;
  readonly origin: CrewOrigin;
  readonly status: ItemStatus;
  /** A fixed phrase from the notes table. */
  readonly note: string;
  readonly waits: number;
  readonly tries: number;
  readonly rechecked: RecheckState;
}

/** A finding the run will not work on, with a fixed plain reason. */
export interface GuidedItem {
  readonly id: string;
  readonly skillId: string;
  readonly path: string;
  readonly line: number;
  readonly area: AreaId;
  readonly origin: CrewOrigin;
  readonly reason: string;
}

export interface LeftOut {
  /** Items cut by a cap (the two numbers below added up). */
  readonly total: number;
  /** Cut because a run tries at most `maxAiItems` AI fixes. */
  readonly aiCap: number;
  /** Cut because a run holds at most `maxItems` items. */
  readonly itemCap: number;
}

export interface CrewQueueLimits {
  readonly maxItems: number;
  readonly maxAiItems: number;
}

export type AiEligibility = { readonly ok: true } | { readonly ok: false; readonly reason: string };

/** Everything the builder needs to know about the world. Predicates are injected, so this module has no store or DOM dependency. */
export interface CrewQueueCtx {
  /** AI_MODE is live (not the practice mock). */
  readonly aiLive: boolean;
  /** The code-lines consent is on. */
  readonly codeConsent: boolean;
  /** The Sandbox can measure the preview now (R18). */
  readonly measurable: boolean;
  /** A free recipe can be built for this visual finding. */
  readonly recipeAvailable: (f: Finding) => boolean;
  /** `buildFixProposal` can fix this finding. */
  readonly autoFixAvailable: (f: Finding) => boolean;
  /** May this finding go to the AI (R7.1)? A reason must be one of GUIDED_REASONS. */
  readonly aiEligible: (f: Finding) => AiEligibility;
}

export interface CrewQueueInput {
  /** Merged findings: scan, measured, and AI-found. */
  readonly findings: readonly Finding[];
  readonly limits?: CrewQueueLimits;
  readonly ctx: CrewQueueCtx;
}

export interface CrewQueue {
  readonly items: readonly CrewItem[];
  readonly guided: readonly GuidedItem[];
  readonly leftOut: LeftOut;
  /** Plain lines about the queue (fixed phrases and numbers only). */
  readonly notes: readonly string[];
}

/** The label of the Run panel's code-lines consent tick (A12). The consent notes below name this exact text. */
export const RUN_CONSENT_LABEL = 'Let the AI read code lines';

/** Fixed phrases the queue puts in an item's `note`, plus the templates of the queue's own plain lines (`{n}` and `{max}` are numbers). */
export const QUEUE_NOTES = {
  fix: 'Free code fix built by PatchBay.',
  recipe: 'Free visual fix. The page is re-measured at 375, 768, and 1024 px afterwards.',
  ai: 'AI fix: one file, one request.',
  design: 'Design upgrade: one file, one request. The page is re-measured at 375, 768, and 1024 px afterwards.',
  aiFound: 'Possible (AI) finding. A change always waits for your Approve; Autopilot never applies it.',
  skipMock: 'AI is in practice (mock) mode, so no AI fixes were tried.',
  skipConsent: `Tick '${RUN_CONSENT_LABEL}' in the Run panel to allow AI fixes.`,
  skipNotMeasurable: 'Visual fixes need a measured preview. Open the Sandbox and press Check at all widths to include them.',
  lineEmpty: 'Nothing to work on.',
  lineAiCap: '{n} AI items were left out: a run tries at most {max} AI fixes.',
  lineItemCap: '{n} items were left out: a run works on at most {max} items.',
  lineGuided: '{n} findings are listed as Guided: no safe free fix or one-file AI fix is available for them.',
} as const;

/** The only reasons a finding can be listed Guided with. `aiEligible` may return any of these. */
export const GUIDED_REASONS = {
  noOneFileFix: 'No safe automatic fix or one-file AI fix is available for this finding.',
  notLoaded: 'The file is not fully loaded, so a change cannot be checked against it.',
  tooLarge: 'The file is too large for a one-file AI fix.',
  secret: 'The file may contain a secret, so it is never sent to an AI.',
  unsafePath: 'The file path is not safe to change.',
  attemptsUsed: 'This finding has already had its 3 AI fix tries.',
  visualNeedsMeasure: 'Visual findings need a measured preview. Open the Sandbox and press Check at all widths.',
  noRecipe: 'No free recipe exists for this visual finding, and an AI fix is not possible here.',
  oneFileOnly: 'The fix would need more than one file, and a run changes one file at a time.',
  designNoTarget: 'No page or stylesheet that fits one file was found for the Design upgrade.',
} as const;

const KNOWN_REASONS: ReadonlySet<string> = new Set(Object.values(GUIDED_REASONS));

/** Replaces `{n}` and `{max}` in a fixed template with numbers. */
export function fillNote(template: string, n: number, max?: number): string {
  return template.replace('{n}', String(Math.trunc(n))).replace('{max}', max === undefined ? '' : String(Math.trunc(max)));
}

const STAGE_RANK: Record<CrewStage, number> = { fix: 0, recipe: 1, ai: 2 };
const SEVERITY_RANK: Record<Severity, number> = { high: 0, medium: 1, low: 2 };

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `scan`, `measured`, or `ai`. A finding with no `origin` is `measured` when the layout check made it, else `scan`. */
export function originOf(f: Pick<Finding, 'origin' | 'measure' | 'skillId'>): CrewOrigin {
  if (f.origin !== undefined) return f.origin;
  return f.measure !== undefined || scanSkillById(f.skillId)?.kind === 'measured' ? 'measured' : 'scan';
}

function guidedReason(eligibility: AiEligibility): string {
  return !eligibility.ok && KNOWN_REASONS.has(eligibility.reason) ? eligibility.reason : GUIDED_REASONS.noOneFileFix;
}

type Decision = { readonly kind: 'item'; readonly stage: CrewStage; readonly status: 'queued' | 'skipped'; readonly note: string } | { readonly kind: 'guided'; readonly reason: string };

function decide(f: Finding, origin: CrewOrigin, ctx: CrewQueueCtx): Decision {
  if (origin === 'ai') {
    // An AI-found bug has no free fix and no recipe. It can only go to the AI stage.
    const e = ctx.aiEligible(f);
    return e.ok ? aiDecision(ctx, QUEUE_NOTES.aiFound) : { kind: 'guided', reason: guidedReason(e) };
  }
  if (f.fix === 'auto' || ctx.autoFixAvailable(f)) return { kind: 'item', stage: 'fix', status: 'queued', note: QUEUE_NOTES.fix };
  if (origin === 'measured') {
    if (ctx.recipeAvailable(f)) {
      return ctx.measurable ? { kind: 'item', stage: 'recipe', status: 'queued', note: QUEUE_NOTES.recipe } : { kind: 'item', stage: 'recipe', status: 'skipped', note: QUEUE_NOTES.skipNotMeasurable };
    }
    if (!ctx.measurable) return { kind: 'guided', reason: GUIDED_REASONS.visualNeedsMeasure };
    const e = ctx.aiEligible(f);
    if (f.skillId === DESIGN_SKILL_ID) return e.ok ? aiDecision(ctx, QUEUE_NOTES.design) : { kind: 'guided', reason: KNOWN_REASONS.has(e.reason) && e.reason !== GUIDED_REASONS.noOneFileFix ? e.reason : GUIDED_REASONS.designNoTarget };
    return e.ok ? aiDecision(ctx, QUEUE_NOTES.ai) : { kind: 'guided', reason: e.reason === GUIDED_REASONS.noOneFileFix || !KNOWN_REASONS.has(e.reason) ? GUIDED_REASONS.noRecipe : e.reason };
  }
  const e = ctx.aiEligible(f);
  return e.ok ? aiDecision(ctx, QUEUE_NOTES.ai) : { kind: 'guided', reason: guidedReason(e) };
}

function aiDecision(ctx: CrewQueueCtx, note: string): Decision {
  if (!ctx.aiLive) return { kind: 'item', stage: 'ai', status: 'skipped', note: QUEUE_NOTES.skipMock };
  if (!ctx.codeConsent) return { kind: 'item', stage: 'ai', status: 'skipped', note: QUEUE_NOTES.skipConsent };
  return { kind: 'item', stage: 'ai', status: 'queued', note };
}

function freezeAll<T extends object>(list: readonly T[]): readonly T[] {
  for (const x of list) Object.freeze(x);
  return Object.freeze(list.slice()) as readonly T[];
}

/** Builds the frozen queue. Same input (in any order) gives a deep-equal result. Never changes its input. */
export function buildCrewQueue(input: CrewQueueInput): CrewQueue {
  const limits = input.limits ?? CREW_RUN_LIMITS;
  const ctx = input.ctx;
  // 1. A total order on the input, so the result does not depend on the order it arrives in. Duplicate ids keep the first.
  const ordered = input.findings.slice().sort((a, b) => cmp(a.id, b.id) || cmp(a.skillId, b.skillId) || cmp(a.path, b.path) || a.firstLine - b.firstLine || cmp(a.primary, b.primary) || cmp(originOf(a), originOf(b)));
  const seen = new Set<string>();
  const entries: Array<{ f: Finding; origin: CrewOrigin; d: Decision }> = [];
  for (const f of ordered) {
    if (seen.has(f.id)) continue;
    seen.add(f.id);
    const origin = originOf(f);
    entries.push({ f, origin, d: decide(f, origin, ctx) });
  }
  // 2. Items: stage, then severity (high to low), then path, line, id.
  const candidates = entries
    .filter((e): e is { f: Finding; origin: CrewOrigin; d: Extract<Decision, { kind: 'item' }> } => e.d.kind === 'item')
    .sort((a, b) => STAGE_RANK[a.d.stage] - STAGE_RANK[b.d.stage] || Number(a.f.skillId === DESIGN_SKILL_ID) - Number(b.f.skillId === DESIGN_SKILL_ID) || SEVERITY_RANK[a.f.severity] - SEVERITY_RANK[b.f.severity] || cmp(a.f.path, b.f.path) || a.f.firstLine - b.f.firstLine || cmp(a.f.id, b.f.id));
  // 3. Caps. At most `maxAiItems` AI items, then at most `maxItems` in all (the AI items sit last, so they are cut first).
  let aiCap = 0;
  let aiKept = 0;
  const afterAi = candidates.filter((c) => {
    if (c.d.stage !== 'ai') return true;
    if (aiKept < limits.maxAiItems) { aiKept++; return true; }
    aiCap++;
    return false;
  });
  const itemCap = Math.max(0, afterAi.length - limits.maxItems);
  const kept = afterAi.slice(0, Math.max(0, limits.maxItems));
  const items: CrewItem[] = kept.map(({ f, origin, d }) => ({
    id: f.id, stage: d.stage, skillId: f.skillId, path: f.path, line: f.firstLine, area: f.primary, origin, status: d.status, note: d.note, waits: 0, tries: 0, rechecked: 'none',
  }));
  const guided: GuidedItem[] = entries
    .filter((e): e is { f: Finding; origin: CrewOrigin; d: Extract<Decision, { kind: 'guided' }> } => e.d.kind === 'guided')
    .sort((a, b) => SEVERITY_RANK[a.f.severity] - SEVERITY_RANK[b.f.severity] || cmp(a.f.path, b.f.path) || a.f.firstLine - b.f.firstLine || cmp(a.f.id, b.f.id))
    .map(({ f, origin, d }) => ({ id: f.id, skillId: f.skillId, path: f.path, line: f.firstLine, area: f.primary, origin, reason: d.reason }));
  const leftOut: LeftOut = { total: aiCap + itemCap, aiCap, itemCap };
  const notes: string[] = [];
  if (items.length === 0 && leftOut.total === 0) notes.push(QUEUE_NOTES.lineEmpty);
  if (aiCap > 0) notes.push(fillNote(QUEUE_NOTES.lineAiCap, aiCap, limits.maxAiItems));
  if (itemCap > 0) notes.push(fillNote(QUEUE_NOTES.lineItemCap, itemCap, limits.maxItems));
  if (guided.length > 0) notes.push(fillNote(QUEUE_NOTES.lineGuided, guided.length));
  return Object.freeze({ items: freezeAll(items), guided: freezeAll(guided), leftOut: Object.freeze(leftOut), notes: Object.freeze(notes) });
}
