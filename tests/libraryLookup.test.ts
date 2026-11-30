// @node: F13.2
import { describe, expect, it } from 'vitest';
import { entriesForSkillAndPath, entryById, matchScore, pickEntries, searchEntries, SCORE } from '../src/skillbook/library/libraryLookup';
import { cutText, renderEntry, renderFull } from '../src/skillbook/library/renderEntry';
import type { LibraryEntry } from '../src/skillbook/library/librarySchema';
import { allEntries } from './helpers/knowledgeFixtures';

const ENTRIES = allEntries();
const entry = (over: Partial<LibraryEntry> & { id: string }): LibraryEntry => ({
  projectType: 'static-page', pattern: 'layout', bug: 'x', level: 'basic', title: 'Title here', signs: 'Signs of the problem.', fix: 'The fix is this one.', check: 'Check that it works.',
  languages: ['html'], triggers: { skillIds: [], keywords: [], patterns: [] }, keywords: ['x'], related: [], ...over,
});

describe('pickEntries', () => {
  it('returns at most 2, deterministic, best first', () => {
    const input = { skillId: 'scan.frontend.layout-overflow', words: ['overflow', 'width', 'scroll'], text: 'overflow:hidden', paths: ['index.html'] };
    const a = pickEntries(ENTRIES, input);
    expect(a.length).toBeLessThanOrEqual(2);
    expect(a[0]!.id).toBe('lib.static-page.layout.fixed-width-overflow');
    expect(pickEntries(ENTRIES, input)).toEqual(a);
    expect(pickEntries([...ENTRIES].reverse(), input)).toEqual(a);
  });
  it('scores a skill tie above patterns above keywords', () => {
    expect(SCORE.skill).toBeGreaterThan(SCORE.pattern);
    expect(SCORE.pattern).toBeGreaterThan(SCORE.keyword);
    const skill = entry({ id: 'lib.a.b.skill', triggers: { skillIds: ['scan.x.y'], keywords: [], patterns: [] } });
    const pat = entry({ id: 'lib.a.b.pattern', triggers: { skillIds: [], keywords: [], patterns: ['abcdef'] } });
    const kw = entry({ id: 'lib.a.b.keyword', triggers: { skillIds: [], keywords: ['word'], patterns: [] } });
    const got = pickEntries([kw, pat, skill], { skillId: 'scan.x.y', words: ['word'], text: 'abcdef', paths: ['a.html'] });
    expect(got.map((e) => e.id)).toEqual(['lib.a.b.skill', 'lib.a.b.pattern']);
  });
  it('breaks ties by id', () => {
    const a = entry({ id: 'lib.a.b.aaa', triggers: { skillIds: [], keywords: ['word'], patterns: [] } });
    const b = entry({ id: 'lib.a.b.bbb', triggers: { skillIds: [], keywords: ['word'], patterns: [] } });
    expect(pickEntries([b, a], { words: ['word'], text: '', paths: ['a.html'] }).map((e) => e.id)).toEqual(['lib.a.b.aaa', 'lib.a.b.bbb']);
  });
  it('never returns an entry with score 0', () => {
    expect(pickEntries(ENTRIES, { words: ['zzzz'], text: 'nothing', paths: ['a.html'] })).toEqual([]);
  });
  it('patterns are literal text, not regular expressions', () => {
    const e = entry({ id: 'lib.a.b.lit', triggers: { skillIds: [], keywords: [], patterns: ['a.c'] } });
    expect(matchScore(e, { words: [], text: 'abcdef', paths: ['a.html'] })).toBe(0);
    expect(matchScore(e, { words: [], text: 'a.c', paths: ['a.html'] })).toBe(SCORE.pattern);
    const star = entry({ id: 'lib.a.b.star', triggers: { skillIds: [], keywords: [], patterns: ['(a+)+$'] } });
    expect(matchScore(star, { words: [], text: 'a'.repeat(5000) + '!', paths: ['a.html'] })).toBe(0);
  });
  it('patterns are case-sensitive and the search text is capped', () => {
    const e = entry({ id: 'lib.a.b.case', triggers: { skillIds: [], keywords: [], patterns: ['KeyError'] } });
    expect(matchScore(e, { words: [], text: 'keyerror', paths: ['a.html'] })).toBe(0);
    expect(matchScore(e, { words: [], text: 'x'.repeat(9000) + 'KeyError', paths: ['a.html'] })).toBe(0);
    expect(matchScore(e, { words: [], text: 'KeyError', paths: ['a.html'] })).toBe(SCORE.pattern);
  });
  it('a huge hostile text is handled quickly', () => {
    const t0 = Date.now();
    pickEntries(ENTRIES, { words: ['a'], text: '('.repeat(1_000_000), paths: ['a.html'] });
    expect(Date.now() - t0).toBeLessThan(1000);
  });
});

