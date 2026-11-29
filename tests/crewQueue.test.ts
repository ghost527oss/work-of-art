// @node: F14.5
import { describe, expect, it } from 'vitest';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { buildCrewQueue, fillNote, GUIDED_REASONS, originOf, QUEUE_NOTES, type CrewQueue } from '../src/engine/crewQueue';
import type { Finding } from '../src/engine/scanFindingTypes';
import {
  aiFound, autoFix, fixtureFindings, ineligible, makeCtx, manyAuto, manyStatic, mk, notLoaded, recipeVisual, SENTINELS, shuffled,
  SENTINEL_AI_NOTE, SENTINEL_AI_TITLE, SENTINEL_SNIPPET, staticAi, visualNoRecipe,
} from './helpers/runFixtures';

const build = (findings: readonly Finding[], ctx = makeCtx(), limits?: { maxItems: number; maxAiItems: number }): CrewQueue => buildCrewQueue({ findings, ctx, ...(limits ? { limits } : {}) });
const ids = (q: CrewQueue) => q.items.map((i) => i.id);

describe('stage choice for every origin', () => {
  it('one of every kind: fix, recipe, then ai, with the right guided list', () => {
    const q = build(fixtureFindings());
    expect(q.items.map((i) => [i.id, i.stage, i.origin, i.status])).toEqual([
      ['auto-1', 'fix', 'scan', 'queued'],
      ['vis-recipe-1', 'recipe', 'measured', 'queued'],
      ['static-ai-1', 'ai', 'scan', 'queued'],
      ['ai-found-1', 'ai', 'ai', 'queued'],
      ['vis-norecipe-1', 'ai', 'measured', 'queued'],
    ]);
    expect(q.guided.map((g) => [g.id, g.reason])).toEqual([
      ['inelig-1', GUIDED_REASONS.secret],
      ['notloaded-1', GUIDED_REASONS.notLoaded],
    ]);
    expect(q.leftOut).toEqual({ total: 0, aiCap: 0, itemCap: 0 });
  });

  it('items carry id, skill, path, line, area, origin and zeroed counters', () => {
    const q = build([staticAi()]);
    expect(q.items[0]).toEqual({
      id: 'static-ai-1', stage: 'ai', skillId: 'scan.backend.sql-concat', path: 'src/db.js', line: 7, area: 'backend', origin: 'scan',
      status: 'queued', note: QUEUE_NOTES.ai, waits: 0, tries: 0, rechecked: 'none',
    });
  });

  it('a scan finding: fix when auto (by the finding or by the predicate), else ai when eligible, else guided', () => {
    const viaPredicate = mk('p-1', { fix: 'guided' });
    const q = build([autoFix(), viaPredicate, staticAi(), ineligible()], makeCtx({ autoFixAvailable: (f) => f.fix === 'auto' || f.id === 'p-1' }));
    expect(q.items.map((i) => [i.id, i.stage])).toEqual([['p-1', 'fix'], ['auto-1', 'fix'], ['static-ai-1', 'ai']]);
    expect(q.guided.map((g) => g.id)).toEqual(['inelig-1']);
  });

  it('a scan finding never gets a recipe, even when the predicate says one exists', () => {
    const q = build([staticAi()], makeCtx({ recipeAvailable: () => true }));
    expect(q.items[0]!.stage).toBe('ai');
  });

  it('a visual finding: recipe if available, else ai only when measurable and eligible, else guided', () => {
    const q = build([recipeVisual(), visualNoRecipe(), visualNoRecipe('vis-norecipe-2', { path: 'src/secret.js' })]);
    expect(q.items.map((i) => [i.id, i.stage])).toEqual([['vis-recipe-1', 'recipe'], ['vis-norecipe-1', 'ai']]);
    expect(q.guided).toEqual([{ id: 'vis-norecipe-2', skillId: 'scan.frontend.layout-overlap', path: 'src/secret.js', line: 20, area: 'frontend', origin: 'measured', reason: GUIDED_REASONS.secret }]);
  });

  it('a visual finding without a recipe is guided when the Sandbox cannot measure', () => {
    const q = build([visualNoRecipe()], makeCtx({ measurable: false }));
    expect(q.items).toEqual([]);
    expect(q.guided[0]!.reason).toBe(GUIDED_REASONS.visualNeedsMeasure);
  });

  it('a visual finding with a recipe but no measuring is a recipe item that is skipped with the measure note', () => {
    const q = build([recipeVisual()], makeCtx({ measurable: false }));
    expect(q.items[0]).toMatchObject({ stage: 'recipe', status: 'skipped', note: QUEUE_NOTES.skipNotMeasurable });
    expect(QUEUE_NOTES.skipNotMeasurable).toContain('Sandbox');
  });

  it('a visual finding that is measurable, has no recipe and is not eligible is guided with no recipe', () => {
    const q = build([visualNoRecipe('v', { path: 'src/hostile.js' })]);
    expect(q.guided[0]!.reason).toBe(GUIDED_REASONS.noRecipe);
  });

  it('an AI-found finding goes to the ai stage only, never to fix or recipe', () => {
    const f = aiFound('ai-x', { fix: 'auto', measure: { kind: 'tap-target', value: 1, limit: 2 } });
    const q = build([f], makeCtx({ autoFixAvailable: () => true, recipeAvailable: () => true }));
    expect(q.items.map((i) => [i.stage, i.origin, i.note])).toEqual([['ai', 'ai', QUEUE_NOTES.aiFound]]);
  });

  it('an AI-found finding that is not eligible is guided', () => {
    const q = build([aiFound('ai-x', { path: 'src/secret.js' })]);
    expect(q.items).toEqual([]);
    expect(q.guided.map((g) => [g.id, g.origin, g.reason])).toEqual([['ai-x', 'ai', GUIDED_REASONS.secret]]);
  });

  it('origin comes from the finding, else from the measure or the skill kind', () => {
    expect(originOf(aiFound())).toBe('ai');
    expect(originOf(recipeVisual())).toBe('measured');
    expect(originOf({ ...recipeVisual(), origin: undefined })).toBe('measured');
    expect(originOf({ ...mk('x', { skillId: 'scan.frontend.layout-overlap' }), origin: undefined })).toBe('measured');
    expect(originOf(staticAi())).toBe('scan');
  });

  it('a duplicate finding id is queued once', () => {
    const q = build([staticAi('dup'), staticAi('dup', { path: 'src/other.js' })]);
    expect(ids(q)).toEqual(['dup']);
  });
});

