// @node: F14.7 (3B-2 F13.7: a Design upgrade is also undone when an existing problem got bigger: measured values, not only keys)
// The keep-or-undo decision after a change made by the crew run (3B-3, R8). Pure and deterministic: no store, no DOM, no clock,
// no network, and it never changes what it is given. Every `text` comes from a fixed table plus a skill title from the
// skill-book or a width in pixels. No file text, quote, key, or AI text can enter it.
// The words are "no longer found" and "still found". PatchBay never says "fixed" or "valid".
import { scanSkillById } from '../skillbook';
import { DESIGN_SKILL_ID } from '../skillbook/scanSkills';
import { problemKey } from '../preview/recipes';
import { ONE_AT_A_TIME_SKILLS } from './checks/syntaxFix';
import type { Finding } from './scanFindingTypes';

export type KeepReason = 'no_longer_found' | 'still_found' | 'new_problem' | 'new_layout' | 'worse_width' | 'timeout' | 'review_required';

/** The fixed phrases. `{skill}` and `{w}` are filled from the skill-book and from a number. */
export const KEEP_TEXT = {
  gone: 'no longer found',
  still: 'still found',
  newProblem: 'a new problem appeared ({skill})',
  newProblemUnknown: 'a new problem appeared',
  newLayout: 'a new layout problem appeared at {w} px',
  newLayoutUnknown: 'a new layout problem appeared',
  timeout: 'could not be re-checked in time',
  review: 'review required',
  grewLayout: 'a layout problem got worse at {w} px',
  grewLayoutUnknown: 'a layout problem got worse',
} as const;

/** The only part of a finding the decision reads. A full `Finding` fits. */
export type FileFinding = Pick<Finding, 'skillId' | 'firstLine'>;

export interface KeepItem {
  /** `scan`, `measured`, or `ai`. AI-found bugs are never kept by the app. */
  readonly origin: 'scan' | 'measured' | 'ai';
  readonly skillId: string;
  readonly path: string;
  readonly line: number;
  /** For a visual finding: the 3B-1 `problemKey` of the target, from the finding itself. Without it, the skill, path, and line are used. */
  readonly problemKey?: string;
}

export interface KeepSide {
  /** The findings of the changed file (the offline scan), read by skill and line. */
  readonly findingsInFile: readonly FileFinding[];
  /** The measured size of each problem (`visualValuesOf`), read only for a Design upgrade. Null or absent: not known. */
  readonly visualValues?: ReadonlyMap<string, number> | null;
  /** The problem keys of the measured layout (see `visualKeysOf`), or null when it was not measured. */
  readonly visualKeys: ReadonlySet<string> | null;
}

export interface KeepInput {
  readonly item: KeepItem;
  /** The unified diff of the change, read only for the net line shift. */
  readonly diff: string;
  readonly before: KeepSide;
  readonly after: KeepSide & { readonly timedOut: boolean };
  readonly kind: 'scan' | 'visual';
}

export interface KeepDecision { readonly keep: boolean; readonly reason: KeepReason; readonly text: string }

const decision = (keep: boolean, reason: KeepReason, text: string): KeepDecision => ({ keep, reason, text });

// ---- measured keys ---------------------------------------------------------

const WIDTHS_IN_EXTRA = /measured at ((?:\d+(?:, )?)+) px wide preview/;

/**
 * The problem keys of a measured layout: the 3B-1 `problemKey` of each finding, once per measured width (`<key>@<width>`), or the
 * bare key when the finding carries no width (a picture with no size written down). The keys hold skill ids, paths, lines, and
 * kinds only.
 */
export function visualKeysOf(findings: readonly Pick<Finding, 'skillId' | 'path' | 'firstLine' | 'measure' | 'extra'>[]): Set<string> {
  const keys = new Set<string>();
  for (const f of findings) {
    const base = problemKey(f);
    const m = WIDTHS_IN_EXTRA.exec(f.extra ?? '');
    const widths = m ? m[1]!.split(', ').map(Number).filter((w) => Number.isInteger(w) && w > 0) : [];
    if (widths.length === 0) keys.add(base);
    else for (const w of widths) keys.add(`${base}@${w}`);
  }
  return keys;
}

