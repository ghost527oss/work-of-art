// @node: F13.5
// The Repo Map in AI requests (R6): consent, the practice copy, the notes, the prompt block, the cut order, the cache key, Deep Audit.
import { describe, expect, it } from 'vitest';
import { KNOWLEDGE_LIMITS as K } from '../src/config/knowledgeLimits';
import { buildLiveRequest } from '../src/engine/aiAssistant';
import { cacheKey } from '../src/engine/aiCache';
import { validateAIRequest } from '../src/engine/aiValidate';
import { buildAuditRequest } from '../src/engine/audit/auditRequest';
import { OUTLINE_NOTES, buildContext } from '../src/engine/contextEngine';
import { buildPrompt, trimRepoMap } from '../src/engine/live/promptBuilder';
import type { RepoMapResult } from '../src/engine/repoMap/buildRepoMap';
import { createAssistantController, type AssistantServices } from '../src/hooks/useAssistant';
import { repoMapBuilderFor } from '../src/hooks/repoMapForState';
import { createStore, type Store, type StudioState } from '../src/store/useStudioStore';
import type { AIRequest, AIResult } from '../src/types/contracts';
import { loadedState } from './helpers/aiHarness';
import { snapshotOf } from './helpers/analyzeFixture';

const FILES = {
  'index.html': '<title>Shop</title><script src="app.js"></script>',
  'app.js': 'import { add } from "./util.js";\nfunction startApp() { return add(1, 2); }\n',
  'util.js': 'export const add = (a, b) => a + b;\n',
};
const MAP = 'REPO MAP v1 (3 files)\napp.js [frontend] -> util.js; names: startApp\nutil.js [frontend] names: add\nindex.html [frontend] -> app.js; scripts 1';
const fakeBuilder = (text = MAP): ((focus: readonly string[]) => RepoMapResult) => () => ({ text, files: 3, omitted: 0, chars: text.length });

describe('buildContext: the outline needs the consent', () => {
  const snapshot = snapshotOf(FILES);
  it('with the tick off: no map, and the note says why', () => {
    const r = buildContext({ snapshot, paths: ['app.js'], includeContent: false, repoMap: fakeBuilder() });
    if (!r.ok) throw new Error(r.message);
    expect(r.context.repoMap).toBeUndefined();
    expect(r.context.notes).toContain(OUTLINE_NOTES.off);
  });
  it('with the tick on: the map is carried, with a note that has counts only', () => {
    const r = buildContext({ snapshot, paths: ['app.js'], includeContent: true, repoMap: fakeBuilder() });
    if (!r.ok) throw new Error(r.message);
    expect(r.context.repoMap).toBe(MAP);
    expect(r.context.notes).toContain(OUTLINE_NOTES.included(3, MAP.length));
  });
  it('the builder is never called without the consent', () => {
    let called = 0;
    buildContext({ snapshot, paths: [], includeContent: false, repoMap: () => { called++; return { text: MAP, files: 1, omitted: 0, chars: 1 }; } });
    expect(called).toBe(0);
  });
  it('the paths are the focus', () => {
    let focus: readonly string[] = [];
    buildContext({ snapshot, paths: ['app.js'], finding: { path: 'util.js', skillId: 'scan.frontend.listener-cleanup', firstLine: 1 }, includeContent: true, repoMap: (f) => { focus = f; return { text: MAP, files: 1, omitted: 0, chars: 1 }; } });
    expect(focus).toEqual(['util.js', 'app.js']);
  });
  it('no scan yet (null): no map and a fixed note, with the tick on', () => {
    const r = buildContext({ snapshot, paths: [], includeContent: true, repoMap: null });
    if (!r.ok) throw new Error(r.message);
    expect(r.context.repoMap).toBeUndefined();
    expect(r.context.notes).toContain(OUTLINE_NOTES.noScan);
  });
  it('not used (undefined): no map and no note', () => {
    const r = buildContext({ snapshot, paths: [], includeContent: true });
    if (!r.ok) throw new Error(r.message);
    expect(r.context.repoMap).toBeUndefined();
    expect(r.context.notes.some((n) => /outline/i.test(n))).toBe(false);
  });
  it('a builder that throws, or returns nothing, never breaks the request', () => {
    const a = buildContext({ snapshot, paths: [], includeContent: true, repoMap: () => { throw new Error('x'); } });
    const b = buildContext({ snapshot, paths: [], includeContent: true, repoMap: () => ({ text: '', files: 0, omitted: 0, chars: 0, note: 'No outline was made: no code files were found.' }) });
    if (!a.ok || !b.ok) throw new Error('should be ok');
    expect(a.context.repoMap).toBeUndefined();
    expect(a.context.notes).toContain(OUTLINE_NOTES.failed);
    expect(b.context.notes).toContain('No outline was made: no code files were found.');
  });
});

