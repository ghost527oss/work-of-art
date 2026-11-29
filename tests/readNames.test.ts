// @node: F13.4
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { readNames, safeName } from '../src/engine/repoMap/readNames';

describe('readNames: JavaScript family', () => {
  it('reads function, async function, arrow, function-expression, class, and export forms in order', () => {
    const src = [
      'function alpha() {}', 'async function beta() {}', 'const gamma = () => 1;', 'let delta = async (x) => x;',
      'var epsilon = function () {};', 'class Zeta {}', 'export default function Eta() {}', 'export function theta() {}', 'const iota = x => x;',
    ].join('\n');
    expect(readNames('a.js', src).names).toEqual(['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'Zeta', 'Eta', 'theta']);
  });
  it('does not read a name that sits in a comment or a string', () => {
    const src = ['// function hiddenOne() {}', '/* class HiddenTwo {} */', "const s = 'function hiddenThree() {}';", 'const t = `class HiddenFour {}`;', 'function real() {}'].join('\n');
    expect(readNames('a.js', src).names).toEqual(['real']);
  });
  it('does not list a plain value, a call, or an anonymous function', () => {
    expect(readNames('a.js', 'const x = 5;\nconst y = compute();\nsetTimeout(function () {}, 1);').names).toEqual([]);
  });
  it('reads type-annotated arrows in TypeScript', () => {
    expect(readNames('a.ts', 'const handler: Handler = async (req: Request): Promise<void> => {};').names).toEqual(['handler']);
  });
  it('lists capitalised component names first in .tsx and .jsx, other names after', () => {
    const src = 'function helper() {}\nfunction Header() {}\nconst useThing = () => 1;\nconst Footer = () => null;';
    expect(readNames('a.tsx', src).names).toEqual(['Header', 'Footer', 'helper', 'useThing']);
    expect(readNames('a.jsx', src).names).toEqual(['Header', 'Footer', 'helper', 'useThing']);
    expect(readNames('a.js', src).names).toEqual(['helper', 'Header', 'useThing', 'Footer']);
  });
  it('lists at most 8 distinct names', () => {
    const src = Array.from({ length: 30 }, (_, i) => `function f${i}() {}`).join('\n') + '\nfunction f0() {}';
    const r = readNames('a.js', src);
    expect(r.names).toHaveLength(K.repoMap.maxNamesPerFile);
    expect(new Set(r.names).size).toBe(8);
  });
  it('drops a name that looks like a secret and a name longer than 40 characters', () => {
    const secret = `ghp_${'A'.repeat(36)}`;
    const long = 'n'.repeat(41);
    expect(safeName(secret)).toBe(false);
    expect(safeName(long)).toBe(false);
    expect(readNames('a.js', `function ${secret}() {}\nfunction ${long}() {}\nfunction ok() {}`).names).toEqual(['ok']);
  });
  it('reads a 100 KB minified one-line file quickly and returns only names', () => {
    const body = Array.from({ length: 4000 }, (_, i) => `function f${i}(a){return a+${i}}`).join('');
    const t0 = Date.now();
    const r = readNames('min.js', body);
    expect(Date.now() - t0).toBeLessThan(1500);
    expect(r.names).toHaveLength(8);
  });
  it('survives a million open brackets and a million quotes', () => {
    for (const ch of ['(', '"', '`', '/*']) {
      const t0 = Date.now();
      readNames('x.js', ch.repeat(1_000_000));
      expect(Date.now() - t0).toBeLessThan(3000);
    }
  });
  it('reads only the first 40 KiB', () => {
    const src = 'x'.repeat(K.repoMap.maxReadBytesPerFile) + '\nfunction late() {}';
    expect(readNames('a.js', src).names).toEqual([]);
  });
  it('never returns a line of code', () => {
    const r = readNames('a.js', 'const SECRET_VALUE_SENTINEL = "abc";\nfunction go() { return "RETURN_SENTINEL"; }');
    expect(JSON.stringify(r)).not.toContain('SENTINEL');
  });
});

describe('readNames: Python (Q5)', () => {
  it('reads top-level def, async def, and class names in order', () => {
    const src = 'import os\n\ndef alpha():\n    pass\n\nasync def beta():\n    pass\n\nclass Gamma:\n    def method(self):\n        pass\n';
    expect(readNames('app.py', src).names).toEqual(['alpha', 'beta', 'Gamma']);
  });
  it('skips methods, nested functions, and decorators', () => {
    const src = 'class A:\n    def m(self):\n        def inner():\n            pass\n\n@app.route("/")\ndef view():\n    pass\n';
    expect(readNames('a.py', src).names).toEqual(['A', 'view']);
  });
  it('does not read a name from a comment, a string, or a triple-quoted string', () => {
    const src = '# def hidden_one():\ns = "def hidden_two():"\n"""\ndef hidden_three():\n    pass\n"""\ndef shown():\n    pass\n';
    expect(readNames('a.py', src).names).toEqual(['shown']);
  });
  it('lists underscore names after the others and caps at 8', () => {
    const src = ['def _private():\n    pass', ...Array.from({ length: 12 }, (_, i) => `def public${i}():\n    pass`)].join('\n');
    const r = readNames('a.py', src);
    expect(r.names).toHaveLength(8);
    expect(r.names).not.toContain('_private');
    expect(readNames('b.py', 'def _a():\n    pass\ndef b():\n    pass').names).toEqual(['b', '_a']);
  });
  it('handles a million odd characters', () => {
    const t0 = Date.now();
    readNames('a.py', 'def '.repeat(250_000));
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('readNames: HTML and CSS', () => {
  it('reads the title, up to 6 ids, and tag counts', () => {
    const src = '<html><head><title>My   shop & more</title><link rel="stylesheet" href="a.css"><script src="a.js"></script></head><body>' +
      Array.from({ length: 10 }, (_, i) => `<div id="d${i}"></div>`).join('') + '</body></html>';
    const r = readNames('index.html', src);
    expect(r.title).toBe('My shop & more');
    expect(r.ids).toEqual(['d0', 'd1', 'd2', 'd3', 'd4', 'd5']);
    expect(r.scripts).toBe(1);
    expect(r.styles).toBe(1);
  });
  it('ignores ids in comments, in script and style bodies, and data-id attributes', () => {
    const src = '<!-- <div id="c1"></div> --><script>const h = \'<div id="s1"></div>\';</script><style>/* id="st1" */</style><p data-id="x1" id="real"></p>';
    expect(readNames('a.html', src).ids).toEqual(['real']);
  });
  it('cleans odd title text and ignores hostile attribute text', () => {
    const r = readNames('a.html', '<title>Hi <b>"><script>alert(1)</script></title><div id="x&quot;><script>"></div>');
    expect(r.title ?? '').not.toMatch(/[<>"]/);
    expect(r.ids).toEqual([]);
  });
  it('handles many unclosed comments and tags without slowing down', () => {
    const t0 = Date.now();
    readNames('a.html', '<!--'.repeat(200_000));
    readNames('b.html', '<link '.repeat(200_000));
    readNames('c.html', '<script'.repeat(200_000));
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it('counts CSS rules and reads class names from selectors only', () => {
    const src = '/* .ghost { } */\n.card, .btn:hover { color: red; background: url(img/a.png); margin: 0.5em; }\n@media (max-width: 600px) { .small { width: 1px; } }\n#id { top: 1.5px }';
    const r = readNames('a.css', src);
    expect(r.rules).toBe(3);
    expect(r.classes).toEqual(['card', 'btn', 'small']);
  });
  it('caps CSS classes at 6 and survives huge input', () => {
    const src = Array.from({ length: 30 }, (_, i) => `.c${i} { a: b }`).join('\n');
    expect(readNames('a.css', src).classes).toHaveLength(6);
    const t0 = Date.now();
    readNames('b.css', '{'.repeat(1_000_000));
    readNames('c.css', '.a{'.repeat(300_000));
    expect(Date.now() - t0).toBeLessThan(3000);
  });
  it('gives nothing for other file types', () => {
    expect(readNames('README.md', '# title\nfunction x() {}')).toEqual({ kind: 'none', names: [] });
    expect(readNames('data.json', '{"function a(){}":1}').kind).toBe('none');
  });
});
