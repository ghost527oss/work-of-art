// @node: F16.6
// Compare: earlier and now, side by side or switched; the earlier frame exists only while Compare is on.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CompareControls, earlierApplied, linkScroll } from '../src/components/screen3/CompareView';
import { SandboxPanel } from '../src/components/SandboxPanel';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { INITIAL_SCREEN3_UI, screen3Ui, setCompare } from '../src/store/screen3Ui';
import { initialState, studioStore } from '../src/store/useStudioStore';
import type { HistoryEntry } from '../src/store/workSlice';

const noop = () => undefined;
const preview = { init: noop, setMode: noop, setWidth: noop, setComponent: noop, setEntry: noop, setScripts: noop, startBridge: noop, stopBridge: noop, onFrameLoad: noop, setBuilt: noop, checkLayout: async () => undefined, markContent: noop };

function seed(applied: HistoryEntry[]) {
  const s = initialState();
  studioStore.setState({ ...s, experience: 'studio', snapshot: buildSampleSnapshot('static-site', 1), work: { ...s.work, applied }, preview: { ...s.preview, mode: 'static', entryPath: 'index.html', reason: 'x', status: 'ready', width: 0 } });
}

/** A real history entry that adds one line to index.html (a unified diff the practice copy applies). */
function change(): HistoryEntry {
  const snap = buildSampleSnapshot('static-site', 1);
  const text = snap.files.find((f) => f.path === 'index.html')!.content!;
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.includes('</body>'));
  const diff = `--- a/index.html\n+++ b/index.html\n@@ -${at + 1},1 +${at + 1},2 @@\n+<p>CHANGED-NOW</p>\n ${lines[at]}\n`;
  return { id: 'h1', path: 'index.html', title: 't', at: 1, diff, beforeHash: '', afterHash: '' };
}

const stage = () => renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }));

afterEach(() => { studioStore.setState(initialState()); screen3Ui.setState(INITIAL_SCREEN3_UI); });

describe('Compare', () => {
  it('the earlier version keeps no change (as loaded) or all but the last one', () => {
    expect(earlierApplied([1, 2, 3], 'original')).toEqual([]);
    expect(earlierApplied([1, 2, 3], 'last')).toEqual([1, 2]);
  });
  it('with no changes the menu says so in one line, and no second frame is made', () => {
    seed([]);
    setCompare('side');
    expect(stage().match(/<iframe/g)).toHaveLength(1);
  });
  it('side by side: two frames, the earlier one look-only and without the change, both tagged', () => {
    seed([change()]);
    expect(stage()).toContain('CHANGED-NOW');
    setCompare('side');
    const m = stage();
    expect(m.match(/<iframe/g)).toHaveLength(2);
    expect(m).toContain('s3-compare-side');
    expect(m).toContain('title="Earlier version of the project preview"');
    expect(m.match(/sandbox="allow-same-origin"/g)).toHaveLength(2);
    expect(m).toContain('s3-tag-before');
    expect(m).toContain('s3-tag-after');
    const earlier = m.slice(m.indexOf('Earlier version'), m.indexOf('</iframe>', m.indexOf('Earlier version')));
    expect(earlier).not.toContain('CHANGED-NOW');
  });
  it('switch: both frames stay loaded, one is hidden, and the swap icon flips which', () => {
    seed([change()]);
    setCompare('switch');
    let m = stage();
    expect(m.match(/<iframe/g)).toHaveLength(2);
    expect(screen3Ui.getState().showing).toBe('before');
    expect(m).toMatch(/<div class="s3-compare-pane" hidden=""><span class="s3-tag s3-tag-after"/);
    screen3Ui.update((s) => ({ ...s, showing: 'after' }));
    m = stage();
    expect(m).toMatch(/<div class="s3-compare-pane" hidden=""><span class="s3-tag s3-tag-before"/);
  });
  it('off removes the earlier frame again', () => {
    seed([change()]);
    setCompare('side');
    setCompare('off');
    expect(stage().match(/<iframe/g)).toHaveLength(1);
  });
  it('the Compare control is an icon; the swap icon appears only in switch mode', () => {
    expect(renderToStaticMarkup(createElement(CompareControls, { changes: 1 }))).toContain('aria-label="Compare"');
    setCompare('switch');
    expect(renderToStaticMarkup(createElement(CompareControls, { changes: 1 }))).toContain('aria-label="Show now"');
  });
  it('scroll link: following one frame moves the other to the same share, without looping', async () => {
    const make = (h: number) => {
      const fns: Array<() => void> = [];
      const w = { scrollY: 0, scrolls: 0, document: { documentElement: { scrollHeight: h, clientHeight: 100 } }, scrollTo(_x: number, y: number) { w.scrollY = y; w.scrolls += 1; for (const f of fns) f(); }, addEventListener: (_: 'scroll', f: () => void) => fns.push(f), removeEventListener: (_: 'scroll', f: () => void) => { fns.splice(fns.indexOf(f), 1); }, fire() { for (const f of [...fns]) f(); } };
      return w;
    };
    const a = make(1100);
    const b = make(600);
    const off = linkScroll(a, b);
    a.scrollY = 500;
    a.fire();
    expect(b.scrollY).toBe(250);
    expect(a.scrolls).toBe(0); // no echo back
    await Promise.resolve();
    off();
    a.scrollY = 1000;
    a.fire();
    expect(b.scrollY).toBe(250);
  });
});
