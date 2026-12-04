// @node: F17.11
import { describe, expect, it, vi } from 'vitest';
import { createServerPreviewController, serverPreviewKey, type ServerPreviewInput, type ServerPreviewResult } from '../src/preview/useServerPreview';

const build = { ok: true as const, html: '<p>x</p>', elements: [], report: { removed: {}, blockedExternal: [], placeholders: [], inlinedFiles: 0, unknownTags: 0, truncated: false, blocked: [], outsideStyles: [], outsideScripts: [] }, notes: [] };
const baseInput: ServerPreviewInput = { build, entryPath: 'index.html', scripts: false, nonce: 'abc123', previewStyles: [], files: { 'index.html': '<p>x</p>' } };

function recorder() {
  const seen: ServerPreviewResult[] = [];
  return { onChange: (r: ServerPreviewResult) => seen.push(r), seen };
}

describe('createServerPreviewController', () => {
  it('reports the doc URL once the server answers ok:true', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, token: 'a'.repeat(32) }), { status: 200 }));
    const c = createServerPreviewController({ fetchImpl });
    const { onChange, seen } = recorder();
    await c.request(baseInput, onChange);
    expect(seen).toEqual([{ url: `/api/preview?doc=${'a'.repeat(32)}`, settled: true }]);
  });
  it('falls back to null (srcDoc) on a non-200 response', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 500 }));
    const c = createServerPreviewController({ fetchImpl });
    const { onChange, seen } = recorder();
    await c.request(baseInput, onChange);
    expect(seen).toEqual([{ url: null, settled: true }]);
  });
  it('falls back to null on a network error (fetch throws)', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('network down'); });
    const c = createServerPreviewController({ fetchImpl });
    const { onChange, seen } = recorder();
    await c.request(baseInput, onChange);
    expect(seen).toEqual([{ url: null, settled: true }]);
  });
  it('falls back to null when the server answers ok:false (the sanitizer itself refused)', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: false, reason: 'No page found.' }), { status: 200 }));
    const c = createServerPreviewController({ fetchImpl });
    const { onChange, seen } = recorder();
    await c.request(baseInput, onChange);
    expect(seen).toEqual([{ url: null, settled: true }]);
  });
  it('does nothing (no fetch, reports the idle shape) without a build or an entry path', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}'));
    const c = createServerPreviewController({ fetchImpl });
    const { onChange, seen } = recorder();
    await c.request({ ...baseInput, build: null }, onChange);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(seen).toEqual([{ url: null, settled: false }]);
  });
  it('starts a fresh request when the build HTML changes (an edit, or a new page), and skips a request with the same key', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, token: 'b'.repeat(32) }), { status: 200 }));
    const c = createServerPreviewController({ fetchImpl });
    const { onChange } = recorder();
    await c.request(baseInput, onChange);
    await c.request(baseInput, onChange); // the same key: no second fetch
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await c.request({ ...baseInput, build: { ...build, html: '<p>changed</p>' } }, onChange);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it('sends entryPath, files, scripts, nonce, and previewStyles in the request body', async () => {
    let seenBody: unknown;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => { seenBody = JSON.parse(init.body as string); return new Response(JSON.stringify({ ok: true, token: 'c'.repeat(32) }), { status: 200 }); });
    const c = createServerPreviewController({ fetchImpl });
    const input: ServerPreviewInput = { ...baseInput, previewStyles: [{ elementKey: 'k', property: 'color', value: 'red' }] };
    await c.request(input, () => undefined);
    expect(seenBody).toEqual({ entryPath: 'index.html', files: { 'index.html': '<p>x</p>' }, scripts: false, nonce: 'abc123', previewStyles: [{ elementKey: 'k', property: 'color', value: 'red' }] });
  });
  it('dispose aborts an in-flight request', async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      capturedSignal = init.signal as AbortSignal;
      return new Promise<Response>(() => undefined); // never resolves
    });
    const c = createServerPreviewController({ fetchImpl });
    void c.request(baseInput, () => undefined);
    c.dispose();
    expect(capturedSignal?.aborted).toBe(true);
  });
});

describe('createServerPreviewController: synthesize mode (Phase 5 B4 follow-up, no static entry page)', () => {
  it('requests even with no build/entryPath when synthesize is true', async () => {
    let seenBody: unknown;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => { seenBody = JSON.parse(init.body as string); return new Response(JSON.stringify({ ok: true, token: 'd'.repeat(32) }), { status: 200 }); });
    const c = createServerPreviewController({ fetchImpl });
    const input: ServerPreviewInput = { build: null, entryPath: undefined, synthesize: true, scripts: false, nonce: 'abc123', previewStyles: [], files: { 'App.tsx': 'x' } };
    const { onChange, seen } = recorder();
    await c.request(input, onChange);
    expect(seen).toEqual([{ url: `/api/preview?doc=${'d'.repeat(32)}`, settled: true }]);
    expect(seenBody).toEqual({ files: { 'App.tsx': 'x' }, scripts: false, nonce: 'abc123', previewStyles: [] });
    expect((seenBody as Record<string, unknown>).entryPath).toBeUndefined();
  });
  it('sends componentKey when given', async () => {
    let seenBody: unknown;
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => { seenBody = JSON.parse(init.body as string); return new Response(JSON.stringify({ ok: true, token: 'e'.repeat(32) }), { status: 200 }); });
    const c = createServerPreviewController({ fetchImpl });
    const input: ServerPreviewInput = { build: null, entryPath: undefined, synthesize: true, componentKey: 'App.tsx#App', scripts: false, nonce: 'abc123', previewStyles: [], files: {} };
    await c.request(input, () => undefined);
    expect((seenBody as Record<string, unknown>).componentKey).toBe('App.tsx#App');
  });
  it('does nothing without build/entryPath and without synthesize', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}'));
    const c = createServerPreviewController({ fetchImpl });
    const { onChange, seen } = recorder();
    await c.request({ build: null, entryPath: undefined, scripts: false, nonce: 'x', previewStyles: [], files: {} }, onChange);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(seen).toEqual([{ url: null, settled: false }]);
  });
});

describe('serverPreviewKey', () => {
  it('changes with the build HTML, the entry path, scripts, the nonce, or the number of preview styles', () => {
    const k0 = serverPreviewKey(baseInput);
    expect(serverPreviewKey({ ...baseInput, build: { ...build, html: 'different' } })).not.toBe(k0);
    expect(serverPreviewKey({ ...baseInput, entryPath: 'other.html' })).not.toBe(k0);
    expect(serverPreviewKey({ ...baseInput, scripts: true })).not.toBe(k0);
    expect(serverPreviewKey({ ...baseInput, nonce: 'different' })).not.toBe(k0);
    expect(serverPreviewKey({ ...baseInput, previewStyles: [{ elementKey: 'k', property: 'color', value: 'red' }] })).not.toBe(k0);
  });
});
