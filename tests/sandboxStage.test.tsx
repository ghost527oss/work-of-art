// @node: F16.5
// The Screen 3 Sandbox stage: only the live app (or the empty picture), safety flags unchanged, controls in pop-ups.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { SandboxPanel } from '../src/components/SandboxPanel';
import { SandboxEmpty } from '../src/components/screen3/SandboxEmpty';
import { SandboxMenus } from '../src/components/screen3/SandboxMenus';
import { StudioLayout } from '../src/components/StudioLayout';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { sandboxControls } from '../src/store/screen3Ui';
import { initialState, studioStore } from '../src/store/useStudioStore';

const noop = () => undefined;
const preview = { init: noop, setMode: noop, setWidth: noop, setComponent: noop, setEntry: noop, setScripts: noop, startBridge: noop, stopBridge: noop, onFrameLoad: noop, setBuilt: noop, checkLayout: async () => undefined, markContent: noop };
const assistant = { send: () => null, cancel: noop, clear: noop };
const text = (m: string) => m.replace(/<iframe[\s\S]*?<\/iframe>/g, '').replace(/<[^>]+>/g, '').trim();

function seed(mode: 'static' | 'workbench' | 'source', sample = 'static-site', extra: Record<string, unknown> = {}) {
  const s = initialState();
  studioStore.setState({ ...s, experience: 'studio', snapshot: buildSampleSnapshot(sample as 'static-site', 1), preview: { ...s.preview, mode, entryPath: mode === 'static' ? 'index.html' : undefined, reason: 'A plain page.', status: 'ready', ...extra } });
}

afterEach(() => { studioStore.setState(initialState()); sandboxControls.setState(null); });

describe('Sandbox stage (Screen 3)', () => {
  it('shows only the live app: the locked iframe and no other text, bar, or label', () => {
    seed('static');
    const m = renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }));
    expect(m).toMatch(/<iframe[^>]*sandbox="allow-same-origin"/);
    expect(m).toContain('csp="');
    expect(m).not.toContain('preview-toolbar');
    expect(m).not.toContain('Mode:');
    expect(m).not.toContain('Run scripts');
    expect(m).not.toContain('<h2');
    expect(text(m)).toBe('');
  });
  it('keeps the scripts flag rule: allow-scripts only, never both', () => {
    seed('static', 'static-site', { scripts: true });
    const m = renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }));
    expect(m).toMatch(/sandbox="allow-scripts"/);
    expect(m).not.toContain('allow-same-origin');
    expect(m).not.toContain('Console (from the preview)');
  });
  it('a project with no page shows the empty picture and an icon to open the code files', () => {
    seed('source', 'fullstack-api');
    const m = renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }));
    expect(m).not.toContain('<iframe');
    expect(m).toContain('Sandbox Preview');
    expect(m).toContain('aria-label="Code files"');
    expect(m).not.toContain('Filter files');
  });
  it('the empty and failed pictures are short and plain', () => {
    expect(text(renderToStaticMarkup(createElement(SandboxEmpty)))).toBe('Sandbox PreviewYour project will appear here');
    const f = renderToStaticMarkup(createElement(SandboxEmpty, { failed: true, onRetry: noop }));
    expect(f).toContain('The preview did not build');
    expect(f).toContain('aria-label="Try again"');
  });
  it('the device class follows the width (phone 375, tablet 768, laptop otherwise)', () => {
    for (const [w, d] of [[375, 'phone'], [768, 'tablet'], [1024, 'laptop'], [0, 'laptop']] as const) {
      seed('static', 'static-site', { width: w });
      expect(renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }))).toContain(`s3-device-${d}`);
    }
  });
  it('an applied change is in the very next render of the frame (live update)', () => {
    seed('static');
    const before = renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }));
    const s = studioStore.getState();
    const snap = s.snapshot!;
    const file = snap.files.find((f) => f.path === 'index.html')!;
    const changed = { ...snap, files: snap.files.map((f) => (f === file ? { ...f, content: file.content!.replace('</body>', '<p>LIVE-EDIT</p></body>') } : f)) };
    studioStore.setState({ ...s, snapshot: changed });
    const after = renderToStaticMarkup(createElement(SandboxPanel, { preview, variant: 'stage' }));
    expect(before).not.toContain('LIVE-EDIT');
    expect(after).toContain('LIVE-EDIT');
  });
  it('Screen 3 uses the stage; the full panel (with its controls) stays for Screens 4 and 5', () => {
    seed('static');
    const m = renderToStaticMarkup(createElement(StudioLayout, { onLoadFolders: noop, onCancel: noop, onRetry: noop, onDismissError: noop, onBack: noop, assistant, preview }));
    expect(m).toMatch(/class="sandbox s3-stage s3-device-(phone|tablet|laptop)( s3-has-bar)?"/);
    expect(m).not.toContain('preview-toolbar');
    const full = renderToStaticMarkup(createElement(SandboxPanel, { preview }));
    expect(full).toContain('preview-toolbar');
  });
  it('the moved controls appear in the pop-up section once the stage has published them', () => {
    seed('static');
    expect(renderToStaticMarkup(createElement(SandboxMenus, { preview }))).toContain('not ready');
    sandboxControls.setState({ choices: ['static', 'source'], pages: ['index.html', 'about.html'], entryPage: 'index.html', canMeasure: false, measureReason: 'Wait for the preview to load.', reload: noop, check: () => true });
    const m = renderToStaticMarkup(createElement(SandboxMenus, { preview }));
    for (const s of ['aria-label="Reload"', 'aria-label="Check layout"', 'aria-label="Check at all widths"', 'Run scripts', '>about.html<', 'About this preview']) expect(m).toContain(s);
    expect(m).toMatch(/aria-label="Check layout"[^>]*disabled=""/);
  });
});
