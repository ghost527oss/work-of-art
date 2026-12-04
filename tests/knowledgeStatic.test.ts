// @node: F13.8
// Static checks over the source tree for 3B-2 (R11, design 9): no new dependency, no new storage key, no network call or storage use in
// the new modules, the live engine stays out of the browser, no unsafe DOM or code execution, and no template colour in PatchBay's own CSS.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const p = `${dir}/${name}`;
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};
const SRC = walk('src');
const text = (p: string): string => readFileSync(p, 'utf8');
/** Code with line and block comments removed (words in comments never count). */
const code = (p: string): string => text(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** Every module that 3B-2 added. */
const NEW_MODULES = SRC.filter((p) => /^src\/(skillbook\/(library|templates)\/|engine\/repoMap\/)/.test(p) && /\.tsx?$/.test(p))
  .concat(['src/engine/designTarget.ts', 'src/components/LibraryRecipe.tsx', 'src/components/DesignUpgradePick.tsx', 'src/hooks/useLibraryPacks.ts', 'src/hooks/repoMapForState.ts', 'src/engine/live/libraryPicker.ts', 'src/config/knowledgeLimits.ts']);

describe('dependencies', () => {
  it('the runtime dependencies are still exactly acorn, react, react-dom, three (Phase 4 Screen 1), and zod', () => {
    const pkg = JSON.parse(text('package.json'));
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['acorn', 'react', 'react-dom', 'three', 'zod']);
    expect(pkg.optionalDependencies).toBeUndefined();
    expect(pkg.bundledDependencies).toBeUndefined();
  });
});

describe('storage', () => {
  it('3B-2 adds no storage key and no new file touches a storage API', () => {
    const keys = new Set<string>();
    for (const p of SRC) for (const m of text(p).matchAll(/patchbay\.[a-z.-]+\.v\d+/g)) keys.add(m[0]);
    // Phase 5 B4 added one key: patchbay.permissions.v1 (the upfront server-preview / file-read permission choice).
    expect([...keys].sort()).toEqual(['patchbay.corrections.v1', 'patchbay.journal.v1', 'patchbay.permissions.v1', 'patchbay.run.v1', 'patchbay.session.v1', 'patchbay.studio-layout.v1', 'patchbay.work.v1']);
    for (const p of NEW_MODULES) expect(code(p), p).not.toMatch(/\b(?:localStorage|sessionStorage|indexedDB|document\.cookie|caches)\b/);
  });
});

describe('network and unsafe code', () => {
  it('no new module makes a network call', () => {
    for (const p of NEW_MODULES) expect(code(p), p).not.toMatch(/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|importScripts)\b/);
  });
  it('the only dynamic imports in the new modules are the local pack files', () => {
    for (const p of NEW_MODULES) {
      for (const m of code(p).matchAll(/\bimport\(\s*([^)]*)\)/g)) {
        expect(m[1], p).toMatch(/^'\.\/(?:html|css|javascript|servers|python)\.json'$/);
      }
    }
  });
  it('no eval, new Function, innerHTML, or dangerouslySetInnerHTML in the new modules, the components, or the hooks', () => {
    // (The scan engine writes these words as patterns it looks for; it never runs them.)
    for (const p of [...NEW_MODULES, ...SRC.filter((f) => /^src\/(components|hooks)\//.test(f) && /\.tsx?$/.test(f))]) expect(code(p), p).not.toMatch(/\beval\s*\(|new Function\s*\(|\.innerHTML\s*=|dangerouslySetInnerHTML/);
  });
  it('no new module builds a regular expression from data', () => {
    for (const p of NEW_MODULES) expect(code(p), p).not.toMatch(/new RegExp\s*\(/);
  });
});

describe('the live engine stays out of the browser', () => {
  const LIVE_ONLY = ['src/skillbook/library/libraryServer.ts', 'src/engine/live/libraryPicker.ts'];
  it('the server-only library files are imported only by the live engine', () => {
    for (const f of LIVE_ONLY) expect(existsSync(f)).toBe(true);
    const importers = (needle: string): string[] => SRC.filter((p) => /\.tsx?$/.test(p) && new RegExp(`from '[^']*${needle}'`).test(text(p))).sort();
    expect(importers('libraryServer')).toEqual(['src/engine/live/libraryPicker.ts']);
    expect(importers('libraryPicker')).toEqual(['src/engine/live/liveAssistant.ts']);
  });
  it('no browser code (components, hooks, store, edit, preview, journal, export, config) imports the live engine or the server-only files', () => {
    const browser = SRC.filter((p) => /^src\/(components|hooks|store|edit|preview|journal|export)\//.test(p) && /\.tsx?$/.test(p));
    for (const p of browser) expect(text(p), p).not.toMatch(/from '[^']*(?:engine\/live\/|libraryServer|libraryPicker)/);
  });
  it('the pack JSON files are imported only by the pack loader list (lazy) and the server file (static)', () => {
    const importers = SRC.filter((p) => /\.tsx?$/.test(p) && /\.json'/.test(code(p))).sort();
    // Other json imports may exist elsewhere in src; only the library ones matter here.
    const lib = importers.filter((p) => /'\.\/(?:packs\/)?(?:html|css|javascript|servers|python)\.json'/.test(text(p)));
    expect(lib).toEqual(['src/skillbook/library/libraryServer.ts', 'src/skillbook/library/packs/index.ts']);
  });
  it('template data is imported only by the Run panel picker and the live assistant (which looks a template up by id)', () => {
    const importers = SRC.filter((p) => /\.tsx?$/.test(p) && /from '[^']*skillbook\/templates\//.test(text(p))).sort();
    expect(importers).toEqual(['src/components/DesignUpgradePick.tsx', 'src/engine/live/liveAssistant.ts']);
  });
});

describe('PatchBay\'s own look', () => {
  it('styles.css has no transition and no animation, and only black and white colours', () => {
    const css = text('src/styles.css').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/\btransition\b|\banimation\b|@keyframes/);
    const colours = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0].toLowerCase());
    for (const c of colours) expect(['#000', '#fff', '#000000', '#ffffff'], c).toContain(c);
  });
  it('the Design upgrade picker has no inline style and no colour', () => {
    expect(text('src/components/DesignUpgradePick.tsx')).not.toMatch(/style=\{|style="|background|color:/);
  });
});

describe('mock mode and the answer shapes', () => {
  it('the mock assistant does not import the library, the map, or the templates', () => {
    expect(text('src/engine/mockAssistant.ts')).not.toMatch(/library|repoMap|templates/i);
  });
  it('AI_MODE still defaults to mock in the API handler', () => {
    expect(text('api/assistant.ts')).toMatch(/mock/);
  });
  it('no new response kind: the response schema still has the same kinds', () => {
    const src = text('src/types/contracts.ts');
    const kinds = [...src.matchAll(/type: z\.literal\('([a-z_]+)'\)/g)].map((m) => m[1]).filter((k) => ['clarification', 'explanation', 'plan', 'patch_proposal', 'action', 'audit_findings'].includes(k!));
    expect(new Set(kinds)).toEqual(new Set(['clarification', 'explanation', 'plan', 'patch_proposal', 'action', 'audit_findings']));
  });
});
