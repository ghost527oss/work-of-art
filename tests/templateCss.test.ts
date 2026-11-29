// @node: F13.6
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { checkCssText } from '../src/engine/checks/cssCheck';
import { containsSecret } from '../src/engine/redact';
import { FONT_KEYS } from '../src/skillbook/templates/fonts';
import { templateBlock, templateCss } from '../src/skillbook/templates/templateCss';
import { TemplateSchema, type Template } from '../src/skillbook/templates/templateSchema';
import { TEMPLATES } from '../src/skillbook/templates/templates';

const FORBIDDEN = /["'`\\<>]|url\(|@import|expression\(|\/\*|\*\/|javascript:/i;

describe('templateCss', () => {
  for (const t of TEMPLATES) {
    it(`${t.id}: within 1,800 characters and 30 lines, no forbidden text, clean CSS`, () => {
      const css = templateCss(t);
      expect(css.length).toBeLessThanOrEqual(K.templates.cssMaxChars);
      expect(css.split('\n').length).toBeLessThanOrEqual(K.templates.cssMaxLines);
      expect(css).not.toMatch(FORBIDDEN);
      expect(containsSecret(css)).toBe(false);
      // The 3B-1 CSS check finds no brace problem (no probe is given, so it only checks the braces).
      expect(checkCssText(css, null).issues).toEqual([]);
      // Every declaration value is inside a rule: braces are balanced.
      expect((css.match(/\{/g) ?? []).length).toBe((css.match(/\}/g) ?? []).length);
    });
    it(`${t.id}: sets the template's variables and the button shape and height`, () => {
      const css = templateCss(t);
      expect(css).toContain(`--pb-bg:${t.palette.bg}`);
      expect(css).toContain(`--pb-primary:${t.palette.primary}`);
      expect(css).toContain(`min-height:${t.button.minHeightPx}px`);
      expect(css).toContain(`linear-gradient(${t.gradient.angle}deg,${t.gradient.from},${t.gradient.to})`);
      expect(css).toContain(t.button.shape === 'pill' ? 'border-radius:999px' : t.button.shape === 'square' ? 'border-radius:0}' : 'border-radius:var(--pb-radius)}');
    });
    it(`${t.id}: the prompt block fits 1,400 characters without being cut`, () => {
      const block = templateBlock(t);
      expect(block.length).toBeLessThanOrEqual(K.templates.promptBlockMaxChars);
      expect(block).toContain(templateCss(t));
      expect(block).toContain(t.notes[0]!);
      expect(block).toMatch(/Layout: max width \d+px, \d column/);
    });
  }
  it('styles only elements without a class, so a class you wrote keeps its whole look', () => {
    for (const t of TEMPLATES) {
      const css = templateCss(t);
      expect(css).toContain('button:not([class]){');
      expect(css).toContain('a:not([class]){');
      expect(css).toContain('input:not([class]),select:not([class]),textarea:not([class]){');
      // no bare element rule for a control or a link
      expect(css.split('\n').filter((l) => /^(?:a|button|input|select|textarea)[{,]/.test(l))).toEqual([]);
    }
  });
  it('is deterministic', () => {
    for (const t of TEMPLATES) expect(templateCss(t)).toBe(templateCss(t));
  });
  it('refuses a template that does not pass the schema', () => {
    expect(() => templateCss({ ...TEMPLATES[0]!, palette: { ...TEMPLATES[0]!.palette, bg: 'url(x)' } } as Template)).toThrow();
  });
  it('fuzz: 500 random valid templates never produce a forbidden character', () => {
    let seed = 12345;
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const hex = (): string => `#${Array.from({ length: 6 }, () => '0123456789abcdef'[rnd(16)]).join('')}`;
    const pick = <T,>(a: readonly T[]): T => a[rnd(a.length)]!;
    for (let i = 0; i < 500; i++) {
      const t: Template = {
        id: pick(TEMPLATES).id, name: 'Random name', style: pick(['modern', 'classic'] as const), mood: 'Some plain mood words',
        palette: { bg: hex(), surface: hex(), text: hex(), muted: hex(), primary: hex(), onPrimary: hex(), accent: hex(), border: hex() },
        gradient: { from: hex(), to: hex(), angle: rnd(361) }, font: pick(FONT_KEYS), radiusPx: rnd(25), spacingPx: 4 + rnd(9),
        button: { shape: pick(['square', 'rounded', 'pill'] as const), minHeightPx: 44 + rnd(21), weight: pick([500, 700] as const) },
        layout: { maxWidthPx: 480 + rnd(721), columnsDesktop: 1 + rnd(3), buttonPlacementPhone: 'full-width', buttonPlacementDesktop: 'inline' },
        notes: ['A plain note.'],
      };
      expect(TemplateSchema.safeParse(t).success).toBe(true);
      const css = templateCss(t);
      expect(css).not.toMatch(FORBIDDEN);
      expect(css.length).toBeLessThanOrEqual(K.templates.cssMaxChars);
      expect(css.split('\n').length).toBeLessThanOrEqual(K.templates.cssMaxLines);
      expect(templateBlock(t).length).toBeLessThanOrEqual(K.templates.promptBlockMaxChars);
    }
  });
});
