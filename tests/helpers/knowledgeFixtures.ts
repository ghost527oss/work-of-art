// @node: F13.2
// Shared helpers for the 3B-2 tests: read the library pack files from disk, and a pure validator for a list of pack files.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KNOWLEDGE_LIMITS as K } from '../../src/config/knowledgeLimits';
import { PACK_RULES } from '../../src/skillbook/library/libraryPacks';
import { PackSchema, type LibraryEntry } from '../../src/skillbook/library/librarySchema';
import { renderFull } from '../../src/skillbook/library/renderEntry';
import { scanSkillById } from '../../src/skillbook';
import { containsSecret } from '../../src/engine/redact';

export const PACK_DIR = join(process.cwd(), 'src/skillbook/library/packs');

export interface PackFile { file: string; text: string }

/** Every `*.json` file in the packs folder. A file dropped in later is found without editing any test. */
export function readPackFiles(dir: string = PACK_DIR): PackFile[] {
  return readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => ({ file: f, text: readFileSync(join(dir, f), 'utf8') }));
}

export function allEntries(files: PackFile[] = readPackFiles()): LibraryEntry[] {
  return files.flatMap((f) => PackSchema.parse(JSON.parse(f.text)).entries);
}

const norm = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const DATA_TAG = /<\/?data\b/i;

/** Returns a list of plain problems. Empty means every check passed. */
export function validatePackFiles(files: PackFile[]): string[] {
  const problems: string[] = [];
  const ids = new Map<string, string>();
  const titles = new Map<string, string>();
  const bodies = new Map<string, string>();
  const parsedAll: Array<{ file: string; entries: LibraryEntry[] }> = [];
  let totalBytes = 0;
  let totalEntries = 0;
  if (files.length > K.library.maxPacks) problems.push(`more than ${K.library.maxPacks} pack files`);
  for (const f of files) {
    const bytes = Buffer.byteLength(f.text, 'utf8');
    totalBytes += bytes;
    if (bytes > K.library.maxPackBytes) problems.push(`${f.file}: file is larger than ${K.library.maxPackBytes} bytes`);
    let json: unknown;
    try { json = JSON.parse(f.text); } catch { problems.push(`${f.file}: not valid JSON`); continue; }
    const parsed = PackSchema.safeParse(json);
    if (!parsed.success) {
      problems.push(`${f.file}: schema problem at ${parsed.error.issues.slice(0, 3).map((i) => i.path.join('.') || '(root)').join(', ')}`);
      continue;
    }
    const { pack, entries } = parsed.data;
    if (f.file !== `${pack}.json`) problems.push(`${f.file}: pack name "${pack}" must equal the file name`);
    const rule = PACK_RULES[pack];
    if (!rule) problems.push(`${f.file}: no row for pack "${pack}" in PACK_RULES`);
    parsedAll.push({ file: f.file, entries });
    totalEntries += entries.length;
    for (const e of entries) {
      const where = `${f.file}: ${e.id}`;
      if (ids.has(e.id)) problems.push(`${where}: duplicate id (also in ${ids.get(e.id)})`);
      else ids.set(e.id, f.file);
      if (rule && !e.languages.every((l) => rule.allowed.includes(l))) problems.push(`${where}: languages ${e.languages.join('+')} are outside the pack's allowed ${rule.allowed.join('+')}`);
      const titleKey = `${[...e.languages].sort().join('+')}|${norm(e.title)}`;
      if (titles.has(titleKey)) problems.push(`${where}: duplicate entry (same languages and title as ${titles.get(titleKey)})`);
      else titles.set(titleKey, e.id);
      const bodyKey = `${norm(e.signs)}|${norm(e.fix)}`;
      if (bodies.has(bodyKey)) problems.push(`${where}: duplicate entry (same signs and fix as ${bodies.get(bodyKey)})`);
      else bodies.set(bodyKey, e.id);
      for (const s of e.triggers.skillIds) if (scanSkillById(s) === undefined) problems.push(`${where}: unknown scan skill id ${s}`);
      if (renderFull(e).length > K.library.renderMaxChars) problems.push(`${where}: rendered text is ${renderFull(e).length} characters (limit ${K.library.renderMaxChars})`);
      const all = JSON.stringify(e);
      if (DATA_TAG.test(all)) problems.push(`${where}: contains a data-block tag`);
      if (containsSecret(all)) problems.push(`${where}: contains secret-looking text`);
      if (new Set(e.triggers.patterns).size !== e.triggers.patterns.length) problems.push(`${where}: repeated trigger pattern`);
      if (new Set(e.keywords).size !== e.keywords.length) problems.push(`${where}: repeated keyword`);
      if (e.related.includes(e.id)) problems.push(`${where}: lists itself as related`);
    }
  }
  const allIds = new Set(ids.keys());
  for (const p of parsedAll) for (const e of p.entries) for (const r of e.related) if (!allIds.has(r)) problems.push(`${p.file}: ${e.id}: related id ${r} does not exist`);
  if (totalEntries > K.library.maxEntriesTotal) problems.push(`more than ${K.library.maxEntriesTotal} entries in all`);
  if (totalBytes > K.library.maxTotalBytes) problems.push(`packs are larger than ${K.library.maxTotalBytes} bytes in all`);
  return problems;
}
