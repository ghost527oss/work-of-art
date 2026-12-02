// @node: F16.15
// The Edit workspace: 30 features on 7 tabs, the canvas maths, and the code engine that rewrites the source (no AI).
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import EditWorkspace from '../src/components/screen3/EditWorkspace';
import { ALL_TOOLS, TABS } from '../src/components/screen3/workspaceTools';
import { alignOffsets, autoLayoutDecls, blurDecls, constraintDecls, cropDecls, distributeOffsets, fitScale, flipDecls, layerDecls, moveDecls, opacityDecls, parseRotate, parseScale, parseTranslate, relativePath, rotateDecls, toHex } from '../src/edit/canvasMath';
import { boardSvg, jpegPdf } from '../src/edit/exportBoard';
import { bodyBackground, drawingMarkup, duplicateElement, frameMarkup, imageMarkup, insertBeforeBodyEnd, outerRange, removeDrawing, removeElement, rewriteBodyStyle, shapeMarkup, textMarkup } from '../src/edit/sourceWrite';
import { isSafeDeclaration } from '../src/edit/styleModel';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { initialState, studioStore } from '../src/store/useStudioStore';

const PAGE = '<!doctype html>\n<html><head><title>t</title></head>\n<body>\n<main><button id="go" style="color: #112233">Order</button><img src="a.png"></main>\n</body></html>\n';

afterEach(() => studioStore.setState(initialState()));

