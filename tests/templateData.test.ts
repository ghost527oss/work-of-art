// @node: F13.6
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K, TEMPLATE_IDS, isTemplateId } from '../src/config/knowledgeLimits';
import { FONT_KEYS, FONT_STACKS } from '../src/skillbook/templates/fonts';
import { TemplateSchema } from '../src/skillbook/templates/templateSchema';
import { TEMPLATES, templateById } from '../src/skillbook/templates/templates';

describe('template data', () => {
  it('holds exactly the ten ids of the limits file, each once, in the same order', () => {
    expect(TEMPLATES.map((t) => t.id)).toEqual([...TEMPLATE_IDS]);
    expect(TEMPLATES).toHaveLength(K.templates.count);
  });
  it('passes the strict schema', () => {
    for (const t of TEMPLATES) expect(TemplateSchema.safeParse(t).success, t.id).toBe(true);
  });
  it('has five modern and five classic templates', () => {
    expect(TEMPLATES.filter((t) => t.style === 'modern')).toHaveLength(5);
    expect(TEMPLATES.filter((t) => t.style === 'classic')).toHaveLength(5);
  });
  it('every template is different: name, palette, gradient, mood', () => {
    for (const key of ['name', 'mood'] as const) expect(new Set(TEMPLATES.map((t) => t[key])).size).toBe(10);
    expect(new Set(TEMPLATES.map((t) => JSON.stringify(t.palette))).size).toBe(10);
    expect(new Set(TEMPLATES.map((t) => JSON.stringify(t.gradient))).size).toBe(10);
    expect(new Set(TEMPLATES.map((t) => t.palette.primary)).size).toBeGreaterThanOrEqual(8);
  });
  it('uses system fonts only (no downloaded font, no quote)', () => {
    for (const t of TEMPLATES) expect(FONT_KEYS).toContain(t.font);
    for (const stack of Object.values(FONT_STACKS)) { expect(stack).not.toMatch(/["'\\;{}<>]|url\(|@import/); }
  });
  it('buttons are at least 44 px tall and phones get full-width buttons', () => {
    for (const t of TEMPLATES) {
      expect(t.button.minHeightPx).toBeGreaterThanOrEqual(44);
      expect(t.layout.buttonPlacementPhone).toBe('full-width');
    }
  });
  it('notes are at most three short plain sentences', () => {
    for (const t of TEMPLATES) { expect(t.notes.length).toBeLessThanOrEqual(3); for (const n of t.notes) expect(n.length).toBeLessThanOrEqual(140); }
  });
  it('templateById finds known ids only', () => {
    expect(templateById('tpl.ocean')?.name).toBe('Ocean');
    expect(templateById('tpl.__proto__')).toBeUndefined();
    expect(templateById('constructor')).toBeUndefined();
    for (const id of TEMPLATE_IDS) expect(isTemplateId(id)).toBe(true);
  });
  it('the schema refuses bad values', () => {
    const ok = TEMPLATES[0]!;
    const bad = (over: object) => TemplateSchema.safeParse({ ...ok, ...over }).success;
    expect(bad({})).toBe(true);
    expect(bad({ id: 'tpl.other' })).toBe(false);
    expect(bad({ palette: { ...ok.palette, bg: 'white' } })).toBe(false);
    expect(bad({ palette: { ...ok.palette, bg: '#FFFFFF' } })).toBe(false);
    expect(bad({ palette: { ...ok.palette, bg: 'url(x)' } })).toBe(false);
    expect(bad({ font: 'Comic Sans' })).toBe(false);
    expect(bad({ button: { ...ok.button, minHeightPx: 40 } })).toBe(false);
    expect(bad({ radiusPx: 99 })).toBe(false);
    expect(bad({ mood: 'a } body{display:none' })).toBe(false);
    expect(bad({ notes: ['one', 'two', 'three', 'four'] })).toBe(false);
    expect(bad({ notes: ['has a "quote" in it'] })).toBe(false);
    expect(bad({ extra: 1 })).toBe(false);
  });
});
