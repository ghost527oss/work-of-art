// @node: F13.6
// R8: every template passes the contrast rule, with the same math as the 3B-1 Visual Linter. There is no runtime override.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { contrastRatio, type Rgb } from '../src/preview/colors';
import { midColor } from '../src/skillbook/templates/templateCss';
import { TEMPLATES } from '../src/skillbook/templates/templates';

const rgb = (h: string): Rgb => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const ratio = (a: string, b: string): number => contrastRatio(rgb(a), rgb(b));
const T = K.templates.textContrast;

describe('template contrast (R8)', () => {
  for (const t of TEMPLATES) {
    describe(t.id, () => {
      const p = t.palette;
      it('text on the page and on the surface is at least 4.5:1', () => {
        expect(ratio(p.text, p.bg)).toBeGreaterThanOrEqual(T);
        expect(ratio(p.text, p.surface)).toBeGreaterThanOrEqual(T);
      });
      it('muted text on the page and on the surface is at least 4.5:1', () => {
        expect(ratio(p.muted, p.bg)).toBeGreaterThanOrEqual(T);
        expect(ratio(p.muted, p.surface)).toBeGreaterThanOrEqual(T);
      });
      it('button text on the button colour is at least 4.5:1', () => {
        expect(ratio(p.onPrimary, p.primary)).toBeGreaterThanOrEqual(T);
      });
      it('the button colour and the accent on the page are at least 3:1', () => {
        expect(ratio(p.primary, p.bg)).toBeGreaterThanOrEqual(K.templates.accentContrast);
        expect(ratio(p.accent, p.bg)).toBeGreaterThanOrEqual(K.templates.accentContrast);
      });
      it('text on both gradient ends and on their middle is at least 4.5:1', () => {
        expect(ratio(p.text, t.gradient.from)).toBeGreaterThanOrEqual(T);
        expect(ratio(p.text, t.gradient.to)).toBeGreaterThanOrEqual(T);
        expect(ratio(p.text, midColor(t.gradient.from, t.gradient.to))).toBeGreaterThanOrEqual(T);
      });
      it('the button is at least 44 px tall', () => {
        expect(t.button.minHeightPx).toBeGreaterThanOrEqual(K.templates.minButtonHeightPx);
      });
    });
  }
  it('the rule can fail: a pair under 4.5 is detected', () => {
    expect(ratio('#999999', '#ffffff')).toBeLessThan(T);
    expect(ratio('#767676', '#ffffff')).toBeGreaterThanOrEqual(T);
  });
  it('the thresholds are the ones in the spec', () => {
    expect(K.templates.textContrast).toBe(4.5);
    expect(K.templates.accentContrast).toBe(3);
    expect(midColor('#000000', '#ffffff')).toBe('#808080');
  });
});
