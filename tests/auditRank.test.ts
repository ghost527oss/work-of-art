// @node: F14.4
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { AUDIT_MAX_FILE_BYTES, AUDIT_MAX_LINE_CHARS, areaForFile, auditSkipCounts, auditSkipReason, rankAuditChunks, type AuditArea } from '../src/engine/audit/auditRank';
import { API_DATA, BACKEND, FRONTEND, SECURITY, code, edge, finding, fixtureFiles, inputFor, makeFile } from './helpers/auditFixtures';

const GH = `ghp_${'A'.repeat(36)}`;
const byArea = (chunks: ReturnType<typeof rankAuditChunks>) => {
  const n: Record<string, number> = {};
  for (const c of chunks) n[c.area] = (n[c.area] ?? 0) + 1;
  return n;
};

describe('rankAuditChunks: determinism and caps', () => {
  it('gives the same chunks twice, and for a reversed file order', () => {
    const contents = fixtureFiles();
    const findings = [finding('src/ui/menu.js', 12), finding('api/users.js', 5, { severity: 'high' })];
    const a = rankAuditChunks(inputFor(contents, { findings }));
    const b = rankAuditChunks(inputFor(contents, { findings }));
    const reversed = rankAuditChunks(inputFor(contents, { findings, files: [...contents].reverse().map(([p, c]) => makeFile(p, c)) }));
    expect(b).toEqual(a);
    expect(reversed).toEqual(a);
    expect(a.length).toBeGreaterThan(0);
  });
  it('picks at most 12 chunks and at most 3 per area (17 eligible files over four areas)', () => {
    const chunks = rankAuditChunks(inputFor(fixtureFiles()));
    expect(AUDIT_LIMITS.maxChunks).toBe(12);
    expect(AUDIT_LIMITS.perArea).toBe(3);
    expect(chunks).toHaveLength(12);
    expect(byArea(chunks)).toEqual({ frontend: 3, backend: 3, security: 3, api_data: 3 });
    expect(new Set(chunks.map((c) => c.path)).size).toBe(12);
  });
  it('fills slots an area cannot use from the strongest-ranked other-area files', () => {
    const contents = new Map<string, string>();
    for (let i = 0; i < 10; i++) contents.set(`src/ui/p${String(i).padStart(2, '0')}.js`, code(20));
    contents.set('server.js', code(20));
    const chunks = rankAuditChunks(inputFor(contents, { labelsOf: (p) => (p === 'server.js' ? ['backend'] : ['frontend']) }));
    expect(chunks).toHaveLength(11);
    expect(byArea(chunks)).toEqual({ frontend: 10, backend: 1 });
    // Fewer eligible files than 12: all of them, once.
    const small = rankAuditChunks(inputFor(new Map([...contents].slice(0, 5)), { labelsOf: () => ['frontend'] }));
    expect(small).toHaveLength(5);
  });
  it('leftover fill uses the best other-area files first (never more than 12)', () => {
    const contents = new Map<string, string>();
    for (let i = 0; i < 14; i++) contents.set(`src/ui/p${String(i).padStart(2, '0')}.js`, code(20));
    contents.set('server.js', code(20));
    const chunks = rankAuditChunks(inputFor(contents, { labelsOf: (p) => (p === 'server.js' ? ['backend'] : ['frontend']) }));
    expect(chunks).toHaveLength(12);
    expect(byArea(chunks)).toEqual({ frontend: 11, backend: 1 });
    expect(chunks[0]!.path).toBe('server.js');
    // The leftovers are the alphabetically first frontend files (all tie on score).
    expect(chunks.filter((c) => c.area === 'frontend').map((c) => c.path)).toEqual(Array.from({ length: 11 }, (_, i) => `src/ui/p${String(i).padStart(2, '0')}.js`));
  });
});

describe('rankAuditChunks: ranking signals', () => {
  it('prefers entry files, files with findings, files with many connections, and server files', () => {
    const contents = new Map<string, string>([['src/a.js', code(10)], ['src/b.js', code(10)], ['src/c.js', code(10)], ['src/main.js', code(10)], ['src/d.js', code(10)], ['src/e.js', code(10)]]);
    const labelsOf = () => ['frontend'];
    const none = rankAuditChunks(inputFor(contents, { labelsOf })).map((c) => c.path);
    expect(none).toEqual(['src/main.js', 'src/a.js', 'src/b.js', 'src/c.js', 'src/d.js', 'src/e.js']);
    const withFinding = rankAuditChunks(inputFor(contents, { labelsOf, findings: [finding('src/e.js', 3, { severity: 'high' })] })).map((c) => c.path);
    expect(withFinding.slice(0, 2)).toEqual(['src/main.js', 'src/e.js']);
    const withEdges = rankAuditChunks(inputFor(contents, { labelsOf, edges: [edge('src/a.js', 'src/d.js'), edge('src/b.js', 'src/d.js'), edge('src/c.js', 'src/d.js')] })).map((c) => c.path);
    expect(withEdges.slice(0, 2)).toEqual(['src/main.js', 'src/d.js']);
    const server = rankAuditChunks(inputFor(contents, { labelsOf: (p) => (p === 'src/c.js' ? ['backend'] : ['frontend']) })).map((c) => c.path);
    expect(server.slice(0, 2)).toEqual(['src/main.js', 'src/c.js']);
  });
  it('ignores AI-found findings when ranking', () => {
    const contents = new Map<string, string>([['src/a.js', code(10)], ['src/b.js', code(10)]]);
    const ai = finding('src/b.js', 3, { origin: 'ai', severity: 'high' });
    expect(rankAuditChunks(inputFor(contents, { findings: [ai] })).map((c) => c.path)).toEqual(['src/a.js', 'src/b.js']);
  });
});

