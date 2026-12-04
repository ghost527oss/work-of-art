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

// @node: F16.7 Phase 5 C2: the lasso outline is exactly what was drawn: its size, its points and its place.
describe('outlineDecls follows the loop (Phase 5 C2)', () => {
  const val = (decls: Array<{ prop: string; value: string }>, p: string) => decls.find((d) => d.prop === p)?.value;
  const polygonOf = (decls: Array<{ prop: string; value: string }>): Array<[number, number]> => {
    const url = decodeURIComponent(val(decls, 'background-image')!);
    const pts = /points='([^']+)'/.exec(url)![1]!.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
    return pts;
  };
  // a button at (664..736, 441..465) with a triangle drawn round it, bigger and up-left of the button
  const button = { left: 664, top: 441, width: 72, height: 24 };
  const triangle = [{ x: 700, y: 418 }, { x: 770, y: 488 }, { x: 640, y: 488 }, { x: 700, y: 418 }];

  it('is the size of the loop, not of the button: width and height are the loop box', () => {
    const r = outlineDecls(triangle, button);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(val(r.decls, 'width')).toBe('130px');
    expect(val(r.decls, 'height')).toBe('70px');
  });
  it('a content-box element has its padding taken off, so its whole box is the loop box', () => {
    const r = outlineDecls(triangle, button, undefined, { borderBox: false });
    if (!r.ok) throw new Error('not ok');
    expect(val(r.decls, 'width')).toBe('110px'); // 130 - 2 x 10
    expect(val(r.decls, 'height')).toBe('58px'); // 70 - 2 x 6
  });
  it('moves the element so the shape sits where the loop was drawn (its translate, from where it is now)', () => {
    const r = outlineDecls(triangle, button, undefined, { origin: { x: 0, y: 0 } });
    if (!r.ok) throw new Error('not ok');
    expect(val(r.decls, 'translate')).toBe('-24px -23px'); // loop left 640 - button left 664; loop top 418 - button top 441
    const moved = outlineDecls(triangle, { ...button, left: 664 + 12, top: 441 + 5 }, undefined, { origin: { x: 12, y: 5 } });
    if (!moved.ok) throw new Error('not ok');
    expect(val(moved.decls, 'translate')).toBe('-24px -23px'); // the same place whatever it was moved to before
    const still = outlineDecls(triangle, button);
    if (!still.ok) throw new Error('not ok');
    expect(val(still.decls, 'translate')).toBeUndefined(); // no origin given: the element is not moved
  });
  it('the points are the loop\'s own, as percent of the loop box, not a preset', () => {
    const r = outlineDecls(triangle, button);
    if (!r.ok) throw new Error('not ok');
    const pts = polygonOf(r.decls);
    expect(pts).toHaveLength(3);
    // apex at (700,418) is 46.2% across the 130 px box and the top; the base corners are the bottom corners
    const near = (a: number, b: number) => Math.abs(a - b) < 3;
    expect(pts.some(([x, y]) => near(x, 1.5 + 0.97 * 46.2) && near(y, 1.5))).toBe(true);
    expect(pts.some(([x, y]) => near(x, 98.5) && near(y, 98.5))).toBe(true);
    expect(pts.some(([x, y]) => near(x, 1.5) && near(y, 98.5))).toBe(true);
  });
  it('a hand-drawn heart keeps its notch and is not turned into a circle, star or any preset', () => {
    const heart: Array<{ x: number; y: number }> = [];
    for (let t = 0; t <= Math.PI * 2; t += 0.1) heart.push({ x: 200 + 16 * Math.sin(t) ** 3 * 4, y: 200 - (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * 4 });
    const r = outlineDecls(heart, { left: 180, top: 180, width: 40, height: 30 });
    if (!r.ok) throw new Error('not ok');
    const pts = polygonOf(r.decls);
    expect(pts.length).toBeGreaterThan(8);
    expect(pts.length).toBeLessThanOrEqual(40);
    const top = pts.filter(([, y]) => y < 14);
    expect(top.length).toBeGreaterThanOrEqual(2); // the two lobes
    const xs = top.map(([x]) => x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(30); // set apart: the notch between them is kept
    for (const preset of Object.values(PRESET_POINTS)) expect(pts.length === preset!.length && pts.every(([x, y], i) => Math.abs(x - preset![i]![0]) < 4 && Math.abs(y - preset![i]![1]) < 4)).toBe(false);
  });
  it('the shape and the loop agree when drawn back: every drawn point is inside the shape and the shape is inside the loop box', () => {
    const r = outlineDecls(triangle, button, undefined, { origin: { x: 0, y: 0 }, borderBox: true });
    if (!r.ok) throw new Error('not ok');
    const w = Number.parseInt(val(r.decls, 'width')!, 10);
    const h = Number.parseInt(val(r.decls, 'height')!, 10);
    const [tx, ty] = val(r.decls, 'translate')!.split(' ').map((v) => Number.parseInt(v, 10)) as [number, number];
    const left = button.left + tx;
    const top = button.top + ty;
    expect([left, top, w, h]).toEqual([640, 418, 130, 70]);
    const drawn = polygonOf(r.decls).map(([x, y]) => ({ x: left + ((x - 1.5) / 97) * w, y: top + ((y - 1.5) / 97) * h }));
    for (const p of drawn) { expect(p.x).toBeGreaterThanOrEqual(639); expect(p.x).toBeLessThanOrEqual(771); expect(p.y).toBeGreaterThanOrEqual(417); expect(p.y).toBeLessThanOrEqual(489); }
  });
});