describe('ribbon', () => {
  it('has seven Word-style tabs holding all 30 listed features', () => {
    expect(TABS.map((t) => t.label)).toEqual(['Canvas', 'Select', 'Draw', 'Shapes', 'Style', 'Arrange', 'Edit']);
    const features = new Set(TABS.flatMap((t) => t.tools.map((x) => x.feature)));
    for (let i = 1; i <= 30; i++) expect(features.has(i), `feature ${i}`).toBe(true);
    expect(ALL_TOOLS.some((t) => t.id === 'background')).toBe(true);
    expect(ALL_TOOLS.some((t) => t.id === 'pages')).toBe(true);
  });
  it('tools with sub-options open a small menu; the ribbon shows icons only and no clutter sentences', () => {
    for (const id of ['brush', 'shape', 'fill', 'align', 'text', 'zoom', 'layers', 'export']) expect(ALL_TOOLS.find((t) => t.id === id)?.menu, id).toBe(true);
    const s = buildSampleSnapshot('static-site', 1);
    studioStore.setState({ ...initialState(), experience: 'studio', snapshot: s });
    const pad = { setTool: vi.fn(), select: vi.fn(), clear: vi.fn(), live: vi.fn(), commit: vi.fn(), cancelLive: vi.fn(), removePreviewOnly: vi.fn(), tryFix: vi.fn(), keepSuggestion: vi.fn(), discardSuggestion: vi.fn(), setReply: vi.fn(), writeFile: vi.fn(() => null) };
    const m = renderToStaticMarkup(createElement(EditWorkspace, { pad: pad as never, preview: { setScripts: vi.fn(), setEntry: vi.fn() } as never, harness: { run: vi.fn(), stop: vi.fn(), submitText: vi.fn() } }));
    expect(m.match(/role="tab"/g)).toHaveLength(7);
    const toolsRow = m.slice(m.indexOf('<div class="s3-ribbon-tools"'), m.indexOf('<div class="s3-canvas'));
    expect(toolsRow.replace(/<[^>]+>/g, '')).toBe('');
    for (const junk of ['Opening this panel', 'Changes here', 'Select something in the preview', 'Preview Only (0)', 'Layout checks run', 'patch']) expect(m, junk).not.toContain(junk);
    expect(m).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('canvas maths', () => {
  it('fits the board and steps the zoom', () => {
    expect(fitScale(1000, 500, 548, 300, 24)).toBeCloseTo(0.5);
    expect(fitScale(0, 0, 10, 10)).toBe(1);
  });
  it('moves, rotates, flips, crops, layers, fades and blurs with safe declarations only', () => {
    expect(moveDecls({ x: 10, y: 5 }, 12.4, -7.6)).toEqual([{ prop: 'translate', value: '22px -3px' }]);
    expect(moveDecls({ x: 0, y: 0 }, 13, 13, 8, true)).toEqual([{ prop: 'translate', value: '16px 16px' }]);
    expect(rotateDecls(370)).toEqual([{ prop: 'rotate', value: '10deg' }]);
    expect(rotateDecls(22, true)).toEqual([{ prop: 'rotate', value: '15deg' }]);
    expect(flipDecls({ x: 1, y: 1 }, 'h')).toEqual([{ prop: 'scale', value: '-1 1' }]);
    expect(cropDecls(10, 0, 5, 60)).toEqual([{ prop: 'clip-path', value: 'inset(10% 0% 5% 49%)' }]);
    expect(layerDecls(3)).toEqual([{ prop: 'position', value: 'relative' }, { prop: 'z-index', value: '3' }]);
    expect(opacityDecls(0.456)).toEqual([{ prop: 'opacity', value: '0.46' }]);
    expect(blurDecls(4)).toEqual([{ prop: 'filter', value: 'blur(4px)' }]);
    for (const d of [...autoLayoutDecls({ direction: 'column', gap: 10, justify: 'center', align: 'stretch', wrap: true, padding: 4 }), ...constraintDecls('center'), ...constraintDecls('stretch')]) expect(isSafeDeclaration(d), `${d.prop}: ${d.value}`).toBe(true);
    expect(parseTranslate('12px 30px')).toEqual({ x: 12, y: 30 });
    expect(parseTranslate('none')).toEqual({ x: 0, y: 0 });
    expect(parseRotate('45deg')).toBe(45);
    expect(parseScale('-1 1')).toEqual({ x: -1, y: 1 });
  });
  it('the guard refuses anything outside the fixed rules', () => {
    for (const d of [{ prop: 'translate', value: '1px; color: red' }, { prop: 'rotate', value: '999deg' }, { prop: 'filter', value: 'url(#x)' }, { prop: 'position', value: 'fixed' }, { prop: 'background-image', value: 'url(https://evil.example/x.png)' }, { prop: 'background-image', value: 'url(../../etc/x.png)' }, { prop: 'background-image', value: 'url(javascript:alert(1))' }, { prop: 'opacity', value: '2' }, { prop: 'scale', value: '3 3' }]) {
      expect(isSafeDeclaration(d), `${d.prop}: ${d.value}`).toBe(false);
    }
    expect(isSafeDeclaration({ prop: 'background-image', value: 'url(img/logo.png)' })).toBe(true);
  });
  it('aligns and distributes', () => {
    const r = [{ id: 1, left: 0, top: 0, width: 10, height: 10 }, { id: 2, left: 50, top: 20, width: 20, height: 10 }, { id: 3, left: 100, top: 40, width: 10, height: 10 }];
    expect(alignOffsets(r, 'left', { width: 0, height: 0 }).get(2)).toEqual({ dx: -50, dy: 0 });
    expect(alignOffsets([r[0]!], 'center', { width: 200, height: 100 }).get(1)).toEqual({ dx: 95, dy: 0 });
    expect(alignOffsets([r[0]!], 'middle', { width: 200, height: 100 }).get(1)).toEqual({ dx: 0, dy: 45 });
    const d = distributeOffsets(r, 'h');
    expect(d.get(1)).toEqual({ dx: 0, dy: 0 });
    expect(d.get(3)).toEqual({ dx: 0, dy: 0 });
    expect(d.get(2)!.dx).toBe(-5);
  });
  it('reads colours for the eyedropper and makes relative picture paths', () => {
    expect(toHex('rgb(255, 0, 16)')).toBe('#ff0010');
    expect(toHex('rgba(0, 0, 0, 0)')).toBeNull();
    expect(toHex('#abc')).toBe('#aabbcc');
    expect(relativePath('index.html', 'img/a.png')).toBe('img/a.png');
    expect(relativePath('pages/x/a.html', 'img/a.png')).toBe('../../img/a.png');
    expect(relativePath('img/p.html', 'img/a.png')).toBe('a.png');
  });
});

describe('code engine (source rewrites, no AI)', () => {
  it('finds a whole element, duplicates it without its id, and removes it', () => {
    const at = PAGE.indexOf('<button');
    const r = outerRange(PAGE, at)!;
    expect(PAGE.slice(r.start, r.end)).toBe('<button id="go" style="color: #112233">Order</button>');
    const dup = duplicateElement(PAGE, at)!;
    expect(dup.match(/>Order<\/button>/g)).toHaveLength(2);
    expect(dup.match(/id="go"/g)).toHaveLength(1);
    expect(removeElement(PAGE, at)).not.toContain('Order');
    expect(outerRange(PAGE, 3)).toBeNull();
  });
  it('changes, replaces and removes the screen background on the body tag', () => {
    const a = rewriteBodyStyle(PAGE, [{ prop: 'background-color', value: '#112233' }])!;
    expect(a).toContain('<body style="background-color: #112233">');
    const b = rewriteBodyStyle(a, [{ prop: 'background-color', value: 'transparent' }, { prop: 'background-image', value: 'none' }])!;
    expect(b).toContain('<body style="background-color: transparent; background-image: none">');
    expect(bodyBackground(a)).toEqual({ color: '#112233', image: undefined });
    expect(rewriteBodyStyle('<p>no body</p>', [{ prop: 'color', value: '#000000' }])).toBeNull();
    expect(rewriteBodyStyle(PAGE, [{ prop: 'position', value: 'fixed' }])).toBeNull();
  });
  it('inserts drawings, shapes, text, frames and pictures before </body>, built from safe parts', () => {
    const draw = drawingMarkup('pb1', [{ points: [{ x: 10, y: 10 }, { x: 40, y: 30 }, { x: 80, y: 20 }], color: '#ff0000', width: 4, kind: 'brush' }])!;
    expect(draw).toMatch(/^<svg data-pb-draw="pb1"[^>]*style="position: absolute; left: [\d.]+px; top: [\d.]+px;/);
    expect(draw).toContain('stroke="#ff0000"');
    const page2 = insertBeforeBodyEnd(PAGE, draw);
    expect(page2.indexOf('data-pb-draw="pb1"')).toBeLessThan(page2.indexOf('</body>'));
    expect(removeDrawing(page2, 'pb1')).toBe(PAGE);
    for (const k of ['rectangle', 'ellipse', 'line', 'arrow', 'polygon', 'star'] as const) expect(shapeMarkup('pb2', k, { left: 5, top: 5, width: 50, height: 40 }, '#00ff00', '#000000', 2), k).toMatch(/^<svg data-pb-draw="pb2"/);
    expect(textMarkup('pb3', { left: 1, top: 1, width: 100, height: 20 }, '<script>alert(1)</script>', '#123456', 18)).toContain('&lt;script&gt;');
    expect(frameMarkup('pb4', { left: 0, top: 0, width: 300, height: 200 }, '#ffffff')).toContain('data-pb-frame');
    expect(imageMarkup('pb5', { left: 0, top: 0, width: 10, height: 10 }, 'img/a.png')).toContain('src="img/a.png"');
    expect(imageMarkup('pb5', { left: 0, top: 0, width: 10, height: 10 }, 'https://evil.example/a.png')).toBeNull();
    expect(drawingMarkup('BAD id', [{ points: [{ x: 1, y: 1 }], color: '#000000', width: 1 }])).toBeNull();
    expect(shapeMarkup('pb6', 'rectangle', { left: 0, top: 0, width: 10, height: 10 }, 'red;x', '"><b', 1)).not.toMatch(/red;x|"><b/);
  });
  it('the workspace and engine never call AI or the network', () => {
    for (const f of ['src/components/screen3/EditWorkspace.tsx', 'src/edit/sourceWrite.ts', 'src/edit/canvasMath.ts', 'src/edit/exportBoard.ts']) {
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/useAssistant|aiActions|\/api\/|fetch\(|XMLHttpRequest|dangerouslySetInnerHTML/);
    }
  });
});

describe('export', () => {
  it('makes a plain SVG and a valid one-page PDF', () => {
    const svg = boardSvg({ width: 200, height: 100, background: '#ffffff', objects: [{ left: 1, top: 2, width: 30, height: 20, fill: '#ff0000', text: '<b>', color: '#000000' }] });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="200" height="100"/);
    expect(svg).toContain('&lt;b&gt;');
    const pdf = new TextDecoder('latin1').decode(jpegPdf(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 2, 1, 150, 75));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Filter /DCTDecode');
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
  });
});
