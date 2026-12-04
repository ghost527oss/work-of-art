// @node: F16.8
// The Edit dock: round tool icons (Select, Lasso, Background) and style icons (Fonts, Colour, Size, Corners,
// Spacing, Border, Shadow, Shape). Each style icon opens a very small menu right next to it, like the font or
// tool pop-up in MS Word or MS Paint, with only that group's choices. Every choice goes through the Edit pad's
// normal commit path (practice copy, History, Undo), and shapes and fonts are made by fixed rules (no AI).
import { useRef, useState, useSyncExternalStore } from 'react';
import { previewHandle, previewInfoStore } from '../../edit/previewHandle';
import { parseTranslate } from '../../edit/canvasMath';
import { readMirror, readRects } from '../../edit/previewEditDom';
import { outlineDecls, SHAPE_PRESETS, shapeDecls, type ShapePreset } from '../../edit/shapeModel';
import { fontFamily, GENERIC_FAMILIES, type StyleDeclaration } from '../../edit/styleModel';
import type { EditActions } from '../../hooks/useEditPad';
import type { ElementEntry } from '../../preview/previewDocument';
import type { EditTool } from '../../store/editSlice';
import { editMenu, openEditMenu, type EditMenuId } from '../../store/screen3Ui';
import { BackgroundFields, BorderFields, CornerFields, ShadowFields, SizeFields, SpacingFields, TextFields } from '../EditPads';
import { AnchoredMenu } from './AnchoredMenu';
import { IconButton } from './IconButton';
import type { IconName } from './icons';

export const DOCK_TOOLS: ReadonlyArray<{ id: EditTool; icon: IconName; label: string; hint: string }> = [
  { id: 'select', icon: 'pointer', label: 'Select', hint: 'Select' },
  { id: 'lasso', icon: 'lasso', label: 'Lasso', hint: 'Lasso: draw around a button or block' },
  { id: 'background', icon: 'bucket', label: 'Background', hint: 'Select the page background' },
];

export const DOCK_MENUS: ReadonlyArray<{ id: EditMenuId; icon: IconName; label: string; hint: string }> = [
  { id: 'fonts', icon: 'font', label: 'Fonts', hint: 'Fonts' },
  { id: 'colour', icon: 'drop', label: 'Colour', hint: 'Colour' },
  { id: 'size', icon: 'resize', label: 'Size', hint: 'Size' },
  { id: 'corners', icon: 'border', label: 'Corners', hint: 'Rounded corners' },
  { id: 'spacing', icon: 'spacing', label: 'Spacing', hint: 'Spacing' },
  { id: 'border', icon: 'border', label: 'Border', hint: 'Border' },
  { id: 'shadow', icon: 'shadow', label: 'Shadow', hint: 'Shadow' },
  { id: 'shape', icon: 'shape', label: 'Shape', hint: 'Change the shape' },
];

/** Common fonts with the generic family they fall back to. */
export const FONT_CHOICES: ReadonlyArray<readonly [string, string]> = [
  ['Arial', 'sans-serif'], ['Helvetica', 'sans-serif'], ['Verdana', 'sans-serif'], ['Tahoma', 'sans-serif'], ['Trebuchet MS', 'sans-serif'],
  ['Segoe UI', 'sans-serif'], ['Gill Sans', 'sans-serif'], ['Inter', 'sans-serif'], ['Roboto', 'sans-serif'], ['Open Sans', 'sans-serif'],
  ['Lato', 'sans-serif'], ['Montserrat', 'sans-serif'], ['Poppins', 'sans-serif'], ['Georgia', 'serif'], ['Times New Roman', 'serif'],
  ['Garamond', 'serif'], ['Palatino', 'serif'], ['Book Antiqua', 'serif'], ['Cambria', 'serif'], ['Merriweather', 'serif'],
  ['Playfair Display', 'serif'], ['Courier New', 'monospace'], ['Consolas', 'monospace'], ['Lucida Console', 'monospace'], ['Monaco', 'monospace'],
  ['Fira Code', 'monospace'], ['JetBrains Mono', 'monospace'], ['Comic Sans MS', 'cursive'], ['Brush Script MT', 'cursive'], ['Impact', 'fantasy'],
  ['Papyrus', 'fantasy'], ...GENERIC_FAMILIES.map((g) => [g, g] as const),
];

