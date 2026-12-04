// @node: F17.11
// Phase 5 B4: fetches the sanitized document from `/api/preview` (POST to build, then a `src=` URL to the
// GET route) and reports the `src=` to use, falling back to `srcDoc` on any failure (network, non-200, a bad
// shape, or the endpoint being unavailable) so the Sandbox never breaks because the server route is down —
// a `srcDoc` build is always available from `buildStaticPreview`, which this module never duplicates: `build`
// is passed in, already computed by the caller.
//
// Split the same way `usePreview.ts` splits `createPreviewController` from the hook: `createServerPreviewController`
// is plain TypeScript (no React, no DOM), so it is testable without jsdom; `useServerPreview` is the thin React
// wrapper that owns the effect and the component-local state.
import { useEffect, useRef, useState } from 'react';
import type { PreviewBuild, PreviewStyle } from './previewDocument';

export interface ServerPreviewInput {
  build: (PreviewBuild & { ok: true }) | null;
  entryPath: string | undefined;
  scripts: boolean;
  nonce: string;
  previewStyles: readonly PreviewStyle[];
  /** The file text `buildStaticPreview` would read: `effective(path)` for every loaded path. Rebuilt by the caller with the same inputs it already passes to `buildStaticPreview`. */
  files: Record<string, string>;
}

export interface ServerPreviewResult {
  /** A same-origin URL to use as the iframe's `src=`, once the server build finishes; `null` until then or on failure. */
  url: string | null;
  /** True once the request to the server is settled (ok or failed): the caller can fall back to `srcDoc` immediately when `false` is not wanted. */
  settled: boolean;
}

export interface ServerPreviewDeps {
  fetchImpl(url: string, init: RequestInit): Promise<Response>;
}

const NONE: ServerPreviewResult = { url: null, settled: false };

/** The key that identifies one server build: changing it starts a fresh request. */
export function serverPreviewKey(input: ServerPreviewInput): string {
  return [input.entryPath ?? '', input.build?.html ?? '', input.scripts, input.nonce, input.previewStyles.length].join('|');
}

/** Pure of React and the DOM: one in-flight request at a time, keyed so a stale response can never win. Returns a
    disposer. `onChange` is called at least once per key with the settled result (never with the transient "pending" state, which the caller already shows as `null` before calling `request`). */
export function createServerPreviewController(deps: ServerPreviewDeps) {
  let currentKey = '';
  let aborter: AbortController | null = null;

  function cancel(): void {
    aborter?.abort();
    aborter = null;
  }

  async function request(input: ServerPreviewInput, onChange: (result: ServerPreviewResult) => void): Promise<void> {
    if (!input.build || !input.entryPath) { cancel(); currentKey = ''; onChange(NONE); return; }
    const key = serverPreviewKey(input);
    if (key === currentKey) return;
    cancel();
    currentKey = key;
    const controller = new AbortController();
    aborter = controller;
    try {
      const res = await deps.fetchImpl('/api/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ entryPath: input.entryPath, files: input.files, scripts: input.scripts, nonce: input.nonce, previewStyles: input.previewStyles }),
        signal: controller.signal,
      });
      if (controller.signal.aborted || currentKey !== key) return;
      if (!res.ok) { onChange({ url: null, settled: true }); return; }
      const body = (await res.json()) as { ok: true; token: string } | { ok: false; reason: string };
      if (controller.signal.aborted || currentKey !== key) return;
      onChange(!body.ok ? { url: null, settled: true } : { url: `/api/preview?doc=${body.token}`, settled: true });
    } catch {
      if (!controller.signal.aborted && currentKey === key) onChange({ url: null, settled: true });
    }
  }

  return { request, dispose: cancel };
}

export function useServerPreview(input: ServerPreviewInput): ServerPreviewResult {
  const [state, setState] = useState<ServerPreviewResult>(NONE);
  const controllerRef = useRef<ReturnType<typeof createServerPreviewController> | null>(null);
  if (!controllerRef.current) controllerRef.current = createServerPreviewController({ fetchImpl: (url, init) => fetch(url, init) });

  useEffect(() => {
    if (!input.build || !input.entryPath) { setState(NONE); return undefined; }
    setState((s) => (s.url === null && !s.settled ? s : NONE));
    void controllerRef.current!.request(input, setState);
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [input.build?.html, input.entryPath, input.scripts, input.nonce, input.previewStyles]);

  useEffect(() => () => controllerRef.current?.dispose(), []);

  return state;
}
