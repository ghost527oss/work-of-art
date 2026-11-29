// @node: F14.8
// A real scanned project in a real store, for the crew run controller tests. Only the clock, the Sandbox hooks, and the stage
// handlers are faked by the tests; the scan, the fixes, Approve, Undo, and the History are the real code.
import { analyzeProject } from '../../src/engine/analyzeProject';
import { practiceContent } from '../../src/engine/practiceScript';
import type { Finding } from '../../src/engine/scanFindingTypes';
import { scanProject } from '../../src/engine/scanProject';
import { setAiFindings, idleAudit } from '../../src/store/auditSlice';
import { beginLayout, finishLayout } from '../../src/store/previewActions';
import { idleScan } from '../../src/store/scanSlice';
import { understandingDone } from '../../src/store/understandingSlice';
import { createStore, initialState, type Store, type StudioState } from '../../src/store/useStudioStore';
import { snapshotOf } from './analyzeFixture';

export const SENT = 'SENTINEL_FILE_TEXT_crewrun';
/** A JavaScript syntax mistake the free fix repairs. The sentinel line must never reach the Log. */
export const BAD_JS = `const a = 1;\nif (a > 0 {\n  go();\n}\n// ${SENT}\n`;
export const FIXED_JS = BAD_JS.replace('if (a > 0 {', 'if (a > 0) {');
export const LINK_HTML = '<!doctype html>\n<html>\n<body>\n<h1>Shop</h1>\n<a href="https://x.example" target="_blank">x</a>\n<p>Hi</p>\n</body>\n</html>\n';
export const FIXED_LINK_HTML = LINK_HTML.replace('target="_blank">', 'target="_blank" rel="noopener noreferrer">');
/** A static finding with no free fix: it goes to the AI stage. */
export const SQL_JS = `const express = require('express');\ndb.query('SELECT * FROM t WHERE id = ' + id);\n// ${SENT}\n`;
/** A package file so the scan treats server files as a backend. */
export const PKG = '{"dependencies":{"express":"1"}}';

export const FULL = [375, 768, 1024];

export async function scannedState(files: Record<string, string>, over: { layout?: Finding[]; widths?: number[]; aiFindings?: Finding[] } = {}): Promise<StudioState> {
  const snap = snapshotOf(files);
  const analysis = await analyzeProject(snap, { yieldToMain: async () => undefined });
  const result = await scanProject({ snapshot: snap, analysis, corrections: {}, effective: (p) => practiceContent(snap, [], p) }, { yieldToMain: async () => undefined });
  let s: StudioState = { ...initialState(), experience: 'studio', snapshot: snap, understanding: understandingDone(analysis, {}), scan: { ...idleScan(), status: 'done', runId: 1, snapshotId: snap.id, result } };
  s = { ...s, preview: { ...s.preview, mode: 'static', entryPath: 'index.html', status: 'ready' } };
  if (over.layout) {
    s = beginLayout(s, over.widths ?? FULL);
    s = finishLayout(s, over.layout, 'k0', [], 1);
  }
  if (over.aiFindings) s = { ...s, audit: setAiFindings(idleAudit(), over.aiFindings) };
  return s;
}

export async function scannedStore(files: Record<string, string>, over: Parameters<typeof scannedState>[1] = {}): Promise<Store<StudioState>> {
  return createStore(await scannedState(files, over));
}

export const practiceOf = (s: StudioState, path: string): string => practiceContent(s.snapshot!, s.work.applied, path)!;

export const logActions = (s: StudioState): string[] => s.log.map((e) => e.action);

/** A finished three-width layout in the store (what "Check at all widths" leaves behind). */
export function withLayout(s: StudioState, findings: Finding[], widths: number[] = FULL, key = 'k0'): StudioState {
  return finishLayout(beginLayout({ ...s, preview: { ...s.preview, layout: { status: 'idle', widths: [], findings: [], contentKey: '', partialReasons: [] } } }, widths), findings, key, [], 1);
}

/** n html pages that each have one link the free fix can repair. */
export function manyLinkPages(n: number): Record<string, string> {
  const files: Record<string, string> = {};
  for (let i = 0; i < n; i++) files[`p${String(i).padStart(3, '0')}.html`] = LINK_HTML.replace('<h1>Shop</h1>', `<h1>Page ${i}</h1>`);
  return files;
}

/**
 * A14 review fix 2: a new run clears AI-found bugs (they belong to one run). A test that needs a bug in the run puts it back the moment
 * the run starts, as an audit that found it would. It is put back once.
 */
export function reseedAiAtStart(store: Store<StudioState>, findings: Finding[]): void {
  let done = false;
  store.subscribe(() => {
    const s = store.getState();
    if (done || !s.crewRun || s.audit.aiFindings.length > 0) return;
    done = true;
    store.update((x) => ({ ...x, audit: setAiFindings(x.audit, findings) }));
  });
}