describe('rankAuditChunks: files that are never audited', () => {
  const big = 'x'.repeat(AUDIT_MAX_FILE_BYTES) + '\n';
  const files = [
    makeFile('src/ok.js', code(10)),
    makeFile('src/unloaded.js', undefined),
    makeFile('src/truncated.js', code(10), { truncated: true, loadStatus: 'truncated' }),
    makeFile('src/partial.js', code(10), { truncated: true }),
    makeFile('vendor/lib.min.js', code(10)),
    makeFile('src/long.js', `${code(3)}const s = "${'a'.repeat(AUDIT_MAX_LINE_CHARS + 1)}";\n`),
    makeFile(`src/${GH}.js`, code(10)),
    makeFile('img/logo.png', code(10)),
    makeFile('src/bin.js', `const a = 1;\u0000\u0001\n`),
    makeFile('src/huge.js', big),
    makeFile('docs/readme.md', '# Hello\n'),
    makeFile('src/empty.js', ''),
    makeFile('src/left-out.js', code(10)),
    makeFile('src/skipped.js', code(10), { loadStatus: 'skipped' }),
  ];
  const contents = new Map(files.filter((f) => f.content !== undefined).map((f) => [f.path, f.content!]));
  const input = inputFor(contents, { files, ignored: (p) => p === 'src/left-out.js' });

  it('chooses only the one eligible file', () => {
    expect(rankAuditChunks(input).map((c) => c.path)).toEqual(['src/ok.js']);
  });
  it('counts each reason and names no path', () => {
    expect(auditSkipCounts(input)).toEqual({
      not_loaded: 2, truncated: 2, ignored: 1, unsafe_path: 0, secret_path: 1, asset: 1, not_code: 1, binary: 1, minified: 2, too_large: 1, secret_content: 0, no_content: 1,
    });
  });
  it('reports a reason per file', () => {
    const r = (p: string, c: string | undefined) => auditSkipReason(files.find((f) => f.path === p)!, c);
    expect(r('src/ok.js', code(3))).toBeNull();
    expect(r('src/unloaded.js', undefined)).toBe('not_loaded');
    expect(r('vendor/lib.min.js', code(3))).toBe('minified');
    expect(r('src/ok.js', undefined)).toBe('no_content');
    expect(auditSkipReason(makeFile('../x.js', code(2)), code(2))).toBe('unsafe_path');
    expect(auditSkipReason(makeFile('src/ok.js', code(2)), code(2), true)).toBe('ignored');
  });
  it('judges the practice copy, not the loaded text (a change can make a file too big)', () => {
    const ok = makeFile('src/ok.js', code(10));
    expect(auditSkipReason(ok, big)).toBe('too_large');
    expect(auditSkipReason(ok, code(10))).toBeNull();
  });
  // A14 review fix 9: one rule for secrets. AI fixes refuse a file whose practice copy holds a likely secret; the audit does the same.
  it('a file whose practice copy holds a likely secret is not audited (secret_content), counted, and in no window', () => {
    const keyed = `${code(4)}const token = "${GH}";\n${code(20)}`;
    const ok = makeFile('src/keyed.js', code(10));
    expect(auditSkipReason(ok, keyed)).toBe('secret_content');
    expect(auditSkipReason(ok, code(10))).toBeNull();
    const contents = new Map([['src/keyed.js', keyed], ['src/clean.js', code(30)]]);
    const input = inputFor(contents);
    expect(rankAuditChunks(input).map((c) => c.path)).toEqual(['src/clean.js']);
    expect(auditSkipCounts(input).secret_content).toBe(1);
    expect(JSON.stringify(rankAuditChunks(input))).not.toContain(GH);
    // a key on a line far outside any window still withholds the whole file
    const farKey = `${code(150)}const token = "${GH}";\n`;
    expect(auditSkipReason(makeFile('src/far.js', farKey), farKey)).toBe('secret_content');
  });
  it('a file that is not loaded is skipped even when the practice copy has text', () => {
    expect(auditSkipReason(makeFile('src/x.js', code(5), { loadStatus: 'indexed_not_loaded' }), code(5))).toBe('not_loaded');
  });
});

