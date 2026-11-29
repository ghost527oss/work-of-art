// @node: F13.4
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { buildRepoMap, type RepoMapFile, type RepoMapInput } from '../src/engine/repoMap/buildRepoMap';
import type { Edge } from '../src/engine/understandTypes';

let n = 0;
const edge = (over: Partial<Edge> & Pick<Edge, 'kind' | 'from' | 'target'>): Edge => ({ id: `e${n++}`, certainty: 'confirmed', line: 1, ...over });
const file = (path: string, labels: string[] = ['frontend'], read = true): RepoMapFile => ({ path, labels, read });
const input = (files: RepoMapFile[], edges: Edge[], content: Record<string, string>, focus: string[] = []): RepoMapInput => ({ files, edges, focus, contentOf: (p) => content[p] });

const SMALL = input(
  [file('index.html'), file('js/app.js'), file('js/util.js'), file('server/routes.js', ['backend']), file('css/app.css'), file('README.md', ['documentation'])],
  [
    edge({ kind: 'loads', from: 'index.html', target: 'css/app.css', targetPath: 'css/app.css' }),
    edge({ kind: 'loads', from: 'index.html', target: 'js/app.js', targetPath: 'js/app.js' }),
    edge({ kind: 'imports', from: 'js/app.js', target: './util.js', targetPath: 'js/util.js' }),
    edge({ kind: 'imports', from: 'server/routes.js', target: 'express' }),
    edge({ kind: 'defines_route', from: 'server/routes.js', target: 'GET /api/items' }),
    edge({ kind: 'defines_route', from: 'server/routes.js', target: 'POST /api/items' }),
    edge({ kind: 'calls_api', from: 'js/app.js', target: 'GET /api/items', targetPath: 'server/routes.js' }),
    edge({ kind: 'reads_config', from: 'server/routes.js', target: 'PORT' }),
  ],
  {
    'index.html': '<title>Shop</title><div id="app"></div><script src="js/app.js"></script>',
    'js/app.js': 'function init() {}\nfunction render() {}\nconst onSave = () => {};',
    'js/util.js': 'export const add = (a, b) => a + b;',
    'server/routes.js': 'function getItems() {}\nfunction addItem() {}',
    'css/app.css': '.card { color: red } .btn { color: blue }',
  },
);

describe('buildRepoMap: format', () => {
  const r = buildRepoMap(SMALL);
  it('starts with the fixed first line and lists one line per file', () => {
    expect(r.text.split('\n')[0]).toBe('REPO MAP v1 (5 files)');
    expect(r.files).toBe(5);
    expect(r.omitted).toBe(0);
    expect(r.chars).toBe(r.text.length);
  });
  it('shows links, names, routes, calls, and settings', () => {
    expect(r.text).toContain('index.html [frontend] -> css/app.css, js/app.js; title: Shop; ids: app; scripts 1');
    expect(r.text).toContain('js/app.js [frontend] -> js/util.js; names: init, render, onSave; calls: GET /api/items');
    // Whole lines, not pieces: a setting is shown by its NAME only (never `PORT=1` or a value).
    const lines = r.text.split('\n');
    expect(lines).toContain('server/routes.js [backend] -> express; names: getItems, addItem; routes: GET /api/items, POST /api/items; reads: PORT');
    expect(lines).toContain('index.html [frontend] -> css/app.css, js/app.js; title: Shop; ids: app; scripts 1');
    expect(r.text).toContain('css/app.css [frontend] rules 2; classes: card, btn');
  });
  it('leaves out files that are not code and not in a connection', () => {
    expect(r.text).not.toContain('README.md');
  });
  it('keeps every line within 140 characters and the whole map within 3,000', () => {
    for (const l of r.text.split('\n')) expect(l.length).toBeLessThanOrEqual(K.repoMap.maxLineChars);
    expect(r.text.length).toBeLessThanOrEqual(K.repoMap.maxChars);
  });
  it('is deterministic, also for shuffled input', () => {
    const shuffled = { ...SMALL, files: [...SMALL.files].reverse(), edges: [...SMALL.edges].reverse() };
    expect(buildRepoMap(shuffled).text).toBe(r.text);
    expect(buildRepoMap(SMALL).text).toBe(r.text);
  });
});

