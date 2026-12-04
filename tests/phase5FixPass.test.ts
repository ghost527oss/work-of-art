// @node: F17.11
// Phase 5 fix pass: the pure rules behind the audited defects. Kept visual findings, the visible-fight hold, the
// server-preview guards, and the preview request's pictures.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { handlePreviewRequest, clearPreviewDocStore } from '../api/preview';
import { createFightHold, FIGHT_MIN_S } from '../src/three/fightDirector';
import { createServerPreviewController, sameElements, serverPreviewKey, type ServerPreviewInput } from '../src/preview/useServerPreview';
import { idlePreview, pvLayoutBegin, pvLayoutDiscard, pvLayoutDone, pvLayoutStop, shownLayoutFindings } from '../src/store/previewSlice';
import type { Finding } from '../src/engine/scanFindingTypes';
import { MEDIA_HARD_MAX_COUNT } from '../src/types/contracts';

const finding = { id: 'f1', skillId: 'scan.frontend.x', severity: 'medium', path: 'index.html', firstLine: 3 } as unknown as Finding;

describe('measured findings are kept until the content changes', () => {
  const done = () => pvLayoutDone(pvLayoutBegin({ ...idlePreview(), mode: 'static' }, [768]), [finding], 'k1', []);
  it('a finished check shows its findings', () => {
    expect(shownLayoutFindings(done().layout)).toEqual([finding]);
  });
  it('a new check that is running still shows the earlier findings (they are not zeroed)', () => {
    const running = pvLayoutBegin(done(), [375, 768, 1024]);
    expect(running.layout.status).toBe('running');
    expect(shownLayoutFindings(running.layout)).toEqual([finding]);
  });
  it('a check that stopped without a result (a failed measure) keeps them too', () => {
    const stopped = pvLayoutStop(pvLayoutBegin(done(), [375, 768, 1024]), 'could not measure');
    expect(stopped.layout.status).toBe('stopped');
    expect(shownLayoutFindings(stopped.layout)).toEqual([finding]);
  });
  it('a check that finishes replaces them, and a content change drops them', () => {
    const redone = pvLayoutDone(pvLayoutBegin(done(), [768]), [], 'k1', []);
    expect(shownLayoutFindings(redone.layout)).toEqual([]);
    expect(shownLayoutFindings(pvLayoutDiscard(pvLayoutStop(pvLayoutBegin(done(), [768]), 'x')).layout)).toEqual([]);
  });
});

describe('the fight stays on screen long enough to see', () => {
  it('holds "fighting" through the next item and the finish for FIGHT_MIN_S, then shows the real phase', () => {
    const hold = createFightHold(FIGHT_MIN_S);
    expect(hold('standoff', 0)).toBe('standoff'); // never fought: nothing held
    expect(hold('fighting', 1)).toBe('fighting');
    expect(hold('standoff', 1.05)).toBe('fighting');
    expect(hold('cleared', 1.1)).toBe('fighting');
    expect(hold('cleared', 1 + FIGHT_MIN_S - 0.01)).toBe('fighting');
    expect(hold('cleared', 1 + FIGHT_MIN_S)).toBe('cleared');
  });
  it('with startsOnAnyRun (the area has bugs), the clock starts at the first frame of the run, even if no frame ever saw "fighting"', () => {
    const hold = createFightHold(FIGHT_MIN_S, true);
    expect(hold('standoff', 2)).toBe('fighting');
    expect(hold('cleared', 2.1)).toBe('fighting');
    expect(hold('cleared', 2 + FIGHT_MIN_S)).toBe('cleared');
    expect(hold('idle', 20)).toBe('idle');
  });
  it('a Stop ends it at once, and the next fight is held again', () => {
    const hold = createFightHold(FIGHT_MIN_S);
    hold('fighting', 0);
    expect(hold('idle', 0.5)).toBe('idle');
    expect(hold('standoff', 0.6)).toBe('standoff');
    hold('fighting', 10);
    expect(hold('cleared', 10.2)).toBe('fighting');
  });
});

