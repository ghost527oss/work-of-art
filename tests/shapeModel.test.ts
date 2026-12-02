// @node: F16.7
// Font rule and shape model: fixed rules, no AI, hostile input never reaches a declaration.
import { describe, expect, it } from 'vitest';
import { loopSelect, outlineDecls, pointInPolygon, polygonValue, PRESET_POINTS, SHAPE_PRESETS, shapeDecls, simplify } from '../src/edit/shapeModel';
import { fontFamily, isSafeClipPath, isSafeDeclaration } from '../src/edit/styleModel';

describe('font family rule', () => {
  it('writes an unquoted name with a generic fallback', () => {
    expect(fontFamily('Georgia', 'serif')).toEqual({ ok: true, decl: { prop: 'font-family', value: 'Georgia, serif' } });
    expect(fontFamily('Times New Roman', 'serif')).toEqual({ ok: true, decl: { prop: 'font-family', value: 'Times New Roman, serif' } });
    expect(fontFamily('  Fira   Code ', 'monospace')).toEqual({ ok: true, decl: { prop: 'font-family', value: 'Fira Code, monospace' } });
    expect(fontFamily('monospace')).toEqual({ ok: true, decl: { prop: 'font-family', value: 'monospace' } });
    expect(fontFamily('Arial', 'nonsense')).toEqual({ ok: true, decl: { prop: 'font-family', value: 'Arial, sans-serif' } });
  });
  it('refuses quotes, semicolons, braces, url(, long and odd names', () => {
    for (const bad of ['"Arial"', "Arial'", 'Arial; color: red', 'A{b}', 'url(x)', 'x'.repeat(65), '', '9Lives', 'a b c d e f g', 'Arial<script>', 'expression(1)']) {
      expect(fontFamily(bad).ok, bad).toBe(false);
    }
    expect(fontFamily(42 as unknown).ok).toBe(false);
  });
  it('the last guard accepts only what the rule makes', () => {
    expect(isSafeDeclaration({ prop: 'font-family', value: 'Georgia, serif' })).toBe(true);
    expect(isSafeDeclaration({ prop: 'font-family', value: 'serif' })).toBe(true);
    expect(isSafeDeclaration({ prop: 'font-family', value: 'Georgia, serif; color: red' })).toBe(false);
    expect(isSafeDeclaration({ prop: 'font-family', value: '"Georgia"' })).toBe(false);
  });
});

describe('shape presets', () => {
  it('rounded corners use border-radius and clear any clip', () => {
    expect(shapeDecls('round')).toEqual([{ prop: 'border-radius', value: '12px' }, { prop: 'clip-path', value: 'none' }]);
    expect(shapeDecls('pill')[0]).toEqual({ prop: 'border-radius', value: '999px' });
    expect(shapeDecls('square')[0]).toEqual({ prop: 'border-radius', value: '0px' });
  });
  it('a circle makes the box square at its larger side', () => {
    expect(shapeDecls('circle', { width: 120, height: 40 })).toEqual([
      { prop: 'width', value: '120px' }, { prop: 'height', value: '120px' }, { prop: 'border-radius', value: '50%' }, { prop: 'clip-path', value: 'none' },
    ]);
    expect(shapeDecls('circle')).toEqual([{ prop: 'border-radius', value: '50%' }, { prop: 'clip-path', value: 'none' }]);
  });
  it('polygon presets give exact clip-path values that pass the guard', () => {
    expect(shapeDecls('diamond')).toEqual([{ prop: 'clip-path', value: 'polygon(50% 0%, 100% 50%, 50% 100%, 0% 50%)' }, { prop: 'border-radius', value: '0px' }]);
    for (const p of SHAPE_PRESETS) {
      const d = shapeDecls(p.id, { width: 10, height: 10 });
      expect(d.length, p.id).toBeGreaterThan(0);
      for (const x of d) expect(isSafeDeclaration(x), `${p.id} ${x.value}`).toBe(true);
    }
    expect(Object.keys(PRESET_POINTS)).toEqual(['triangle', 'diamond', 'hexagon', 'star', 'arrow']);
  });
});

describe('free outline', () => {
  const box = { left: 100, top: 100, width: 200, height: 100 };
  it('turns a loop into percent points of the box, clamped to 0..100', () => {
    const r = outlineDecls([{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 400, y: 250 }, { x: 100, y: 200 }], box);
    expect(r).toEqual({ ok: true, decls: [{ prop: 'clip-path', value: 'polygon(0% 0%, 100% 0%, 100% 100%, 0% 100%)' }, { prop: 'border-radius', value: '0px' }] });
  });
  it('simplifies a long loop to at most 40 points and keeps it valid', () => {
    const loop = Array.from({ length: 2000 }, (_, i) => { const a = (i / 2000) * Math.PI * 2; return { x: 200 + Math.cos(a) * 100 + (i % 7), y: 150 + Math.sin(a) * 50 + (i % 5) }; });
    const r = outlineDecls(loop, box);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const pts = r.decls[0]!.value.match(/%/g)!.length / 2;
    expect(pts).toBeGreaterThanOrEqual(3);
    expect(pts).toBeLessThanOrEqual(40);
    expect(isSafeClipPath(r.decls[0]!.value)).toBe(true);
  });
  it('refuses non-finite points, too few points, and a box without size', () => {
    expect(outlineDecls([{ x: NaN, y: 1 }, { x: 1, y: Infinity }, { x: 2, y: 2 }], box).ok).toBe(false);
    expect(outlineDecls([{ x: 1, y: 1 }, { x: 2, y: 2 }], box).ok).toBe(false);
    expect(outlineDecls([{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 1 }], { ...box, width: 0 }).ok).toBe(false);
  });
  it('the clip-path guard refuses anything that is not a plain polygon', () => {
    for (const bad of ['polygon(0% 0%, 1% 1%)', 'polygon(0% 0%, 100% 0%, 101% 100%)', 'url(#x)', 'polygon(0px 0px, 1px 1px, 2px 2px)', `polygon(${Array.from({ length: 41 }, () => '1% 1%').join(', ')})`, 'circle(50%)', 'polygon(0% 0%, 50% 50%, 9% 9%); color: red']) {
      expect(isSafeClipPath(bad), bad).toBe(false);
    }
    expect(isSafeClipPath('none')).toBe(true);
    expect(polygonValue([[150, -3], [1.234, 50], [0, 0]])).toBe('polygon(100% 0%, 1.2% 50%, 0% 0%)');
  });
  it('simplify keeps the end points and drops points on a straight line', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], 0.1)).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }]);
  });
});

describe('free-form lasso selection', () => {
  const loop = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
  it('tests points against the loop', () => {
    expect(pointInPolygon({ x: 50, y: 50 }, loop)).toBe(true);
    expect(pointInPolygon({ x: 150, y: 50 }, loop)).toBe(false);
  });
  it('selects elements whose centre is inside, keeping the outermost of a nested pair', () => {
    const rects = [
      { id: 1, left: 10, top: 10, width: 40, height: 20 },
      { id: 2, parentId: 1, left: 12, top: 12, width: 10, height: 10 },
      { id: 3, left: 200, top: 10, width: 40, height: 20 },
    ];
    expect(loopSelect(rects, loop)).toEqual([1]);
    expect(loopSelect(rects, loop.slice(0, 2))).toEqual([]);
  });
});
