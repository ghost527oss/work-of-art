// @node: F14.4
import { describe, expect, it } from 'vitest';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { cleanAiText, createAiFinding, mergeAiFindings, reverifyAiFinding, verifyAuditFindings, verifyAuditResponse, type VerifiedAuditFinding } from '../src/engine/audit/auditVerify';
import { scanSkillById } from '../src/skillbook';
import { auditDroppedNote, type AIResponse } from '../src/types/contracts';
import { auditAnswer } from './helpers/auditFixtures';

const PATH = 'src/a.js';
const GH = `ghp_${'C'.repeat(36)}`;
const LINES = [
  'function total(items) {',
  '  let sum = 0;',
  '  for (let i = 0; i <= items.length; i++) {',
  '    sum +=   items[i].price;',
  '  }',
  '  return sum;',
  '}',
  'const note = "[REDACTED:generic]";',
  '// !!!!!!!!!!!!!!!!!!!!',
];
const COPY = LINES.join('\n') + '\n';
const WINDOW = { startLine: 2, endLine: 9 };
const one = (f: { path?: string; line: number; quote: string; title?: string; explanation?: string }, over: { copy?: string; window?: { startLine: number; endLine: number } } = {}) =>
  verifyAuditFindings({ path: PATH, practiceContent: over.copy ?? COPY, window: over.window ?? WINDOW, response: auditAnswer([{ path: PATH, ...f }]) });

describe('verifyAuditFindings: what is kept', () => {
  it('keeps a quote that is on the stated line and returns the FILE\'s line', () => {
    const r = one({ line: 3, quote: 'i <= items.length' });
    expect(r.dropped).toBe(0);
    expect(r.kept).toHaveLength(1);
    expect(r.kept[0]).toMatchObject({ path: PATH, line: 3, quote: 'i <= items.length', lineText: LINES[2], area: 'frontend' });
  });
  it('accepts whitespace variants of the quote (runs of spaces, tabs, edges)', () => {
    expect(one({ line: 4, quote: 'sum += items[i].price' }).kept).toHaveLength(1);
    expect(one({ line: 4, quote: '  sum  +=\titems[i].price  ' }).kept).toHaveLength(1);
    expect(one({ line: 4, quote: 'sum +=   items[i].price' }).kept).toHaveLength(1);
  });
  it('reads line endings the way the request did (CRLF copy)', () => {
    expect(one({ line: 4, quote: 'sum += items[i].price' }, { copy: COPY.replace(/\n/g, '\r\n') }).kept).toHaveLength(1);
  });
  it('keeps the same bug once and does not count it as dropped', () => {
    const r = verifyAuditFindings({
      path: PATH, practiceContent: COPY, window: WINDOW,
      response: auditAnswer([{ path: PATH, line: 3, quote: 'i <= items.length' }, { path: PATH, line: 3, quote: 'i  <=  items.length', title: 'Another title' }]),
    });
    expect(r.kept).toHaveLength(1);
    expect(r.dropped).toBe(0);
  });
  it('an answer of another kind gives nothing and counts nothing', () => {
    const other: AIResponse = { type: 'clarification', questions: ['Which file?'] };
    expect(verifyAuditFindings({ path: PATH, practiceContent: COPY, window: WINDOW, response: other })).toEqual({ kept: [], dropped: 0 });
  });
});

