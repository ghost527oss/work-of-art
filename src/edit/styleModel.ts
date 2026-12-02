// @node: F8.1
// @node: F16.7 (font-family and clip-path, for the Fonts menu and the shape change; both built from validated parts)
// @node: F16.15 (the Edit canvas: move, rotate, flip, opacity, blur, layers, auto layout, outline, picture fills, crop)
// What the pad can write, as data, with validators and builders. Every output is built from validated parts and
// fixed words, so it can never contain a quote, semicolon, brace, angle bracket, backslash, url(, or expression(.
export interface StyleDeclaration { prop: string; value: string }

export type FieldResult = { ok: true; decl: StyleDeclaration } | { ok: false; error: string };

const COLOR = /^#[0-9a-fA-F]{6}$/;

function num(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
}

function rangeError(min: number, max: number): string {
  return `Use a number from ${min} to ${max}.`;
}

function px(prop: string, v: unknown, min: number, max: number): FieldResult {
  const n = num(v);
  if (n === null || n < min || n > max) return { ok: false, error: rangeError(min, max) };
  return { ok: true, decl: { prop, value: `${n}px` } };
}

export function color(prop: string, v: unknown): FieldResult {
  if (typeof v !== 'string' || !COLOR.test(v)) return { ok: false, error: 'Use a colour like #1a2b3c.' };
  return { ok: true, decl: { prop, value: v.toLowerCase() } };
}

export function size(prop: 'width' | 'height', value: unknown, unit: unknown): FieldResult {
  if (value === 'auto' || unit === 'auto') return { ok: true, decl: { prop, value: 'auto' } };
  if (unit === '%') {
    const n = num(value);
    if (n === null || n < 0 || n > 100) return { ok: false, error: rangeError(0, 100) };
    return { ok: true, decl: { prop, value: `${n}%` } };
  }
  if (unit !== 'px') return { ok: false, error: 'Choose px, % or auto.' };
  return px(prop, value, 0, 5000);
}

export function radius(value: unknown, unit: unknown): FieldResult {
  if (unit === '%') {
    const n = num(value);
    if (n === null || n < 0 || n > 50) return { ok: false, error: rangeError(0, 50) };
    return { ok: true, decl: { prop: 'border-radius', value: `${n}%` } };
  }
  return px('border-radius', value, 0, 500);
}

export type Side = 'top' | 'right' | 'bottom' | 'left';
export const SIDES: readonly Side[] = ['top', 'right', 'bottom', 'left'];

export function padding(side: Side, v: unknown): FieldResult { return px(`padding-${side}`, v, 0, 500); }
export function margin(side: Side, v: unknown): FieldResult { return px(`margin-${side}`, v, -500, 500); }
export function borderWidth(v: unknown): FieldResult { return px('border-width', v, 0, 50); }
export function fontSize(v: unknown): FieldResult { return px('font-size', v, 6, 200); }

const BORDER_STYLES = ['none', 'solid', 'dashed', 'dotted'] as const;
export function borderStyle(v: unknown): FieldResult {
  return typeof v === 'string' && (BORDER_STYLES as readonly string[]).includes(v) ? { ok: true, decl: { prop: 'border-style', value: v } } : { ok: false, error: 'Choose none, solid, dashed, or dotted.' };
}

export const SHADOWS = { none: null, small: '0 1px 3px', medium: '0 4px 8px', large: '0 10px 24px' } as const;
export type ShadowPreset = keyof typeof SHADOWS;
export function shadow(preset: unknown, c: unknown): FieldResult {
  if (typeof preset !== 'string' || !Object.prototype.hasOwnProperty.call(SHADOWS, preset)) return { ok: false, error: 'Choose None, Small, Medium, or Large.' };
  const p = SHADOWS[preset as ShadowPreset];
  if (p === null) return { ok: true, decl: { prop: 'box-shadow', value: 'none' } };
  const col = color('box-shadow', c);
  if (!col.ok) return col;
  return { ok: true, decl: { prop: 'box-shadow', value: `${p} ${col.decl.value}` } };
}

export function background(v: unknown): FieldResult {
  if (v === 'transparent') return { ok: true, decl: { prop: 'background-color', value: 'transparent' } };
  return color('background-color', v);
}

