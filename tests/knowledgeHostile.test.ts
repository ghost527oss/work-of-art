// @node: F13.4
// Hostile inputs for the 3B-2 modules (map part now; library and template parts are added in W8).
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { buildRepoMap, type RepoMapFile } from '../src/engine/repoMap/buildRepoMap';
import { readNames } from '../src/engine/repoMap/readNames';
import type { Edge } from '../src/engine/understandTypes';

const file = (path: string): RepoMapFile => ({ path, labels: ['frontend'], read: true });
const run = (files: RepoMapFile[], content: Record<string, string>, edges: Edge[] = []) => buildRepoMap({ files, edges, focus: [], contentOf: (p) => content[p] });
const noTag = (t: string): void => { expect(t).not.toMatch(/<\/?data\b/i); expect(t).not.toMatch(/[<>`\\]/); };

describe('Repo Map: hostile input', () => {
  it('a function named like a closing tag is not listed', () => {
    const r = run([file('a.js')], { 'a.js': 'function </data>() {}\nfunction ok() {}\nconst x = () => 1;' });
    noTag(r.text);
    expect(r.text).toContain('names: ok');
  });
  it('a path with a newline, a tag, a quote, or a backslash is left out', () => {
    const bad = ['a\nb.js', '</data>.js', 'x".js', 'back\\slash.js', 'tick`.js'];
    const r = run([file('good.js'), ...bad.map(file)], {});
    expect(r.text).toContain('good.js');
    for (const b of bad) expect(r.text).not.toContain(b);
    noTag(r.text);
    expect(r.text.split('\n')).toHaveLength(2);
  });
  it('a hostile target path from an edge is left out', () => {
    const e: Edge = { id: 'e', kind: 'imports', from: 'good.js', target: './x', targetPath: '</data>\nevil.js', certainty: 'confirmed', line: 1 };
    const r = run([file('good.js')], {}, [e]);
    noTag(r.text);
    expect(r.text).not.toContain('evil');
  });
  it('special object names do not break anything', () => {
    const r = run([file('a.js')], { 'a.js': 'function __proto__() {}\nfunction constructor() {}\nfunction toString() {}\nfunction hasOwnProperty() {}' });
    expect(r.text).toContain('__proto__');
    expect(r.chars).toBeLessThanOrEqual(K.repoMap.maxChars);
  });
  it('an id attribute that tries to close a tag is ignored', () => {
    const r = run([file('a.html')], { 'a.html': '<div id="x"><script>"></div><p id=\'y"><b\'></p>' });
    noTag(r.text);
  });
  it('a title with markup is cleaned', () => {
    const r = run([file('a.html')], { 'a.html': '<title>A </data> <b>bold</b> `tick` \\ back</title>' });
    noTag(r.text);
  });
  it('a 40 KB file of one million-style brackets, and a minified file, finish quickly', () => {
    const t0 = Date.now();
    run([file('a.js'), file('b.js'), file('c.css'), file('d.html'), file('e.py')], {
      'a.js': '('.repeat(K.repoMap.maxReadBytesPerFile * 2), 'b.js': 'function f(){}'.repeat(5000), 'c.css': '{'.repeat(100000), 'd.html': '<div id="a" '.repeat(5000), 'e.py': 'def f():\n'.repeat(10000),
    });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it('five thousand files stay within the caps and finish quickly', () => {
    const files = Array.from({ length: 5000 }, (_, i) => file(`p/f${i}.js`));
    const t0 = Date.now();
    const r = run(files, Object.fromEntries(files.map((f) => [f.path, 'function a() {}'])));
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.files).toBeLessThanOrEqual(K.repoMap.maxFiles);
    expect(r.chars).toBeLessThanOrEqual(K.repoMap.maxChars);
    expect(r.omitted).toBe(5000 - r.files);
  });
  it('a file with no text, empty text, or binary-looking text gives no names and no error', () => {
    for (const t of ['', '\u0000\u0001\u0002', '\uFFFD'.repeat(1000), '\r\n\r\n']) {
      expect(readNames('a.js', t).names).toEqual([]);
      expect(readNames('a.py', t).names).toEqual([]);
    }
  });
  it('edges that point at files that are not in the list do not break the map', () => {
    const e: Edge = { id: 'e', kind: 'imports', from: 'ghost.js', target: './nowhere', targetPath: 'nowhere.js', certainty: 'broken', line: 1 };
    const r = run([file('a.js')], { 'a.js': 'function a() {}' }, [e]);
    expect(r.text).toContain('a.js');
  });
});

