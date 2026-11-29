// @node: F13.6
// The strict schema for a visual template. Every value is a plain, validated token: a hex colour, a small integer in a range,
// or a key from a fixed list. Free text is limited to `mood` and `notes`, and both are checked for characters that could break CSS or a prompt.
import { z } from 'zod';
import { KNOWLEDGE_LIMITS as K, TEMPLATE_IDS } from '../../config/knowledgeLimits';
import { FONT_KEYS } from './fonts';

const HEX = /^#[0-9a-f]{6}$/;
const hex = z.string().regex(HEX, 'a colour like #1a2b3c in lower case');
// eslint-disable-next-line no-control-regex
const PLAIN_TEXT = /^[^\u0000-\u001f\u007f<>{}`"\\;]*$/;
const text = (max: number) => z.string().min(3).max(max).regex(PLAIN_TEXT, 'plain text only');

export const TemplateSchema = z.strictObject({
  id: z.enum(TEMPLATE_IDS),
  name: z.string().regex(/^[A-Za-z][A-Za-z -]{2,24}$/),
  style: z.enum(['modern', 'classic']),
  mood: text(80),
  palette: z.strictObject({ bg: hex, surface: hex, text: hex, muted: hex, primary: hex, onPrimary: hex, accent: hex, border: hex }),
  gradient: z.strictObject({ from: hex, to: hex, angle: z.number().int().min(0).max(360) }),
  font: z.enum(FONT_KEYS),
  radiusPx: z.number().int().min(0).max(24),
  spacingPx: z.number().int().min(4).max(12),
  button: z.strictObject({
    shape: z.enum(['square', 'rounded', 'pill']),
    minHeightPx: z.number().int().min(K.templates.minButtonHeightPx).max(64),
    weight: z.union([z.literal(500), z.literal(700)]),
  }),
  layout: z.strictObject({
    maxWidthPx: z.number().int().min(480).max(1200),
    columnsDesktop: z.number().int().min(1).max(3),
    buttonPlacementPhone: z.literal('full-width'),
    buttonPlacementDesktop: z.literal('inline'),
  }),
  /** At most 3 short plain sentences of guidance for the AI. */
  notes: z.array(text(140)).min(1).max(3),
});
export type Template = z.infer<typeof TemplateSchema>;