/** The measured size of each problem, by the same keys as `visualKeysOf` (a problem measured at several widths has one value per key). */
export function visualValuesOf(findings: readonly Pick<Finding, 'skillId' | 'path' | 'firstLine' | 'measure' | 'extra'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const f of findings) {
    const v = f.measure?.value;
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const base = problemKey(f);
    const m = WIDTHS_IN_EXTRA.exec(f.extra ?? '');
    const widths = m ? m[1]!.split(', ').map(Number).filter((w) => Number.isInteger(w) && w > 0) : [];
    for (const key of widths.length === 0 ? [base] : widths.map((w) => `${base}@${w}`)) {
      const old = out.get(key);
      out.set(key, old === undefined ? v : Math.max(old, v));
    }
  }
  return out;
}

/** For these kinds a SMALLER number is worse (a small tap target, small text, low contrast). For every other kind a bigger number is worse. */
const SMALLER_IS_WORSE = new Set(['tap-target', 'text-small', 'contrast']);

interface KeyParts { base: string; width: number | undefined; path: string; line: number; head: string; kind: string }

/** `skill|path|line|kind` with an optional `@width`. Parsed from the right because a path may hold a `|`. */
function splitKey(key: string): KeyParts | null {
  const w = /@(\d+)$/.exec(key);
  const base = w ? key.slice(0, w.index) : key;
  const last = base.lastIndexOf('|');
  const prev = last > 0 ? base.lastIndexOf('|', last - 1) : -1;
  const first = base.indexOf('|');
  if (last < 0 || prev < 0 || first < 0 || first >= prev) return null;
  const line = Number(base.slice(prev + 1, last));
  if (!Number.isInteger(line)) return null;
  return { base, width: w ? Number(w[1]) : undefined, path: base.slice(first + 1, prev), line, head: base.slice(0, prev), kind: base.slice(last + 1) };
}

// ---- line shift ------------------------------------------------------------

