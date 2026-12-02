// @node: F16.5
// Plain view state of the Screen 3 redesign that several parts share: which pop-up is open and how Compare
// looks, plus what the Sandbox publishes for its pop-up controls (the controls left the main view). Never saved.
import type { BlockedEntry } from '../preview/blockedReport';
import type { PreviewMode } from '../preview/previewMode';
import type { WorkbenchComponent } from '../preview/workbenchDocument';
import { createStore, type Store } from './useStudioStore';

export type Screen3Popup = 'settings' | 'code' | null;
export type CompareMode = 'off' | 'side' | 'switch';
export type CompareBase = 'original' | 'last';

export interface Screen3Ui {
  popup: Screen3Popup;
  compare: CompareMode;
  base: CompareBase;
  /** In switch mode: which version is in view. */
  showing: 'before' | 'after';
  /** @node: F16.16 Share of the frame the Sandbox takes beside an open panel (0 = Sandbox folded away, 1 = panel folded away). */
  split: number | null;
}

export const INITIAL_SCREEN3_UI: Screen3Ui = { popup: null, compare: 'off', base: 'original', showing: 'after', split: null };

/** Below this share a side folds away when the divider is let go. */
export const FOLD_AT = 0.07;
/** Where the divider lands when let go at `ratio` (folds near the edges, else stays). Pure. */
export function settleSplit(ratio: number): number {
  const r = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0.5));
  if (r < FOLD_AT) return 0;
  if (r > 1 - FOLD_AT) return 1;
  return Math.round(r * 1000) / 1000;
}
export const setSplit = (v: number | null) => screen3Ui.update((s) => (s.split === v ? s : { ...s, split: v }));

export const screen3Ui: Store<Screen3Ui> = createStore<Screen3Ui>(INITIAL_SCREEN3_UI);

export const openPopup = (popup: Screen3Popup) => screen3Ui.update((s) => (s.popup === popup ? s : { ...s, popup }));
export const closePopup = () => openPopup(null);
export function setCompare(compare: CompareMode): void {
  screen3Ui.update((s) => (s.compare === compare ? s : { ...s, compare, showing: compare === 'switch' ? 'before' : 'after' }));
}

/** What the Sandbox stage publishes for the pop-up controls (Settings, Edit). Cleared when the stage unmounts. */
export interface SandboxControls {
  choices: PreviewMode[];
  pages: string[];
  entryPage?: string;
  components?: WorkbenchComponent[];
  chosenComponent?: string;
  blocked?: { blocked: readonly BlockedEntry[]; outsideStyles: readonly string[]; outsideScripts: readonly string[] };
  canMeasure: boolean;
  measureReason: string | null;
  reload(): void;
  check(widths: number[]): boolean;
}

export const sandboxControls: Store<SandboxControls | null> = createStore<SandboxControls | null>(null);

/** @node: F16.8 Which small Edit menu is open (one at a time), what it opens next to, and the last lasso loop. */
export type EditMenuId = 'fonts' | 'colour' | 'size' | 'corners' | 'spacing' | 'border' | 'shadow' | 'shape';
export interface LassoLoop {
  /** The loop the user drew, in preview-frame pixels. */
  points: Array<{ x: number; y: number }>;
  /** The element it lifted out, and that element's box in the same pixels. */
  key: string;
  box: { left: number; top: number; width: number; height: number };
}
export interface EditMenuState { open: EditMenuId | null; anchor: HTMLElement | null; loop: LassoLoop | null }
export const editMenu: Store<EditMenuState> = createStore<EditMenuState>({ open: null, anchor: null, loop: null });
export function openEditMenu(id: EditMenuId | null, anchor: HTMLElement | null = null): void {
  editMenu.update((s) => (s.open === id && s.anchor === anchor ? s : { ...s, open: id, anchor }));
}