describe('other lookups', () => {
  it('entriesForSkillAndPath uses the skill tie and the lock', () => {
    expect(entriesForSkillAndPath(ENTRIES, 'scan.frontend.contrast', 'index.html').map((e) => e.id)).toEqual(['lib.static-page.text-and-colour.low-contrast-text']);
    expect(entriesForSkillAndPath(ENTRIES, 'scan.frontend.contrast', 'main.py')).toEqual([]);
    expect(entriesForSkillAndPath(ENTRIES, 'scan.frontend.html-attr-missing', 'index.html')).toEqual([]);
    expect(entriesForSkillAndPath(ENTRIES, 'scan.security.hardcoded-secret', 'main.py').map((e) => e.id)).toEqual(['lib.small-server.secrets-and-input.hardcoded-secret']);
  });
  it('entryById and searchEntries', () => {
    expect(entryById(ENTRIES, 'lib.python-app.syntax-and-indentation.missing-colon')?.title).toBe('A missing colon');
    expect(entryById(ENTRIES, 'nope')).toBeUndefined();
    expect(searchEntries(ENTRIES, 'fastapi')[0]?.id).toContain('fastapi');
    expect(searchEntries(ENTRIES, '')).toEqual([]);
    expect(searchEntries(ENTRIES, 'zzzzqqq')).toEqual([]);
  });
});

describe('renderEntry', () => {
  it('has the title, signs, fix, and check', () => {
    const e = ENTRIES[0]!;
    const t = renderEntry(e);
    expect(t).toContain(e.title);
    expect(t).toContain('Signs:');
    expect(t).toContain('Fix:');
    expect(t).toContain('Check:');
  });
  it('cuts on a sentence edge at 600 characters', () => {
    const long = { title: 'T title', signs: 'S'.repeat(150) + '.', fix: ('F fix sentence. ').repeat(40), check: 'C check.' };
    const out = renderEntry(long);
    expect(out.length).toBeLessThanOrEqual(600);
    expect(out.endsWith('.')).toBe(true);
    expect(renderFull(long).length).toBeGreaterThan(600);
    expect(cutText('short', 600)).toBe('short');
    expect(cutText('word '.repeat(300), 100).length).toBeLessThanOrEqual(100);
  });

  it('a short bare word or tag alone never brings a recipe, but short exact texts and longer texts do', () => {
    const weak = entry({ id: 'lib.a.b.weak', triggers: { skillIds: [], keywords: [], patterns: ['let', 'const', '<p>', 'null'] } });
    expect(matchScore(weak, { words: [], text: 'let x = null; const y; <p>', paths: ['a.html'] })).toBe(0);
    const exact = entry({ id: 'lib.a.b.exact', triggers: { skillIds: [], keywords: [], patterns: ['=[])'] } });
    expect(matchScore(exact, { words: [], text: 'x=[] and y=[]', paths: ['a.html'] })).toBe(0);
    expect(matchScore(exact, { words: [], text: 'def f(a=[]): pass', paths: ['a.html'] })).toBe(SCORE.pattern);
    const long = entry({ id: 'lib.a.b.long', triggers: { skillIds: [], keywords: [], patterns: ['ReferenceError', 'let'] } });
    expect(matchScore(long, { words: [], text: 'ReferenceError: x let', paths: ['a.html'] })).toBe(SCORE.pattern * 2);
    const withKeyword = entry({ id: 'lib.a.b.kw', triggers: { skillIds: [], keywords: ['scope'], patterns: ['let'] } });
    expect(matchScore(withKeyword, { words: ['scope'], text: 'let a', paths: ['a.html'] })).toBe(SCORE.pattern + SCORE.keyword);
  });

  it('what was asked ranks above ordinary code: a question keyword beats a pattern found only in a code window', () => {
    expect(SCORE.keyword).toBeGreaterThan(SCORE.codePattern);
    const code = entry({ id: 'lib.a.b.code', triggers: { skillIds: [], keywords: [], patterns: ['<body>'] } });
    const asked = entry({ id: 'lib.a.b.asked', triggers: { skillIds: [], keywords: ['viewport'], patterns: [] } });
    const input = { words: ['viewport'], text: 'is the viewport set?', paths: ['a.html'], windows: [{ path: 'a.html', text: '<body>hi</body>' }] };
    expect(matchScore(code, input)).toBe(SCORE.codePattern);
    expect(pickEntries([code, asked], input).map((e) => e.id)).toEqual(['lib.a.b.asked', 'lib.a.b.code']);
  });
  it('a pattern in the question still scores the full pattern points', () => {
    const e = entry({ id: 'lib.a.b.q', triggers: { skillIds: [], keywords: [], patterns: ['KeyError'] } });
    expect(matchScore(e, { words: [], text: 'KeyError: x', paths: ['a.html'], windows: [{ path: 'a.html', text: 'KeyError' }] })).toBe(SCORE.pattern);
    expect(matchScore(e, { words: [], text: 'help', paths: ['a.html'], windows: [{ path: 'a.html', text: 'KeyError' }] })).toBe(SCORE.codePattern);
  });
});