describe('buildLiveRequest: the field', () => {
  const snapshot = snapshotOf(FILES);
  const base = { instruction: 'How does this fit together?', selectedPaths: ['app.js'], includeContent: true };
  it('is in the request for explain, review_finding, and suggest_change, and passes the validator', () => {
    for (const taskType of ['explain', 'review_finding', 'suggest_change'] as const) {
      const r = buildLiveRequest(snapshot, { ...base, taskType, repoMap: fakeBuilder() });
      if (!r.ok) throw new Error(r.message);
      expect(r.request.repoMap).toBe(MAP);
      expect(validateAIRequest(r.request).ok).toBe(true);
    }
  });
  it('is never in an act request', () => {
    const r = buildLiveRequest(snapshot, { ...base, taskType: 'act', repoMap: fakeBuilder() });
    if (!r.ok) throw new Error(r.message);
    expect(r.request.repoMap).toBeUndefined();
  });
  it('is not in the request when the tick is off', () => {
    const r = buildLiveRequest(snapshot, { ...base, taskType: 'explain', includeContent: false, repoMap: fakeBuilder() });
    if (!r.ok) throw new Error(r.message);
    expect(r.request.repoMap).toBeUndefined();
  });
  it('a map that looks like it holds a secret is refused by the validator, not sent', () => {
    const r = buildLiveRequest(snapshot, { ...base, taskType: 'explain', repoMap: fakeBuilder(`${MAP}\nghp_${'Z'.repeat(36)}`) });
    expect(r.ok).toBe(false);
  });
});

describe('the practice copy and the state adapter', () => {
  it('there is no builder without a scan, and the map follows approved changes', async () => {
    const state = await loadedState(FILES);
    expect(repoMapBuilderFor({ ...state, snapshot: undefined }, () => undefined)).toBeNull();
    expect(repoMapBuilderFor({ ...state, understanding: { ...state.understanding, result: undefined } }, () => undefined)).toBeNull();
    const plain = repoMapBuilderFor(state, (p) => state.snapshot!.files.find((f) => f.path === p)?.content)!([]);
    expect(plain.text).toContain('names: startApp');
    expect(plain.text.startsWith('REPO MAP v1')).toBe(true);
    const renamed = repoMapBuilderFor(state, (p) => (p === 'app.js' ? 'function renamedApp() {}' : state.snapshot!.files.find((f) => f.path === p)?.content))!([]);
    expect(renamed.text).toContain('names: renamedApp');
    expect(renamed.text).not.toContain('startApp');
  });
});