export function gradient(a: unknown, b: unknown, angle: unknown): FieldResult {
  if (a === null && b === null) return { ok: true, decl: { prop: 'background-image', value: 'none' } };
  const ca = color('x', a);
  const cb = color('x', b);
  const n = num(angle);
  if (!ca.ok) return ca;
  if (!cb.ok) return cb;
  if (n === null || n < 0 || n > 360) return { ok: false, error: rangeError(0, 360) };
  return { ok: true, decl: { prop: 'background-image', value: `linear-gradient(${n}deg, ${ca.decl.value}, ${cb.decl.value})` } };
}

/** Suggestion-only values (Try a fix). */
export const SUGGESTION_DECLS = {
  'text-wider': { prop: 'overflow-wrap', value: 'anywhere' },
  'text-cut-bottom': { prop: 'height', value: 'auto' },
  'page-wider': { prop: 'max-width', value: '100%' },
} as const;

/** The fixed order new properties are appended in. */
export const PROP_ORDER: readonly string[] = [
  'width', 'height', 'max-width', 'min-width', 'min-height', 'border-radius', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'border-width', 'border-style', 'border-color', 'box-shadow',
  'font-size', 'color', 'background-color', 'background-image', 'overflow-wrap', 'display',
  'font-family', 'clip-path',
  'translate', 'rotate', 'scale', 'opacity', 'filter', 'position', 'z-index', 'visibility',
  'outline-width', 'outline-style', 'outline-color', 'outline-offset',
  'flex-direction', 'flex-wrap', 'gap', 'justify-content', 'align-items', 'text-align', 'font-weight',
  'background-size', 'background-position', 'background-repeat',
];

/** Fixed-word values for the canvas properties that take words. */
export const WORD_VALUES: Readonly<Record<string, readonly string[]>> = {
  display: ['inline-block', 'inline-flex', 'flex', 'grid'],
  position: ['relative'],
  visibility: ['visible', 'hidden'],
  'outline-style': ['none', 'solid', 'dashed', 'dotted'],
  'flex-direction': ['row', 'column'],
  'flex-wrap': ['wrap', 'nowrap'],
  'justify-content': ['flex-start', 'center', 'flex-end', 'space-between', 'space-around'],
  'align-items': ['flex-start', 'center', 'flex-end', 'stretch'],
  'text-align': ['left', 'center', 'right'],
  'font-weight': ['400', '700'],
  'background-size': ['auto', 'cover', 'contain', '100% 100%'],
  'background-position': ['center'],
  'background-repeat': ['no-repeat', 'repeat'],
};

/**
 * @node: F16.16 A shape picture made by the shape model: an encoded SVG with one polygon or ellipse, hex colours and
 * numbers only. Decoded and matched against a strict pattern, so nothing else (no script, no link) can get in.
 */
const SHAPE_SVG = /^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><(polygon points='[\d., ]{1,800}'|ellipse cx='50' cy='50' rx='[\d.]{1,5}' ry='[\d.]{1,5}') fill='#[0-9a-f]{6}' stroke='#[0-9a-f]{6}' stroke-width='3' vector-effect='non-scaling-stroke' stroke-linejoin='round'\/><\/svg>$/;
export function isShapePicture(value: string): boolean {
  const m = /^url\(data:image\/svg\+xml,([A-Za-z0-9%._-]{1,3000})\)$/.exec(value);
  if (!m) return false;
  try { return SHAPE_SVG.test(decodeURIComponent(m[1]!)); } catch { return false; }
}

