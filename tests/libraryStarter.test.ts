// @node: F13.2
// The pinned starter counts. Adding or removing a starter entry changes these numbers on purpose.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { PackSchema } from '../src/skillbook/library/librarySchema';
import { readPackFiles } from './helpers/knowledgeFixtures';

const packs = Object.fromEntries(readPackFiles().map((f) => [f.file.replace(/\.json$/, ''), PackSchema.parse(JSON.parse(f.text)).entries]));

describe('starter library', () => {
  it('has the pinned count per pack', () => {
    const counts = Object.fromEntries(Object.entries(packs).map(([k, v]) => [k, v.length]));
    expect(counts).toEqual({ css: 8, html: 7, javascript: 12, python: 14, servers: 6 });
  });
  it('totals 40 to 50 entries, at least 5 per pack, Python at least 12', () => {
    const total = Object.values(packs).reduce((n, v) => n + v.length, 0);
    expect(total).toBeGreaterThanOrEqual(K.library.starterMin);
    expect(total).toBeLessThanOrEqual(K.library.starterMax);
    for (const v of Object.values(packs)) expect(v.length).toBeGreaterThanOrEqual(K.library.minPerStarterPack);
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
    expect([...types].sort()).toEqual(['interactive-page', 'python-app', 'small-server', 'static-page']);
  });
  it('23 starter entries are tied to a scan skill and 24 are found by words or text patterns', () => {
    const all = Object.values(packs).flat();
    expect(all.filter((e) => e.triggers.skillIds.length > 0)).toHaveLength(23);
    expect(all.filter((e) => e.triggers.skillIds.length === 0)).toHaveLength(24);
  });
  it('every visual 3B-1 skill with an objective recipe is tied', () => {
    const tied = new Set(Object.values(packs).flat().flatMap((e) => e.triggers.skillIds));
    for (const s of ['scan.frontend.layout-overflow', 'scan.frontend.layout-overlap', 'scan.frontend.media-unsized', 'scan.frontend.contrast', 'scan.frontend.text-small', 'scan.frontend.tap-target']) expect(tied.has(s), s).toBe(true);
  });
});