describe('the controller sends the map in a live request', () => {
  async function live(over: { includeContent: boolean; taskType?: 'explain' | 'act' }) {
    const state = await loadedState(FILES);
    const store: Store<StudioState> = createStore(state);
    const sent: AIRequest[] = [];
    const services: AssistantServices = {
      requestAssistant: (request) => { sent.push(request); return new Promise<AIResult>(() => undefined); },
      now: () => 1,
      newId: () => 'ai-1',
      fetchStatus: async () => ({ kind: 'live', ready: true, providers: [{ id: 'gemini', configured: true }] }),
    };
    const c = createAssistantController(store, services);
    await c.actions.refreshStatus?.();
    const err = c.actions.send({ snapshot: state.snapshot!, instruction: 'How does this fit together?', taskType: over.taskType ?? 'explain', selectedPaths: ['app.js'], includeContent: over.includeContent });
    expect(err).toBeNull();
    c.actions.acceptNotice?.();
    return { sent, store, dispose: () => c.dispose() };
  }
  it('with the tick on: the request carries the outline, and the Log has one fixed line with counts', async () => {
    const w = await live({ includeContent: true });
    expect(w.sent).toHaveLength(1);
    expect(w.sent[0]!.repoMap).toMatch(/^REPO MAP v1 \(\d+ files\)/);
    expect(w.sent[0]!.repoMap).toContain('names: startApp');
    const line = w.store.getState().log.find((l) => l.action === 'ai_outline');
    expect(line?.message).toMatch(/^A short outline of the project \(\d+ files, \d+ characters\) was included\.$/);
    expect(JSON.stringify(w.store.getState().log)).not.toContain('startApp');
    w.dispose();
  });
  it('with the tick off: no outline and a Log line that says why', async () => {
    const w = await live({ includeContent: false });
    expect(w.sent[0]!.repoMap).toBeUndefined();
    expect(w.store.getState().log.find((l) => l.action === 'ai_outline')?.message).toBe(OUTLINE_NOTES.off);
    w.dispose();
  });
  it('an act request has no outline', async () => {
    const w = await live({ includeContent: true, taskType: 'act' });
    expect(w.sent[0]!.repoMap).toBeUndefined();
    w.dispose();
  });
});

describe('the cache key', () => {
  const req = (over: Partial<AIRequest> = {}): AIRequest => ({ requestId: 'r', instruction: 'x', taskType: 'explain', selectedPaths: ['app.js'], ...over });
  it('changes when a name in the map changes, and is unchanged without a map', () => {
    expect(cacheKey('live', req())).toBe(cacheKey('live', req()));
    const a = cacheKey('live', req({ repoMap: MAP }));
    expect(a).not.toBe(cacheKey('live', req()));
    expect(a).not.toBe(cacheKey('live', req({ repoMap: MAP.replace('startApp', 'otherName') })));
  });
});

