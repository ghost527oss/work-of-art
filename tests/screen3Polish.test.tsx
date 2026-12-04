// @node: F16.16
// Divider folding, charcoal theme, ground over the Sandbox, the double-buffered stage, and one write per drag.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOLD_AT, settleSplit } from '../src/store/screen3Ui';

const css = readFileSync('src/styles/screen3.css', 'utf8');

describe('divider', () => {
  it('stays where it is let go, and folds a side away near either edge', () => {
    expect(settleSplit(0.5)).toBe(0.5);
    expect(settleSplit(FOLD_AT / 2)).toBe(0);
    expect(settleSplit(1 - FOLD_AT / 2)).toBe(1);
    expect(settleSplit(-3)).toBe(0);
    expect(settleSplit(Number.NaN)).toBe(0.5);
  });
  it('runs the full height, is the drag area itself, and keeps its handle on an edge when a side is folded', () => {
    expect(css).toMatch(/\.s3-divider::before \{[^}]*top: 6px;[^}]*bottom: 6px;[^}]*border-left: 2px dashed/);
    expect(css).toMatch(/\.s3-divider \{[^}]*cursor: col-resize/);
    expect(css).toMatch(/\.s3-body\.has-split \.s3-stage-wrap \{[^}]*calc\(var\(--s3-left/);
    expect(css).toMatch(/\.s3-divider\.at-left \.s3-divider-handle/);
    expect(css).toMatch(/\.s3-body\.s3-dragging iframe/);
  });
});

describe('look', () => {
  it('uses charcoal backgrounds: no purple or blue tint left in Screen 3 colours (the two AI status dot colours aside)', () => {
    // Phase 5 C5: the AI Chat dot is green (live) or red (offline); those two rules are the only coloured ones.
    const dots = css.match(/\.ai-dot\[data-state='(?:on|off)'\]\s*\{[^}]*\}/g) ?? [];
    expect(dots).toHaveLength(2);
    expect(dots.join('')).toContain('#35d07f');
    expect(dots.join('')).toContain('#e5484d');
    const stripped = css.replace(/\.ai-dot\[data-state='(?:on|off)'\]\s*\{[^}]*\}/g, '');
    for (const m of stripped.matchAll(/#([0-9a-f]{6})\b/gi)) {
      const h = m[1]!;
      const [r, , b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
      expect(b! - r!, `#${h}`).toBeLessThanOrEqual(2);
    }
    for (const m of stripped.matchAll(/rgba\((\d+), (\d+), (\d+),/g)) expect(+m[3]! - +m[1]!, m[0]).toBeLessThanOrEqual(2);
  });
  it('puts the ground over the Sandbox frame and the panels, under the skeleton and pop-ups, never taking a click', () => {
    const ground = /\.s3-ground \{([^}]*)\}/.exec(css)![1]!;
    expect(ground).toContain('pointer-events: none');
    const z = (block: string) => +/z-index: (\d+)/.exec(block)![1]!;
    const frame = /\.s3-stage \.preview-frame-box \{([^}]*)\}/.exec(css)![1]!;
    const skeleton = /\.s3-skeleton \{([^}]*)\}/.exec(css)![1]!;
    const layer = /\.s3-layer \{([^}]*)\}/.exec(css)![1]!;
    expect(z(ground)).toBeGreaterThan(z(frame));
    expect(z(ground)).toBeLessThan(z(skeleton));
    expect(z(ground)).toBeLessThan(z(layer));
  });
});

describe('no flashing', () => {
  it('the stage loads each rebuild in a hidden frame and swaps it in when ready', () => {
    const src = readFileSync('src/components/SandboxPanel.tsx', 'utf8');
    expect(src).toContain("className={active ? 's3-frame is-front' : 's3-frame is-back'}");
    expect(src).toContain('setSlots((cur) => (cur[id]?.key === sl.key ? { active: id, [id]: sl }');
    expect(css).toMatch(/\.s3-frame\.is-back \{[^}]*visibility: hidden/);
  });
  it('canvas drags update once per frame and write to the source only on release', () => {
    const src = readFileSync('src/components/screen3/EditWorkspace.tsx', 'utf8');
    expect(src).toContain('moveRaf.current = requestAnimationFrame(');
    const moveTo = src.slice(src.indexOf('const moveTo = (p: Pt) => {'), src.indexOf('const startSize'));
    expect(moveTo).not.toMatch(/writePage|commitSel|commitTo|pad\.commit/);
    expect(moveTo).toMatch(/pad\.live/);
    expect(src).toContain('function LiveRange(');
    expect(src).toContain("el.addEventListener('change', h)");
  });
});
