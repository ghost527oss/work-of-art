// @node: F13.2
// Lookups on a list of library entries. Pure: no network, no files, no clock, no randomness.
// The language lock and the triggers decide a match, so a much bigger library cannot produce false matches:
//   1. LOCK: an entry can match only if one of the request's paths has a language in the entry's `languages` (no path: nothing matches).
//   2. TRIGGER: inside the lock the entry needs a skill tie, a keyword among the question's words, or a literal pattern in the text.
//      Ranking: a skill tie, then a pattern in the question, then a keyword, then a pattern found only in a code window.
//      A very short bare word or bare tag (under `strongPatternMin` characters, like `let`, `null` or `<p>`) counts toward the score but cannot qualify an entry alone.
//      Short texts with symbols in them (like `=[])`) are exact enough to count.
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';
import { languagesOfPaths, languageOfPath } from './libraryPacks';
import type { LibraryEntry } from './librarySchema';

export interface PickInput {
  skillId?: string | undefined;
  /** The question's words (lower case; the server uses `questionWords`). */
  words: readonly string[];
  /** The question's text, searched for literal patterns (cut to `searchMaxChars`). */
  text: string;
  paths: readonly string[];
  /**
   * The code windows of the request, each with its own file path. A window is searched for an entry's patterns only when the window's
   * OWN file language is one of the entry's languages (the lock applies per file, not only per request).
   */
  windows?: ReadonlyArray<{ path: string; text: string }>;
}

/** A bare word or bare tag: letters, digits, `_`, `-`, and at most a `<`, `</` or `/` in front and a `>` behind. */
const BARE = /^(?:<\/?|\/)?[A-Za-z0-9_-]+>?$/;

/**
 * `pattern`: a trigger text found in the QUESTION (the user's own words or error text). `codePattern`: a trigger text found only in a code window.
 * Code is full of ordinary text (`<body>`, `<script`), so a code-window hit ranks below a single question keyword: what was asked comes first.
 */
export const SCORE = { skill: 100, pattern: 10, keyword: 3, codePattern: 2 } as const;

/** True when the entry's language lock admits at least one of the paths. */
export function passesLock(entry: LibraryEntry, paths: readonly string[]): boolean {
  const langs = languagesOfPaths(paths);
  return entry.languages.some((l) => langs.has(l));
}

export function matchScore(entry: LibraryEntry, input: PickInput): number {
  if (!passesLock(entry, input.paths)) return 0;
  let score = 0;
  if (input.skillId !== undefined && entry.triggers.skillIds.includes(input.skillId)) score += SCORE.skill;
  const own = (input.windows ?? []).filter((w) => {
    const l = languageOfPath(w.path);
    return l !== undefined && entry.languages.includes(l);
  }).map((w) => w.text).join('\n');
  const joined = own === '' ? input.text : `${input.text}\n${own}`;
  const text = joined.length > K.library.searchMaxChars ? joined.slice(0, K.library.searchMaxChars) : joined;
  const question = text.slice(0, input.text.length);
  const code = own === '' ? '' : text.slice(input.text.length + 1);
  let strong = score > 0;
  let weakPatterns = 0;
  for (const p of entry.triggers.patterns) {
    const inQuestion = question.includes(p);
    if (!inQuestion && !code.includes(p)) continue;
    score += inQuestion ? SCORE.pattern : SCORE.codePattern;
    if (p.length >= K.library.strongPatternMin || !BARE.test(p)) strong = true;
    else weakPatterns += 1;
  }
  for (const k of entry.triggers.keywords) {
    if (!input.words.includes(k)) continue;
    score += SCORE.keyword;
    strong = true;
  }
  // Only short patterns matched: too common to trust alone (the entry needs a skill tie, a keyword, or a longer pattern too).
  if (!strong && weakPatterns > 0) return 0;
  return score;
}

/** At most `pickMax` entries, best first, ties by id. Fails closed (an empty list) when there is no path. */
export function pickEntries(entries: readonly LibraryEntry[], input: PickInput): LibraryEntry[] {
  if (input.paths.length === 0) return [];
  const scored: Array<{ e: LibraryEntry; s: number }> = [];
  for (const e of entries) {
    const s = matchScore(e, input);
    if (s > 0) scored.push({ e, s });
  }
  scored.sort((a, b) => b.s - a.s || (a.e.id < b.e.id ? -1 : a.e.id > b.e.id ? 1 : 0));
  return scored.slice(0, K.library.pickMax).map((x) => x.e);
}

/** Entries tied to a scan skill whose language lock admits the path. For the offline "Known recipe" fold. */
export function entriesForSkillAndPath(entries: readonly LibraryEntry[], skillId: string, path: string): LibraryEntry[] {
  const out = entries.filter((e) => e.triggers.skillIds.includes(skillId) && passesLock(e, [path]));
  out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out.slice(0, K.library.pickMax);
}

export function entryById(entries: readonly LibraryEntry[], id: string): LibraryEntry | undefined {
  return entries.find((e) => e.id === id);
}

/** Entries whose title, keywords, or fix text contain every word (case-insensitive), best matches first. For offline search only. */
export function searchEntries(entries: readonly LibraryEntry[], words: string | readonly string[]): LibraryEntry[] {
  const list = (typeof words === 'string' ? words.split(/\s+/) : [...words]).map((w) => w.toLowerCase().trim()).filter(Boolean);
  if (list.length === 0) return [];
  const scored = entries.map((e) => {
    const hay = [e.title, ...e.keywords, e.bug, e.pattern].join(' ').toLowerCase();
    const hits = list.filter((w) => hay.includes(w)).length;
    const keywordHits = list.filter((w) => e.keywords.includes(w)).length;
    return { e, hits, keywordHits };
  });
  return scored.filter((x) => x.hits === list.length).sort((a, b) => b.keywordHits - a.keywordHits || (a.e.id < b.e.id ? -1 : 1)).map((x) => x.e);
}

export { languageOfPath };
