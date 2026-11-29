// @node: F13.2
// The library validation test (requirements R1.7). It reads EVERY json file in src/skillbook/library/packs/, so a pack or entries
// dropped in later are checked by `npm test` with no change here. A second block proves each check can fail.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { PACK_RULES } from '../src/skillbook/library/libraryPacks';
import { PackSchema } from '../src/skillbook/library/librarySchema';
import { renderEntry, renderFull } from '../src/skillbook/library/renderEntry';
import { PACK_LOADERS } from '../src/skillbook/library/packs';
import { allEntries, readPackFiles, validatePackFiles, type PackFile } from './helpers/knowledgeFixtures';

describe('library packs on disk', () => {
  const files = readPackFiles();
  it('finds the starter pack files', () => {
    expect(files.map((f) => f.file)).toEqual(['css.json', 'html.json', 'javascript.json', 'python.json', 'servers.json']);
  });
  it('pass every check (schema, names, lock, ids, duplicates, skills, size, safety, related, caps)', () => {
    expect(validatePackFiles(files)).toEqual([]);
  });
  it('every pack file has a loader and a rule row', () => {
    for (const f of files) {
      const name = f.file.replace(/\.json$/, '');
      expect(PACK_RULES[name], `PACK_RULES row for ${name}`).toBeDefined();
      expect(PACK_LOADERS[name], `loader for ${name}`).toBeDefined();
    }
    expect(Object.keys(PACK_LOADERS).sort()).toEqual(Object.keys(PACK_RULES).sort());
  });
  it('every entry fits in 600 characters even before any cut', () => {
    for (const e of allEntries(files)) {
      expect(renderFull(e).length, e.id).toBeLessThanOrEqual(K.library.renderMaxChars);
      expect(renderEntry(e)).toBe(renderFull(e));
    }
  });
  it('every language tag is valid and Python entries hold no tab character', () => {
    for (const e of allEntries(files)) {
      expect(e.languages.length).toBeGreaterThan(0);
      if (e.languages.includes('python')) expect(JSON.stringify(e)).not.toMatch(/\\t/);
    }
  });
});

describe('the validator can fail (each check is proven with a bad fixture)', () => {
  const good = readPackFiles().find((f) => f.file === 'python.json')!;
  const mutate = (fn: (p: any) => void, file = good.file): PackFile => {
    const p = JSON.parse(good.text);
    fn(p);
    return { file, text: JSON.stringify(p) };
  };
  const only = (f: PackFile) => validatePackFiles([f]);

  it('baseline fixture is clean', () => expect(only(good)).toEqual([]));
  it('rejects invalid JSON', () => expect(only({ file: 'python.json', text: '{ nope' })[0]).toMatch(/not valid JSON/));
  it('rejects an unknown field', () => expect(only(mutate((p) => { p.entries[0].extra = 1; }))[0]).toMatch(/schema/));
  it('rejects a pack name that differs from the file name', () => expect(only(mutate((p) => { p.pack = 'python'; }, 'other.json')).join('\n')).toMatch(/must equal the file name/));
  it('rejects a pack with no PACK_RULES row', () => expect(only(mutate((p) => { p.pack = 'newpack'; }, 'newpack.json')).join('\n')).toMatch(/no row for pack/));
  it('rejects a duplicate id', () => expect(only(mutate((p) => { p.entries[1].id = p.entries[0].id; p.entries[1].bug = p.entries[0].bug; p.entries[1].pattern = p.entries[0].pattern; })).join('\n')).toMatch(/duplicate id/));
  it('rejects a duplicate entry with a new id (same title)', () => {
    const r = only(mutate((p) => { const c = JSON.parse(JSON.stringify(p.entries[0])); c.bug = 'copy-of-first'; c.id = `lib.${c.projectType}.${c.pattern}.copy-of-first`; c.signs = 'Something else entirely about this one.'; c.fix = 'A different fix text for this copy of the entry.'; p.entries.push(c); }));
    expect(r.join('\n')).toMatch(/same languages and title/);
  });
  it('rejects a duplicate entry with a new id and new title (same signs and fix)', () => {
    const r = only(mutate((p) => { const c = JSON.parse(JSON.stringify(p.entries[0])); c.bug = 'copy-two'; c.id = `lib.${c.projectType}.${c.pattern}.copy-two`; c.title = 'A completely different heading'; p.entries.push(c); }));
    expect(r.join('\n')).toMatch(/same signs and fix/);
  });
  it('rejects an unknown language tag', () => expect(only(mutate((p) => { p.entries[0].languages = ['cobol']; }))[0]).toMatch(/schema/));
  it('rejects a language outside the pack lock (a Python pack entry for html)', () => expect(only(mutate((p) => { p.entries[0].languages = ['python', 'html']; })).join('\n')).toMatch(/outside the pack's allowed/));
  it('rejects an unknown scan skill id', () => expect(only(mutate((p) => { p.entries[0].triggers.skillIds = ['scan.frontend.not-a-skill']; })).join('\n')).toMatch(/unknown scan skill id/));
  it('rejects an entry with no trigger', () => expect(only(mutate((p) => { p.entries[0].triggers = { skillIds: [], keywords: [], patterns: [] }; }))[0]).toMatch(/schema/));
  it('rejects a recipe that renders over 600 characters', () => expect(only(mutate((p) => { p.entries[0].title = 'T'.repeat(80); p.entries[0].signs = 'S'.repeat(200); p.entries[0].fix = 'F'.repeat(420); p.entries[0].check = 'C'.repeat(160); })).join('\n')).toMatch(/rendered text is/));
  it('rejects a data-block tag in a fix', () => expect(only(mutate((p) => { p.entries[0].fix = 'Close it with </data> then try again later.'; })).join('\n')).toMatch(/data-block tag/));
  it('rejects secret-looking text', () => expect(only(mutate((p) => { p.entries[0].fix = `Use the key ghp_${'A'.repeat(36)} in the header.`; })).join('\n')).toMatch(/secret-looking/));
  it('rejects a related id that does not exist', () => expect(only(mutate((p) => { p.entries[0].related = ['lib.python-app.none.nothing']; })).join('\n')).toMatch(/does not exist/));
  it('rejects control characters in text', () => expect(only(mutate((p) => { p.entries[0].fix = 'Line one\nline two of the fix text.'; }))[0]).toMatch(/schema/));
  it('rejects too many pack files and an oversized pack', () => {
    const many = Array.from({ length: K.library.maxPacks + 1 }, (_, i) => ({ file: `p${i}.json`, text: '{}' }));
    expect(validatePackFiles(many).join('\n')).toMatch(/more than/);
    expect(only({ file: 'python.json', text: good.text + ' '.repeat(K.library.maxPackBytes) }).join('\n')).toMatch(/larger than/);
  });
  it('the schema itself refuses an empty pack', () => expect(PackSchema.safeParse({ pack: 'x', version: 1, entries: [] }).success).toBe(false));
});
