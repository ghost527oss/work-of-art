// @node: F16.15
// The Edit canvas's own code engine for changes that are not one element's style: the page background (the
// <body> tag's style), new drawings, shapes, text, frames and pictures (inserted as plain markup before </body>),
// duplicating and removing an element, and removing a PatchBay drawing. Pure string work on the practice copy,
// built only from validated numbers, colours, fixed words and escaped text. No AI, no page, no React.
import { mergeStyle, parseInlineStyle, serializeStyle } from './inlineStyle';
import { isSafeDeclaration, type StyleDeclaration } from './styleModel';
import { tokenizeHtml, type HtmlToken } from '../preview/htmlTokens';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const HEX = /^#[0-9a-fA-F]{6}$/;
const num = (n: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : 0)) * 10) / 10;
export const escapeText = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The start tag token that begins at `offset`. */
function tokenAt(tokens: readonly HtmlToken[], offset: number): number {
  return tokens.findIndex((t) => t.type === 'start' && t.start === offset);
}

/** The whole element (start tag to matching end tag) that starts at `startOffset`, or null when it cannot be matched. */
export function outerRange(content: string, startOffset: number): { start: number; end: number } | null {
  const tokens = tokenizeHtml(content);
  const i = tokenAt(tokens, startOffset);
  if (i < 0) return null;
  const open = tokens[i]!;
  const name = (open.name ?? '').toLowerCase();
  if (open.selfClosing || VOID.has(name)) return { start: open.start, end: open.end };
  let depth = 0;
  for (let j = i; j < tokens.length; j++) {
    const t = tokens[j]!;
    if ((t.name ?? '').toLowerCase() !== name) continue;
    if (t.type === 'start' && !t.selfClosing) depth += 1;
    if (t.type === 'end') { depth -= 1; if (depth === 0) return { start: open.start, end: t.end }; }
  }
  return null;
}

// ---- Phase 5 C1: edit the text of an element that is already there, in place ----

/** Elements whose inside is not page text (code, styles, forms' own text, the head); never edited as text. */
const NO_TEXT_EDIT = new Set(['script', 'style', 'textarea', 'title', 'svg', 'head', 'html', 'body', 'select', 'option']);

/** The reverse of `escapeText`, and the numeric entities a person might have typed in the source. */
export function decodeText(t: string): string {
  return t
    .replace(/&#(\d{1,6});/g, (m, n: string) => { const c = Number(n); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; })
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h: string) => { const c = parseInt(h, 16); return c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; })
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, '\u00a0').replace(/&amp;/g, '&');
}

/**
 * The text inside the element that starts at `startOffset`, when that text is all it holds (no child tags): where it
 * sits in the source and what it says (entities decoded, runs of spaces and line breaks as the page shows them).
 * Null for an element with children, a void or code element, or one that cannot be matched.
 */
export function leafText(content: string, startOffset: number): { start: number; end: number; text: string } | null {
  const tokens = tokenizeHtml(content);
  const i = tokenAt(tokens, startOffset);
  if (i < 0) return null;
  const open = tokens[i]!;
  const name = (open.name ?? '').toLowerCase();
  if (open.selfClosing || VOID.has(name) || NO_TEXT_EDIT.has(name)) return null;
  let raw = '';
  let j = i + 1;
  for (; j < tokens.length && tokens[j]!.type === 'text'; j++) raw += tokens[j]!.text ?? '';
  const close = tokens[j];
  if (!close || close.type !== 'end' || (close.name ?? '').toLowerCase() !== name) return null;
  return { start: open.end, end: close.start, text: decodeText(raw).replace(/\s+/g, ' ').trim() };
}

/**
 * Escapes text for writing between tags with the least change: `<` and `>` always; `&` only where it would start a
 * character reference (`&amp;`, `&#65;`, `&copy;`), so "Tom & Jerry" and "R&D" stay as typed. Quotes need no escape in
 * text. The Sandbox shows source text as it is written, and a real browser reads the same text, so both agree.
 */
