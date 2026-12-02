// @node: F16.7
// Font rule and shape model: fixed rules, no AI, hostile input never reaches a declaration.
import { describe, expect, it } from 'vitest';
import { loopSelect, outlineDecls, pointInPolygon, polygonValue, PRESET_POINTS, readableOn, SHAPE_PRESETS, shapeDecls, simplify } from '../src/edit/shapeModel';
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

// F16.16: shapes are an SVG fill with an outline that follows the shape (never clip-path), and grow so the text fits.
describe('shape presets', () => {
  const svgOf = (d: Array<{ prop: string; value: string }>) => decodeURIComponent(/^url\(data:image\/svg\+xml,(.*)\)$/.exec(d.find((x) => x.prop === 'background-image')!.value)![1]!);
  it('rounded, pill and square keep a real visible border, a fill, padding, and readable text', () => {
    const d = shapeDecls('pill', { width: 100, height: 40 }, { fill: '#111111', stroke: '#ffd27a' });
    const m = Object.fromEntries(d.map((x) => [x.prop, x.value]));
    expect(m).toMatchObject({ 'border-radius': '999px', 'clip-path': 'none', 'border-width': '2px', 'border-style': 'solid', 'border-color': '#ffd27a', 'background-color': '#111111', color: '#f5f5f5', 'padding-left': '22px' });
    expect(shapeDecls('round')[0]).toEqual({ prop: 'border-radius', value: '12px' });
    expect(shapeDecls('square')[0]).toEqual({ prop: 'border-radius', value: '0px' });
  });
  it('a star or hexagon is drawn, never clipped: its outline follows the shape and the box grows so the text fits', () => {
    for (const p of ['star', 'hexagon', 'diamond', 'triangle', 'arrow', 'circle'] as const) {
      const d = shapeDecls(p, { width: 100, height: 40 });
      const m = Object.fromEntries(d.map((x) => [x.prop, x.value]));
      expect(m['clip-path'], p).toBe('none');
      expect(m['border-style'], p).toBe('none');
      expect(svgOf(d), p).toMatch(/stroke='#[0-9a-f]{6}' stroke-width='3'/);
      expect(parseInt(m.width!, 10), p).toBeGreaterThanOrEqual(100);
      expect(parseInt(m.height!, 10), p).toBeGreaterThan(40);
      expect(m.display, p).toBe('inline-flex');
      expect(m['justify-content'], p).toBe('center');
    }
    const star = Object.fromEntries(shapeDecls('star', { width: 100, height: 40 }).map((x) => [x.prop, x.value]));
    expect(star.width).toBe(star.height);
  });
  it('every preset passes the guard and only the app-made shape picture is accepted', () => {
    for (const p of SHAPE_PRESETS) for (const x of shapeDecls(p.id, { width: 10, height: 10 })) expect(isSafeDeclaration(x), `${p.id} ${x.prop}`).toBe(true);
    expect(Object.keys(PRESET_POINTS)).toEqual(['triangle', 'diamond', 'hexagon', 'star', 'arrow']);
    const evil = `url(data:image/svg+xml,${encodeURIComponent("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><script>alert(1)</script></svg>")})`;
    expect(isSafeDeclaration({ prop: 'background-image', value: evil })).toBe(false);
    expect(isSafeDeclaration({ prop: 'background-image', value: 'url(data:image/svg+xml,%3Csvg%20onload%3Dalert(1)%3E)' })).toBe(false);
  });
});

describe('free outline', () => {
  const box = { left: 100, top: 100, width: 200, height: 100 };
  it('turns the loop into the element\'s own shape: an outlined SVG polygon, nothing clipped', () => {
    const r = outlineDecls([{ x: 100, y: 100 }, { x: 300, y: 100 }, { x: 300, y: 200 }, { x: 100, y: 200 }], box);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const m = Object.fromEntries(r.decls.map((x) => [x.prop, x.value]));
    expect(m['clip-path']).toBe('none');
    expect(decodeURIComponent(m['background-image']!)).toContain("<polygon points='1.5,1.5 98.5,1.5 98.5,98.5 1.5,98.5'");
    for (const d of r.decls) expect(isSafeDeclaration(d), d.prop).toBe(true);
  });
  it('simplifies a long loop to at most 40 points and keeps it valid', () => {
    const loop = Array.from({ length: 2000 }, (_, i) => { const a = (i / 2000) * Math.PI * 2; return { x: 200 + Math.cos(a) * 100 + (i % 7), y: 150 + Math.sin(a) * 50 + (i % 5) }; });
    const r = outlineDecls(loop, box);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const svg = decodeURIComponent(r.decls.find((d) => d.prop === 'background-image')!.value);
    const pts = /points='([^']*)'/.exec(svg)![1]!.split(' ').length;
    expect(pts).toBeGreaterThanOrEqual(3);
    expect(pts).toBeLessThanOrEqual(40);
  });
  it('refuses non-finite points, too few points, and a box without size', () => {
    expect(outlineDecls([{ x: NaN, y: 1 }, { x: 1, y: Infinity }, { x: 2, y: 2 }], box).ok).toBe(false);
    expect(outlineDecls([{ x: 1, y: 1 }, { x: 2, y: 2 }], box).ok).toBe(false);
    expect(outlineDecls([{ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 1 }], { ...box, width: 0 }).ok).toBe(false);
  });
  it('the clip-path guard still refuses anything that is not a plain polygon or inset', () => {
    for (const bad of ['polygon(0% 0%, 1% 1%)', 'polygon(0% 0%, 100% 0%, 101% 100%)', 'url(#x)', 'polygon(0px 0px, 1px 1px, 2px 2px)', 'circle(50%)']) expect(isSafeClipPath(bad), bad).toBe(false);
    expect(isSafeClipPath('none')).toBe(true);
    expect(polygonValue([[150, -3], [1.234, 50], [0, 0]])).toBe('polygon(100% 0%, 1.2% 50%, 0% 0%)');
  });
  it('simplify keeps the end points and drops points on a straight line', () => {
    expect(simplify([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }], 0.1)).toEqual([{ x: 0, y: 0 }, { x: 2, y: 0 }]);
  });
  it('picks readable text for a fill', () => {
    expect(readableOn('#000000')).toBe('#f5f5f5');
    expect(readableOn('#ffd27a')).toBe('#111111');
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
