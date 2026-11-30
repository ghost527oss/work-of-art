// @node: F13.2
// Lazy loading (R2.5): only the packs for languages present in the opened project are requested, each at most once.
import { beforeEach, describe, expect, it } from 'vitest';
import { loadedEntries, loadedPackNames, loadPacks, resetLibraryCache } from '../src/skillbook/library/loadPacks';
import { packsForPaths, languageOfPath, languagesOfPaths } from '../src/skillbook/library/libraryPacks';
import { PACK_LOADERS, type PackLoader } from '../src/skillbook/library/packs';
import { serverEntries } from '../src/skillbook/library/libraryServer';
import { allEntries } from './helpers/knowledgeFixtures';

function counting(): { loaders: Record<string, PackLoader>; calls: string[] } {
  const calls: string[] = [];
  const loaders: Record<string, PackLoader> = {};
  for (const [name, load] of Object.entries(PACK_LOADERS)) loaders[name] = () => { calls.push(name); return load(); };
  return { loaders, calls };
}

beforeEach(() => resetLibraryCache());

describe('which packs a project needs', () => {
  it('maps extensions to languages', () => {
    expect(languageOfPath('a/b.HTML')).toBe('html');
    expect(languageOfPath('x.htm')).toBe('html');
    expect(languageOfPath('x.css')).toBe('css');
    for (const e of ['js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx']) expect(languageOfPath(`x.${e}`)).toBe('javascript');
    expect(languageOfPath('x.py')).toBe('python');
    expect(languageOfPath('README')).toBeUndefined();
    expect(languageOfPath('.gitignore')).toBeUndefined();
    expect(languageOfPath('data.json')).toBeUndefined();
  });
  it('a page-only project loads html, css, and javascript, but not servers or python', () => {
    expect(packsForPaths(['index.html', 'style.css'])).toEqual(['html', 'css', 'javascript']);
  });
  it('a Python-only project loads servers and python only', () => {
    expect(packsForPaths(['app.py', 'README.md'])).toEqual(['servers', 'python']);
  });
  it('a plain JavaScript project loads javascript and servers', () => {
    expect(packsForPaths(['server.js'])).toEqual(['javascript', 'servers']);
  });
  it('a stylesheet-only project loads css only', () => {
    expect(packsForPaths(['a.css'])).toEqual(['css']);
  });
  it('a project with no code file loads nothing', () => {
    expect(packsForPaths(['README.md', 'logo.png', 'data.json'])).toEqual([]);
    expect(packsForPaths([])).toEqual([]);
    expect([...languagesOfPaths(['x.txt'])]).toEqual([]);
  });
});

describe('loadPacks', () => {
  it('requests only the named packs, and each only once', async () => {
    const { loaders, calls } = counting();
    await loadPacks(packsForPaths(['app.py']), loaders);
    expect(calls.sort()).toEqual(['python', 'servers']);
    await loadPacks(['python', 'servers', 'python'], loaders);
    await loadPacks(['python'], loaders);
    expect(calls.sort()).toEqual(['python', 'servers']);
    expect(loadedPackNames()).toEqual(['python', 'servers']);
  });
  it('concurrent calls share one load', async () => {
    const { loaders, calls } = counting();
    await Promise.all([loadPacks(['css'], loaders), loadPacks(['css'], loaders), loadPacks(['css'], loaders)]);
    expect(calls).toEqual(['css']);
  });
  it('never loads a pack for an absent language', async () => {
    const { loaders, calls } = counting();
    await loadPacks(packsForPaths(['index.html', 'a.css']), loaders);
    expect(calls).not.toContain('python');
    expect(calls).not.toContain('servers');
    expect(loadedEntries().every((e) => !e.languages.includes('python'))).toBe(true);
  });
  it('loads real entries through the real loaders', async () => {
    await loadPacks(['python']);
    expect(loadedEntries()).toHaveLength(172);
  });
  it('a loader that fails is "not available" and does not throw', async () => {
    const loaders = { python: () => Promise.reject(new Error('network down')) };
    await expect(loadPacks(['python'], loaders)).resolves.toBeUndefined();
    expect(loadedEntries()).toEqual([]);
  });
  it('a pack that fails the schema is not available', async () => {
    const loaders = { python: () => Promise.resolve({ pack: 'python', version: 1, entries: [{ id: 'nope' }] }) };
    await loadPacks(['python'], loaders);
    expect(loadedEntries()).toEqual([]);
  });
  it('a pack whose name does not match is not available', async () => {
    const real = await PACK_LOADERS.html!();
    await loadPacks(['css'], { css: () => Promise.resolve(real) });
    expect(loadedPackNames()).toEqual([]);
  });
  it('an unknown pack name is ignored', async () => {
    await loadPacks(['does-not-exist'], PACK_LOADERS);
    expect(loadedPackNames()).toEqual([]);
  });
  it('the server sees all entries, the same as the files on disk', () => {
    expect(serverEntries().map((e) => e.id).sort()).toEqual(allEntries().map((e) => e.id).sort());
  });
});