describe('buildRepoMap: what it leaves out', () => {
  it('never holds a source line, a string value, or a number from the code', () => {
    const r = buildRepoMap(input([file('a.js')], [], { 'a.js': 'const VALUE_SENTINEL = "STRING_SENTINEL";\nfunction go() { return 987654321; }\n// COMMENT_SENTINEL' }));
    expect(r.text).toContain('names: go');
    for (const s of ['VALUE_SENTINEL', 'STRING_SENTINEL', '987654321', 'COMMENT_SENTINEL', 'return']) expect(r.text).not.toContain(s);
  });
  it('a file that was not loaded is listed as unread, with no names', () => {
    const r = buildRepoMap(input([file('a.js', ['frontend'], false)], [], { 'a.js': 'function secretName() {}' }));
    expect(r.text).toContain('a.js [frontend] unread');
    expect(r.text).not.toContain('secretName');
  });
  it('a file with no text available is also unread', () => {
    expect(buildRepoMap(input([file('a.js')], [], {})).text).toContain('unread');
  });
  it('drops a secret-looking name and a secret-looking path', () => {
    const token = `ghp_${'A'.repeat(36)}`;
    const r = buildRepoMap(input([file('a.js'), file(`${token}.js`)], [], { 'a.js': `function ${token}() {}\nfunction fine() {}` }));
    expect(r.text).toContain('names: fine');
    expect(r.text).not.toContain(token);
  });
  it('a route address with odd characters is left out', () => {
    const r = buildRepoMap(input([file('s.js')], [edge({ kind: 'defines_route', from: 's.js', target: 'GET /x"><script>' })], { 's.js': '' }));
    expect(r.text).not.toContain('<script>');
  });
  it('a map whose final text still looks like a secret is not built', () => {
    // A package name that looks like a token slips past the word filter only if the secret check on the whole text also fails.
    const r = buildRepoMap(input([file('a.js')], [edge({ kind: 'imports', from: 'a.js', target: `ghp_${'B'.repeat(36)}` })], { 'a.js': '' }));
    expect(r.text).not.toMatch(/ghp_B{36}/);
  });
  it('a page title that is a secret never reaches the map (the final redaction and check)', () => {
    const key = 'AKIAIOSFODNN7EXAMPLE';
    const r = buildRepoMap(input([file('index.html')], [], { 'index.html': `<title>${key}</title><p>x</p>` }));
    expect(r.text).not.toContain(key);
  });
  it('gives an empty result and a note when there are no code files', () => {
    const r = buildRepoMap(input([file('README.md', ['documentation']), file('logo.png', ['assets'])], [], {}));
    expect(r.text).toBe('');
    expect(r.note).toMatch(/no code files/i);
  });
});

describe('buildRepoMap: caps and order', () => {
  const many = (count: number): RepoMapInput => {
    const files = Array.from({ length: count }, (_, i) => file(`src/module${String(i).padStart(3, '0')}.js`));
    const content = Object.fromEntries(files.map((f, i) => [f.path, `function handler${i}() {}\nfunction other${i}() {}`]));
    return input(files, [], content);
  };
  it('lists at most 40 files and says how many were left out', () => {
    const r = buildRepoMap(many(100));
    expect(r.files).toBeLessThanOrEqual(K.repoMap.maxFiles);
    expect(r.omitted).toBe(100 - r.files);
    expect(r.text.split('\n').at(-1)).toBe(`... and ${r.omitted} more files`);
    expect(r.text.length).toBeLessThanOrEqual(K.repoMap.maxChars);
  });
  it('stops at 3,000 characters even when lines are long', () => {
    const files = Array.from({ length: 40 }, (_, i) => file(`some/deep/folder/with/a/long/path/number/${i}/module-with-a-very-long-file-name.js`));
    const content = Object.fromEntries(files.map((f) => [f.path, 'function aVeryLongFunctionNameNumberOne() {}\nfunction aVeryLongFunctionNameNumberTwo() {}']));
    const r = buildRepoMap(input(files, [], content));
    expect(r.text.length).toBeLessThanOrEqual(K.repoMap.maxChars);
    expect(r.omitted).toBeGreaterThan(0);
  });
  it('lists focus files first, then their neighbours, then pages', () => {
    const files = [file('z.js'), file('a.js'), file('m.js'), file('page.html')];
    const edges = [edge({ kind: 'imports', from: 'z.js', target: './m', targetPath: 'm.js' })];
    const lines = buildRepoMap({ ...input(files, edges, {}), focus: ['z.js'] }).text.split('\n').slice(1).map((l) => l.split(' ')[0]);
    expect(lines).toEqual(['z.js', 'm.js', 'page.html', 'a.js']);
  });
  it('a long path is cut from the left', () => {
    const p = `${'d/'.repeat(80)}file.js`;
    const r = buildRepoMap(input([file(p)], [], { [p]: '' }));
    const first = r.text.split('\n')[1]!;
    expect(first.startsWith('...')).toBe(true);
    expect(first.length).toBeLessThanOrEqual(K.repoMap.maxLineChars);
  });
  it('drops whole parts, never half a part, when a line is too long', () => {
    const names = Array.from({ length: 8 }, (_, i) => `aVeryLongNameNumber${i}AndMore`);
    const content = names.map((nm) => `function ${nm}() {}`).join('\n');
    const r = buildRepoMap(input([file('a.js')], [edge({ kind: 'imports', from: 'a.js', target: 'express' })], { 'a.js': content }));
    const line = r.text.split('\n')[1]!;
    expect(line.length).toBeLessThanOrEqual(K.repoMap.maxLineChars);
    expect(line).toContain('-> express');
    expect(line).not.toMatch(/names: .*, \S*$/);
  });
});

describe('buildRepoMap: practice copy and Python', () => {
  it('follows contentOf: a renamed function changes the map', () => {
    const f = [file('a.js')];
    const before = buildRepoMap(input(f, [], { 'a.js': 'function oldName() {}' })).text;
    const after = buildRepoMap(input(f, [], { 'a.js': 'function newName() {}' })).text;
    expect(before).toContain('oldName');
    expect(after).toContain('newName');
    expect(after).not.toContain('oldName');
  });
  it('lists top-level Python names', () => {
    const r = buildRepoMap(input([file('app/main.py', ['backend'])], [edge({ kind: 'imports', from: 'app/main.py', target: 'flask' })], { 'app/main.py': 'from flask import Flask\napp = Flask(__name__)\n\n@app.route("/")\ndef home():\n    return "hi"\n\nclass Store:\n    def get(self):\n        pass\n' }));
    expect(r.text).toContain('app/main.py [backend] -> flask; names: home, Store');
    expect(r.text).not.toContain('hi');
  });
});