describe('the server preview', () => {
  const build = { ok: true as const, html: '<p>x</p>', elements: [{ tag: 'p' }], report: {} as never, notes: [] };
  const input: ServerPreviewInput = { build: build as never, entryPath: 'index.html', scripts: false, nonce: 'abc123', previewStyles: [], files: { 'index.html': '<p>x</p>' } };
  it('a page whose elements differ from the caller\'s own build is not used', async () => {
    expect(sameElements([{ tag: 'p' }], [{ tag: 'p' }])).toBe(true);
    expect(sameElements([{ tag: 'p' }], [{ tag: 'div' }])).toBe(false);
    expect(sameElements([{ tag: 'p' }], [])).toBe(false);
    expect(sameElements(undefined, [])).toBe(true);
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, token: 'a'.repeat(32), elements: [{ tag: 'div' }] }), { status: 200 }));
    const seen: unknown[] = [];
    await createServerPreviewController({ fetchImpl }).request({ ...input, expectElements: [{ tag: 'p' }] }, (r) => seen.push(r));
    expect(seen).toEqual([{ url: null, settled: true }]);
  });
  it('a changed project, a Reload, or other pictures ask again (the answer is tied to the exact input)', () => {
    const k = serverPreviewKey(input);
    expect(serverPreviewKey({ ...input, contentKey: 'a' })).not.toBe(k);
    expect(serverPreviewKey({ ...input, epoch: 1 })).not.toBe(k);
    expect(serverPreviewKey({ ...input, media: [{ path: 'a.png', mime: 'image/png', base64: 'AA==', bytes: 1 }] })).not.toBe(k);
  });
  it('a dispose that aborts the request (StrictMode) lets the same input ask again and answer', async () => {
    const answers: Array<() => void> = [];
    const fetchImpl = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      answers.push(() => resolve(new Response(JSON.stringify({ ok: true, token: 'c'.repeat(32), elements: [{ tag: 'p' }] }), { status: 200 })));
    }));
    const c = createServerPreviewController({ fetchImpl });
    const seen: unknown[] = [];
    void c.request({ ...input, expectElements: [{ tag: 'p' }] }, (r) => seen.push(r));
    c.dispose(); // the simulated unmount
    void c.request({ ...input, expectElements: [{ tag: 'p' }] }, (r) => seen.push(r)); // the effect runs again, same input
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    answers[1]!();
    await new Promise((r) => setTimeout(r, 5));
    expect(seen).toEqual([{ url: `/api/preview?doc=${'c'.repeat(32)}`, settled: true }]);
  });
  it('sends the loaded pictures with the request', async () => {
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) => { void init; return new Response(JSON.stringify({ ok: false, reason: 'x' }), { status: 200 }); });
    const media = [{ path: 'a.png', mime: 'image/png' as const, base64: 'iVBORw0KGgo=', bytes: 8 }];
    await createServerPreviewController({ fetchImpl }).request({ ...input, media }, () => undefined);
    const body = JSON.parse(fetchImpl.mock.calls[0]![1].body as string) as { media?: unknown[] };
    expect(body.media).toEqual(media);
  });
});

describe('POST /api/preview with pictures', () => {
  const post = (body: unknown) => new Request('http://localhost/api/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const page = { entryPath: 'index.html', files: { 'index.html': '<img src="a.png" width="10" height="10">' }, scripts: false, nonce: 'abc123' };
  it('accepts a real picture and rejects too many or too large a total', async () => {
    clearPreviewDocStore();
    // a 1x1 PNG
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
    const ok = await handlePreviewRequest(post({ ...page, media: [{ path: 'a.png', mime: 'image/png', base64: png, bytes: 70 }] }), {});
    expect(ok.status).toBe(200);
    const body = await ok.json() as { ok: boolean };
    expect(body.ok).toBe(true);
    const many = Array.from({ length: MEDIA_HARD_MAX_COUNT + 1 }, (_, i) => ({ path: `p${i}.png`, mime: 'image/png', base64: png, bytes: 70 }));
    expect((await handlePreviewRequest(post({ ...page, media: many }), {})).status).toBe(400);
    const unknown = await handlePreviewRequest(post({ ...page, media: [{ path: 'a.png', mime: 'image/png', base64: png, bytes: 70, extra: 1 }] }), {});
    expect(unknown.status).toBe(400);
  });
});

describe('the Sandbox panel (source checks)', () => {
  const src = readFileSync('src/components/SandboxPanel.tsx', 'utf8');
  it('the automatic layout check is marked as run only when a check really started (the frame can appear later)', () => {
    expect(src).toContain('])) autoRan.current = contentKey;');
    expect(src).not.toContain('{ autoRan.current = contentKey; check(');
  });
  it('a new page waits for the server answer (or SERVER_WAIT_MS) before it picks src= or srcDoc, and only in a browser', () => {
    expect(src).toContain("typeof window !== 'undefined'");
    expect(src).toContain('const serverReady = !serverPending || gaveUp === frameKey;');
    expect(src).toContain('if (!buffered || builtHtml === undefined || !serverReady) return;');
  });
});
