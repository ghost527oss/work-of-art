// @node: F13.6
// The ten visual templates, as plain data (five modern, five classic). Colours here are for the IMPORTED project only: they never
// reach PatchBay's own screens, which stay black and white until Phase 4. Every contrast pair is checked by tests/templateContrast.test.ts.
import type { Template } from './templateSchema';

const FULL = 'full-width' as const;
const INLINE = 'inline' as const;

export const TEMPLATES: readonly Template[] = [
  {
    id: 'tpl.clean-light', name: 'Clean light', style: 'modern', mood: 'Calm, plain, lots of white space',
    palette: { bg: '#ffffff', surface: '#f4f6f8', text: '#1a1d21', muted: '#4a5560', primary: '#1f5fbf', onPrimary: '#ffffff', accent: '#0b7a75', border: '#d5dbe1' },
    gradient: { from: '#e8f0fb', to: '#f4f6f8', angle: 135 }, font: 'system-sans', radiusPx: 8, spacingPx: 8,
    button: { shape: 'rounded', minHeightPx: 44, weight: 500 },
    layout: { maxWidthPx: 960, columnsDesktop: 2, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Use plenty of white space between sections.', 'Keep one main button per section.'],
  },
  {
    id: 'tpl.midnight', name: 'Midnight', style: 'modern', mood: 'Dark, low glare, soft blue',
    palette: { bg: '#12151c', surface: '#1c212b', text: '#eef1f6', muted: '#aab3c2', primary: '#7aa8ff', onPrimary: '#0b0f18', accent: '#5fd3b4', border: '#2e3645' },
    gradient: { from: '#12151c', to: '#1f2a44', angle: 160 }, font: 'system-sans', radiusPx: 10, spacingPx: 8,
    button: { shape: 'rounded', minHeightPx: 44, weight: 500 },
    layout: { maxWidthPx: 960, columnsDesktop: 2, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['This is a dark theme: keep text light on dark and never mix dark text onto the dark background.', 'Use the accent colour sparingly.'],
  },
  {
    id: 'tpl.sunset', name: 'Sunset', style: 'modern', mood: 'Warm, friendly, orange to pink',
    palette: { bg: '#fffaf5', surface: '#fff0e3', text: '#2b1d16', muted: '#6b4a3a', primary: '#b8430e', onPrimary: '#ffffff', accent: '#a3263f', border: '#f0cdb4' },
    gradient: { from: '#ffe3c8', to: '#ffc9d4', angle: 120 }, font: 'system-rounded', radiusPx: 14, spacingPx: 10,
    button: { shape: 'pill', minHeightPx: 48, weight: 700 },
    layout: { maxWidthPx: 880, columnsDesktop: 2, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Use the gradient only for the top banner.', 'Round buttons give a friendly look.'],
  },
  {
    id: 'tpl.ocean', name: 'Ocean', style: 'modern', mood: 'Fresh, blue and clear',
    palette: { bg: '#f5fbfd', surface: '#e4f3f8', text: '#0e2a36', muted: '#3c5f6f', primary: '#0b6b8a', onPrimary: '#ffffff', accent: '#0f7b6c', border: '#b9dbe6' },
    gradient: { from: '#d6f0f8', to: '#c7e3f7', angle: 180 }, font: 'system-sans', radiusPx: 8, spacingPx: 8,
    button: { shape: 'rounded', minHeightPx: 44, weight: 500 },
    layout: { maxWidthPx: 1040, columnsDesktop: 3, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Blue for links and buttons, teal only for small highlights.', 'Keep cards on the surface colour.'],
  },
  {
    id: 'tpl.pastel', name: 'Pastel', style: 'modern', mood: 'Soft purple and sky',
    palette: { bg: '#fdfbff', surface: '#f1ecfa', text: '#2a2438', muted: '#5b5370', primary: '#6a4fb3', onPrimary: '#ffffff', accent: '#b0286a', border: '#dcd3ee' },
    gradient: { from: '#f3e8ff', to: '#e3f2fd', angle: 135 }, font: 'system-rounded', radiusPx: 16, spacingPx: 10,
    button: { shape: 'pill', minHeightPx: 46, weight: 500 },
    layout: { maxWidthPx: 880, columnsDesktop: 2, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Soft colours, so keep the text dark and never lighten it.', 'Use large rounded corners.'],
  },
  {
    id: 'tpl.classic-serif', name: 'Classic serif', style: 'classic', mood: 'Newspaper, serif, deep red',
    palette: { bg: '#fbf9f4', surface: '#f1ede2', text: '#1e1a14', muted: '#554d3f', primary: '#7a1f1f', onPrimary: '#ffffff', accent: '#8a4b00', border: '#d8d0bc' },
    gradient: { from: '#f1ede2', to: '#e6dfcd', angle: 180 }, font: 'system-serif', radiusPx: 2, spacingPx: 8,
    button: { shape: 'square', minHeightPx: 44, weight: 700 },
    layout: { maxWidthPx: 720, columnsDesktop: 1, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['A single narrow column reads like a newspaper.', 'Square buttons and thin borders.'],
  },
  {
    id: 'tpl.paper', name: 'Paper', style: 'classic', mood: 'Warm paper, green ink',
    palette: { bg: '#f6f1e4', surface: '#ece5d2', text: '#2a2418', muted: '#5e5640', primary: '#2f5d3a', onPrimary: '#ffffff', accent: '#7a5200', border: '#d2c8ab' },
    gradient: { from: '#ece5d2', to: '#e2d9bf', angle: 180 }, font: 'system-serif', radiusPx: 2, spacingPx: 8,
    button: { shape: 'square', minHeightPx: 44, weight: 500 },
    layout: { maxWidthPx: 760, columnsDesktop: 1, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Warm paper tones with dark green links.', 'Keep decoration to thin borders.'],
  },
  {
    id: 'tpl.mono', name: 'Mono', style: 'classic', mood: 'Typewriter, black and white',
    palette: { bg: '#ffffff', surface: '#f2f2f2', text: '#111111', muted: '#4d4d4d', primary: '#111111', onPrimary: '#ffffff', accent: '#555555', border: '#cccccc' },
    gradient: { from: '#f2f2f2', to: '#e6e6e6', angle: 180 }, font: 'system-mono', radiusPx: 0, spacingPx: 8,
    button: { shape: 'square', minHeightPx: 44, weight: 500 },
    layout: { maxWidthPx: 800, columnsDesktop: 1, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Black on white with grey only for borders and small text.', 'No rounded corners.'],
  },
  {
    id: 'tpl.forest', name: 'Forest', style: 'classic', mood: 'Natural, quiet green',
    palette: { bg: '#f7faf5', surface: '#e8f0e3', text: '#14261a', muted: '#43594a', primary: '#276b3a', onPrimary: '#ffffff', accent: '#8a5200', border: '#c7d9bf' },
    gradient: { from: '#d9ead2', to: '#e8f0e3', angle: 180 }, font: 'system-serif', radiusPx: 6, spacingPx: 8,
    button: { shape: 'rounded', minHeightPx: 44, weight: 500 },
    layout: { maxWidthPx: 880, columnsDesktop: 2, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Green for main actions, brown only for small highlights.', 'Calm spacing, no strong shadows.'],
  },
  {
    id: 'tpl.bold', name: 'Bold', style: 'classic', mood: 'Poster, black on gold, heavy headings',
    palette: { bg: '#fffdf2', surface: '#fff3b0', text: '#0d0d0d', muted: '#3d3a2a', primary: '#0d0d0d', onPrimary: '#ffd400', accent: '#a80000', border: '#0d0d0d' },
    gradient: { from: '#ffd400', to: '#ffe766', angle: 90 }, font: 'system-sans', radiusPx: 0, spacingPx: 12,
    button: { shape: 'square', minHeightPx: 52, weight: 700 },
    layout: { maxWidthPx: 960, columnsDesktop: 2, buttonPlacementPhone: FULL, buttonPlacementDesktop: INLINE },
    notes: ['Heavy black headings and thick borders.', 'Black buttons with gold text.'],
  },
];

export function templateById(id: string): Template | undefined {
  return TEMPLATES.find((t) => t.id === id);
}
