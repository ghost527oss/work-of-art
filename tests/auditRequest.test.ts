// @node: F14.4
import { describe, expect, it } from 'vitest';
import { AUDIT_LIMITS } from '../src/config/auditLimits';
import { validateAIRequest } from '../src/engine/aiValidate';
import { AUDIT_INSTRUCTIONS, buildAuditRequest } from '../src/engine/audit/auditRequest';
import type { AuditChunk } from '../src/engine/audit/auditRank';
import { code } from './helpers/auditFixtures';

const bytes = (s: string) => new TextEncoder().encode(s).length;
const chunk = (over: Partial<AuditChunk> = {}): AuditChunk => ({ path: 'src/a.js', area: 'frontend', startLine: 1, ...over });
const build = (content: string, c: AuditChunk = chunk()) => buildAuditRequest({ chunk: c, content, requestId: 'audit-1' });
const GH = `ghp_${'B'.repeat(36)}`;

describe('buildAuditRequest', () => {
  it('builds one request for one file with the audit task and no extra fields', () => {
    const r = build(code(20));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(Object.keys(r.request).sort()).toEqual(['instruction', 'requestId', 'selectedPaths', 'sourceContext', 'taskType']);
    expect(r.request.taskType).toBe('audit');
    expect(r.request.requestId).toBe('audit-1');
    expect(r.request.selectedPaths).toEqual(['src/a.js']);
    expect(r.request.sourceContext).toHaveLength(1);
    expect(r.request.sourceContext![0]).toMatchObject({ filePath: 'src/a.js', startLine: 1 });
    expect(r.request.skillId).toBeUndefined();
    expect(r.request.connections).toBeUndefined();
    expect(r.request.measured).toBeUndefined();
    expect(r.window).toEqual({ startLine: 1, endLine: 20 });
  });
  it('passes the existing request validator', () => {
    const r = build(code(250), chunk({ startLine: 101 }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(validateAIRequest(r.request).ok).toBe(true);
  });
  it('takes at most 100 lines', () => {
    const r = build(code(300));
    expect(r.ok && r.window).toEqual({ startLine: 1, endLine: AUDIT_LIMITS.maxWindowLines });
    if (r.ok) expect(r.request.sourceContext![0]!.content.split('\n')).toHaveLength(100);
  });
  it('takes at most 6 KiB, dropping trailing lines (the lines are in order and none is cut)', () => {
    const line = (i: number) => `const row${String(i).padStart(3, '0')} = "${'x'.repeat(90)}";`;
    const text = Array.from({ length: 200 }, (_, i) => line(i + 1)).join('\n') + '\n';
    const r = build(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const c = r.request.sourceContext![0]!.content;
    expect(bytes(c)).toBeLessThanOrEqual(AUDIT_LIMITS.maxWindowBytes);
    const n = c.split('\n').length;
    expect(n).toBeLessThan(100);
    expect(r.window.endLine).toBe(n);
    expect(c.split('\n')[n - 1]).toBe(line(n));
    // One more line would not have fit.
    expect(bytes(c) + 1 + bytes(line(n + 1))).toBeGreaterThan(AUDIT_LIMITS.maxWindowBytes);
  });
  it('numbers the window from the chunk start line and sends only those lines', () => {
    const r = build(code(300), chunk({ startLine: 120 }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const item = r.request.sourceContext![0]!;
    expect(item.startLine).toBe(120);
    expect(item.content.split('\n')[0]).toBe('const v120 = 120;');
    expect(r.window).toEqual({ startLine: 120, endLine: 219 });
    expect(item.content).not.toContain('const v119 =');
    expect(item.content).not.toContain('const v220 =');
  });
  it('stops at the chunk end line when one is given', () => {
    const r = build(code(300), chunk({ startLine: 10, endLine: 19 }));
    expect(r.ok && r.window).toEqual({ startLine: 10, endLine: 19 });
  });
  it('normalises line endings', () => {
    const r = build('a = 1;\r\nb = 2;\r\n');
    expect(r.ok && r.request.sourceContext![0]!.content).toBe('a = 1;\nb = 2;');
  });
  it('hides secrets exactly as the Context Engine does, and counts them', () => {
    const text = `const a = 1;\nconst password = "hunter2-SENTINEL-77";\nconst t = "${GH}";\nconst b = 2;\n`;
    const r = build(text);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const json = JSON.stringify(r.request);
    expect(json).not.toContain('hunter2-SENTINEL-77');
    expect(json).not.toContain(GH);
    expect(json).toContain('[REDACTED:');
    expect(r.redactions).toBe(2);
    expect(r.request.sourceContext![0]!.content.split('\n')).toHaveLength(4);
  });
  it('does not send a window whose redaction would change the line numbers', () => {
    const r = build('a = 1;\n-----BEGIN RSA PRIVATE KEY-----\nMIIBOg==\n-----END RSA PRIVATE KEY-----\nb = 2;\n');
    expect(r.ok).toBe(false);
  });
  it('uses a fixed instruction per area that holds no file text', () => {
    const SENTINEL = 'FILE_TEXT_SENTINEL_5521';
    for (const area of ['frontend', 'backend', 'security', 'api_data'] as const) {
      const r = build(`// ${SENTINEL}\n${code(5)}`, chunk({ area }));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.request.instruction).toBe(AUDIT_INSTRUCTIONS[area]);
      expect(r.request.instruction).not.toContain(SENTINEL);
      expect(r.request.instruction).not.toContain('src/a.js');
      expect(r.request.instruction).toContain('Report only problems you can quote exactly.');
      expect(r.request.instruction).toMatch(/logic bugs/);
    }
    const a = build(code(5), chunk({ area: 'backend' }));
    const b = build(code(50), chunk({ area: 'backend' }));
    expect(a.ok && b.ok && a.request.instruction === b.request.instruction).toBe(true);
  });
  it('gives a plain reason instead of a request when it cannot build one', () => {
    expect(build(code(5), chunk({ startLine: 9 }))).toMatchObject({ ok: false });
    expect(build(code(5), chunk({ startLine: 0 }))).toMatchObject({ ok: false });
    expect(build('x'.repeat(7000) + '\n')).toMatchObject({ ok: false });
    expect(buildAuditRequest({ chunk: chunk(), content: code(5), requestId: 'bad id!' })).toMatchObject({ ok: false });
    expect(build(code(5), chunk({ path: `src/${GH}.js` }))).toMatchObject({ ok: false });
    expect(build(code(5), chunk({ path: '../etc/x.js' }))).toMatchObject({ ok: false });
    const bad = build(code(5), chunk({ startLine: 9 }));
    if (!bad.ok) expect(bad.reason.length).toBeGreaterThan(10);
  });
  it('never carries another file or the whole repository', () => {
    const r = build(code(120));
    expect(r.ok).toBe(true);
    if (r.ok) expect(JSON.stringify(r.request)).not.toMatch(/src\/b\.js|node_modules/);
  });
});