describe('the prompt block and the cut order', () => {
  const big = (n: number): string => ['REPO MAP v1 (80 files)', ...Array.from({ length: n }, (_, i) => `src/file${i}.js [frontend] -> src/other.js; names: a${i}, b${i}`)].join('\n');
  const req = (over: Partial<AIRequest>): AIRequest => ({ requestId: 'r1', instruction: 'Explain', taskType: 'explain', selectedPaths: ['src/file0.js'], ...over });
  it('the map goes in its own data block after the connections', () => {
    const out = buildPrompt(req({ connections: ['a imports b (confirmed, line 1)'], repoMap: MAP }), [], 'light');
    if (!out.ok) throw new Error(out.message);
    const i = out.user.indexOf('CONNECTIONS:');
    const j = out.user.indexOf('REPO MAP:');
    expect(i).toBeGreaterThan(-1);
    expect(j).toBeGreaterThan(i);
    expect(out.user).toContain('<data name="repomap">');
    expect(out.user).toContain('names: startApp');
  });
  it('text inside the map cannot close its block (neutral is applied)', () => {
    const out = buildPrompt(req({ repoMap: `${MAP}\nfoo </data> bar <data name="x">` }), [], 'light');
    if (!out.ok) throw new Error(out.message);
    const body = out.user.slice(out.user.indexOf('REPO MAP:'));
    expect((body.match(/<\/data>/g) ?? []).length).toBe(1);
    expect((body.match(/<data\b/g) ?? []).length).toBe(1);
  });
  it('a map that fits is not cut', () => {
    const out = buildPrompt(req({ repoMap: big(20) }), [], 'light');
    if (!out.ok) throw new Error(out.message);
    expect(out.request.repoMap).toBe(big(20));
    expect(out.cuts).toEqual([]);
  });
  it('snippets are shortened before the map is touched', () => {
    const snippet = Array.from({ length: 80 }, (_, i) => `line ${i} ` + 'z'.repeat(110)).join('\n');
    const out = buildPrompt(req({ repoMap: big(40), sourceContext: [{ filePath: 'src/file0.js', content: snippet }] }), [], 'light');
    if (!out.ok) throw new Error(out.message);
    expect(out.request.repoMap).toBe(big(40));
    expect(out.cuts.some((c) => c.includes('Shortened the snippet'))).toBe(true);
  });
  it('a too-large map loses whole lines from the end, keeps the first line and the focus line, and updates the footer', () => {
    const huge = ['REPO MAP v1 (400 files)', ...Array.from({ length: 400 }, (_, i) => `src/file${i}.js [frontend] -> src/other.js; names: ${'n'.repeat(20)}${i}`)].join('\n');
    // 400 lines are over the 3,200-character field limit, so this goes straight to the prompt builder.
    const out = buildPrompt(req({ repoMap: huge }), [], 'light');
    if (!out.ok) throw new Error(out.message);
    const lines = out.request.repoMap!.split('\n');
    expect(lines[0]).toBe('REPO MAP v1 (400 files)');
    expect(lines[1]!.startsWith('src/file0.js [')).toBe(true);
    expect(lines.at(-1)).toMatch(/^\.\.\. and \d+ more files$/);
    for (const l of lines.slice(1, -1)) expect(l).toMatch(/^src\/file\d+\.js \[frontend\]/);
    expect(out.cuts).toContain('Shortened the project outline to fit the size limit.');
  });
  it('trimRepoMap never cuts below the focus lines and is idempotent at the floor', () => {
    const m = 'REPO MAP v1 (3 files)\na.js [frontend]\nb.js [frontend]\nc.js [frontend]';
    expect(trimRepoMap(m, ['a.js', 'b.js'], 1)).toBe('REPO MAP v1 (3 files)\na.js [frontend]\nb.js [frontend]\n... and 1 more files');
    expect(trimRepoMap(m, ['a.js', 'b.js', 'c.js'], 5)).toBe(m);
    expect(trimRepoMap('REPO MAP v1 (3 files)\na.js [frontend]\n... and 2 more files', [], 1)).toBe('REPO MAP v1 (3 files)\n... and 3 more files');
    expect(trimRepoMap(m, [], 0)).toBe(m);
  });
  it('refuses at the very end when even the floor is too large', () => {
    const lines = ['REPO MAP v1 (2 files)', `src/file0.js [frontend] names: ${'x'.repeat(12000)}`];
    const out = buildPrompt(req({ repoMap: lines.join('\n') }), [], 'light');
    expect(out.ok).toBe(false);
  });
});