describe('order', () => {
  it('fix, then recipe, then ai; within a stage severity high to low, then path, line, id', () => {
    const f = [
      staticAi('b', { severity: 'low', path: 'a.js', firstLine: 1 }),
      staticAi('c', { severity: 'high', path: 'z.js', firstLine: 9 }),
      staticAi('d', { severity: 'high', path: 'b.js', firstLine: 9 }),
      staticAi('e', { severity: 'high', path: 'b.js', firstLine: 2 }),
      staticAi('f', { severity: 'high', path: 'b.js', firstLine: 2 }),
      staticAi('a', { severity: 'medium', path: 'a.js', firstLine: 1 }),
      recipeVisual('r2', { severity: 'low', path: 'index.html', firstLine: 3 }),
      recipeVisual('r1', { severity: 'high', path: 'index.html', firstLine: 50 }),
      autoFix('x2', { severity: 'low', path: 'a.html', firstLine: 4 }),
      autoFix('x1', { severity: 'medium', path: 'z.html', firstLine: 1 }),
    ];
    expect(ids(build(f))).toEqual(['x1', 'x2', 'r1', 'r2', 'e', 'f', 'd', 'c', 'a', 'b']);
  });

  it('is plain code-unit order, not locale order', () => {
    const q = build([staticAi('1', { path: 'b.js' }), staticAi('2', { path: 'B.js' }), staticAi('3', { path: 'a.js' })]);
    expect(q.items.map((i) => i.path)).toEqual(['B.js', 'a.js', 'b.js']);
  });
});