/** The path a unified diff is for, from its `+++` header (without the `b/`), or undefined. */
function diffPathOf(diff: string): string | undefined {
  for (const l of diff.split('\n')) {
    if (l.startsWith('@@')) return undefined;
    if (l.startsWith('+++ ')) return l.slice(4).replace(/\r$/, '').replace(/^b\//, '');
  }
  return undefined;
}

/**
 * The net number of lines the diff adds before `line` (old numbering): a removed line before it counts -1, an added line placed
 * before it counts +1. Lines changed at or after `line` do not move it.
 */
export function lineShift(diff: string, line: number): number {
  let delta = 0;
  let old = 0;
  let inHunk = false;
  for (const l of diff.split('\n')) {
    const h = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(l);
    if (h) {
      // A hunk that removes nothing names the line before the insertion.
      old = Number(h[1]) + (h[2] === '0' ? 1 : 0);
      inHunk = true;
      continue;
    }
    if (!inHunk) continue;
    const c = l[0];
    if (c === ' ') old++;
    else if (c === '-') { if (old < line) delta--; old++; }
    else if (c === '+') { if (old <= line) delta++; }
  }
  return delta;
}

// ---- the decision ----------------------------------------------------------

function countsBySkill(list: readonly FileFinding[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const f of list) m.set(f.skillId, (m.get(f.skillId) ?? 0) + 1);
  return m;
}

/** The first skill (in id order) whose count went up, or undefined. */
function raisedSkill(before: readonly FileFinding[], after: readonly FileFinding[]): string | undefined {
  const b = countsBySkill(before);
  const a = countsBySkill(after);
  return [...a.keys()].sort().find((id) => (a.get(id) ?? 0) > (b.get(id) ?? 0));
}

/**
 * Is a finding of the target's skill at the target's (shifted) line? (A14 review fix 3.) The line is compared EXACTLY, with no
 * neighbour window, so the finding on the next line (two links in a row) is never taken for the target.
 */
const findingAtTarget = (item: KeepItem, shifted: number, after: readonly FileFinding[]): boolean =>
  after.some((f) => f.skillId === item.skillId && f.firstLine === shifted);

/**
 * For any skill that is not one-at-a-time, the target is gone only when the file has fewer findings of the skill than before. A
 * one-at-a-time skill is judged by the line alone: a LATER finding of the same skill is progress, not the target.
 */
const countDidNotFall = (item: KeepItem, before: readonly FileFinding[], after: readonly FileFinding[]): boolean => {
  if (ONE_AT_A_TIME_SKILLS.includes(item.skillId)) return false;
  const n = (list: readonly FileFinding[]): number => list.filter((f) => f.skillId === item.skillId).length;
  return n(after) >= n(before);
};

const withSkill = (skillId: string): string => {
  const title = scanSkillById(skillId)?.title;
  return title ? KEEP_TEXT.newProblem.replace('{skill}', title) : KEEP_TEXT.newProblemUnknown;
};

const withWidth = (w: number | undefined): string => (w === undefined ? KEEP_TEXT.newLayoutUnknown : KEEP_TEXT.newLayout.replace('{w}', String(w)));

function isVisualTarget(key: string, item: KeepItem, targetKey: string | undefined, line: number): boolean {
  const base = splitKey(key)?.base ?? key;
  return targetKey !== undefined ? base === (splitKey(targetKey)?.base ?? targetKey) : base.startsWith(`${item.skillId}|${item.path}|${line}|`);
}

/** Does this set of measured keys hold the problem of a visual item (before any change)? */
export function visualTargetIn(keys: ReadonlySet<string>, item: KeepItem): boolean {
  return [...keys].some((k) => isVisualTarget(k, item, item.problemKey, item.line));
}

/** Moves the line of a key for the changed file, so a key keeps its identity after lines were added or removed above it. */
function shiftKey(key: string, diff: string, changedPath: string): string {
  const p = splitKey(key);
  if (!p || p.path !== changedPath) return key;
  const next = p.line + lineShift(diff, p.line);
  return `${p.head}|${next}|${p.kind}${p.width === undefined ? '' : `@${p.width}`}`;
}

/** The first key (smallest width) whose measured size got worse, or undefined. Keys are matched after the line shift of the changed file. */
function biggerProblem(before: ReadonlyMap<string, number>, after: ReadonlyMap<string, number>, diff: string, changedPath: string): { width: number | undefined } | undefined {
  const shifted = new Map<string, number>();
  for (const [k, v] of before) shifted.set(shiftKey(k, diff, changedPath), v);
  const worse: Array<{ key: string; width: number | undefined }> = [];
  for (const [k, v] of after) {
    const b = shifted.get(k);
    if (b === undefined) continue;
    const kind = splitKey(k)?.kind ?? '';
    const isWorse = SMALLER_IS_WORSE.has(kind) ? v < b - 1e-9 : v > b + 1e-9;
    if (isWorse) worse.push({ key: k, width: splitKey(k)?.width });
  }
  worse.sort((x, y) => (x.width ?? 0) - (y.width ?? 0) || (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  return worse[0] ? { width: worse[0].width } : undefined;
}

/** What is new in `after` compared with `before`, as the first (smallest) key and whether the same problem only spread to another width. */
function firstNewKey(before: ReadonlySet<string>, after: ReadonlySet<string>): { width: number | undefined; worse: boolean } | undefined {
  const beforeBases = new Set([...before].map((k) => splitKey(k)?.base ?? k));
  const fresh = [...after].filter((k) => !before.has(k)).sort((x, y) => {
    const a = splitKey(x);
    const b = splitKey(y);
    return (a?.width ?? 0) - (b?.width ?? 0) || (x < y ? -1 : x > y ? 1 : 0);
  });
  const k = fresh[0];
  if (k === undefined) return undefined;
  const p = splitKey(k);
  return { width: p?.width, worse: p !== null && beforeBases.has(p.base) };
}

/**
 * Keep the change or undo it (R8). Deterministic. Never changes its input.
 * - An AI-found bug is never kept by the app (`review_required`).
 * - A re-check that did not finish in time is never kept.
 * - A scan finding is kept when its target is gone (see `targetStillFound`: exact line; a later finding of a one-at-a-time skill does not
 *   count against it; for other skills the skill's count must also have gone down) and no skill has more findings in the file than before. When both sides were measured, no new layout problem may appear either.
 * - A visual finding is kept when its problem key is gone at every width and no new key appears at any width (the 3B-1 rule).
 *   Without measured keys on both sides it is never kept.
 */
export function decideKeep(input: KeepInput): KeepDecision {
  const { item, diff, before, after, kind } = input;
  if (item.origin === 'ai') return decision(false, 'review_required', KEEP_TEXT.review);
  if (after.timedOut) return decision(false, 'timeout', KEEP_TEXT.timeout);

  const changedPath = diffPathOf(diff) ?? item.path;
  const bothMeasured = before.visualKeys !== null && after.visualKeys !== null;
  const shiftedBefore = bothMeasured ? new Set([...before.visualKeys!].map((k) => shiftKey(k, diff, changedPath))) : null;

  if (kind === 'visual') {
    if (!bothMeasured || shiftedBefore === null) return decision(false, 'timeout', KEEP_TEXT.timeout);
    const targetKey = item.problemKey !== undefined ? shiftKey(item.problemKey, diff, changedPath) : undefined;
    const shiftedLine = item.line + (item.path === changedPath ? lineShift(diff, item.line) : 0);
    if ([...after.visualKeys!].some((k) => isVisualTarget(k, item, targetKey, shiftedLine))) return decision(false, 'still_found', KEEP_TEXT.still);
    const fresh = firstNewKey(shiftedBefore, after.visualKeys!);
    if (fresh) return decision(false, fresh.worse ? 'worse_width' : 'new_layout', withWidth(fresh.width));
    // A Design upgrade has no problem of its own, so it is also judged by SIZE: a problem that was already there must not get bigger.
    if (item.skillId === DESIGN_SKILL_ID && before.visualValues && after.visualValues) {
      const grew = biggerProblem(before.visualValues, after.visualValues, diff, changedPath);
      if (grew) return decision(false, 'worse_width', grew.width === undefined ? KEEP_TEXT.grewLayoutUnknown : KEEP_TEXT.grewLayout.replace('{w}', String(grew.width)));
    }
    // A change to the page text can also add an offline finding. Never leave one behind.
    const raised = raisedSkill(before.findingsInFile, after.findingsInFile);
    if (raised !== undefined) return decision(false, 'new_problem', withSkill(raised));
    return decision(true, 'no_longer_found', KEEP_TEXT.gone);
  }

  const shifted = item.line + (item.path === changedPath ? lineShift(diff, item.line) : 0);
  if (findingAtTarget(item, shifted, after.findingsInFile)) return decision(false, 'still_found', KEEP_TEXT.still);
  const raised = raisedSkill(before.findingsInFile, after.findingsInFile);
  if (raised !== undefined) return decision(false, 'new_problem', withSkill(raised));
  if (countDidNotFall(item, before.findingsInFile, after.findingsInFile)) return decision(false, 'still_found', KEEP_TEXT.still);
  if (bothMeasured && shiftedBefore !== null) {
    const fresh = firstNewKey(shiftedBefore, after.visualKeys!);
    if (fresh) return decision(false, fresh.worse ? 'worse_width' : 'new_layout', withWidth(fresh.width));
  }
  return decision(true, 'no_longer_found', KEEP_TEXT.gone);
}
