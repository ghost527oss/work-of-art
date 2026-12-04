// @node: F6.1
// @node: F14.4 (the AI-found skill is found by id but is not one of the 29 checks)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SCAN_LIMITS } from '../src/config/scanLimits';
import { whatWasChecked } from '../src/engine/scanView';
import { AI_FOUND_SKILL, SKILLBOOK, scanSkillById } from '../src/skillbook';

const JARGON = /\b(AST|regex|heuristic|DOM|middleware|endpoint|polymorphi|namespace|transpil|bundler)\b/i;

describe('scan skills', () => {
  it('there are exactly 29 (23 text checks and six measured) with unique stable ids, areas, severities, and plain text', () => {
    const ids = SKILLBOOK.scan.map((s) => s.id);
    expect(ids).toHaveLength(29);
    expect(new Set(ids).size).toBe(29);
    expect(SKILLBOOK.scan.filter((s) => s.kind === 'measured').map((s) => s.id)).toEqual(['scan.frontend.layout-overflow', 'scan.frontend.layout-overlap', 'scan.frontend.tap-target', 'scan.frontend.text-small', 'scan.frontend.contrast', 'scan.frontend.media-unsized']);
    for (const s of SKILLBOOK.scan) {
      expect(s.id).toMatch(/^scan\.(frontend|backend|security|api)\.[a-z-]+$/);
      expect(['frontend', 'backend', 'security', 'api_data']).toContain(s.primary);
      expect(['high', 'medium', 'low']).toContain(s.severity);
      expect(['found', 'possible']).toContain(s.certainty);
      expect(s.how.length).toBeGreaterThan(0);
      expect(s.explain + s.why + s.how.join(' ')).not.toMatch(JARGON);
      expect(scanSkillById(s.id)).toBe(s);
    }
  });
  it('the AI-found skill is found by id, is not one of the checks, and is written in plain words', () => {
    expect(AI_FOUND_SKILL.id).toBe('scan.ai.possible-bug');
    expect(AI_FOUND_SKILL.id).toMatch(/^scan\.[a-z]+\.[a-z-]+$/);
    expect(scanSkillById('scan.ai.possible-bug')).toBe(AI_FOUND_SKILL);
    expect(SKILLBOOK.scan.map((s) => s.id)).not.toContain('scan.ai.possible-bug');
    expect(SKILLBOOK.scan).toHaveLength(29);
    expect(AI_FOUND_SKILL).toMatchObject({ severity: 'medium', certainty: 'possible', fix: 'explanation' });
    expect(AI_FOUND_SKILL.title).toContain('Possible (AI)');
    const text = AI_FOUND_SKILL.explain + AI_FOUND_SKILL.why + AI_FOUND_SKILL.how.join(' ');
    expect(text).not.toMatch(JARGON);
    expect(text).toContain('cannot prove');
    expect(text).toContain('Nothing changes unless you approve');
    expect(text).toContain('Autopilot never applies a fix');
  });
  it('"What was checked" does not list the AI-found skill (it is not an offline check)', () => {
    const r = { findings: [], coverage: { filesScanned: 0, filesNotRead: 0, notChecked: {}, couldNotCheck: [] }, ruleCounts: {}, partial: false, partialReasons: [], labelsKey: '' };
    const checks = whatWasChecked(r).checks;
    expect(checks).toHaveLength(29);
    expect(checks.map((c) => c.id)).not.toContain('scan.ai.possible-bug');
  });
  it('exactly three skills are Auto-supported (target-blank and the two syntax checks), and Possible checks are never High', () => {
    expect(SKILLBOOK.scan.filter((s) => s.fix === 'auto').map((s) => s.id)).toEqual(['scan.security.target-blank', 'scan.frontend.js-syntax', 'scan.frontend.html-structure']);
    expect(SKILLBOOK.scan.filter((s) => s.certainty === 'possible').every((s) => s.severity !== 'high')).toBe(true);
  });
  it('the 31 sort skills are unchanged and limits are provisional', () => {
    expect(SKILLBOOK.sort).toHaveLength(31);
    expect(SCAN_LIMITS).toMatchObject({ provisional: true, maxFiles: 2000, maxMs: 8000, maxFindings: 500, maxPerCheck: 50, batchSize: 40, snippetLines: 12, crewPerArea: 12, crewSteps: 150, crewTickMs: 1000 });
  });
  it('no 2D engine file imports React, a store (except types), or the network', () => {
    for (const f of readdirSync('src/engine').filter((x) => /^scan|^crewScript/.test(x))) {
      const src = readFileSync(`src/engine/${f}`, 'utf8');
      expect(src, f).not.toMatch(/from 'react|fetch\(\s*['"`]|XMLHttpRequest|mockAssistant|aiAssistant/);
      for (const m of src.matchAll(/^import (?!type)[^\n]*from '\.\.\/store\/([^']+)'/gm)) expect(['shellView', 'workSlice', 'previewSlice', 'useStudioStore']).toContain(m[1]);
    }
  });
});
