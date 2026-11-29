// @node: F13.7
import { describe, expect, it } from 'vitest';
import { TEMPLATE_IDS } from '../src/config/knowledgeLimits';
import {
  DESIGN_INSTRUCTION, DESIGN_MAX_FILE_BYTES, designFinding, designItemId, designLine, designTarget, isDesignFinding, isDesignItemId, templateIdOfDesignItem,
} from '../src/engine/designTarget';
import { originOf } from '../src/engine/crewQueue';
import { DESIGN_SKILL, DESIGN_SKILL_ID, SKILLBOOK, scanSkillById } from '../src/skillbook';
import type { Edge } from '../src/engine/understandTypes';

const file = (path: string, over: Partial<{ loadStatus: string; truncated: boolean }> = {}) => ({ path, loadStatus: 'loaded', truncated: false, ...over });
let n = 0;
const loads = (from: string, to: string, line = 1): Edge => ({ id: `e${n++}`, kind: 'loads', from, target: to, targetPath: to, certainty: 'confirmed', line });

describe('design item ids', () => {
  it('round-trip for every template and reject everything else', () => {
    for (const t of TEMPLATE_IDS) { expect(designItemId(t)).toBe(`design:${t}`); expect(templateIdOfDesignItem(`design:${t}`)).toBe(t); expect(isDesignItemId(`design:${t}`)).toBe(true); }
    for (const bad of ['design:', 'design:tpl.unknown', 'design:tpl.__proto__', 'design:../x', 'tpl.ocean', 'design:tpl.ocean ', 'Design:tpl.ocean', 'scan.a.b|x|1|1']) expect(templateIdOfDesignItem(bad), bad).toBeNull();
  });
});

describe('the Design upgrade skill', () => {
  it('is a measured skill, kept apart from the offline checks, found by id', () => {
    expect(DESIGN_SKILL_ID).toBe('scan.frontend.design-upgrade');
    expect(DESIGN_SKILL_ID).toMatch(/^scan\.[a-z]+\.[a-z-]+$/);
    expect(scanSkillById(DESIGN_SKILL_ID)).toBe(DESIGN_SKILL);
    expect(SKILLBOOK.scan.map((s) => s.id)).not.toContain(DESIGN_SKILL_ID);
    expect(DESIGN_SKILL).toMatchObject({ kind: 'measured', fix: 'guided', severity: 'low' });
    expect(DESIGN_SKILL.explain + DESIGN_SKILL.why + DESIGN_SKILL.how.join(' ')).not.toMatch(/\bfixed\b|\bvalid\b|always/i);
  });
  it('makes the run treat its item as a visual one', () => {
    const f = designFinding('tpl.ocean', 'style.css', 'a{}\n');
    expect(originOf(f)).toBe('measured');
    expect(isDesignFinding(f)).toBe(true);
    expect(isDesignFinding({ id: 'x', skillId: DESIGN_SKILL_ID })).toBe(false);
  });
});

describe('designTarget', () => {
  const page = '<link rel="stylesheet" href="style.css">';
  const content = (m: Record<string, string>) => (p: string) => m[p];
  it('is the first stylesheet the entry page loads', () => {
    const t = designTarget({ entryPath: 'index.html', files: [file('index.html'), file('a.css'), file('b.css')], edges: [loads('index.html', 'b.css', 5), loads('index.html', 'a.css', 2)], contentOf: content({ 'index.html': page, 'a.css': 'a{}', 'b.css': 'b{}' }) });
    expect(t).toEqual({ ok: true, path: 'a.css' });
  });
  it('is the page itself when it loads no stylesheet', () => {
    expect(designTarget({ entryPath: 'index.html', files: [file('index.html')], edges: [], contentOf: content({ 'index.html': '<p>hi</p>' }) })).toEqual({ ok: true, path: 'index.html' });
  });
  it('skips a stylesheet that is not loaded, partly loaded, or too large, and falls back to the page', () => {
    const big = 'x'.repeat(DESIGN_MAX_FILE_BYTES + 1);
    for (const f of [file('s.css', { loadStatus: 'skipped' }), file('s.css', { truncated: true })]) {
      expect(designTarget({ entryPath: 'index.html', files: [file('index.html'), f], edges: [loads('index.html', 's.css')], contentOf: content({ 'index.html': page, 's.css': 'a{}' }) })).toEqual({ ok: true, path: 'index.html' });
    }
    expect(designTarget({ entryPath: 'index.html', files: [file('index.html'), file('s.css')], edges: [loads('index.html', 's.css')], contentOf: content({ 'index.html': page, 's.css': big }) })).toEqual({ ok: true, path: 'index.html' });
  });
  it('has no target when both the stylesheet and the page are too large, or there is no entry page', () => {
    const big = 'x'.repeat(DESIGN_MAX_FILE_BYTES + 1);
    expect(designTarget({ entryPath: 'index.html', files: [file('index.html'), file('s.css')], edges: [loads('index.html', 's.css')], contentOf: content({ 'index.html': big, 's.css': big }) })).toEqual({ ok: false });
    expect(designTarget({ entryPath: undefined, files: [file('index.html')], edges: [], contentOf: content({ 'index.html': 'x' }) })).toEqual({ ok: false });
    expect(designTarget({ entryPath: 'app.js', files: [file('app.js')], edges: [], contentOf: content({ 'app.js': 'x' }) })).toEqual({ ok: false });
    expect(designTarget({ entryPath: 'index.html', files: [], edges: [], contentOf: content({}) })).toEqual({ ok: false });
  });
  it('ignores stylesheets loaded by other pages and edges that are not loads', () => {
    const imp: Edge = { id: 'i', kind: 'imports', from: 'index.html', target: 'x.css', targetPath: 'x.css', certainty: 'confirmed', line: 1 };
    const t = designTarget({ entryPath: 'index.html', files: [file('index.html'), file('x.css'), file('o.css')], edges: [imp, loads('other.html', 'o.css')], contentOf: content({ 'index.html': page, 'x.css': 'a{}', 'o.css': 'a{}' }) });
    expect(t).toEqual({ ok: true, path: 'index.html' });
  });
});

describe('designLine and designFinding', () => {
  it('a stylesheet is read at its last line, a page at its closing head tag, else the first line', () => {
    expect(designLine('s.css', 'a{}\nb{}\nc{}\n')).toBe(3);
    expect(designLine('s.css', 'a{}')).toBe(1);
    expect(designLine('s.css', '')).toBe(1);
    expect(designLine('index.html', '<html>\n<head>\n<title>x</title>\n</head>\n<body></body>\n</html>')).toBe(4);
    expect(designLine('index.html', '<p>no head</p>')).toBe(1);
    expect(designLine('index.html', undefined)).toBe(1);
  });
  it('the stand-in finding is a low, guided, measured finding on the target with no text from the file', () => {
    const f = designFinding('tpl.mono', 's.css', 'a{color:red}\nSENTINEL_FILE_TEXT\n');
    expect(f).toMatchObject({ id: 'design:tpl.mono', skillId: DESIGN_SKILL_ID, severity: 'low', fix: 'guided', path: 's.css', firstLine: 2, lastLine: 2, snippet: [], origin: 'measured' });
    expect(JSON.stringify(f)).not.toContain('SENTINEL');
    expect(DESIGN_INSTRUCTION).not.toMatch(/SENTINEL/);
  });
});