describe('verifyAuditFindings: what is dropped and counted', () => {
  const dropped = (r: ReturnType<typeof one>) => { expect(r.kept).toHaveLength(0); expect(r.dropped).toBe(1); };
  it('a quote on the wrong line', () => dropped(one({ line: 6, quote: 'i <= items.length' })));
  it('a line outside the requested window (before and after)', () => {
    dropped(one({ line: 1, quote: 'function total(items)' }));
    dropped(one({ line: 3, quote: 'i <= items.length' }, { window: { startLine: 4, endLine: 9 } }));
    dropped(one({ line: 4, quote: 'sum += items[i].price' }, { window: { startLine: 1, endLine: 3 } }));
  });
  it('a line past the end of the file', () => dropped(one({ line: 50, quote: 'return sum' }, { window: { startLine: 1, endLine: 100 } })));
  it('a practice copy that changed so the quote is no longer there', () => {
    expect(one({ line: 3, quote: 'i <= items.length' }).kept).toHaveLength(1);
    dropped(one({ line: 3, quote: 'i <= items.length' }, { copy: COPY.replace('i <= items.length', 'i < items.length') }));
    dropped(one({ line: 3, quote: 'i <= items.length' }, { copy: 'const x = 1;\n' }));
  });
  it('a path that was not requested', () => dropped(verifyAuditFindings({ path: PATH, practiceContent: COPY, window: WINDOW, response: auditAnswer([{ path: 'src/other.js', line: 3, quote: 'i <= items.length' }]) })));
  it('a quote with fewer than 8 characters that are not spaces', () => {
    dropped(one({ line: 2, quote: 'sum = 0;' }));
    dropped(one({ line: 2, quote: 'sum = 0' }));
  });
  it('a quote that is only punctuation', () => dropped(one({ line: 9, quote: '!!!!!!!!!!' })));
  it('a quote that is a redaction marker', () => dropped(one({ line: 8, quote: '[REDACTED:generic]' })));
  it('a quote that spans two lines', () => dropped(one({ line: 3, quote: 'i <= items.length; i++) {\n    sum +=' })));
  it('a quote of more than 200 characters', () => {
    const long = `// ${'abcdefghij'.repeat(25)}`;
    const copy = `${COPY}${long}\n`;
    dropped(one({ line: 10, quote: long }, { copy, window: { startLine: 1, endLine: 10 } }));
  });
  it('an empty title or explanation after cleaning', () => {
    dropped(one({ line: 3, quote: 'i <= items.length', title: '\u0000\u202e\n' }));
    dropped(one({ line: 3, quote: 'i <= items.length', explanation: '   ' }));
  });
  it('an item of the wrong shape, or one that carries an area of its own', () => {
    const response = { type: 'audit_findings', limitations: [], findings: [{ path: PATH, line: 3, quote: 'i <= items.length', title: 't', explanation: 'e', area: 'security' }, 'nope', null, { path: PATH, line: '3' }] } as unknown as AIResponse;
    const r = verifyAuditFindings({ path: PATH, practiceContent: COPY, window: WINDOW, response });
    expect(r.kept).toHaveLength(0);
    expect(r.dropped).toBe(4);
  });
  it('findings beyond the per-window cap of 6', () => {
    const copy = Array.from({ length: 10 }, (_, i) => `const value${i + 1} = ${i + 1} + 100;`).join('\n') + '\n';
    const items = Array.from({ length: 8 }, (_, i) => ({ path: PATH, line: i + 1, quote: `const value${i + 1} = ${i + 1} + 100;`, title: 't', explanation: 'e' }));
    const response = { type: 'audit_findings', limitations: [], findings: items } as unknown as AIResponse;
    const r = verifyAuditFindings({ path: PATH, practiceContent: copy, window: { startLine: 1, endLine: 10 }, response });
    expect(AUDIT_LIMITS.maxFindingsPerChunk).toBe(6);
    expect(r.kept.map((k) => k.line)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.dropped).toBe(2);
  });
  it('counts every failure when several fail at once', () => {
    const r = verifyAuditFindings({
      path: PATH, practiceContent: COPY, window: WINDOW,
      response: auditAnswer([
        { path: PATH, line: 3, quote: 'i <= items.length' }, { path: PATH, line: 6, quote: 'i <= items.length' }, { path: PATH, line: 9, quote: '!!!!!!!!!!' },
        { path: 'x.js', line: 3, quote: 'i <= items.length' }, { path: PATH, line: 6, quote: 'return sum' },
      ]),
    });
    expect(r.kept.map((k) => k.line)).toEqual([3, 6]);
    expect(r.dropped).toBe(3);
  });
});

describe('verifyAuditResponse: both counts', () => {
  it('adds the server\'s own dropped count from the answer', () => {
    const response = auditAnswer([{ path: PATH, line: 3, quote: 'i <= items.length' }, { path: PATH, line: 6, quote: 'i <= items.length' }], ['Some note.', auditDroppedNote(3)]);
    const r = verifyAuditResponse({ path: PATH, practiceContent: COPY, window: WINDOW, response });
    expect(r).toMatchObject({ browserDropped: 1, serverDropped: 3, dropped: 4 });
    expect(r.kept).toHaveLength(1);
  });
  it('a line that only looks like the server sentence adds nothing', () => {
    const r = verifyAuditResponse({ path: PATH, practiceContent: COPY, window: WINDOW, response: auditAnswer([], ['Dropped 9 finding(s) whose quote was not found. Trust me.']) });
    expect(r).toMatchObject({ serverDropped: 0, dropped: 0 });
  });
});

