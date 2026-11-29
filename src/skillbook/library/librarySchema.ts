// @node: F13.2
// The strict schema for a Knowledge Library entry and for a pack file (a JSON file of entries).
// Everything that can differ between packs is data: the project type and pattern are plain words, so a new pack needs no code change.
import { z } from 'zod';
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';

export const LANGUAGES = ['html', 'css', 'javascript', 'python'] as const;
export type Language = (typeof LANGUAGES)[number];
export const LanguageSchema = z.enum(LANGUAGES);

const WORD = /^[a-z][a-z0-9-]{1,39}$/;
// No control characters (tab and newline included): entries are one-line plain text.
// eslint-disable-next-line no-control-regex
const PLAIN = /^[^\u0000-\u001f\u007f]*$/;
const plain = (min: number, max: number) => z.string().min(min).max(max).regex(PLAIN, 'plain one-line text only');
const trimmedPlain = (min: number, max: number) => plain(min, max).refine((s) => s === s.trim(), 'no leading or trailing space');

export const TriggersSchema = z.strictObject({
  /** Scan skill ids (each must exist in the skill-book; the validation test checks it). */
  skillIds: z.array(z.string().regex(/^scan\.[a-z]+\.[a-z-]+$/)).max(K.library.triggerSkillIdsMax),
  /** Lower-case words that must be among the question's words. */
  keywords: z.array(z.string().regex(/^[a-z0-9-]+$/).min(K.library.triggerKeywordMin).max(K.library.triggerKeywordMax)).max(K.library.triggerKeywordsMax),
  /** Literal text (never a regular expression) searched, case-sensitively, in the question and in the code window. */
  patterns: z.array(plain(K.library.triggerPatternMin, K.library.triggerPatternMax)).max(K.library.triggerPatternsMax),
});

export const EntrySchema = z
  .strictObject({
    id: z.string().regex(/^lib\.[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/),
    projectType: z.string().regex(WORD),
    pattern: z.string().regex(WORD),
    bug: z.string().regex(WORD),
    level: z.enum(['basic', 'intermediate']),
    title: trimmedPlain(K.library.titleMin, K.library.titleMax),
    signs: trimmedPlain(10, K.library.signsMax),
    fix: trimmedPlain(10, K.library.fixMax),
    check: trimmedPlain(10, K.library.checkMax),
    /** The language lock: the file languages this entry may match. */
    languages: z.array(LanguageSchema).min(1).max(2),
    triggers: TriggersSchema,
    /** Ranking and offline search words. */
    keywords: z.array(z.string().regex(/^[a-z0-9-]+$/).min(2).max(30)).min(1).max(K.library.keywordsMax),
    related: z.array(z.string()).max(K.library.relatedMax),
  })
  .refine((e) => e.id === `lib.${e.projectType}.${e.pattern}.${e.bug}`, { message: 'id must be lib.<projectType>.<pattern>.<bug>' })
  .refine((e) => new Set(e.languages).size === e.languages.length, { message: 'languages must be unique' })
  .refine((e) => e.triggers.skillIds.length + e.triggers.keywords.length + e.triggers.patterns.length > 0, { message: 'an entry needs at least one trigger' });
export type LibraryEntry = z.infer<typeof EntrySchema>;

export const PackSchema = z.strictObject({
  pack: z.string().regex(/^[a-z]{2,20}$/),
  version: z.number().int().min(1).max(1000),
  entries: z.array(EntrySchema).min(1).max(K.library.maxEntriesPerPack),
});
export type LibraryPack = z.infer<typeof PackSchema>;
