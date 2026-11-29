// @node: F13.6
// Builds the CSS of a template, and the text block the server puts into a template request. Pure.
// Every value comes from a validated template (hex colours, small integers, fixed font and shape keys) and fixed words, so the output
// can never hold a quote, a backslash, an angle bracket, a brace or semicolon inside a value, `url(`, `@import`, or `expression(`.
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';
import { FONT_STACKS } from './fonts';
import { TemplateSchema, type Template } from './templateSchema';

const BUTTON_RADIUS = { square: '0', rounded: 'var(--pb-radius)', pill: '999px' } as const;

/** One rule per line. At most 30 lines and 1,800 characters (a test checks every template). */
export function templateCss(input: Template): string {
  const t = TemplateSchema.parse(input);
  const p = t.palette;
  const root = [
    `--pb-bg:${p.bg}`, `--pb-surface:${p.surface}`, `--pb-text:${p.text}`, `--pb-muted:${p.muted}`, `--pb-primary:${p.primary}`,
    `--pb-on-primary:${p.onPrimary}`, `--pb-accent:${p.accent}`, `--pb-border:${p.border}`, `--pb-radius:${t.radiusPx}px`,
    `--pb-space:${t.spacingPx}px`, `--pb-font:${FONT_STACKS[t.font]}`,
  ].join(';');
  // Element rules for ELEMENTS WITHOUT A CLASS only (found in the real-browser run): a class you wrote yourself keeps its whole look, so a
  // button of yours never ends up with the template's text colour on your own background. Page-wide rules are body, headings, and small text.
  const lines = [
    `:root{${root}}`,
    'body{margin:0;background:var(--pb-bg);color:var(--pb-text);font-family:var(--pb-font);line-height:1.5}',
    'h1,h2,h3{line-height:1.2}',
    'small{color:var(--pb-muted)}',
    'a:not([class]){color:var(--pb-primary)}',
    `button:not([class]){font:inherit;min-height:${t.button.minHeightPx}px;padding:0 calc(var(--pb-space)*2);background:var(--pb-primary);color:var(--pb-on-primary);border:0;font-weight:${t.button.weight};border-radius:${BUTTON_RADIUS[t.button.shape]}}`,
    `input:not([class]),select:not([class]),textarea:not([class]){font:inherit;min-height:${t.button.minHeightPx}px;padding:0 var(--pb-space);border:1px solid var(--pb-border);border-radius:var(--pb-radius);background:var(--pb-surface);color:var(--pb-text)}`,
    `.pb-hero{background:linear-gradient(${t.gradient.angle}deg,${t.gradient.from},${t.gradient.to});padding:calc(var(--pb-space)*4)}`,
  ];
  return lines.join('\n');
}

/** The mixed colour halfway between the two gradient ends (used by the contrast test). */
export function midColor(from: string, to: string): string {
  const part = (h: string, i: number): number => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round((part(from, i) + part(to, i)) / 2).toString(16).padStart(2, '0')).join('')}`;
}

/** The TEMPLATE block text for the prompt (the server writes it; the browser never sends it). At most `promptBlockMaxChars`. */
export function templateBlock(input: Template): string {
  const t = TemplateSchema.parse(input);
  const cols = t.layout.columnsDesktop;
  const text = [
    `Name: ${t.name} (${t.style}). Mood: ${t.mood}.`,
    'CSS to add:',
    templateCss(t),
    `Layout: max width ${t.layout.maxWidthPx}px, ${cols} column${cols === 1 ? '' : 's'} on desktop, 1 on phones, buttons full width on phones and inline on desktop.`,
    `Guidance: ${t.notes.join(' ')}`,
  ].join('\n');
  return text.length > K.templates.promptBlockMaxChars ? text.slice(0, K.templates.promptBlockMaxChars) : text;
}