describe('rankAuditChunks: windows', () => {
  const one = (text: string, findings = [] as ReturnType<typeof finding>[]) => rankAuditChunks(inputFor(new Map([['src/a.js', text]]), { findings, labelsOf: () => ['frontend'] }));
  it('starts at line 1 when the file has no finding, and keeps the whole of a short file', () => {
    expect(one(code(40))).toEqual([{ path: 'src/a.js', area: 'frontend', startLine: 1, endLine: 40 }]);
  });
  it('centres the first window on the first finding line (the lowest line number)', () => {
    const text = code(300);
    expect(one(text, [finding('src/a.js', 200), finding('src/a.js', 120)])[0]).toMatchObject({ startLine: 70, endLine: 169 });
    expect(one(text, [finding('src/a.js', 5)])[0]).toMatchObject({ startLine: 1, endLine: 100 });
    expect(one(text, [finding('src/a.js', 298)])[0]).toMatchObject({ startLine: 201, endLine: 300 });
  });
  it('ignores a finding line that is not in the file', () => {
    expect(one(code(40), [finding('src/a.js', 900), finding('src/a.js', 0)])[0]).toMatchObject({ startLine: 1, endLine: 40 });
  });
  it('adds the next windows of a big file only when chunks remain', () => {
    const chunks = one(code(250));
    expect(chunks.map((c) => [c.startLine, c.endLine])).toEqual([[1, 100], [101, 200], [201, 250]]);
    const many = new Map<string, string>();
    for (let i = 0; i < 11; i++) many.set(`src/f${String(i).padStart(2, '0')}.js`, code(250));
    const eleven = rankAuditChunks(inputFor(many, { labelsOf: () => ['frontend'] }));
    expect(eleven).toHaveLength(12);
    expect(eleven.filter((c) => c.startLine === 1)).toHaveLength(11);
    expect(eleven[11]).toMatchObject({ path: 'src/f00.js', startLine: 101, endLine: 200 });
    many.set('src/f11.js', code(250));
    const twelve = rankAuditChunks(inputFor(many, { labelsOf: () => ['frontend'] }));
    expect(twelve).toHaveLength(12);
    expect(twelve.every((c) => c.startLine === 1)).toBe(true);
    expect(new Set(twelve.map((c) => c.path)).size).toBe(12);
  });
  it('never goes past the cap with extra windows', () => {
    const many = new Map<string, string>();
    for (let i = 0; i < 5; i++) many.set(`src/f${i}.js`, code(900));
    expect(rankAuditChunks(inputFor(many, { labelsOf: () => ['frontend'] }))).toHaveLength(12);
  });
});

describe('areaForFile (PatchBay\'s own file-to-area rule)', () => {
  const area = (p: string, labels?: string[], sec = false): AuditArea => areaForFile(p, labels, sec);
  it('uses the labels, with API and data before backend before frontend', () => {
    expect(area('x.js', ['frontend'])).toBe('frontend');
    expect(area('x.js', ['backend'])).toBe('backend');
    expect(area('x.js', ['api_data'])).toBe('api_data');
    expect(area('x.js', ['frontend', 'backend'])).toBe('backend');
    expect(area('x.js', ['frontend', 'api_data'])).toBe('api_data');
  });
  it('makes a file with a Security finding, or a security word in its path, a Security file', () => {
    expect(area('x.js', ['frontend'], true)).toBe('security');
    for (const p of SECURITY) expect(area(p, ['backend'])).toBe('security');
    expect(area('src/tokenizer.js', ['backend'])).toBe('backend');
  });
  it('falls back to the file type and folder when there are no useful labels', () => {
    expect(area('a.html')).toBe('frontend');
    expect(area('a.py')).toBe('backend');
    expect(area('api/a.js', ['shared'])).toBe('backend');
    expect(area('src/a.js', ['unknown'])).toBe('frontend');
  });
  it('the fixture lists are in the areas they claim', () => {
    for (const p of FRONTEND) expect(area(p, ['frontend'])).toBe('frontend');
    for (const p of BACKEND) expect(area(p, ['backend'])).toBe('backend');
    for (const p of API_DATA) expect(area(p, ['api_data'])).toBe('api_data');
  });
});

describe('the audit engine files', () => {
  const dir = 'src/engine/audit';
  const names = readdirSync(dir).filter((f) => f.endsWith('.ts'));
  it('are the three Deep Audit files, each tagged F14.4', () => {
    expect(names.sort()).toEqual(['auditRank.ts', 'auditRequest.ts', 'auditVerify.ts']);
    for (const f of names) expect(readFileSync(`${dir}/${f}`, 'utf8'), f).toMatch(/@node: F14\.4/);
  });
  it('import no React, no store, nothing from engine/live, and touch no storage, timer, network, or logging', () => {
    for (const f of names) {
      const code = readFileSync(`${dir}/${f}`, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
      expect(code, f).not.toMatch(/from 'react|from '\.\.\/\.\.\/(?:store|hooks|components)|from '\.\.\/live|\/engine\/live\//);
      expect(code, f).not.toMatch(/localStorage|sessionStorage|indexedDB|\bdocument\.|globalThis|fetch\(|setTimeout|setInterval|console\.|Date\.now|Math\.random/);
    }
  });
});
