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
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RepoMedia } from '../types/contracts';
import type { ElementEntry, PreviewBuild, PreviewStyle } from './previewDocument';

export interface ServerPreviewInput {
  /** The client's own `srcDoc` build, when it has a static entry page. Absent together with `entryPath` when
      the caller wants the server to synthesize a document from components instead (Phase 5 B4 follow-up). */
  build: (PreviewBuild & { ok: true }) | null;
  entryPath: string | undefined;
  /** True when `build`/`entryPath` are absent on purpose and the caller wants `/api/preview` to synthesize a
      document from JSX/TSX/Vue/Svelte components (never requested just because there is no page at all). */
  synthesize?: boolean;
  componentKey?: string;
  scripts: boolean;
  nonce: string;
  previewStyles: readonly PreviewStyle[];
  /** The file text `buildStaticPreview` would read: `effective(path)` for every loaded path. Rebuilt by the caller with the same inputs it already passes to `buildStaticPreview`. */
  files: Record<string, string>;
  /** The loaded pictures, so the served page shows what the client's own build shows (the server re-checks their bytes). */
  media?: ReadonlyArray<RepoMedia>;
  /** What the caller's own build annotated. When the server's page lists different elements the server page is not used
      (a mismatch would send an element click to the wrong node), and the caller falls back to its own `srcDoc`. */
  expectElements?: ReadonlyArray<Pick<ElementEntry, 'tag'>>;
  /** Names the project text this build came from (snapshot and applied changes), so a changed file asks again. */
  contentKey?: string;
  /** Bumped by a Reload: a fresh page (the earlier one's short-lived address may have run out). */
  epoch?: number;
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
  return [input.entryPath ?? '', input.build?.html ?? '', input.synthesize ? 's' : '', input.componentKey ?? '', input.scripts, input.nonce, input.previewStyles.length, input.contentKey ?? '', input.epoch ?? 0, input.media?.length ?? 0].join('|');
}

/** Pure: the server's page lists the same elements (same tags in the same order) as the caller's own build. No expectation means no check. */
export function sameElements(expected: ReadonlyArray<{ tag: string }> | undefined, got: ReadonlyArray<{ tag: string }> | undefined): boolean {
  if (!expected) return true;
  if (!got || got.length !== expected.length) return false;
  return expected.every((e, i) => e.tag === got[i]!.tag);
}

/** Pure: whether this input asks for anything at all (a built static page, or a components synthesis request). */
function wantsRequest(input: ServerPreviewInput): boolean {
  return (!!input.build && !!input.entryPath) || input.synthesize === true;
}

/** Pure of React and the DOM: one in-flight request at a time, keyed so a stale response can never win. Returns a
    disposer. `onChange` is called at least once per key with the settled result (never with the transient "pending" state, which the caller already shows as `null` before calling `request`). */
export function createServerPreviewController(deps: ServerPreviewDeps) {
  let currentKey = '';
  let aborter: AbortController | null = null;

  function cancel(): void {
    aborter?.abort();
    aborter = null;
    // Forget the key too: React's StrictMode (and any unmount-then-mount) disposes the hook and runs the same effect again with
    // the same input. If the key were kept, that second request would be skipped as "already asked" and the aborted first one
    // would never answer.
    currentKey = '';
  }

  async function request(input: ServerPreviewInput, onChange: (result: ServerPreviewResult) => void): Promise<void> {
    if (!wantsRequest(input)) { cancel(); currentKey = ''; onChange(NONE); return; }
    const key = serverPreviewKey(input);
    if (key === currentKey) return;
    cancel();
    currentKey = key;
    const controller = new AbortController();
    aborter = controller;
    try {
      const reqBody: Record<string, unknown> = { files: input.files, scripts: input.scripts, nonce: input.nonce, previewStyles: input.previewStyles };
      if (input.entryPath) reqBody.entryPath = input.entryPath;
      if (input.componentKey) reqBody.componentKey = input.componentKey;
      if (input.media && input.media.length > 0) reqBody.media = input.media.map((m) => ({ path: m.path, mime: m.mime, base64: m.base64, bytes: m.bytes }));
      const res = await deps.fetchImpl('/api/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });
      if (controller.signal.aborted || currentKey !== key) return;
      if (!res.ok) { onChange({ url: null, settled: true }); return; }
      const body = (await res.json()) as { ok: true; token: string; elements?: Array<{ tag: string }> } | { ok: false; reason: string };
      if (controller.signal.aborted || currentKey !== key) return;
      if (!body.ok || !sameElements(input.expectElements, body.elements)) { onChange({ url: null, settled: true }); return; }
      onChange({ url: `/api/preview?doc=${body.token}`, settled: true });
    } catch {
      if (!controller.signal.aborted && currentKey === key) onChange({ url: null, settled: true });
    }
  }

  return { request, dispose: cancel };
}

export function useServerPreview(input: ServerPreviewInput): ServerPreviewResult {
  // The answer is stored with the key of the input it answers. A render whose input has since changed (and whose new
  // request has not answered yet) therefore reads "not ready", never the earlier page's address.
  const [state, setState] = useState<{ key: string; result: ServerPreviewResult }>({ key: '', result: NONE });
  const controllerRef = useRef<ReturnType<typeof createServerPreviewController> | null>(null);
  if (!controllerRef.current) controllerRef.current = createServerPreviewController({ fetchImpl: (url, init) => fetch(url, init) });
  const key = useMemo(() => serverPreviewKey(input),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [input.build?.html, input.entryPath, input.synthesize, input.componentKey, input.scripts, input.nonce, input.previewStyles, input.contentKey, input.epoch, input.media]);

  useEffect(() => {
    if (!wantsRequest(input)) { setState((s) => (s.key === '' ? s : { key: '', result: NONE })); return undefined; }
    void controllerRef.current!.request(input, (result) => setState({ key, result }));
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => () => controllerRef.current?.dispose(), []);

  return wantsRequest(input) && state.key === key ? state.result : NONE;
}