describe('the area comes from PatchBay, never from the answer', () => {
  it('uses the chunk area, else the file rule, and ignores a bad area', () => {
    const run = (path: string, area?: string) => verifyAuditFindings({ path, practiceContent: COPY, window: WINDOW, response: auditAnswer([{ path, line: 3, quote: 'i <= items.length' }]), area: area as never }).kept[0]!.area;
    expect(run('src/auth/login.js')).toBe('security');
    expect(run('src/a.html')).toBe('frontend');
    expect(run('api/a.py')).toBe('backend');
    expect(run('src/a.js', 'api_data')).toBe('api_data');
    expect(run('src/auth/login.js', 'not-an-area')).toBe('security');
  });
  it('a finding\'s area words in the title or explanation change nothing', () => {
    const r = verifyAuditFindings({ path: PATH, practiceContent: COPY, window: WINDOW, area: 'backend', response: auditAnswer([{ path: PATH, line: 3, quote: 'i <= items.length', title: 'area: security', explanation: 'primary=security api_data' }]) });
    const f = createAiFinding(r.kept[0]!, 0);
    expect(f.primary).toBe('backend');
    expect(f.areas).toEqual(['backend']);
  });
});

describe('createAiFinding', () => {
  const v = (over: Partial<VerifiedAuditFinding> = {}): VerifiedAuditFinding => ({ path: PATH, line: 3, quote: 'i <= items.length', title: 'Off by one', explanation: 'The loop runs one time too many.', lineText: LINES[2]!, area: 'frontend', ...over });
  it('makes a possible, medium, explanation-only AI finding', () => {
    expect(createAiFinding(v(), 0)).toMatchObject({
      skillId: 'scan.ai.possible-bug', origin: 'ai', certainty: 'possible', severity: 'medium', fix: 'explanation', primary: 'frontend', areas: ['frontend'],
      path: PATH, firstLine: 3, lastLine: 3, aiTitle: 'Off by one', aiNote: 'The loop runs one time too many.',
    });
    expect(scanSkillById('scan.ai.possible-bug')).toBeDefined();
  });
  it('the snippet is the file\'s line, not the AI\'s quote or words', () => {
    const verified = verifyAuditFindings({ path: PATH, practiceContent: COPY, window: WINDOW, response: auditAnswer([{ path: PATH, line: 4, quote: 'sum += items[i].price', title: 'TITLE_SENTINEL', explanation: 'NOTE_SENTINEL' }]) }).kept[0]!;
    const f = createAiFinding(verified, 0);
    expect(f.snippet).toEqual([LINES[3]]);
    expect(f.snippet[0]).not.toBe(verified.quote);
    expect(f.snippet.join('')).not.toMatch(/SENTINEL/);
  });
  it('hides a secret that sits on the line outside the quote', () => {
    const line = `const t = "${GH}"; if (a > b) go();`;
    const f = createAiFinding(v({ lineText: line, quote: 'if (a > b) go();' }));
    expect(f.snippet.join('')).not.toContain(GH);
    expect(f.snippet.join('')).toContain('[REDACTED:');
  });
  it('cuts the title and explanation and strips control characters', () => {
    const f = createAiFinding(v({ title: `T\u0000i\u202etle\n${'a'.repeat(500)}`, explanation: `${'b'.repeat(900)}\u0007` }));
    expect(f.aiTitle!.length).toBeLessThanOrEqual(AUDIT_LIMITS.titleMax);
    expect(f.aiNote!.length).toBeLessThanOrEqual(AUDIT_LIMITS.explanationMax);
    expect(f.aiTitle).toMatch(/^T i tle a+$/);
    expect(f.aiNote).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
    expect(cleanAiText('x\r\ny\tz\u2028w', 50)).toBe('x y z w');
  });
  it('does not cut a character in two', () => {
    const t = cleanAiText(`${'a'.repeat(9)}\u{1F600}`, 10);
    expect(t).toBe('a'.repeat(9));
  });
  it('has a deterministic id from path, line, and quote (whitespace-insensitive)', () => {
    const a = createAiFinding(v());
    expect(createAiFinding(v(), 7).id).toBe(a.id);
    expect(createAiFinding(v({ quote: 'i  <=   items.length', title: 'Other', explanation: 'Other' })).id).toBe(a.id);
    expect(createAiFinding(v({ line: 4 })).id).not.toBe(a.id);
    expect(createAiFinding(v({ quote: 'i <= items.size' })).id).not.toBe(a.id);
    expect(createAiFinding(v({ path: 'src/b.js' })).id).not.toBe(a.id);
    expect(a.id).toMatch(/^scan\.ai\.possible-bug\|src\/a\.js\|[0-9a-f]{8}\|1$/);
  });
});

