// @node: F16.8
// The Edit dock: tool icons, small menus next to their buttons, fonts, shapes, and the source rewrite (no AI).
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DOCK_MENUS, DOCK_TOOLS, EditDock, FONT_CHOICES, FontsMenu, genericFor, ShapeMenu } from '../src/components/screen3/EditDock';
import { PropertyForm } from '../src/components/EditPads';
import { mergeStyle, parseInlineStyle, serializeStyle } from '../src/edit/inlineStyle';
import { shapeDecls } from '../src/edit/shapeModel';
import { fontFamily, isSafeDeclaration } from '../src/edit/styleModel';
import { editMenu, openEditMenu } from '../src/store/screen3Ui';

const pad = () => ({ setTool: vi.fn(), select: vi.fn(), clear: vi.fn(), live: vi.fn(), commit: vi.fn(() => ({ ok: true })), cancelLive: vi.fn(), removePreviewOnly: vi.fn(), tryFix: vi.fn(), keepSuggestion: vi.fn(), discardSuggestion: vi.fn(), setReply: vi.fn() });
const dock = (props: Partial<Parameters<typeof EditDock>[0]> = {}) => renderToStaticMarkup(createElement(EditDock, { pad: pad() as never, tool: 'select', selection: [], disabled: false, elements: [], ...props }));

afterEach(() => editMenu.setState({ open: null, anchor: null, loop: null }));

describe('Edit dock', () => {
  it('has round icon tools (Select, Lasso, Background) and style icons, all without visible text', () => {
    const m = dock();
    for (const t of DOCK_TOOLS) expect(m).toContain(`aria-label="${t.label}"`);
    for (const t of DOCK_MENUS) expect(m).toContain(`aria-label="${t.label}"`);
    expect(m.replace(/<option[\s\S]*?<\/option>/g, '').replace(/<[^>]+>/g, '').replace('Pick from list', '')).toBe('');
  });
  it('style icons wait for a selection, and say so in their hover help', () => {
    const m = dock();
    expect(m).toMatch(/aria-label="Fonts" data-hint="Fonts\. Select something first"[^>]*disabled=""/);
    expect(dock({ selection: ['k'] })).not.toMatch(/aria-label="Fonts"[^>]*disabled=""/);
  });
  it('opens one small menu at a time, next to its button, only with a selection', () => {
    openEditMenu('fonts');
    expect(dock()).not.toContain('class="s3-menu"');
    const m = dock({ selection: ['k'] });
    expect(m.match(/class="s3-menu"/g)).toHaveLength(1);
    expect(m).toContain('aria-label="Fonts"');
    expect(m).toContain('role="listbox"');
    openEditMenu('shape');
    expect(dock({ selection: ['k'] })).toContain('data-shape="hexagon"');
  });
});

describe('Fonts menu', () => {
  it('lists every font in its own face, each through the font rule', () => {
    const m = renderToStaticMarkup(createElement(FontsMenu, { onCommit: vi.fn() }));
    expect(FONT_CHOICES.length).toBeGreaterThan(30);
    for (const [name, generic] of FONT_CHOICES) {
      const r = fontFamily(name, generic);
      expect(r.ok, name).toBe(true);
      if (r.ok) expect(m).toContain(`font-family:${r.decl.value}`);
    }
    expect(m).toContain('Fonts on this computer');
  });
  it('guesses a fallback for local fonts', () => {
    expect(genericFor('Fira Mono')).toBe('monospace');
    expect(genericFor('Noto Serif')).toBe('serif');
    expect(genericFor('Noto Sans')).toBe('sans-serif');
  });
});

describe('Shape menu and the source rewrite', () => {
  it('lists the presets and offers the lasso outline only after a loop around that one element', () => {
    const m = renderToStaticMarkup(createElement(ShapeMenu, { selection: ['k'], onCommit: vi.fn() }));
    expect(m).toContain('data-shape="circle"');
    expect(m).toMatch(/<button type="button" disabled="">Use my lasso outline/);
    editMenu.setState({ open: null, anchor: null, loop: { key: 'k', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], box: { left: 0, top: 0, width: 10, height: 10 } } });
    expect(renderToStaticMarkup(createElement(ShapeMenu, { selection: ['k'], onCommit: vi.fn() }))).not.toContain('disabled=""');
  });
  it('a shape replaces the old one in the element style by fixed rules (the same writer every edit uses)', () => {
    const existing = parseInlineStyle('color: #112233; border-radius: 4px')!;
    const hex = shapeDecls('hexagon', { width: 100, height: 40 });
    for (const d of hex) expect(isSafeDeclaration(d)).toBe(true);
    const merged = serializeStyle(mergeStyle(existing, hex));
    expect(merged).toContain('background-image: url(data:image/svg+xml,');
    expect(merged).toContain('clip-path: none');
    expect(merged).not.toContain('4px');
    const back = serializeStyle(mergeStyle(parseInlineStyle(merged)!, shapeDecls('pill')));
    expect(back).toContain('border-radius: 999px');
    expect(back).toContain('background-image: none');
    expect(parseInlineStyle(back)).not.toBeNull();
  });
  it('no AI is reached from the edit dock, the shape model, or the overlay', () => {
    for (const f of ['src/components/screen3/EditDock.tsx', 'src/edit/shapeModel.ts', 'src/components/EditOverlay.tsx']) {
      const src = readFileSync(f, 'utf8');
      expect(src, f).not.toMatch(/useAssistant|aiActions|\/api\/assistant|fetch\(/);
    }
  });
  it('the long form still renders the same seven groups (kept for other screens and tests)', () => {
    const m = renderToStaticMarkup(createElement(PropertyForm, { disabled: false, onCommit: vi.fn(), onResetGroup: vi.fn() }));
    for (const g of ['Size', 'Corners', 'Spacing', 'Border', 'Shadow', 'Text', 'Background']) expect(m).toContain(`<summary>${g}</summary>`);
  });
});
