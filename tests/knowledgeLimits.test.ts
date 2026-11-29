// @node: F13.1
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K, TEMPLATE_IDS, isTemplateId } from '../src/config/knowledgeLimits';
import { AIRequestSchema } from '../src/types/contracts';
import { AI_LIVE } from '../src/config/aiLive';

describe('knowledge limits (3B-2)', () => {
  it('are plain numbers and strings, marked provisional', () => {
    expect(K.provisional).toBe(true);
    const walk = (o: unknown): void => {
      if (o !== null && typeof o === 'object') for (const v of Object.values(o)) walk(v);
      else expect(['number', 'string', 'boolean']).toContain(typeof o);
    };
    walk(K);
  });
  it('keep the promised sizes', () => {
    expect(K.library.starterMin).toBe(40);
    expect(K.library.starterMax).toBe(50);
    expect(K.library.renderMaxChars).toBe(600);
    expect(K.library.pickMax).toBe(2);
    expect(K.repoMap.maxChars).toBe(3000);
    expect(K.repoMap.maxFiles).toBe(40);
    expect(K.repoMap.maxNamesPerFile).toBe(8);
    expect(K.repoMap.maxField).toBeGreaterThan(K.repoMap.maxChars);
    expect(K.templates.cssMaxChars).toBe(1800);
    expect(K.templates.cssMaxLines).toBe(30);
    expect(K.templates.minButtonHeightPx).toBe(44);
  });
  it('fit inside the live prompt cap with room for the snippet window', () => {
    // two recipes + the map + the template block + a full audit window (6 KiB) stay well under the prompt cap
    const worst = K.library.pickMax * K.library.renderMaxChars + K.repoMap.maxChars + 6 * 1024;
    expect(worst).toBeLessThan(AI_LIVE.maxPromptChars - 1500);
  });
  it('lists exactly ten distinct, well-formed template ids', () => {
    expect(TEMPLATE_IDS).toHaveLength(K.templates.count);
    expect(new Set(TEMPLATE_IDS).size).toBe(10);
    for (const id of TEMPLATE_IDS) expect(id).toMatch(/^tpl\.[a-z][a-z-]{1,24}$/);
  });
  it('isTemplateId accepts only the fixed list', () => {
    expect(isTemplateId('tpl.ocean')).toBe(true);
    expect(isTemplateId('tpl.__proto__')).toBe(false);
    expect(isTemplateId('tpl.unknown')).toBe(false);
    expect(isTemplateId(5)).toBe(false);
    expect(isTemplateId(undefined)).toBe(false);
  });
});

describe('AIRequestSchema: repoMap and templateId', () => {
  const base = { requestId: 'r1', instruction: 'x', taskType: 'explain', selectedPaths: [] };
  it('are optional and strict', () => {
    expect(AIRequestSchema.safeParse(base).success).toBe(true);
    expect(AIRequestSchema.safeParse({ ...base, repoMap: 'REPO MAP v1 (1 files)' }).success).toBe(true);
    expect(AIRequestSchema.safeParse({ ...base, templateId: 'tpl.ocean' }).success).toBe(true);
    expect(AIRequestSchema.safeParse({ ...base, repoMap: '' }).success).toBe(false);
    expect(AIRequestSchema.safeParse({ ...base, repoMap: 'a'.repeat(K.repoMap.maxField + 1) }).success).toBe(false);
    expect(AIRequestSchema.safeParse({ ...base, templateId: 'ocean' }).success).toBe(false);
    expect(AIRequestSchema.safeParse({ ...base, templateId: 'tpl.Ocean' }).success).toBe(false);
    expect(AIRequestSchema.safeParse({ ...base, other: 1 }).success).toBe(false);
  });
});
