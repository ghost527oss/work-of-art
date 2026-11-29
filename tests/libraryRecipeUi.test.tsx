// @node: F13.3
// The offline "Known recipe (no AI)" fold: shown for a tied check and a matching file language, never for an untied one,
// nothing before the pack is loaded, and no request is made.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FindingDetail } from '../src/components/FindingDetail';
import { LibraryRecipe, RECIPE_NOTE, RecipeFold } from '../src/components/LibraryRecipe';
import type { Finding } from '../src/engine/scanFindingTypes';
import { loadPacks, resetLibraryCache } from '../src/skillbook/library/loadPacks';
import { allEntries } from './helpers/knowledgeFixtures';

const html = (e: React.ReactElement): string => renderToStaticMarkup(e);
const f = (over: Partial<Finding>): Finding => ({
  id: 'x', skillId: 'scan.frontend.tap-target', primary: 'frontend', areas: ['frontend'], severity: 'medium', certainty: 'found', fix: 'guided', path: 'index.html', firstLine: 3, lastLine: 3,
  snippet: ['<button>x</button>'], extra: 'Tap target is 30 px', confidence: 'high', measure: { kind: 'tap-target', value: 30, limit: 44 }, ...over,
});

beforeEach(() => resetLibraryCache());

describe('RecipeFold (pure)', () => {
  it('shows nothing for an empty list', () => expect(html(createElement(RecipeFold, { entries: [] }))).toBe(''));
  it('shows title, how to recognise it, the fix, and how to check, as plain text', () => {
    const e = allEntries().find((x) => x.id === 'lib.static-page.text-and-colour.tap-target-too-small')!;
    const out = html(createElement(RecipeFold, { entries: [e] }));
    expect(out).toContain('Known recipe (no AI)');
    expect(out).toContain(e.title);
    expect(out).toContain('How to recognise it:');
    expect(out).toContain('The fix:');
    expect(out).toContain('How to check:');
    expect(out).toContain('a known recipe for this kind of mistake');
    expect(RECIPE_NOTE).not.toMatch(/always|fixes this exact/i);
  });
  it('escapes text instead of building markup from it', () => {
    const e = { ...allEntries()[0]!, fix: 'Use <img src=x onerror=alert(1)> never.' };
    const out = html(createElement(RecipeFold, { entries: [e] }));
    expect(out).not.toContain('<img src=x');
    expect(out).toContain('&lt;img src=x');
  });
});

describe('LibraryRecipe and FindingDetail', () => {
  it('shows nothing before the pack is loaded', () => {
    expect(html(createElement(LibraryRecipe, { skillId: 'scan.frontend.tap-target', path: 'index.html' }))).toBe('');
  });
  it('shows the recipe for a tied check once the packs for the file are loaded', async () => {
    await loadPacks(['html', 'css', 'javascript']);
    const out = html(createElement(FindingDetail, { finding: f({}) }));
    expect(out).toContain('Known recipe (no AI)');
    expect(out).toContain('A button or link that is hard to tap');
  });
  it('does not show a recipe for a check with no tied entry', async () => {
    await loadPacks(['html', 'css', 'javascript']);
    const out = html(createElement(FindingDetail, { finding: f({ skillId: 'scan.frontend.html-attr-missing' }) }));
    expect(out).not.toContain('Known recipe');
  });
  it('the language lock applies: a CSS layout recipe is not shown for a Python file', async () => {
    await loadPacks(['css', 'python', 'servers']);
    expect(html(createElement(LibraryRecipe, { skillId: 'scan.frontend.tap-target', path: 'app/main.py' }))).toBe('');
  });
  it('a hard-coded secret recipe is shown for a Python file', async () => {
    await loadPacks(['servers', 'python']);
    const out = html(createElement(LibraryRecipe, { skillId: 'scan.security.hardcoded-secret', path: 'app/main.py' }));
    expect(out).toContain('A secret written in the code');
  });
  it('makes no network request', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => { throw new Error('no network expected'); });
    await loadPacks(['html']);
    html(createElement(FindingDetail, { finding: f({}) }));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