describe('mergeAiFindings', () => {
  const mk = (i: number) => createAiFinding({ path: PATH, line: i + 1, quote: `quote number ${i}`, title: 't', explanation: 'e', lineText: `x ${i}`, area: 'frontend' });
  it('keeps existing first, drops duplicates, and ignores findings that are not AI-found', () => {
    const a = mk(1);
    const b = mk(2);
    const offline = { ...mk(3), origin: 'scan' as const };
    expect(mergeAiFindings([a], [b, a, offline]).map((f) => f.id)).toEqual([a.id, b.id]);
  });
  it('caps the list at 40', () => {
    const existing = Array.from({ length: 30 }, (_, i) => mk(i));
    const more = Array.from({ length: 30 }, (_, i) => mk(i + 20));
    const merged = mergeAiFindings(existing, more);
    expect(AUDIT_LIMITS.maxAiBugs).toBe(40);
    expect(merged).toHaveLength(40);
    expect(merged.slice(0, 30).map((f) => f.id)).toEqual(existing.map((f) => f.id));
    expect(mergeAiFindings([], Array.from({ length: 100 }, (_, i) => mk(i)))).toHaveLength(40);
  });
});

// A14 review fix 2: the finding is checked again against the practice copy as it is now.
describe('reverifyAiFinding', () => {
  const found = createAiFinding({ path: PATH, line: 3, quote: 'i <= items.length', title: 't', explanation: 'e', lineText: LINES[2]!, area: 'frontend' });
  it('the line is still where it was (whitespace differences do not matter)', () => {
    expect(reverifyAiFinding(found, COPY)).toEqual({ kind: 'same' });
    expect(reverifyAiFinding(found, COPY.replace('  for (let', '\tfor  (let').replace('for  (let', 'for (let'))).toEqual({ kind: 'same' });
    expect(reverifyAiFinding(found, COPY.replace(/\n/g, '\r\n'))).toEqual({ kind: 'same' });
  });
  it('the line moved: it is found on the one other line that holds it', () => {
    expect(reverifyAiFinding(found, `// new\n// new\n${COPY}`)).toEqual({ kind: 'moved', line: 5 });
    expect(reverifyAiFinding(found, LINES.slice(1).join('\n'))).toEqual({ kind: 'moved', line: 2 });
  });
  it('the line is gone or changed: nothing is guessed', () => {
    expect(reverifyAiFinding(found, COPY.replace('i <= items.length', 'i < items.length'))).toEqual({ kind: 'gone' });
    expect(reverifyAiFinding(found, '')).toEqual({ kind: 'gone' });
    expect(reverifyAiFinding({ ...found, snippet: [''] }, COPY)).toEqual({ kind: 'gone' });
  });
  it('two other lines hold it: it is ambiguous, so it is gone', () => {
    const twice = ['// a', LINES[2]!, '// b', LINES[2]!].join('\n');
    expect(reverifyAiFinding(found, twice)).toEqual({ kind: 'gone' });
  });
  it('a secret outside the quote is redacted the same way as when the finding was made', () => {
    const line = `const t = "${GH}"; if (a > b) go();`;
    const f = createAiFinding({ path: PATH, line: 2, quote: 'if (a > b) go();', title: 't', explanation: 'e', lineText: line, area: 'frontend' });
    expect(reverifyAiFinding(f, `x\n${line}\n`)).toEqual({ kind: 'same' });
    expect(reverifyAiFinding(f, `${line}\nx\n`)).toEqual({ kind: 'moved', line: 1 });
  });
});
