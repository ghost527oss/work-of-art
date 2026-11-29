// @node: F14.11 (3B-2: a saved design item id must be `design:<a known template id>`)
// The run bookmark (patchbay.run.v1): a tiny saved record of an unfinished crew run, so a refresh can be followed by "Resume run".
// It holds ids and numbers only: a run id, the repository key, a few counters, the ids of the findings still to do, and the
// fingerprint of the newest History entry. Never file text, a quote, a title, an explanation, a diff, a note, a key, the mode, or Autopilot.
// Everything here takes an injected `KeyValueStorage` and never throws. This is the ONLY F14 file that touches browser storage.
// No React, no network.
import { z } from 'zod';
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { WORK_LIMITS } from '../config/workLimits';
import { isTemplateId } from '../config/knowledgeLimits';
import { containsSecret } from '../engine/redact';
import { AI_FOUND_SKILL_ID } from '../skillbook';
import type { CrewRunState } from './crewRunState';
import { browserStorage, type KeyValueStorage } from './layoutStorage';

export const RUN_KEY = 'patchbay.run.v1';

const RUN_ID = /^[a-z0-9-]{1,40}$/;
const HASH = /^[0-9a-f]{8}$/;
// A finding id is "skill|path|hash|n". Any printable text is allowed; control characters never are.
const NO_CONTROL = /^[^\u0000-\u001f\u007f-\u009f]+$/;
const MAX_ID_CHARS = 400;
export const BOOKMARK_STATUSES = ['running', 'waiting', 'paused_quota'] as const;

const FindingId = z.string().min(1).max(MAX_ID_CHARS).regex(NO_CONTROL);

export const RunBookmarkSchema = z
  .strictObject({
    version: z.literal(1),
    runId: z.string().regex(RUN_ID),
    repoKey: z.string().min(1).max(500),
    savedAt: z.number().int().min(0),
    index: z.number().int().min(0).max(CREW_RUN_LIMITS.maxItems),
    remaining: z.array(FindingId).max(CREW_RUN_LIMITS.maxItems),
    resumeAt: z.number().int().min(0).nullable(),
    status: z.enum(BOOKMARK_STATUSES),
    tail: z.strictObject({
      applied: z.number().int().min(0).max(WORK_LIMITS.maxHistoryEntries),
      afterHash: z.string().regex(HASH).nullable(),
    }),
    deepAudit: z.boolean(),
    // A hint for the Run panel only (the offer says the tick is needed again). Resume run never starts a run from this flag (A14 review fix 4).
    codeConsent: z.boolean(),
  })
  .refine((b) => (b.tail.applied === 0) === (b.tail.afterHash === null), 'tail count and hash disagree')
  // 3B-2: the only item id that starts with `design:` is `design:<a known template id>`. Anything else makes the bookmark damaged.
  .refine((b) => b.remaining.every((id) => !id.startsWith('design:') || isTemplateId(id.slice('design:'.length))), 'unknown design item');

export type RunBookmark = z.infer<typeof RunBookmarkSchema>;

/** Fixed phrases only. Shown once on the Run panel when a bookmark is refused. */
export const RUN_REASONS = {
  otherProject: 'The run was for a different project.',
  historyChanged: 'Your saved changes are not the same as when the run was saved.',
  notScanned: 'The project has not been scanned yet.',
  damaged: 'The saved run record was damaged.',
  nothingLeft: 'The saved run had nothing left to do.',
} as const;

export type SaveRunReason = 'unavailable' | 'invalid' | 'secret' | 'too_big' | 'blocked';
export interface SaveRunResult { ok: boolean; reason?: SaveRunReason }

const encoder = new TextEncoder();
const bytesOf = (text: string): number => encoder.encode(text).length;

/** An AI-found bug's finding id (the skill id, then the path, a hash, and a count). */
export const isAiFoundId = (id: string): boolean => id.startsWith(`${AI_FOUND_SKILL_ID}|`);

export interface BuildBookmarkInput {
  runId: string;
  repoKey: string;
  state: Pick<CrewRunState, 'items' | 'index' | 'status' | 'resumeAt'>;
  work: { applied: ReadonlyArray<{ afterHash: string }> };
  now: number;
  flags: { deepAudit: boolean; codeConsent: boolean };
}

/**
 * Builds the bookmark from the run state and the History. `remaining` is the ids of the items still queued, working, or waiting,
 * in queue order (at most 60). The `tail` is the count of applied entries and the `afterHash` of the newest one (null when none).
 * Nothing else is copied: no mode, no notes, no text.
 */