export function escapeTextContent(t: string): string {
  return t.replace(/&(?=#|[A-Za-z][A-Za-z0-9]*;|(?:amp|lt|gt|quot|nbsp|copy|reg)\b)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The longest text an in-place edit may write. */
export const MAX_EDIT_TEXT = 2000;

/**
 * Replaces ONLY the text of the element at `startOffset`: its tag, attributes, siblings and the white space around the
 * text stay as they were. The new text is escaped (see `escapeTextContent`). Null when the element holds more than text, the text is empty, or
 * nothing would change (so a plain Enter never rewrites the file).
 */
export function setElementText(content: string, startOffset: number, newText: string): string | null {
  const leaf = leafText(content, startOffset);
  if (!leaf) return null;
  const clean = newText.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_EDIT_TEXT);
  if (clean === '' || clean === leaf.text) return null;
  const inner = content.slice(leaf.start, leaf.end);
  const lead = /^\s*/.exec(inner)![0];
  const trail = /\s*$/.exec(inner)![0];
  return `${content.slice(0, leaf.start)}${lead}${escapeTextContent(clean)}${trail}${content.slice(leaf.end)}`;
}

/** Puts `markup` just before </body> (or at the end when there is none). */
export function insertBeforeBodyEnd(content: string, markup: string): string {
  const tokens = tokenizeHtml(content);
  const end = [...tokens].reverse().find((t) => t.type === 'end' && (t.name ?? '').toLowerCase() === 'body');
  const at = end ? end.start : content.length;
  return `${content.slice(0, at)}${markup}\n${content.slice(at)}`;
}

/** Rewrites the style of the <body> start tag (the screen's background). Null when the page has no <body> tag or a declaration is unsafe. */
export function rewriteBodyStyle(content: string, decls: readonly StyleDeclaration[]): string | null {
  if (!decls.every(isSafeDeclaration)) return null;
  const tokens = tokenizeHtml(content);
  const body = tokens.find((t) => t.type === 'start' && (t.name ?? '').toLowerCase() === 'body');
  if (!body) return null;
  const tag = content.slice(body.start, body.end);
  const m = /\sstyle\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
  const existing = m ? parseInlineStyle(m[2] ?? m[3] ?? '') : [];
  if (existing === null) return null;
  const style = serializeStyle(mergeStyle(existing, decls));
  const next = m ? `${tag.slice(0, m.index)} style="${style}"${tag.slice(m.index + m[0].length)}` : tag.replace(/^<body/i, `<body style="${style}"`);
  return `${content.slice(0, body.start)}${next}${content.slice(body.end)}`;
}

/** The current background declarations written on the <body> tag (for the background tool). */
export function bodyBackground(content: string | undefined): { color?: string; image?: string } {
  if (!content) return {};
  const body = tokenizeHtml(content).find((t) => t.type === 'start' && (t.name ?? '').toLowerCase() === 'body');
  const style = body?.attrs?.find((a) => a.name === 'style')?.value;
  const list = style ? parseInlineStyle(style) ?? [] : [];
  const get = (p: string) => list.find((d) => d.prop === p)?.value;
  return { color: get('background-color') ?? get('background'), image: get('background-image') };
}

/** Inserts a copy of the element right after it (duplicate). The copy loses any `id` so ids stay unique. */
export function duplicateElement(content: string, startOffset: number): string | null {
  const r = outerRange(content, startOffset);
  if (!r) return null;
  const copy = content.slice(r.start, r.end).replace(/^(<[A-Za-z][^>]*?)\s+id\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/, '$1');
  return `${content.slice(0, r.end)}\n${copy}${content.slice(r.end)}`;
}

/** Removes the element that starts at `startOffset`. */
export function removeElement(content: string, startOffset: number): string | null {
  const r = outerRange(content, startOffset);
  if (!r) return null;
  return `${content.slice(0, r.start)}${content.slice(r.end)}`;
}

/** Removes the PatchBay drawing with this id (data-pb-draw). */
export function removeDrawing(content: string, id: string): string | null {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return null;
  const t = tokenizeHtml(content).find((x) => x.type === 'start' && x.attrs?.some((a) => a.name === 'data-pb-draw' && a.value === id));
  const r = t ? outerRange(content, t.start) : null;
  if (!r) return null;
  // The drawing was inserted with its own line break; take that away too.
  const end = content[r.end] === '\n' ? r.end + 1 : r.end;
  return `${content.slice(0, r.start)}${content.slice(end)}`;
}

// ---- Markup for new things drawn on the canvas (all absolutely placed in page pixels) ----

export interface Box { left: number; top: number; width: number; height: number }
const place = (b: Box, extra = '') => `position: absolute; left: ${num(b.left, -5000, 20000)}px; top: ${num(b.top, -5000, 50000)}px; width: ${num(Math.max(1, b.width), 1, 20000)}px; height: ${num(Math.max(1, b.height), 1, 50000)}px${extra}`;
const colour = (c: string, fallback = '#000000') => (HEX.test(c) ? c.toLowerCase() : fallback);

export interface Stroke { points: Array<{ x: number; y: number }>; color: string; width: number; opacity?: number; kind?: 'pencil' | 'brush' | 'marker' | 'spray' | 'pen' }

/** A smooth SVG path through the points (quadratic curves between midpoints), numbers only. */
export function pathData(points: ReadonlyArray<{ x: number; y: number }>, straight = false): string {
  const p = points.filter((q) => Number.isFinite(q.x) && Number.isFinite(q.y)).slice(0, 2000);
  if (p.length === 0) return '';
  const f = (n: number) => num(n, -20000, 50000);
  if (p.length < 3 || straight) return `M${f(p[0]!.x)} ${f(p[0]!.y)}${p.slice(1).map((q) => ` L${f(q.x)} ${f(q.y)}`).join('')}`;
  let d = `M${f(p[0]!.x)} ${f(p[0]!.y)}`;
  for (let i = 1; i < p.length - 1; i++) {
    const a = p[i]!;
    const b = p[i + 1]!;
    d += ` Q${f(a.x)} ${f(a.y)} ${f((a.x + b.x) / 2)} ${f((a.y + b.y) / 2)}`;
  }
  const last = p[p.length - 1]!;
  return `${d} L${f(last.x)} ${f(last.y)}`;
}

/** Strokes (page pixels) as one inline SVG placed over the page. */
export function drawingMarkup(id: string, strokes: readonly Stroke[]): string | null {
  const pts = strokes.flatMap((s) => s.points);
  if (!/^[a-z0-9-]{1,40}$/.test(id) || pts.length === 0) return null;
  const pad = Math.max(...strokes.map((s) => num(s.width, 1, 80))) + 2;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const box = { left: Math.min(...xs) - pad, top: Math.min(...ys) - pad, width: Math.max(...xs) - Math.min(...xs) + pad * 2, height: Math.max(...ys) - Math.min(...ys) + pad * 2 };
  const paths = strokes.map((s) => {
    const local = s.points.map((p) => ({ x: p.x - box.left, y: p.y - box.top }));
    const w = num(s.width, 1, 80);
    const op = num(s.opacity ?? (s.kind === 'marker' ? 0.5 : 1), 0.05, 1);
    const dash = s.kind === 'spray' ? ` stroke-dasharray="1 ${num(w / 2, 1, 40)}"` : '';
    return `<path d="${pathData(local, s.kind === 'pen')}" fill="none" stroke="${colour(s.color)}" stroke-width="${w}" stroke-opacity="${op}" stroke-linecap="${s.kind === 'pencil' ? 'square' : 'round'}" stroke-linejoin="round"${dash}/>`;
  }).join('');
  return `<svg data-pb-draw="${id}" aria-hidden="true" style="${place(box, '; pointer-events: none; overflow: visible')}" width="${num(box.width, 1, 20000)}" height="${num(box.height, 1, 50000)}" viewBox="0 0 ${num(box.width, 1, 20000)} ${num(box.height, 1, 50000)}">${paths}</svg>`;
}

export type ShapeKind = 'rectangle' | 'ellipse' | 'line' | 'arrow' | 'polygon' | 'star';

/** A shape in its box (page pixels): fill and stroke colours, stroke width. */
export function shapeMarkup(id: string, kind: ShapeKind, b: Box, fill: string, stroke: string, strokeWidth: number, from?: { x: number; y: number }, to?: { x: number; y: number }): string | null {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return null;
  const w = num(Math.max(2, b.width), 2, 20000);
  const h = num(Math.max(2, b.height), 2, 50000);
  const sw = num(strokeWidth, 0, 40);
  const f = kind === 'line' || kind === 'arrow' ? 'none' : colour(fill, '#ffd27a');
  const s = colour(stroke, '#000000');
  let body = '';
  const poly = (pts: Array<[number, number]>) => `<polygon points="${pts.map(([x, y]) => `${num(x, 0, w)},${num(y, 0, h)}`).join(' ')}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`;
  switch (kind) {
    case 'rectangle': body = `<rect x="${sw / 2}" y="${sw / 2}" width="${num(w - sw, 1, 20000)}" height="${num(h - sw, 1, 50000)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`; break;
    case 'ellipse': body = `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${num(w / 2 - sw / 2, 1, 10000)}" ry="${num(h / 2 - sw / 2, 1, 25000)}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`; break;
    case 'polygon': body = poly([0, 1, 2, 3, 4, 5].map((i) => { const a = -Math.PI / 2 + (i * Math.PI) / 3; return [w / 2 + (Math.cos(a) * w) / 2, h / 2 + (Math.sin(a) * h) / 2]; })); break;
    case 'star': body = poly(Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5; const r = i % 2 ? 0.42 : 1; return [w / 2 + (Math.cos(a) * w * r) / 2, h / 2 + (Math.sin(a) * h * r) / 2]; })); break;
    default: {
      const a = from ? { x: from.x - b.left, y: from.y - b.top } : { x: 0, y: h / 2 };
      const z = to ? { x: to.x - b.left, y: to.y - b.top } : { x: w, y: h / 2 };
      body = `<line x1="${num(a.x, 0, w)}" y1="${num(a.y, 0, h)}" x2="${num(z.x, 0, w)}" y2="${num(z.y, 0, h)}" stroke="${s}" stroke-width="${Math.max(1, sw)}" stroke-linecap="round"/>`;
      if (kind === 'arrow') {
        const ang = Math.atan2(z.y - a.y, z.x - a.x);
        const len = Math.max(8, sw * 4);
        const p1 = [z.x - len * Math.cos(ang - 0.45), z.y - len * Math.sin(ang - 0.45)];
        const p2 = [z.x - len * Math.cos(ang + 0.45), z.y - len * Math.sin(ang + 0.45)];
        body += `<polygon points="${num(z.x, 0, w)},${num(z.y, 0, h)} ${num(p1[0]!, 0, w)},${num(p1[1]!, 0, h)} ${num(p2[0]!, 0, w)},${num(p2[1]!, 0, h)}" fill="${s}"/>`;
      }
    }
  }
  return `<svg data-pb-draw="${id}" aria-hidden="true" style="${place(b, '; overflow: visible')}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
}

/** A text box. The words are escaped; colour and size are validated. */
export function textMarkup(id: string, b: Box, text: string, color: string, sizePx: number, family?: string): string | null {
  const words = text.trim().slice(0, 500);
  if (!/^[a-z0-9-]{1,40}$/.test(id) || !words) return null;
  const fam = family && /^[A-Za-z][A-Za-z0-9 -]{0,60}(, (serif|sans-serif|monospace|cursive|fantasy|system-ui))?$/.test(family) ? `; font-family: ${family}` : '';
  return `<p data-pb-draw="${id}" style="${place({ ...b, height: Math.max(b.height, sizePx * 1.4) }, `; margin: 0; color: ${colour(color)}; font-size: ${num(sizePx, 6, 200)}px${fam}`)}">${escapeText(words)}</p>`;
}

/** A frame (artboard): a box that can hold other things, with a light border. */
export function frameMarkup(id: string, b: Box, fill: string): string | null {
  if (!/^[a-z0-9-]{1,40}$/.test(id)) return null;
  return `<div data-pb-draw="${id}" data-pb-frame="" style="${place(b, `; background-color: ${colour(fill, '#ffffff')}; border: 1px solid #cccccc`)}"></div>`;
}

/** A picture from the repository, placed in its box. `src` must be a plain relative path to a picture file. */
export function imageMarkup(id: string, b: Box, src: string, alt = ''): string | null {
  if (!/^[a-z0-9-]{1,40}$/.test(id) || !/^(?![a-z]+:)(?!\/\/)(?!.*\.\.)[A-Za-z0-9_./-]{1,200}\.(png|jpe?g|gif|webp|svg)$/i.test(src)) return null;
  return `<img data-pb-draw="${id}" src="${src}" alt="${escapeText(alt.slice(0, 120))}" style="${place(b, '; object-fit: contain')}">`;
}