const MONO = /mono|code|console|courier/i;
const SERIF = /serif|times|georgia|garamond|palatino|cambria|book|merri/i;
/** A generic fallback guessed from a local font's name. */
export function genericFor(name: string): string {
  if (MONO.test(name)) return 'monospace';
  if (SERIF.test(name) && !/sans/i.test(name)) return 'serif';
  return 'sans-serif';
}

/** Local font families from the browser (only after the user asks; the browser shows its own prompt). */
async function localFamilies(): Promise<string[] | null> {
  const q = (window as unknown as { queryLocalFonts?: () => Promise<Array<{ family: string }>> }).queryLocalFonts;
  if (typeof q !== 'function') return null;
  try {
    const fonts = await q();
    return [...new Set(fonts.map((f) => f.family))].filter((n) => fontFamily(n).ok).sort().slice(0, 400);
  } catch {
    return null;
  }
}

export function FontsMenu({ onCommit }: { onCommit(d: StyleDeclaration[]): void }) {
  const [filter, setFilter] = useState('');
  const [local, setLocal] = useState<string[] | null>(null);
  const [note, setNote] = useState('');
  const all: Array<readonly [string, string]> = [...FONT_CHOICES, ...(local ?? []).filter((n) => !FONT_CHOICES.some(([c]) => c === n)).map((n) => [n, genericFor(n)] as const)];
  const shown = all.filter(([n]) => !filter || n.toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="s3-fonts">
      <input type="search" aria-label="Find a font" placeholder="Find a font" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ul className="s3-font-list" role="listbox" aria-label="Fonts">
        {shown.map(([name, generic]) => {
          const r = fontFamily(name, generic);
          if (!r.ok) return null;
          return (
            <li key={name} role="option" aria-selected="false">
              <button type="button" className="s3-font-row" style={{ fontFamily: r.decl.value }} onClick={() => onCommit([r.decl])}>{name}</button>
            </li>
          );
        })}
      </ul>
      {local === null && (
        <p><button type="button" onClick={() => { void localFamilies().then((l) => { if (l) setLocal(l); else setNote('This browser does not share its font list.'); }); }}>Fonts on this computer</button></p>
      )}
      {note && <p className="note">{note}</p>}
    </div>
  );
}

/** The box of the one selected element in preview-frame pixels, if it can be read. */
function selectedBox(keys: readonly string[], elements: readonly ElementEntry[]): { left: number; top: number; width: number; height: number } | null {
  if (keys.length !== 1) return null;
  const id = elements.find((e) => e.key === keys[0])?.id;
  const doc = previewHandle.frame?.contentDocument;
  if (id === undefined || !doc) return null;
  try { return readRects(doc, [id])[0] ?? null; } catch { return null; }
}

/** Phase 5 C2: where the one selected element sits now (its `translate`) and how its width is measured, so the lasso outline lands exactly on the loop. */
function selectedLook(keys: readonly string[], elements: readonly ElementEntry[]): { origin: { x: number; y: number }; borderBox: boolean } | undefined {
  if (keys.length !== 1) return undefined;
  const id = elements.find((e) => e.key === keys[0])?.id;
  const doc = previewHandle.frame?.contentDocument;
  if (id === undefined || !doc) return undefined;
  try {
    const m = readMirror(doc, id);
    return m ? { origin: parseTranslate(m.translate), borderBox: m.style('box-sizing') === 'border-box' } : undefined;
  } catch { return undefined; }
}

