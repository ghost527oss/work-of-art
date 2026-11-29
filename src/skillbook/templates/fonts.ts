// @node: F13.6
// The system font lists a template may name. A template stores only the key. No font is ever downloaded.
// Names are written without quotes (a font name made of plain words is valid CSS), so template CSS never holds a quote character.
export const FONT_KEYS = ['system-sans', 'system-serif', 'system-mono', 'system-rounded'] as const;
export type FontKey = (typeof FONT_KEYS)[number];

export const FONT_STACKS: Readonly<Record<FontKey, string>> = {
  'system-sans': 'system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif',
  'system-serif': 'Georgia,Times New Roman,serif',
  'system-mono': 'ui-monospace,SF Mono,Consolas,monospace',
  'system-rounded': 'ui-rounded,Hiragino Maru Gothic ProN,Segoe UI,system-ui,sans-serif',
};
