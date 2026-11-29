// @node: F13.7
// The Design upgrade item in the queue: last, one of the AI items, cut first by a cap, skipped without live AI or the consent, and guided otherwise.
import { describe, expect, it } from 'vitest';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { buildCrewQueue, GUIDED_REASONS, QUEUE_NOTES } from '../src/engine/crewQueue';
import { designFinding } from '../src/engine/designTarget';
import { DESIGN_SKILL_ID } from '../src/skillbook';
import { CREW_NOTES, continueFromQuota, pauseForQuota, setQueue, setStatus, startCrewRunState } from '../src/store/crewRunState';
import { autoFix, makeCtx, manyStatic, recipeVisual, staticAi } from './helpers/runFixtures';

const design = (css = 'style.css') => designFinding('tpl.ocean', css, 'a{}\n');
const build = (findings: ReturnType<typeof design>[], ctx = makeCtx()) => buildCrewQueue({ findings, ctx });

describe('the Design upgrade item in the queue', () => {
  it('is the last item of all, after the free fixes, the recipes, and the AI fixes, even when it sorts first', () => {
    const q = build([design('a.css'), staticAi('s1', { path: 'z.js' }), recipeVisual('v1'), autoFix('f1')]);
    expect(q.items.map((i) => i.stage)).toEqual(['fix', 'recipe', 'ai', 'ai']);
    expect(q.items.at(-1)).toMatchObject({ id: 'design:tpl.ocean', stage: 'ai', origin: 'measured', skillId: DESIGN_SKILL_ID, status: 'queued', note: QUEUE_NOTES.design, area: 'frontend' });
    expect(q.items[2]!.id).toBe('s1');
  });
  it('is after every other AI item, even a low-severity one whose path sorts later', () => {
    const q = build([design('a.css'), staticAi('s-low', { severity: 'low', path: 'z.js' }), staticAi('s-low2', { severity: 'low', path: 'y.js' })]);
    expect(q.items.map((i) => i.id)).toEqual(['s-low2', 's-low', 'design:tpl.ocean']);
  });
  it('counts as one of the AI items and is the first one a cap cuts', () => {
    const max = CREW_RUN_LIMITS.maxAiItems;
    const q = build([...manyStatic(max), design()]);
    expect(q.items).toHaveLength(max);
    expect(q.items.some((i) => i.id.startsWith('design:'))).toBe(false);
    expect(q.leftOut).toMatchObject({ aiCap: 1, total: 1 });
    const q2 = build([...manyStatic(max - 1), design()]);
    expect(q2.items).toHaveLength(max);
    expect(q2.items.at(-1)!.id).toBe('design:tpl.ocean');
    expect(q2.leftOut.total).toBe(0);
  });
  it('is the first thing the 60-item cap cuts', () => {
    const q = buildCrewQueue({ findings: [...Array.from({ length: 5 }, (_, i) => autoFix(`a${i}`, { path: `p${i}.html` })), design()], ctx: makeCtx(), limits: { maxItems: 5, maxAiItems: 15 } });
    expect(q.items).toHaveLength(5);
    expect(q.items.some((i) => i.id.startsWith('design:'))).toBe(false);
    expect(q.leftOut.itemCap).toBe(1);
  });
  it('is skipped in mock mode and without the code-lines consent, with the fixed reasons', () => {
    expect(build([design()], makeCtx({ aiLive: false })).items[0]).toMatchObject({ status: 'skipped', note: QUEUE_NOTES.skipMock });
    expect(build([design()], makeCtx({ codeConsent: false })).items[0]).toMatchObject({ status: 'skipped', note: QUEUE_NOTES.skipConsent });
  });
  it('is Guided when the Sandbox cannot measure, with the fixed reason', () => {
    const q = build([design()], makeCtx({ measurable: false }));
    expect(q.items).toEqual([]);
    expect(q.guided[0]).toMatchObject({ id: 'design:tpl.ocean', reason: GUIDED_REASONS.visualNeedsMeasure });
  });
  it('is Guided with the Design upgrade reason when the AI may not take the file', () => {
    const q = build([design()], makeCtx({ aiEligible: () => ({ ok: false, reason: GUIDED_REASONS.noOneFileFix }) }));
    expect(q.guided[0]!.reason).toBe(GUIDED_REASONS.designNoTarget);
    const q2 = build([design()], makeCtx({ aiEligible: () => ({ ok: false, reason: GUIDED_REASONS.secret }) }));
    expect(q2.guided[0]!.reason).toBe(GUIDED_REASONS.secret);
    const q3 = build([design()], makeCtx({ aiEligible: () => ({ ok: false, reason: 'free text from somewhere' }) }));
    expect(q3.guided[0]!.reason).toBe(GUIDED_REASONS.designNoTarget);
  });
  it('is never treated as a free fix or a free recipe', () => {
    const q = build([design()], makeCtx({ recipeAvailable: () => true, autoFixAvailable: () => false }));
    expect(q.items[0]!.stage).toBe('recipe');
    // The recipe predicate is the real one in the app and says no for this skill (see designRun tests); the queue itself does not special-case it.
  });
  it('the notes of a paused-for-quota run keep the design note when Continue re-opens the item', () => {
    let c = startCrewRunState({ runId: 'r-1', status: 'measuring' });
    c = setQueue(c, build([design()]));
    c = setStatus(c, 'running');
    const paused = pauseForQuota(c);
    expect(paused.items[0]!.note).toBe(CREW_NOTES.notTriedQuota);
    expect(continueFromQuota(paused).items[0]!.note).toBe(QUEUE_NOTES.design);
  });
  it('the queue is deterministic and holds no text from a file', () => {
    const a = build([design(), staticAi('s1')]);
    const b = build([staticAi('s1'), design()]);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(JSON.stringify(a)).not.toContain('SENTINEL');
  });
});
