// @node: F13.2
// The language lock and the triggers (R2.3, R2.4): a Python recipe never matches an .html or .js file, and a bigger library
// cannot produce false matches. Two matrices over EVERY entry and EVERY file language.
import { describe, expect, it } from 'vitest';
import { LANGUAGES, type Language, type LibraryEntry } from '../src/skillbook/library/librarySchema';
import { matchScore, passesLock, pickEntries, type PickInput } from '../src/skillbook/library/libraryLookup';
import { allEntries } from './helpers/knowledgeFixtures';

const ENTRIES = allEntries();
const PATH: Record<Language, string> = { html: 'site/index.html', css: 'site/app.css', javascript: 'src/app.js', python: 'app/main.py' };
const full = (e: LibraryEntry, path: string): PickInput => ({
  skillId: e.triggers.skillIds[0],
  words: e.triggers.keywords,
  text: e.triggers.patterns.join('\n'),
  paths: [path],
});

describe('matrix 1: each entry against each file language, with every one of its triggers present', () => {
  for (const e of ENTRIES) {
    for (const lang of LANGUAGES) {
      it(`${e.id} ${e.languages.includes(lang) ? 'matches' : 'does not match'} a ${lang} file`, () => {
        const hit = matchScore(e, full(e, PATH[lang])) > 0;
        expect(hit).toBe(e.languages.includes(lang));
        expect(pickEntries([e], full(e, PATH[lang])).length > 0).toBe(e.languages.includes(lang));
      });
    }
  }
});

describe('matrix 2: against the WHOLE library, an entry never comes back for a language outside its lock', () => {
  for (const e of ENTRIES) {
    it(`${e.id}`, () => {
      for (const lang of LANGUAGES) {
        if (e.languages.includes(lang)) continue;
        const got = pickEntries(ENTRIES, { ...full(e, PATH[lang]) });
        expect(got.map((x) => x.id)).not.toContain(e.id);
        for (const g of got) expect(g.languages).toContain(lang);
      }
    });
  }
});

describe('explicit locks', () => {
  const py = ENTRIES.filter((e) => e.languages.length === 1 && e.languages[0] === 'python');
  it('there are Python entries to test', () => expect(py.length).toBeGreaterThanOrEqual(12));
  it('no Python-only entry matches .html, .js, .css, .jsx, or .ts paths', () => {
    for (const e of py) for (const path of ['a.html', 'b.htm', 'c.js', 'd.mjs', 'e.cjs', 'f.jsx', 'g.ts', 'h.tsx', 'i.css']) {
      expect(pickEntries(ENTRIES, full(e, path)).map((x) => x.id), `${e.id} on ${path}`).not.toContain(e.id);
    }
  });
  it('a Python error text on a JavaScript file brings no Python recipe', () => {
    const got = pickEntries(ENTRIES, { words: ['indentationerror', 'modulenotfounderror'], text: 'IndentationError: unexpected indent\nModuleNotFoundError: No module named x', paths: ['src/app.js'] });
    expect(got.filter((e) => e.languages.includes('python'))).toEqual([]);
  });
  it('the same Python error text on a .py file brings the Python recipes', () => {
    const got = pickEntries(ENTRIES, { words: [], text: 'IndentationError: unexpected indent', paths: ['main.py'] });
    expect(got[0]?.id).toBe('lib.python-app.syntax-and-indentation.indentation-error');
  });
  it('fails closed with no path', () => {
    expect(pickEntries(ENTRIES, { skillId: 'scan.frontend.contrast', words: ['contrast'], text: 'overflow:hidden', paths: [] })).toEqual([]);
  });
  it('a path with an unknown extension matches nothing', () => {
    expect(pickEntries(ENTRIES, { skillId: 'scan.frontend.contrast', words: ['contrast'], text: '', paths: ['notes.txt', 'Makefile'] })).toEqual([]);
  });
  it('passesLock follows the languages of the paths', () => {
    const css = ENTRIES.find((e) => e.id === 'lib.static-page.layout.fixed-width-overflow')!;
    expect(passesLock(css, ['index.html'])).toBe(true);
    expect(passesLock(css, ['main.py'])).toBe(false);
    expect(passesLock(css, ['main.py', 'a.css'])).toBe(true);
  });
});

describe('triggers: no trigger, no match', () => {
  it('plain text with no trigger gives nothing for any language', () => {
    for (const lang of LANGUAGES) {
      expect(pickEntries(ENTRIES, { words: ['hello', 'world'], text: 'a plain sentence with nothing special', paths: [PATH[lang]] })).toEqual([]);
    }
  });
  it('a keyword alone is enough inside the lock, a skill id alone too, a pattern alone too', () => {
    expect(pickEntries(ENTRIES, { words: ['viewport'], text: '', paths: ['index.html'] }).map((e) => e.id)).toContain('lib.static-page.layout.missing-viewport-meta');
    expect(pickEntries(ENTRIES, { skillId: 'scan.frontend.tap-target', words: [], text: '', paths: ['index.html'] })[0]?.id).toBe('lib.static-page.text-and-colour.tap-target-too-small');
    expect(pickEntries(ENTRIES, { words: [], text: 'el.innerHTML = x', paths: ['app.js'] })[0]?.id).toBe('lib.interactive-page.safety.innerhtml-with-user-text');
  });
});
