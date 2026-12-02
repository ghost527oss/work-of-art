// @node: F16.15
// The Edit workspace ribbon: seven MS Word-style tabs holding the 30 combined Figma and Paint features. Each tool
// shows only its icon; a tool with sub-options (`menu: true`) opens a small pop-up beside it when clicked.
import type { IconName } from './icons';

export type TabId = 'canvas' | 'select' | 'draw' | 'shapes' | 'style' | 'arrange' | 'edit';

export type ToolId =
  | 'zoom' | 'hand' | 'rulers' | 'grid'
  | 'select' | 'box' | 'lasso' | 'handles'
  | 'pencil' | 'brush' | 'eraser' | 'bucket' | 'pen'
  | 'shape' | 'text' | 'image' | 'frame'
  | 'fill' | 'stroke' | 'eyedropper' | 'palette' | 'effects' | 'opacity'
  | 'layers' | 'align' | 'autolayout'
  | 'undo' | 'redo' | 'history' | 'copy' | 'paste' | 'duplicate' | 'delete' | 'crop' | 'flip' | 'rotate' | 'resize' | 'export' | 'save'
  | 'background' | 'pages';

export interface ToolDef {
  id: ToolId;
  icon: IconName;
  label: string;
  /** Has a small pop-up menu of sub-options. */
  menu?: boolean;
  /** A canvas mode (stays on) rather than a one-shot action. */
  mode?: boolean;
  /** Works on the selection (disabled without one). */
  needsSelection?: boolean;
  /** Which of the 30 listed features it covers. */
  feature: number;
}

export const TABS: ReadonlyArray<{ id: TabId; label: string; icon: IconName; tools: ToolDef[] }> = [
  { id: 'canvas', label: 'Canvas', icon: 'fitScreen', tools: [
    { id: 'zoom', icon: 'zoomIn', label: 'Zoom', menu: true, feature: 1 },
    { id: 'hand', icon: 'hand', label: 'Hand: move around the canvas', mode: true, feature: 2 },
    { id: 'rulers', icon: 'ruler', label: 'Rulers and guides', menu: true, feature: 3 },
    { id: 'grid', icon: 'gridDots', label: 'Grid and snap', menu: true, feature: 4 },
  ] },
  { id: 'select', label: 'Select', icon: 'pointer', tools: [
    { id: 'select', icon: 'move', label: 'Select and move', mode: true, feature: 5 },
    { id: 'box', icon: 'boxSelect', label: 'Box select', mode: true, feature: 6 },
    { id: 'lasso', icon: 'lasso', label: 'Lasso select', mode: true, feature: 7 },
    { id: 'handles', icon: 'handles', label: 'Resize and rotate', menu: true, needsSelection: true, feature: 8 },
  ] },
  { id: 'draw', label: 'Draw', icon: 'brush', tools: [
    { id: 'pencil', icon: 'pencil', label: 'Pencil', mode: true, feature: 9 },
    { id: 'brush', icon: 'brush', label: 'Brush', mode: true, menu: true, feature: 10 },
    { id: 'eraser', icon: 'eraser', label: 'Eraser: removes drawings it touches', mode: true, feature: 11 },
    { id: 'bucket', icon: 'bucket', label: 'Fill bucket', mode: true, feature: 12 },
    { id: 'pen', icon: 'pen', label: 'Pen: click points, double-click to finish', mode: true, feature: 13 },
  ] },
  { id: 'shapes', label: 'Shapes', icon: 'shape', tools: [
    { id: 'shape', icon: 'rectangle', label: 'Shapes', mode: true, menu: true, feature: 14 },
    { id: 'text', icon: 'text', label: 'Text', mode: true, menu: true, feature: 15 },
    { id: 'image', icon: 'image', label: 'Picture', mode: true, menu: true, feature: 16 },
    { id: 'frame', icon: 'frame', label: 'Frame', mode: true, feature: 17 },
  ] },
  { id: 'style', label: 'Style', icon: 'palette', tools: [
    { id: 'fill', icon: 'fill', label: 'Fill', menu: true, needsSelection: true, feature: 18 },
    { id: 'stroke', icon: 'stroke', label: 'Stroke and outline', menu: true, needsSelection: true, feature: 19 },
    { id: 'eyedropper', icon: 'eyedropper', label: 'Pick a colour', mode: true, feature: 20 },
    { id: 'palette', icon: 'palette', label: 'Colours', menu: true, feature: 21 },
    { id: 'effects', icon: 'effects', label: 'Shadow and blur', menu: true, needsSelection: true, feature: 22 },
    { id: 'opacity', icon: 'opacity', label: 'Opacity and corners', menu: true, needsSelection: true, feature: 23 },
  ] },
  { id: 'arrange', label: 'Arrange', icon: 'layers', tools: [
    { id: 'layers', icon: 'layers', label: 'Layers', menu: true, feature: 24 },
    { id: 'align', icon: 'align', label: 'Align, distribute and group', menu: true, needsSelection: true, feature: 25 },
    { id: 'autolayout', icon: 'autolayout', label: 'Auto layout and constraints', menu: true, needsSelection: true, feature: 26 },
  ] },
  { id: 'edit', label: 'Edit', icon: 'clock', tools: [
    { id: 'undo', icon: 'undo', label: 'Undo', feature: 27 },
    { id: 'redo', icon: 'redo', label: 'Redo', feature: 27 },
    { id: 'history', icon: 'clock', label: 'History', feature: 27 },
    { id: 'copy', icon: 'copy', label: 'Copy style', needsSelection: true, feature: 28 },
    { id: 'paste', icon: 'paste', label: 'Paste style', needsSelection: true, feature: 28 },
    { id: 'duplicate', icon: 'duplicate', label: 'Duplicate', needsSelection: true, feature: 28 },
    { id: 'delete', icon: 'trash', label: 'Delete', needsSelection: true, feature: 28 },
    { id: 'crop', icon: 'crop', label: 'Crop', menu: true, needsSelection: true, feature: 29 },
    { id: 'flip', icon: 'flip', label: 'Flip', menu: true, needsSelection: true, feature: 29 },
    { id: 'rotate', icon: 'rotate', label: 'Rotate', menu: true, needsSelection: true, feature: 29 },
    { id: 'resize', icon: 'resize', label: 'Resize', menu: true, needsSelection: true, feature: 29 },
    { id: 'export', icon: 'export', label: 'Export PNG, SVG or PDF', menu: true, feature: 30 },
    { id: 'save', icon: 'save', label: 'Save', menu: true, feature: 30 },
  ] },
];

/** Always at the right end of the ribbon. */
export const PAGE_TOOLS: ReadonlyArray<ToolDef> = [
  { id: 'pages', icon: 'pages', label: 'Screens of the app', menu: true, feature: 0 },
  { id: 'background', icon: 'background', label: 'Screen background', menu: true, feature: 0 },
];

export const ALL_TOOLS: ReadonlyArray<ToolDef> = [...TABS.flatMap((t) => t.tools), ...PAGE_TOOLS];

/** The sandbox overlay's own tool for a canvas mode, so selecting in the preview matches the canvas. */
export function overlayTool(t: ToolId): 'select' | 'lasso' | 'background' | null {
  if (t === 'select' || t === 'box') return 'select';
  if (t === 'lasso') return 'lasso';
  return null;
}
