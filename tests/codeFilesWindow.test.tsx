// @node: F16.13
// Sandbox settings: device views and Code and Code Files with dotted branches for changes not committed yet.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CodeFilesWindow, { buildTree, changedUnder } from '../src/components/screen3/CodeFilesWindow';
import SettingsWindow, { DEVICES } from '../src/components/screen3/SettingsWindow';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { initialState, studioStore } from '../src/store/useStudioStore';
import type { HistoryEntry } from '../src/store/workSlice';

const noop = () => undefined;
const snap = buildSampleSnapshot('static-site', 1);
function change(): HistoryEntry {
  const lines = snap.files.find((f) => f.path === 'index.html')!.content!.split('\n');
  const at = lines.findIndex((l) => l.includes('</body>'));
  return { id: 'h1', path: 'index.html', title: 'Your edit: button shape', at: 1, diff: `--- a/index.html\n+++ b/index.html\n@@ -${at + 1},1 +${at + 1},2 @@\n+<p>BRANCHED</p>\n ${lines[at]}\n`, beforeHash: '', afterHash: '' };
}
function seed(applied: HistoryEntry[] = [], width: 0 | 375 | 768 | 1024 = 0) {
  const s = initialState();
  studioStore.setState({ ...s, experience: 'studio', snapshot: snap, work: { ...s.work, applied }, preview: { ...s.preview, width } });
}
beforeEach(() => seed());
afterEach(() => studioStore.setState(initialState()));

describe('device views', () => {
  it('Phone, Tablet and Laptop are custom icons that set the Sandbox width and show which is on', () => {
    expect(DEVICES.map((d) => [d.id, d.icon, d.width])).toEqual([['phone', 'phone', 375], ['tablet', 'tablet', 768], ['laptop', 'laptop', 0]]);
    const setWidth = vi.fn();
    seed([], 375);
    const m = renderToStaticMarkup(createElement(SettingsWindow, { onClose: noop, onBackToStart: noop, preview: { setWidth } as never }));
    expect(m).toMatch(/aria-label="Phone"[^>]*aria-pressed="true"/);
    expect(m).toMatch(/aria-label="Tablet"[^>]*aria-pressed="false"/);
    expect(m).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('Code and Code Files', () => {
  it('the tree holds every file once, folders first', () => {
    const t = buildTree(snap, []);
    const flat: string[] = [];
    const walk = (n: ReturnType<typeof buildTree>) => { for (const c of n.children) { if (c.file) flat.push(c.path); else walk(c); } };
    walk(t);
    const want = new Set([...snap.inventory.entries.filter((e) => e.entryType === 'file').map((e) => e.path), ...snap.files.map((f) => f.path)]);
    expect(flat.sort()).toEqual([...want].sort());
    expect(t.children.findIndex((c) => !c.file)).toBeLessThan(Math.max(0, t.children.findIndex((c) => !!c.file)) + (t.children.some((c) => !c.file) ? 1 : 0));
  });
  it('a changed file shows a dotted branch with its changes, not committed; an unchanged file shows none', () => {
    seed([change()]);
    expect(changedUnder(buildTree(snap, [change()]))).toBe(1);
    const m = renderToStaticMarkup(createElement(CodeFilesWindow, { onClose: noop }));
    expect(m).toContain('s3-tree-changed');
    expect(m).toContain('role="tree"');
  });
  it('shows the code of the chosen file with line numbers, and the branch for a changed one', async () => {
    const { previewInfoStore } = await import('../src/edit/previewHandle');
    previewInfoStore.update((i) => ({ ...i, viewerTarget: { path: 'index.html', first: 1, last: 2, n: 1 } }));
    seed([change()]);
    const m = renderToStaticMarkup(createElement(CodeFilesWindow, { onClose: noop }));
    expect(m).toContain('<p class="s3-repo-name">index.html</p>');
    expect(m).toContain('aria-label="Changes not committed yet"');
    expect(m).toContain('1 change, not committed');
    expect(m).toContain('Your edit: button shape');
    expect(m).toContain('BRANCHED');
    expect(m).toContain('s3-code-line is-hot');
    seed([]);
    const clean = renderToStaticMarkup(createElement(CodeFilesWindow, { onClose: noop }));
    expect(clean).not.toContain('Changes not committed yet');
    previewInfoStore.update((i) => ({ ...i, viewerTarget: undefined }));
  });
  it('the dotted line is drawn with a dotted border', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync('src/styles/screen3.css', 'utf8');
    expect(css).toMatch(/\.s3-branch-line \{[^}]*border-left: 2px dotted/);
  });
});