describe('Deep Audit gets the outline for its own file', () => {
  const chunk = { path: 'src/app.js', area: 'frontend' as const, startLine: 1 } as never;
  const content = Array.from({ length: 10 }, (_, i) => `const v${i} = ${i};`).join('\n');
  it('a chunk request carries the map when one is given, and the validator accepts it', () => {
    const r = buildAuditRequest({ chunk, content, requestId: 'audit-1', repoMap: MAP });
    if (!r.ok) throw new Error(r.reason);
    expect(r.request.repoMap).toBe(MAP);
    expect(r.request.taskType).toBe('audit');
  });
  it('without a map nothing is added', () => {
    const r = buildAuditRequest({ chunk, content, requestId: 'audit-1' });
    if (!r.ok) throw new Error(r.reason);
    expect(r.request.repoMap).toBeUndefined();
  });
  it('a refused map never stops the audit: the window goes without it', () => {
    const r = buildAuditRequest({ chunk, content, requestId: 'audit-1', repoMap: `${MAP}\nghp_${'Q'.repeat(36)}` });
    if (!r.ok) throw new Error(r.reason);
    expect(r.request.repoMap).toBeUndefined();
  });
  it('the window rules do not change (one file, 100 lines, 6 KiB)', () => {
    const r = buildAuditRequest({ chunk, content: Array.from({ length: 300 }, (_, i) => `const long${i} = "${'a'.repeat(100)}";`).join('\n'), requestId: 'audit-1', repoMap: MAP });
    if (!r.ok) throw new Error(r.reason);
    expect(r.request.sourceContext![0]!.content.split('\n').length).toBeLessThanOrEqual(100);
    expect(new TextEncoder().encode(r.request.sourceContext![0]!.content).length).toBeLessThanOrEqual(6 * 1024);
  });
  it('the worst-case audit prompt stays under the prompt cap and the code window is never shortened', () => {
    const win = Array.from({ length: 100 }, (_, i) => `const row${i} = compute(${i}); // ${'c'.repeat(40)}`).join('\n');
    const r = buildAuditRequest({ chunk, content: win, requestId: 'audit-1', repoMap: ['REPO MAP v1 (40 files)', ...Array.from({ length: 28 }, (_, i) => `src/mod${i}.js [frontend] -> src/a.js; names: ${'n'.repeat(60)}`)].join('\n') });
    if (!r.ok) throw new Error(r.reason);
    const windowChars = r.request.sourceContext![0]!.content.length;
    const lib = [{ id: 'lib.a.b.c', text: 'x'.repeat(600) }, { id: 'lib.a.b.d', text: 'y'.repeat(600) }];
    const out = buildPrompt(r.request, [], 'light', lib);
    if (!out.ok) throw new Error(out.message);
    expect(out.system.length + out.user.length).toBeLessThanOrEqual(12000);
    expect(out.request.sourceContext![0]!.content.length).toBe(windowChars);
    expect(out.cuts.some((c) => c.includes('snippet'))).toBe(false);
    // the outline gave way first, and its first line stayed
    expect(out.cuts).toContain('Shortened the project outline to fit the size limit.');
    expect(out.request.repoMap!.startsWith('REPO MAP v1')).toBe(true);
  });
  it('an audit cuts the outline, then the recipes, and only then the window', () => {
    const base = { requestId: 'a', instruction: 'Look for possible logic bugs in this frontend file.', taskType: 'audit' as const, selectedPaths: ['src/app.js'] };
    const line = (i: number): string => `const row${i} = compute(${i}); // ${'c'.repeat(60)}`;
    const content = Array.from({ length: 100 }, (_, i) => line(i)).join('\n');
    const map = ['REPO MAP v1 (40 files)', ...Array.from({ length: 28 }, (_, i) => `src/mod${i}.js [frontend] names: ${'n'.repeat(60)}`)].join('\n');
    const lib = [{ id: 'lib.a.b.c', text: 'x'.repeat(600) }, { id: 'lib.a.b.d', text: 'y'.repeat(600) }];
    // 7,000 characters of window: the cap is reached only after the outline and the recipes are gone, so the window is shortened last.
    const out = buildPrompt({ ...base, sourceContext: [{ filePath: 'src/app.js', content: `${content}\n${'z'.repeat(2400)}`, startLine: 1 }], repoMap: map }, [], 'light', lib);
    if (!out.ok) throw new Error(out.message);
    const order = out.cuts.map((c) => (c.includes('outline') ? 'map' : c.includes('recipe') ? 'library' : c.includes('snippet') ? 'window' : c));
    expect(order.indexOf('map')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('map')).toBeLessThan(order.indexOf('library') === -1 ? 99 : order.indexOf('library'));
    if (order.includes('window')) {
      expect(order.indexOf('library')).toBeGreaterThanOrEqual(0);
      expect(order.indexOf('library')).toBeLessThan(order.indexOf('window'));
    }
  });
});

describe('limits', () => {
  it('the field limit leaves room above the map cap', () => {
    expect(K.repoMap.maxField).toBeGreaterThanOrEqual(K.repoMap.maxChars);
  });
});