export function buildBookmark(input: BuildBookmarkInput): RunBookmark {
  const { state, work } = input;
  // AI-found bugs are never saved (R17.2): their id holds a path and a hash of the quoted line, and a refresh loses them anyway.
  const remaining = state.items
    .filter((i) => (i.status === 'queued' || i.status === 'working' || i.status === 'waiting') && i.origin !== 'ai' && !isAiFoundId(i.id))
    .map((i) => i.id)
    .slice(0, CREW_RUN_LIMITS.maxItems);
  const newest = work.applied[work.applied.length - 1];
  const status: RunBookmark['status'] = state.status === 'waiting' ? 'waiting' : state.status === 'paused_quota' ? 'paused_quota' : 'running';
  return {
    version: 1,
    runId: input.runId,
    repoKey: input.repoKey,
    savedAt: Math.trunc(input.now),
    index: Math.min(Math.max(0, Math.trunc(state.index)), CREW_RUN_LIMITS.maxItems),
    remaining,
    resumeAt: status === 'waiting' && state.resumeAt !== null ? Math.max(0, Math.trunc(state.resumeAt)) : null,
    status,
    tail: { applied: work.applied.length, afterHash: newest ? newest.afterHash : null },
    deepAudit: input.flags.deepAudit === true,
    codeConsent: input.flags.codeConsent === true,
  };
}

/**
 * Writes the bookmark. Refuses (the OLD stored value stays as it was) when the record is not valid, a string in it looks like a
 * secret, it is over 16 KiB, or storage is missing or blocked. Never throws.
 */
export function saveRun(storage: KeyValueStorage | undefined, bookmark: RunBookmark): SaveRunResult {
  if (!storage) return { ok: false, reason: 'unavailable' };
  try {
    const parsed = RunBookmarkSchema.safeParse(bookmark);
    if (!parsed.success) return { ok: false, reason: 'invalid' };
    if (containsSecret(parsed.data)) return { ok: false, reason: 'secret' };
    const text = JSON.stringify(parsed.data);
    if (bytesOf(text) > CREW_RUN_LIMITS.bookmarkBytes) return { ok: false, reason: 'too_big' };
    storage.setItem(RUN_KEY, text);
    return { ok: true };
  } catch {
    return { ok: false, reason: 'blocked' };
  }
}

/** The saved bookmark, or `null` for anything missing, oversize, unreadable, or not exactly the schema. Never throws. */
export function loadRun(storage: KeyValueStorage | undefined): RunBookmark | null {
  if (!storage) return null;
  try {
    const text = storage.getItem(RUN_KEY);
    if (typeof text !== 'string' || text.length === 0 || bytesOf(text) > CREW_RUN_LIMITS.bookmarkBytes) return null;
    const parsed = RunBookmarkSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Is anything stored under the key (even text that cannot be read)? Never throws. A stored but unreadable record is a damaged one. */
export function hasRun(storage: KeyValueStorage | undefined): boolean {
  if (!storage) return false;
  try {
    const text = storage.getItem(RUN_KEY);
    return typeof text === 'string' && text.length > 0;
  } catch {
    return false;
  }
}

/** Removes the bookmark. Never throws. */
export function clearRun(storage: KeyValueStorage | undefined): void {
  if (!storage) return;
  try {
    if (storage.removeItem) storage.removeItem(RUN_KEY);
    else storage.setItem(RUN_KEY, '');
  } catch {
    /* blocked */
  }
}

export interface ValidateInput {
  repoKey: string;
  work: { applied: ReadonlyArray<{ afterHash: string }> };
  /** A finished scan of the loaded project exists. */
  scanReady: boolean;
  now: number;
}
export type ValidateResult = { ok: true } | { ok: false; reason: string };

const DAY_MS = 86_400_000;

/**
 * Does this bookmark fit what is loaded now? Same repository, a finished scan, and a History with exactly the saved applied count
 * and the same newest `afterHash`. The reason is always one of the fixed phrases in RUN_REASONS.
 */
export function validateBookmark(bookmark: RunBookmark, input: ValidateInput): ValidateResult {
  const parsed = RunBookmarkSchema.safeParse(bookmark);
  if (!parsed.success || parsed.data.savedAt > input.now + DAY_MS) return { ok: false, reason: RUN_REASONS.damaged };
  const b = parsed.data;
  if (b.repoKey !== input.repoKey) return { ok: false, reason: RUN_REASONS.otherProject };
  if (!input.scanReady) return { ok: false, reason: RUN_REASONS.notScanned };
  const applied = input.work.applied;
  const newest = applied[applied.length - 1];
  if (applied.length !== b.tail.applied || (newest ? newest.afterHash : null) !== b.tail.afterHash) return { ok: false, reason: RUN_REASONS.historyChanged };
  return { ok: true };
}

/** The three calls the run controller and the resume controller use, over one storage. Every call is safe. */
export interface RunBookmarkPort {
  save(bookmark: RunBookmark): SaveRunResult;
  clear(): void;
  load(): RunBookmark | null;
  /** Something is stored, readable or not. `load() === null` with `present()` true means the record was damaged. */
  present(): boolean;
}

export function createRunBookmarkPort(storage: KeyValueStorage | undefined): RunBookmarkPort {
  return { save: (b) => saveRun(storage, b), clear: () => clearRun(storage), load: () => loadRun(storage), present: () => hasRun(storage) };
}

/** The port over the browser's storage, looked up at each call (so blocked storage is reported when a save is tried). */
export function browserRunPort(): RunBookmarkPort {
  return { save: (b) => saveRun(browserStorage(), b), clear: () => clearRun(browserStorage()), load: () => loadRun(browserStorage()), present: () => hasRun(browserStorage()) };
}
