// @node: F13.2
// The one small code table for packs, plus the file-language rule. Entries added to an existing pack need no change here;
// a NEW pack file needs one row in PACK_RULES (the validation test fails until it has one).
import type { Language } from './librarySchema';

export interface PackRule {
  /** The languages an entry of this pack may name in `languages` (the pack and the lock must agree). */
  allowed: readonly Language[];
  /** True when the browser should load this pack for a project whose files include these languages. */
  neededFor(langs: ReadonlySet<Language>): boolean;
}

export const PACK_RULES: Readonly<Record<string, PackRule>> = {
  html: { allowed: ['html'], neededFor: (l) => l.has('html') },
  // A page holds styles and scripts, so an `.html` file also brings the css and javascript packs.
  css: { allowed: ['css', 'html'], neededFor: (l) => l.has('css') || l.has('html') },
  javascript: { allowed: ['javascript', 'html'], neededFor: (l) => l.has('javascript') || l.has('html') },
  servers: { allowed: ['javascript', 'python'], neededFor: (l) => l.has('javascript') || l.has('python') },
  python: { allowed: ['python'], neededFor: (l) => l.has('python') },
};

export const PACK_NAMES = Object.keys(PACK_RULES);

const EXT_LANGUAGE: Readonly<Record<string, Language>> = {
  html: 'html', htm: 'html',
  css: 'css',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'javascript', tsx: 'javascript',
  py: 'python',
};

/** The file language of a path (from its extension only), or undefined. */
export function languageOfPath(path: string): Language | undefined {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return undefined;
  return EXT_LANGUAGE[base.slice(dot + 1).toLowerCase()];
}

/** The set of languages present in a list of paths. */
export function languagesOfPaths(paths: readonly string[]): Set<Language> {
  const out = new Set<Language>();
  for (const p of paths) {
    const l = languageOfPath(p);
    if (l) out.add(l);
  }
  return out;
}

/** Only the packs that the opened project can use. A project with no file of a pack's languages never loads that pack. */
export function packsForPaths(paths: readonly string[]): string[] {
  const langs = languagesOfPaths(paths);
  return PACK_NAMES.filter((name) => PACK_RULES[name]!.neededFor(langs));
}