/** A picture in the repository, by relative path only (no scheme, no `..`, no spaces or quotes). */
export const PICTURE_URL = /^url\((?!\/\/)(?![a-z]+:)(?!.*\.\.)[A-Za-z0-9_./-]{1,200}\.(png|jpe?g|gif|webp|svg)\)$/i;
const NUM_PX = (lo: number, hi: number) => (v: string) => { const m = /^(-?\d{1,5})px$/.exec(v); return !!m && +m[1]! >= lo && +m[1]! <= hi; };
const CANVAS_RULES: Readonly<Record<string, (v: string) => boolean>> = {
  translate: (v) => { const m = /^(-?\d{1,5})px (-?\d{1,5})px$/.exec(v); return !!m && Math.abs(+m[1]!) <= 20000 && Math.abs(+m[2]!) <= 20000; },
  rotate: (v) => { const m = /^(-?\d{1,3}(?:\.\d)?)deg$/.exec(v); return !!m && Math.abs(+m[1]!) <= 360; },
  scale: (v) => /^(-?1|1) (-?1|1)$/.test(v),
  opacity: (v) => /^(0(\.\d{1,2})?|1)$/.test(v),
  filter: (v) => v === 'none' || (/^blur\((\d{1,2})px\)$/.test(v) && +v.slice(5, -3) <= 40),
  'z-index': (v) => /^-?\d{1,4}$/.test(v),
  'outline-width': NUM_PX(0, 40),
  'outline-offset': NUM_PX(-40, 40),
  gap: NUM_PX(0, 400),
};

/** Generic families a font name may fall back to. */
export const GENERIC_FAMILIES = ['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'] as const;
const FONT_WORD = /^[A-Za-z][A-Za-z0-9-]*$/;
const FAMILY_VALUE = /^[A-Za-z][A-Za-z0-9-]*( [A-Za-z0-9][A-Za-z0-9-]*){0,5}(, (serif|sans-serif|monospace|cursive|fantasy|system-ui))?$/;
const POINT = '(100|[0-9]{1,2})(\\.[0-9])?% (100|[0-9]{1,2})(\\.[0-9])?%';
const POLYGON = new RegExp(`^polygon\\(${POINT}(, ${POINT}){2,39}\\)$`);

/** A font family as one unquoted name (letters, digits, hyphens; up to six words, 64 characters) plus a generic fallback. */
export function fontFamily(name: unknown, generic: unknown = 'sans-serif'): FieldResult {
  if (typeof name !== 'string') return { ok: false, error: 'Choose a font.' };
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length === 0 || n.length > 64) return { ok: false, error: 'Font names are 1 to 64 characters.' };
  const words = n.split(' ');
  if (words.length > 6 || !words.every((w, i) => (i === 0 ? FONT_WORD.test(w) : /^[A-Za-z0-9][A-Za-z0-9-]*$/.test(w)))) return { ok: false, error: 'This font name cannot be used.' };
  if ((GENERIC_FAMILIES as readonly string[]).includes(n.toLowerCase())) return { ok: true, decl: { prop: 'font-family', value: n.toLowerCase() } };
  const g = typeof generic === 'string' && (GENERIC_FAMILIES as readonly string[]).includes(generic) ? generic : 'sans-serif';
  return { ok: true, decl: { prop: 'font-family', value: `${n}, ${g}` } };
}

/** True for `none` or a polygon of 3 to 40 points, each 0 to 100 percent with at most one decimal. */
const INSET = /^inset\(((100|[0-9]{1,2})(\.[0-9])?% ){3}(100|[0-9]{1,2})(\.[0-9])?%\)$/;
export function isSafeClipPath(value: string): boolean {
  if (value === 'none') return true;
  if (INSET.test(value)) return true;
  if (value.length > 640 || !POLYGON.test(value)) return false;
  return (value.match(/[0-9.]+%/g) ?? []).every((p) => Number.parseFloat(p) <= 100);
}

/** True when a declaration is something this model can produce. A last guard before writing anything. */
export function isSafeDeclaration(d: StyleDeclaration): boolean {
  // 3B-1 (recipes): `display` is allowed with one value only.
  if (WORD_VALUES[d.prop]) return WORD_VALUES[d.prop]!.includes(d.value);
  if (CANVAS_RULES[d.prop]) return CANVAS_RULES[d.prop]!(d.value);
  if (d.prop === 'background-image' && d.value.startsWith('url(')) return PICTURE_URL.test(d.value) || isShapePicture(d.value);
  if (d.prop === 'clip-path') return isSafeClipPath(d.value);
  if (d.prop === 'font-family') return d.value.length <= 90 && (FAMILY_VALUE.test(d.value) || (GENERIC_FAMILIES as readonly string[]).includes(d.value));
  return PROP_ORDER.includes(d.prop) && /^[#a-z0-9 .,%()-]+$/i.test(d.value) && !/url\(|expression\(/i.test(d.value) && d.value.length <= 120;
}