describe('caps and left-out reporting', () => {
  it('keeps at most 15 ai items and reports the rest as left out', () => {
    const q = build(manyStatic(20));
    expect(q.items.filter((i) => i.stage === 'ai')).toHaveLength(CREW_RUN_LIMITS.maxAiItems);
    expect(CREW_RUN_LIMITS.maxAiItems).toBe(15);
    expect(q.leftOut).toEqual({ total: 5, aiCap: 5, itemCap: 0 });
    expect(q.notes).toContain('5 AI items were left out: a run tries at most 15 AI fixes.');
  });

  it('keeps at most 60 items in all and reports the rest, cutting ai items first', () => {
    const q = build([...manyAuto(70), ...manyStatic(10)]);
    expect(q.items).toHaveLength(CREW_RUN_LIMITS.maxItems);
    expect(CREW_RUN_LIMITS.maxItems).toBe(60);
    expect(q.items.every((i) => i.stage === 'fix')).toBe(true);
    expect(q.leftOut).toEqual({ total: 20, aiCap: 0, itemCap: 20 });
    expect(q.notes).toContain('20 items were left out: a run works on at most 60 items.');
  });

  it('applies both caps: ai first, then the total', () => {
    const q = build([...manyAuto(55), ...manyStatic(30)]);
    // 30 ai -> 15 kept (15 cut by the ai cap); 55 + 15 = 70 -> 10 cut by the total.
    expect(q.items).toHaveLength(60);
    expect(q.items.filter((i) => i.stage === 'ai')).toHaveLength(5);
    expect(q.leftOut).toEqual({ total: 25, aiCap: 15, itemCap: 10 });
  });

  it('honours custom limits', () => {
    const q = build([...manyAuto(4), ...manyStatic(4)], makeCtx(), { maxItems: 5, maxAiItems: 2 });
    expect(q.items).toHaveLength(5);
    expect(q.leftOut).toEqual({ total: 3, aiCap: 2, itemCap: 1 });
  });

  it('guided findings are listed in full and do not count against the caps', () => {
    const q = build(Array.from({ length: 70 }, (_, i) => ineligible(`g-${i}`, { path: 'src/secret.js', firstLine: i + 1 })));
    expect(q.items).toEqual([]);
    expect(q.guided).toHaveLength(70);
    expect(q.leftOut.total).toBe(0);
    expect(q.notes).toContain('70 findings are listed as Guided: no safe free fix or one-file AI fix is available for them.');
  });

  it('an empty input says there is nothing to work on', () => {
    const q = build([]);
    expect(q.items).toEqual([]);
    expect(q.notes).toEqual([QUEUE_NOTES.lineEmpty]);
  });
});

describe('skip notes', () => {
  it('mock mode: every ai item is skipped with the mock note, free stages are not', () => {
    const q = build(fixtureFindings(), makeCtx({ aiLive: false }));
    expect(q.items.filter((i) => i.stage === 'ai').map((i) => [i.status, i.note])).toEqual(Array(3).fill(['skipped', 'AI is in practice (mock) mode, so no AI fixes were tried.']));
    expect(q.items.filter((i) => i.stage !== 'ai').map((i) => i.status)).toEqual(['queued', 'queued']);
  });

  it('live without the code-lines consent: ai items are skipped with the consent note naming the tick of the Run panel', () => {
    const q = build(fixtureFindings(), makeCtx({ codeConsent: false }));
    const ai = q.items.filter((i) => i.stage === 'ai');
    expect(ai).toHaveLength(3);
    expect(ai.every((i) => i.status === 'skipped' && i.note === QUEUE_NOTES.skipConsent)).toBe(true);
    // The wording of the Run panel's own code-lines tick (A12).
    expect(QUEUE_NOTES.skipConsent).toContain("Tick 'Let the AI read code lines' in the Run panel");
  });

  it('mock wins over missing consent', () => {
    const q = build([staticAi()], makeCtx({ aiLive: false, codeConsent: false }));
    expect(q.items[0]!.note).toBe(QUEUE_NOTES.skipMock);
  });

  it('recipe items are skipped when the Sandbox cannot measure; fix items still run', () => {
    const q = build([autoFix(), recipeVisual(), recipeVisual('vis-recipe-2', { firstLine: 40 })], makeCtx({ measurable: false }));
    expect(q.items.map((i) => [i.id, i.stage, i.status])).toEqual([['auto-1', 'fix', 'queued'], ['vis-recipe-1', 'recipe', 'skipped'], ['vis-recipe-2', 'recipe', 'skipped']]);
  });

  it('skipped items still count against the caps', () => {
    const q = build(manyStatic(20), makeCtx({ aiLive: false }));
    expect(q.items).toHaveLength(15);
    expect(q.leftOut.aiCap).toBe(5);
  });
});