export function ShapeMenu({ selection, onCommit }: { selection: readonly string[]; onCommit(d: StyleDeclaration[]): void }) {
  const loop = useSyncExternalStore(editMenu.subscribe, () => editMenu.getState().loop, () => editMenu.getState().loop);
  const [error, setError] = useState('');
  const elements = previewInfoStore.getState().elements;
  const usable = !!loop && selection.length === 1 && loop.key === selection[0];
  const apply = (p: ShapePreset) => { setError(''); onCommit(shapeDecls(p, selectedBox(selection, elements) ?? undefined)); };
  return (
    <div className="s3-shapes">
      <div className="s3-shape-grid">
        {SHAPE_PRESETS.map((p) => <button key={p.id} type="button" data-shape={p.id} onClick={() => apply(p.id)}>{p.label}</button>)}
      </div>
      <p>
        <button type="button" disabled={!usable} onClick={() => {
          if (!loop) return;
          const r = outlineDecls(loop.points, loop.box, undefined, selectedLook(selection, elements));
          if (r.ok) { setError(''); onCommit(r.decls); } else setError(r.error);
        }}>Use my lasso outline</button>
      </p>
      {!usable && <p className="note">Draw around one element with the Lasso to use your own outline.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

export interface EditDockProps {
  pad: EditActions;
  tool: EditTool;
  selection: readonly string[];
  disabled: boolean;
  elements: readonly ElementEntry[];
}

export function EditDock({ pad, tool, selection, disabled, elements }: EditDockProps) {
  const menu = useSyncExternalStore(editMenu.subscribe, editMenu.getState, editMenu.getState);
  const buttons = useRef(new Map<EditMenuId, HTMLButtonElement>());
  const noSelection = selection.length === 0;
  const commit = (d: StyleDeclaration[]) => { if (d.length) pad.commit(d); };
  const reset = (props: string[]) => { const keys = new Set(selection); pad.removePreviewOnly((c) => keys.has(c.elementKey) && props.includes(c.property)); };
  const p = { onCommit: commit, onResetGroup: reset };
  const body = (id: EditMenuId) => {
    switch (id) {
      case 'fonts': return <><FontsMenu onCommit={commit} /><TextFields {...p} /></>;
      case 'colour': return <><TextFields {...p} /><BackgroundFields {...p} /></>;
      case 'size': return <SizeFields {...p} />;
      case 'corners': return <CornerFields {...p} />;
      case 'spacing': return <SpacingFields {...p} />;
      case 'border': return <BorderFields {...p} />;
      case 'shadow': return <ShadowFields {...p} />;
      default: return <ShapeMenu selection={selection} onCommit={commit} />;
    }
  };
  const open = menu.open && !disabled && !noSelection ? menu.open : null;
  const label = DOCK_MENUS.find((m) => m.id === open)?.label ?? '';
  return (
    <div className="s3-dock">
      <div className="s3-dock-row" role="group" aria-label="Edit tools">
        {DOCK_TOOLS.map((t) => <IconButton key={t.id} icon={t.icon} label={t.label} hint={t.hint} size="sm" pressed={tool === t.id} disabled={disabled} onClick={() => pad.setTool(t.id)} />)}
        <label className="s3-pick">
          <span className="s3-visually-hidden">Pick from list</span>
          <select aria-label="Pick from list" disabled={disabled} value="" onChange={(e) => e.target.value && pad.select([e.target.value])}>
            <option value="">Pick an element</option>
            {elements.slice(0, 200).map((e) => <option key={e.key} value={e.key}>{`${e.tag}, line ${e.line}`}</option>)}
          </select>
        </label>
      </div>
      <div className="s3-dock-row" role="group" aria-label="Style">
        {DOCK_MENUS.map((m) => (
          <IconButton
            key={m.id}
            ref={(el) => { if (el) buttons.current.set(m.id, el); else buttons.current.delete(m.id); }}
            icon={m.icon} label={m.label} size="sm"
            hint={noSelection ? `${m.hint}. Select something first` : m.hint}
            pressed={open === m.id}
            disabled={disabled || noSelection}
            data-menu={m.id}
            onClick={(e) => openEditMenu(open === m.id ? null : m.id, e.currentTarget)}
          />
        ))}
      </div>
      {open && (
        <AnchoredMenu anchor={menu.anchor ?? buttons.current.get(open) ?? null} title={label} onClose={() => openEditMenu(null)} width={open === 'fonts' ? 260 : 250}>
          {body(open)}
        </AnchoredMenu>
      )}
    </div>
  );
}