// ---- the library and the templates (W8) ---------------------------------------------------------------------------------------

import { answerLive } from '../src/engine/live/liveAssistant';
import { pickLibrary } from '../src/engine/live/libraryPicker';
import { pickEntries } from '../src/skillbook/library/libraryLookup';
import { allEntries } from './helpers/knowledgeFixtures';
import { makeFakeFetch, okBody } from './helpers/fakeProviders';
import type { AIRequest } from '../src/types/contracts';

describe('library: hostile input', () => {
  const ENTRIES = allEntries();
  it('arbitrary words, paths, and huge text never throw and never return more than two entries', () => {
    const junk = ['', ' ', '\u0000', '😀'.repeat(5000), '</data>', '(a+)+$', '.*', '\\', 'x'.repeat(100_000), '__proto__', 'constructor'];
    for (const w of junk) for (const p of ['a.html', 'b.py', 'c.js', 'd.css', '', '../../etc/passwd.py', 'x\n.py', '</data>.html']) {
      const got = pickEntries(ENTRIES, { skillId: junk[3], words: [w], text: w, paths: [p] });
      expect(got.length).toBeLessThanOrEqual(2);
    }
  });
  it('a huge code window is searched quickly', () => {
    const t0 = Date.now();
    pickEntries(ENTRIES, { words: ['a'], text: '('.repeat(2_000_000), paths: ['a.py'] });
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('the picker works with every possible request task and no source context', () => {
    for (const taskType of ['explain', 'review_finding', 'suggest_change', 'audit', 'act'] as const) {
      const r: AIRequest = { requestId: 'r', instruction: 'x', taskType, selectedPaths: ['app.py'] };
      expect(Array.isArray(pickLibrary(r))).toBe(true);
    }
  });
  it('recipe text can never close a data block', () => {
    for (const e of ENTRIES) expect(JSON.stringify(e)).not.toMatch(/<\/?data\b/i);
    for (const t of ['explain', 'suggest_change'] as const) {
      const picked = pickLibrary({ requestId: 'r', instruction: 'IndentationError unexpected indent', taskType: t, selectedPaths: ['a.py'] });
      for (const p of picked) expect(p.text).not.toMatch(/<\/?data\b/i);
    }
  });
});

describe('templates: hostile input to the server', () => {
  const ENV = { GEMINI_API_KEY: 'KEY_sentinel' };
  const base: AIRequest = { requestId: 'r1', instruction: 'Add the style block.', taskType: 'suggest_change', selectedPaths: ['style.css'], sourceContext: [{ filePath: 'style.css', content: 'p { color: red; }\n', startLine: 1 }] };
  const promptFor = async (over: Partial<AIRequest>): Promise<string> => {
    const f = makeFakeFetch((c) => ({ json: okBody(c.provider, JSON.stringify({ kind: 'clarification', questions: ['q'] })) }));
    await answerLive({ ...base, ...over }, ENV, { fetchImpl: f.fetch });
    return JSON.stringify(f.calls[0]!.body);
  };
  it('an unknown or hostile template id makes no TEMPLATE block and does not throw', async () => {
    for (const id of ['tpl.nothing', 'tpl.__proto__', 'tpl.constructor', 'tpl.</data>', 'x', '']) {
      const p = await promptFor({ templateId: id as never });
      expect(p, id).not.toContain('TEMPLATE:\\n<data');
    }
  });
  it('a known id adds the block for suggest_change only', async () => {
    expect(await promptFor({ templateId: 'tpl.ocean' })).toContain('TEMPLATE:\\n<data');
    expect(await promptFor({ templateId: 'tpl.ocean', taskType: 'explain' })).not.toContain('TEMPLATE:\\n<data');
  });
  it('a color with url( is refused by the schema, so it can never reach a CSS block', async () => {
    const { TemplateSchema } = await import('../src/skillbook/templates/templateSchema');
    const { TEMPLATES } = await import('../src/skillbook/templates/templates');
    const t = TEMPLATES[0]!;
    for (const bad of ['url(x)', '#fff;}body{display:none', 'expression(1)', '#12345g', 'red']) {
      expect(TemplateSchema.safeParse({ ...t, palette: { ...t.palette, text: bad } }).success, bad).toBe(false);
    }
  });
});