describe('guided reasons', () => {
  it('every reason is one of the fixed phrases', () => {
    const q = build([ineligible(), notLoaded(), visualNoRecipe('v1', { path: 'src/hostile.js' }), aiFound('a1', { path: 'src/secret.js' }), staticAi('h', { path: 'src/hostile.js' })]);
    const fixed = new Set(Object.values(GUIDED_REASONS));
    expect(q.guided).toHaveLength(5);
    for (const g of q.guided) expect(fixed.has(g.reason as never)).toBe(true);
  });

  it('a reason string that is not a fixed phrase never reaches the guided list', () => {
    const q = build([staticAi('h', { path: 'src/hostile.js' })]);
    expect(q.guided[0]!.reason).toBe(GUIDED_REASONS.noOneFileFix);
    expect(JSON.stringify(q)).not.toContain(SENTINEL_AI_TITLE);
  });
});

describe('determinism and frozen data', () => {
  const mixed = () => [...fixtureFindings(), ...manyStatic(18), ...manyAuto(5), recipeVisual('vis-recipe-9', { firstLine: 99 })];

  it('the same input twice gives deep-equal output', () => {
    expect(build(mixed())).toEqual(build(mixed()));
  });

  it('the output does not depend on the order of the input array', () => {
    const base = build(mixed());
    for (const seed of [1, 2, 3, 99, 12345]) expect(build(shuffled(mixed(), seed))).toEqual(base);
  });

  it('does not change its input', () => {
    const input = mixed();
    const copy = JSON.stringify(input);
    build(input);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('returns frozen, plain data', () => {
    const q = build(fixtureFindings());
    expect(Object.isFrozen(q)).toBe(true);
    expect(Object.isFrozen(q.items)).toBe(true);
    expect(Object.isFrozen(q.items[0])).toBe(true);
    expect(Object.isFrozen(q.guided)).toBe(true);
    expect(Object.isFrozen(q.guided[0])).toBe(true);
    expect(Object.isFrozen(q.leftOut)).toBe(true);
    expect(Object.isFrozen(q.notes)).toBe(true);
    expect(() => { (q.items[0] as { status: string }).status = 'kept'; }).toThrow(TypeError);
    expect(JSON.parse(JSON.stringify(q))).toEqual(q);
  });

  it('two builds do not share objects', () => {
    const a = build(fixtureFindings());
    const b = build(fixtureFindings());
    expect(a.items[0]).not.toBe(b.items[0]);
  });
});

describe('no file or AI text in notes', () => {
  it('sentinels in snippet, extra, aiTitle and aiNote never appear in the result', () => {
    const q = build([...fixtureFindings(), ...manyStatic(20)], makeCtx());
    const text = JSON.stringify(q);
    for (const s of SENTINELS) expect(text).not.toContain(s);
    expect(text).not.toContain(SENTINEL_SNIPPET);
    expect(text).not.toContain(SENTINEL_AI_NOTE);
  });

  it('every note is a fixed phrase', () => {
    const fixed = new Set<string>(Object.values(QUEUE_NOTES));
    for (const ctx of [makeCtx(), makeCtx({ aiLive: false }), makeCtx({ codeConsent: false }), makeCtx({ measurable: false })]) {
      for (const i of build(fixtureFindings(), ctx).items) expect(fixed.has(i.note)).toBe(true);
    }
    const q = build([...manyAuto(70), ...manyStatic(30), ineligible()]);
    const templates = [QUEUE_NOTES.lineAiCap, QUEUE_NOTES.lineItemCap, QUEUE_NOTES.lineGuided, QUEUE_NOTES.lineEmpty];
    for (const line of q.notes) expect(templates.some((t) => t === line || new RegExp(`^${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('\\{n\\}', '\\d+').replace('\\{max\\}', '\\d+')}$`).test(line))).toBe(true);
  });

  it('fillNote puts in numbers only', () => {
    expect(fillNote('{n} of {max}', 3.9, 60)).toBe('3 of 60');
  });

  it('no phrase says "fixed" or "valid"', () => {
    for (const v of [...Object.values(QUEUE_NOTES), ...Object.values(GUIDED_REASONS)]) expect(v).not.toMatch(/\b(fixed|valid)\b/i);
  });
});
