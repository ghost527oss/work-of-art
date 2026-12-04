// @node: F14.13
// Static checks over the source tree for 3B-3 (R14, tasks A13): where the live engine, storage, keys, `queueOwned`, and the run mode may
// appear; that every F14 file carries a real node tag; that the new CSS is plain black and white without motion; and that the
// dependency list, the AI action policy, and the phase line did not move. Nothing here runs the application.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AI_ACTION_ARGS, AI_ACTION_NAMES, type AIRequest, type AIResponse } from '../src/types/contracts';
import { checkAIAction } from '../src/engine/aiActionPolicy';

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p.replace(/\\/g, '/'));
  }
  return out;
}
const SRC = walk('src');
const API = walk('api');
const ALL = [...SRC, ...API];
const raw = (p: string): string => readFileSync(p, 'utf8');
/** Code without comments (comments may mention what the code must not do). */
const code = (p: string): string => raw(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
const tagsOf = (text: string): string[] => [...text.matchAll(/@node: (F\d+(?:\.\d+)?)/g)].map((m) => m[1]!);
/** Every source file that carries at least one F14 tag. */
const F14_FILES = ALL.filter((p) => tagsOf(raw(p)).some((t) => t === 'F14' || t.startsWith('F14.')));
/** The files the autonomous run ADDED: every tag they carry is an F14 tag. */
const F14_NEW = ALL.filter((p) => {
  const t = tagsOf(raw(p));
  return t.length > 0 && t.every((x) => x === 'F14' || x.startsWith('F14.'));
});

const STORAGE_API = /localStorage|sessionStorage|indexedDB|document\.cookie|\bKeyValueStorage\b|\bbrowserStorage\b|\.(?:getItem|setItem|removeItem)\b/;
const OLD_KEYS = ['patchbay.corrections.v1', 'patchbay.journal.v1', 'patchbay.session.v1', 'patchbay.studio-layout.v1', 'patchbay.work.v1'];

describe('the browser never imports the live engine', () => {
  it('only api/assistant.ts and the live folder itself import src/engine/live/', () => {
    const importers = ALL.filter((p) => /from '(?:\.\.?\/)+(?:src\/)?engine\/live\/|from '\.\/(?:answerParser|cardPicker|liveAssistant|modelRouter|promptBuilder|providers)'/.test(code(p)));
    expect(importers.filter((p) => !p.startsWith('src/engine/live/'))).toEqual(['api/assistant.ts']);
  });
  it('no F14 file other than the live engine and the API handler imports it, even as a type', () => {
    for (const p of F14_FILES.filter((f) => !f.startsWith('src/engine/live/') && f !== 'api/assistant.ts')) {
      expect(code(p), p).not.toMatch(/engine\/live/);
    }
  });
  it('the wait planner and the audit stage read the error numbers from the browser error type, never from a provider', () => {
    for (const p of ['src/engine/waitPlan.ts', 'src/hooks/crewAuditStage.ts', 'src/hooks/crewAiStage.ts']) {
      expect(code(p), p).not.toMatch(/\bfetch\s*\(|fetchImpl|headers\.get|process\.env/);
    }
  });
  it('no F14 file names a provider host or imports the provider table', () => {
    for (const p of F14_FILES.filter((f) => f !== 'src/engine/live/providers.ts' && f !== 'src/config/aiProviders.ts')) {
      expect(code(p), p).not.toMatch(/generativelanguage\.googleapis\.com|api\.groq\.com|openrouter\.ai/);
    }
    for (const p of F14_NEW.filter((f) => !f.startsWith('src/engine/live/'))) {
      expect(code(p), p).not.toMatch(/config\/aiProviders|\b(?:GEMINI|GROQ|OPENROUTER)_API_KEY\b/);
    }
  });
  it('no new F14 file calls fetch (only aiAssistant.ts does, through the injected fetchImpl)', () => {
    for (const p of F14_NEW) expect(code(p), p).not.toMatch(/\bfetch\s*\(/);
  });
});

describe('storage: exactly one new key, and one file that touches it', () => {
  it('the app uses keys: the five of Phase 2, patchbay.run.v1, and (Phase 5 B4) patchbay.permissions.v1', () => {
    const keys = new Set<string>();
    for (const p of SRC) for (const m of code(p).matchAll(/'(patchbay\.[a-z-]+\.v\d+)'/g)) keys.add(m[1]!);
    const fresh = [...keys].filter((k) => !OLD_KEYS.includes(k));
    expect(fresh.sort()).toEqual(['patchbay.permissions.v1', 'patchbay.run.v1']);
    expect([...keys].sort()).toEqual([...OLD_KEYS, 'patchbay.permissions.v1', 'patchbay.run.v1'].sort());
  });
  it('the key string is in runStorage.ts and in the saved-data list (sessionRecord.ts), nowhere else', () => {
    expect(SRC.filter((p) => code(p).includes('patchbay.run.v1')).sort()).toEqual(['src/store/runStorage.ts', 'src/store/sessionRecord.ts']);
    expect(code('src/store/sessionRecord.ts')).toContain("RUN_KEY_NAME = 'patchbay.run.v1'");
  });
  it('among the files the run added, only runStorage.ts touches a storage API', () => {
    expect(F14_NEW).toContain('src/store/runStorage.ts');
    expect(F14_NEW.length).toBeGreaterThan(15);
    for (const p of F14_NEW.filter((f) => f !== 'src/store/runStorage.ts')) expect(code(p), p).not.toMatch(STORAGE_API);
  });
  it('among the older files the run changed, a storage API appears only where it already did (the Phase 2 storage modules)', () => {
    const allowedOld = new Set(['src/store/sessionRecord.ts', 'src/store/workStorage.ts', 'src/store/runStorage.ts']);
    const touched = F14_FILES.filter((p) => STORAGE_API.test(code(p)) && !allowedOld.has(p));
    // Each of these is a Phase 2 or 3A file that kept its old storage use; none of them is an F14-only file.
    for (const p of touched) expect(F14_NEW, p).not.toContain(p);
    for (const p of touched) expect(code(p), p).not.toMatch(/patchbay\.run\.v1|RUN_KEY|loadRun|saveRun|clearRun/);
  });
  it('runStorage.ts takes an injected storage and never names the browser objects', () => {
    const t = code('src/store/runStorage.ts');
    expect(t).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie/);
    expect(t).toMatch(/storage: KeyValueStorage \| undefined/);
  });
  it('the queue, the mode, Autopilot, and AI text are not part of the saved work record, the session record, or the bookmark schema', () => {
    for (const p of ['src/store/workStorage.ts', 'src/store/sessionRecord.ts']) expect(code(p), p).not.toMatch(/crewRun|aiFindings|aiTitle|aiNote|queueOwned|autopilot/i);
    const rs = code('src/store/runStorage.ts');
    expect(rs).not.toMatch(/autopilot|aiTitle|aiNote|aiFindings|snippet|quote|content/i);
  });
});

describe('node tags', () => {
  const plan = readFileSync('traceability/PLAN.md', 'utf8');
  const planNodes = new Set([...plan.matchAll(/^#{2,3} (F\d+(?:\.\d+)?)\b/gm)].map((m) => m[1]!));
  it('PLAN.md has the F14 feature and F14.1 to F14.13', () => {
    expect(planNodes.has('F14')).toBe(true);
    for (let i = 1; i <= 13; i++) expect(planNodes.has(`F14.${i}`), `F14.${i}`).toBe(true);
  });
  it('every F14 file has valid F14 tags that exist in PLAN.md', () => {
    expect(F14_FILES.length).toBeGreaterThan(40);
    for (const p of F14_FILES) {
      const tags = tagsOf(raw(p)).filter((t) => t === 'F14' || t.startsWith('F14.'));
      expect(tags.length, p).toBeGreaterThan(0);
      for (const t of tags) {
        expect(t, p).toMatch(/^F14(?:\.\d{1,2})?$/);
        expect(planNodes.has(t), `${p} has ${t}, which is not in PLAN.md`).toBe(true);
      }
    }
  });
  it('every tag in every source file (F14 or not) names a node that exists in PLAN.md', () => {
    for (const p of ALL) for (const t of tagsOf(raw(p))) expect(planNodes.has(t), `${p}: ${t}`).toBe(true);
  });
  it('the files of this task carry the F14.13 tag', () => {
    for (const p of ['tests/crewPrivacy.test.ts', 'tests/crewStatic.test.ts', 'tests/crewHostile.test.ts', 'tests/phase3b3Gate.test.ts', 'tests/helpers/fakeProviderServer.ts', 'tests/helpers/crewE2E.ts']) {
      expect(raw(p), p).toMatch(/\/\/ @node: F14\.13/);
    }
  });
});

describe('the new CSS: only #000 and #fff, no motion', () => {
  const css = readFileSync('src/styles.css', 'utf8');
  const start = css.indexOf('@node: F14.12');
  const rest = css.slice(start);
  const next = rest.indexOf('/* @node:', 10);
  const block = next < 0 ? rest : rest.slice(0, next);
  it('the F14 block exists and is not empty', () => {
    expect(start).toBeGreaterThan(0);
    expect(css.indexOf('@node: F14.12', start + 5)).toBe(-1);
    expect(block.length).toBeGreaterThan(300);
    expect(block).toContain('.run-panel');
  });
  it('contains no transition, animation, keyframes, transform animation, or scroll-behavior smooth', () => {
    expect(block).not.toMatch(/transition|animation|@keyframes|scroll-behavior|will-change/i);
  });
  it('every colour is #000 or #fff; no rgb, hsl, named colour, gradient, shadow, or custom property', () => {
    for (const c of block.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []) expect(['#000', '#fff']).toContain(c.toLowerCase());
    expect(block).not.toMatch(/\brgba?\(|\bhsla?\(|gradient|box-shadow|text-shadow|var\(--|(?:color|background|border[a-z-]*)\s*:\s*(?:red|blue|green|gray|grey|orange|yellow|purple|pink|silver|navy|teal)\b/i);
  });
  it('the whole style sheet has no animation or transition at all (wireframe until Phase 4)', () => {
    expect(css).not.toMatch(/@keyframes|animation\s*:|transition\s*:/i);
  });
});

describe('no code from text', () => {
  it('no eval, new Function, innerHTML, dangerouslySetInnerHTML, insertAdjacentHTML, or document.write in src (code only, not strings that teach about them)', () => {
    // Two data files hold lesson text that names these words; the scan rules in scanSecurity.ts look for them in the user's project.
    const DATA = new Set(['src/skillbook/playbook.ts', 'src/engine/scanSecurity.ts']);
    for (const p of SRC.filter((f) => !DATA.has(f))) {
      const c = code(p);
      expect(c, p).not.toMatch(/\beval\s*\(|new\s+Function\s*\(|dangerouslySetInnerHTML|\.innerHTML\s*=|insertAdjacentHTML|document\.write/);
    }
    for (const p of F14_FILES.filter((f) => !DATA.has(f))) expect(code(p), p).not.toMatch(/innerHTML|dangerouslySetInnerHTML|\beval\(|new Function\(/);
  });
  it('the Run panel, the summary, and the finding detail render text as React text', () => {
    for (const p of ['src/components/CrewRunPanel.tsx', 'src/components/CrewRunSummary.tsx', 'src/components/FindingDetail.tsx', 'src/components/RunLabel.tsx', 'src/components/AIResponseView.tsx']) {
      expect(code(p), p).not.toMatch(/dangerouslySetInnerHTML|innerHTML|\bhref=\{/);
    }
  });
  it('process.env is read only in the API entry points (two data files mention it as text; Phase 5 B4 added api/preview.ts)', () => {
    const DATA = new Set(['src/data/sampleRepos.ts', 'src/skillbook/playbook.ts']);
    expect(ALL.filter((p) => !DATA.has(p) && /process\.env/.test(code(p))).sort()).toEqual(['api/assistant.ts', 'api/preview.ts', 'api/repo.ts']);
    for (const p of F14_NEW) expect(code(p), p).not.toMatch(/process\.env|import\.meta\.env/);
  });
});

describe('the AI cannot carry the run mode, Autopilot, or the queue flag', () => {
  it('queueOwned appears only in the four files that implement it', () => {
    const files = SRC.filter((p) => /queueOwned/.test(code(p))).sort();
    expect(files).toEqual(['src/engine/aiProposal.ts', 'src/hooks/crewAiStage.ts', 'src/hooks/crewAuditStage.ts', 'src/hooks/useAssistant.ts']);
    expect(API.filter((p) => /queueOwned/.test(code(p)))).toEqual([]);
  });
  it('queueOwned, autopilot, prebuilt, and resumeAt are not in contracts.ts, the validators, the parser, the prompt builder, or the API handler', () => {
    for (const p of ['src/types/contracts.ts', 'src/engine/aiValidate.ts', 'src/engine/live/answerParser.ts', 'src/engine/live/promptBuilder.ts', 'src/engine/live/liveAssistant.ts', 'api/assistant.ts', 'src/engine/mockAssistant.ts']) {
      expect(code(p), p).not.toMatch(/queueOwned|autopilot|prebuilt|crewRun/i);
    }
  });
  it('the only `mode` field in contracts.ts is the result mode (mock or live)', () => {
    const lines = code('src/types/contracts.ts').split('\n').filter((l) => /\bmode\b/.test(l));
    expect(lines.map((l) => l.trim().replace(/\s+/g, ' '))).toEqual(["mode: z.enum(['mock', 'live']),"]);
  });
  it('the AI action list has no approve, reject, undo, redo, reset, or run word, and its arguments name no mode', () => {
    for (const bad of ['approve', 'reject', 'undo', 'redo', 'reset', 'run', 'autopilot', 'review', 'continue']) {
      expect((AI_ACTION_NAMES as readonly string[]).includes(bad), bad).toBe(false);
      expect((AI_ACTION_ARGS as readonly string[]).includes(bad), bad).toBe(false);
    }
  });
  it('the policy refuses every state-changing action, including `undo run`, however it is asked', () => {
    const req: AIRequest = { requestId: 'r1', instruction: 'Do it', taskType: 'act', selectedPaths: [] };
    for (const [action, arg] of [['approve', undefined], ['reject', undefined], ['undo', undefined], ['undo', 'run'], ['redo', undefined], ['reset', undefined], ['autopilot', undefined], ['start', 'autopilot'], ['start', 'run'], ['continue', undefined]] as const) {
      const res = checkAIAction(req, { type: 'action', action, ...(arg ? { arg } : {}), summary: 'x' } as unknown as AIResponse);
      expect(res.ok, `${action} ${arg ?? ''}`).toBe(false);
    }
    // the allowed start words are the two practice words only
    expect(checkAIAction(req, { type: 'action', action: 'start', arg: 'crew', summary: 'x' } as AIResponse)).toMatchObject({ ok: true, line: 'start crew' });
  });
  it('the command that runs `undo run` is never reachable from an AI answer (aiActionPolicy has no run argument)', () => {
    const t = code('src/engine/aiActionPolicy.ts');
    expect(t).not.toMatch(/'run'|"run"|undo/);
  });
});

describe('dependencies and the phase line did not move', () => {
  it('package.json has exactly acorn, react, react-dom, three (Phase 4 Screen 1), and zod as runtime dependencies, and no other dependency block', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as Record<string, Record<string, string> | undefined>;
    expect(Object.keys(pkg.dependencies ?? {}).sort()).toEqual(['acorn', 'react', 'react-dom', 'three', 'zod']);
    expect(pkg.optionalDependencies).toBeUndefined();
    expect(pkg.peerDependencies).toBeUndefined();
    expect(pkg.bundledDependencies).toBeUndefined();
  });
  it('the build-phases steering file says Phase 4', () => {
    expect(readFileSync('.kiro/steering/build-phases.md', 'utf8')).toMatch(/^Current Active Phase: Phase 4$/m);
  });
  it('AI_MODE defaults to mock: the API handler reads a blank mode as mock', () => {
    expect(code('api/assistant.ts')).toContain("export const SUPPORTED_MODES = new Set(['mock', '']);");
  });
});

describe('every F14 module a user could reach is mounted once', () => {
  it('App.tsx mounts the run controller and the resume controller (one each)', () => {
    const t = code('src/App.tsx');
    expect(t.match(/useCrewRun\(/g)?.length).toBe(1);
    expect(t.match(/useRunResume\(/g)?.length).toBe(1);
  });
});
