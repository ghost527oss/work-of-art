// @node: F14.9
// The `measured` line of an AI fix request for a visual finding (3B-3, R7.3). Pure and deterministic.
// It is built ONLY from fixed phrases plus: the measure kind (checked against a strict pattern), two numbers, the tag name
// (checked), the column (a whole number), and widths from the closed set {375, 768, 1024}. No file text, no snippet, no AI text,
// no colour or other free value from `measure.info` can enter. At most 200 characters (the request field limit).
import { originOf } from './crewQueue';
import type { Finding } from './scanFindingTypes';

export const MEASURED_MAX_CHARS = 200;
export const MEASURED_WIDTHS: readonly number[] = [375, 768, 1024];

const KIND = /^[a-z][a-z0-9-]{0,30}$/;
const TAG = /^[a-z][a-z0-9-]{0,20}$/;
const WIDTHS_IN_EXTRA = /measured at ((?:\d+(?:, )?)+) px wide preview/;

/** A finding the layout check or the Visual Linter made (not an offline scan finding and not an AI-found bug). */
export function isVisualFinding(f: Pick<Finding, 'origin' | 'measure' | 'skillId'>): boolean {
  return originOf(f) === 'measured';
}

/** Smaller is worse for these kinds, so the phrase says "minimum". */
const SMALLER_IS_WORSE = new Set(['tap-target', 'text-small', 'contrast']);

const number = (n: number, unit: string): string => `${Number.isInteger(n) ? n : Math.round(n * 10) / 10}${unit}`;

function widthsOf(extra: string | undefined): number[] {
  const m = WIDTHS_IN_EXTRA.exec(extra ?? '');
  if (!m) return [];
  const found = new Set<number>();
  for (const part of m[1]!.split(', ')) {
    const w = Number(part);
    if (MEASURED_WIDTHS.includes(w)) found.add(w);
  }
  return [...found].sort((a, b) => a - b);
}

function widthsPhrase(ws: readonly number[]): string {
  if (ws.length === 0) return '';
  if (ws.length === 1) return `width ${ws[0]} px`;
  return `widths ${ws.slice(0, -1).join(', ')} and ${ws[ws.length - 1]} px`;
}

/**
 * "Measured problem: overflow-text-wider, 412 px against a limit of 375 px, element <div> at column 5, widths 375 and 768 px."
 * Returns null for a finding that is not visual, or whose measure cannot be used.
 */
export function visualMeasuredLine(f: Pick<Finding, 'origin' | 'measure' | 'skillId' | 'extra'>): string | null {
  if (!isVisualFinding(f)) return null;
  const m = f.measure;
  if (!m || typeof m.kind !== 'string' || !KIND.test(m.kind)) return null;
  if (typeof m.value !== 'number' || typeof m.limit !== 'number' || !Number.isFinite(m.value) || !Number.isFinite(m.limit) || m.value < 0 || m.limit < 0) return null;
  const parts: string[] = [m.kind];
  if (!(m.value === 0 && m.limit === 0)) {
    const unit = m.kind === 'contrast' ? '' : m.kind === 'overlap' ? ' square px' : ' px';
    const word = SMALLER_IS_WORSE.has(m.kind) ? 'a minimum of' : 'a limit of';
    parts.push(`${number(m.value, unit)} against ${word} ${number(m.limit, unit)}`);
  }
  const tag = m.info?.tag;
  if (typeof tag === 'string' && TAG.test(tag)) {
    const col = m.info?.col;
    const colNum = typeof col === 'string' && /^\d{1,6}$/.test(col) ? Number(col) : undefined;
    parts.push(colNum !== undefined ? `element <${tag}> at column ${colNum}` : `element <${tag}>`);
  }
  const widths = widthsPhrase(widthsOf(f.extra));
  if (widths) parts.push(widths);
  const line = `Measured problem: ${parts.join(', ')}.`;
  return line.length <= MEASURED_MAX_CHARS ? line : null;
}
