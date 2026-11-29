// @node: F13.2
// The pinned library counts: the 47 starter recipes plus the 998 recipes from `jsonfiles/`. Adding or removing a recipe changes these numbers on purpose.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { PackSchema } from '../src/skillbook/library/librarySchema';
import { readPackFiles } from './helpers/knowledgeFixtures';

const packs = Object.fromEntries(readPackFiles().map((f) => [f.file.replace(/\.json$/, ''), PackSchema.parse(JSON.parse(f.text)).entries]));

describe('starter library', () => {
  it('has the pinned count per pack', () => {
    const counts = Object.fromEntries(Object.entries(packs).map(([k, v]) => [k, v.length]));
    expect(counts).toEqual({ css: 223, html: 181, javascript: 348, python: 172, servers: 121 });
  });
  it('totals 1,045 entries, every pack under the per-pack limit, every id unique across all packs', () => {
    const all = Object.values(packs).flat();
    expect(all).toHaveLength(1045);
    expect(new Set(all.map((e) => e.id)).size).toBe(1045);
    for (const v of Object.values(packs)) expect(v.length).toBeLessThanOrEqual(K.library.maxEntriesPerPack);
    expect(packs.python!.length).toBeGreaterThanOrEqual(K.library.starterPythonMin);
  });
  it('Python pack is Python only and covers syntax, indentation, import, type, Flask, and FastAPI', () => {
    const py = packs.python!;
    for (const e of py) expect(e.languages).toEqual(['python']);
    const ids = py.map((e) => e.id).join(' ');
    for (const word of ['missing-colon', 'indentation-error', 'module-not-found', 'str-int-concat', 'flask-', 'fastapi-']) expect(ids, word).toContain(word);
  });
  it('has the hierarchy: project type, pattern, bug in every id', () => {
    for (const v of Object.values(packs)) for (const e of v) expect(e.id).toBe(`lib.${e.projectType}.${e.pattern}.${e.bug}`);
    const types = new Set(Object.values(packs).flat().map((e) => e.projectType));
    for (const t of ['static-page', 'interactive-page', 'python-app', 'small-server', 'web-app', 'api-server']) expect(types.has(t), t).toBe(true);
  });
  it('23 entries are tied to a scan skill and the other 1,022 are found by words or text patterns', () => {
    const all = Object.values(packs).flat();
    expect(all.filter((e) => e.triggers.skillIds.length > 0)).toHaveLength(23);
    expect(all.filter((e) => e.triggers.skillIds.length === 0)).toHaveLength(1022);
  });
  it('every visual 3B-1 skill with an objective recipe is tied', () => {
    const tied = new Set(Object.values(packs).flat().flatMap((e) => e.triggers.skillIds));
    for (const s of ['scan.frontend.layout-overflow', 'scan.frontend.layout-overlap', 'scan.frontend.media-unsized', 'scan.frontend.contrast', 'scan.frontend.text-small', 'scan.frontend.tap-target']) expect(tied.has(s), s).toBe(true);
  });
});
