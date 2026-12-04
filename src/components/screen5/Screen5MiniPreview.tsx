// @node: F17.11
// Phase 5 B4: the mini live preview at the top of Screen 5's compact dashboard (Phase 5 E4) is more than a
// still picture: while the big Preview pop-up is closed, it is the crew's own measuring surface, so "Open
// Preview to let the crew measure the page" no longer needs to be said — the crew can always measure, through
// whichever of the two frames is mounted right now.
//
// Ownership rule (never two owners at once): `SandboxPanel` (inside the Preview pop-up) is the sole publisher
// of the crew's measuring hooks (`previewHandle.canMeasureNow` etc.) whenever it is mounted. This component
// only publishes them while that is NOT the case (`previewHandle.canMeasureNow === null` when it mounts, or
// becomes null while it is mounted because the pop-up's panel just unmounted — `onSandboxGone` forces a
// re-check). If the pop-up opens while this component already owns the hooks, `SandboxPanel`'s own mount
// effect simply overwrites `previewHandle`'s three functions with its own; this component's cleanup checks
// identity before clearing, so it can never wrongly drop a newer owner's hooks.
//
// Rendering: static pages only (the same `buildStaticPreview` the Sandbox and the Preview pop-up use, scripts
// always off: Run-scripts pages are never auto-measured). Prefers the server-built `src=` document (Phase 5
// B4's `/api/preview`, same origin); falls back to `srcDoc` immediately if the server call fails, exactly like
// `SandboxPanel`. A project with no static page (workbench, source, or none) falls back to the existing still
// "facts" card (unchanged from before this file existed).
import { useEffect, useMemo, useRef, useState } from 'react';
import { practiceContent } from '../../engine/practiceScript';
import type { PreviewActions, LayoutRunner } from '../../hooks/usePreview';
import { buildStaticPreview, type PreviewBuild } from '../../preview/previewDocument';
import { gatherMeasurements, waitForAssets } from '../../preview/previewDom';
import { detectPreviewMode } from '../../preview/previewMode';
import { previewCardFor } from '../../preview/previewCard';
import { isLoadedPreviewUrl } from '../../preview/previewFlags';
import { useServerPreview } from '../../preview/useServerPreview';
import { clearCrewHooks, createCrewHooks, onSandboxGone, previewContentKey, previewHandle } from '../../edit/previewHandle';
import { studioStore, useStudioStore } from '../../store/useStudioStore';

function randomHex(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The virtual desktop window the page is laid out in, then scaled down to fit the panel's width (shown as its top 150 px). */
export const MINI_VIEWPORT = { w: 1280, h: 800 } as const;
/** The longest a new page waits for the server's copy before it shows its own `srcDoc` build (ms). */
const SERVER_WAIT_MS = 2500;

export interface Screen5MiniPreviewProps {
  preview: PreviewActions;
  /** The crew's current item (path and line only — never a snippet or AI text), so a pure backend/no-UI
      project shows a plain "working on this file" line instead of a facts card about a page that never
      existed. Phase 5 B4 follow-up (piece 3: pure backend repos). */
  currentFile?: { path: string; line: number } | null;
}

/** Pure: the still facts line shown when there is no page to render (unchanged behaviour, lifted from the old mini preview). */
function cardFactsLine(card: ReturnType<typeof previewCardFor>): string {
  if (!card) return 'No project is loaded yet.';
  if (card.kind === 'page') return '';
  return `${card.title} — ${card.files} ${card.files === 1 ? 'file' : 'files'}. ${card.why}`.trim();
}

export function Screen5MiniPreview({ preview, currentFile }: Screen5MiniPreviewProps) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const applied = useStudioStore((s) => s.work.applied);
  const pv = useStudioStore((s) => s.preview);
  const frame = useRef<HTMLIFrameElement | null>(null);
  // Bumped to force a re-render when ownership of the crew hooks might have changed (the Preview pop-up closed).
  const [, bump] = useState(0);

  const effective = useMemo(() => (p: string) => (snapshot ? practiceContent(snapshot, applied, p) : undefined), [snapshot, applied]);
  const detection = useMemo(() => (snapshot ? detectPreviewMode(snapshot, effective) : null), [snapshot, effective]);
  const loaded = useMemo(() => new Set((snapshot?.files ?? []).filter((f) => typeof f.content === 'string').map((f) => f.path)), [snapshot]);
  const entryPath = detection?.mode === 'static' ? detection.entryPath : undefined;
  // No static page, but components were found (React/Vue/Svelte, even without a recognized package.json
  // framework dependency): ask the server to synthesize a document instead of showing "no page found".
  const synthesize = !entryPath && detection !== null && detection.hasComponents;
  // Genuinely nothing to preview: no page, no components. A pure backend or library project (piece 3).
  const pureBackend = !entryPath && !synthesize;
  const nonce = useMemo(() => randomHex(), [snapshot?.id]);
  const origin = typeof window !== 'undefined' && /^https?:\/\//.test(window.location.origin) ? window.location.origin : 'http://localhost';
  const contentKey = useMemo(() => previewContentKey(snapshot?.id, applied.map((a) => a.id), entryPath), [snapshot?.id, applied, entryPath]);

  const build = useMemo<PreviewBuild | null>(() => {
    if (!snapshot || !entryPath) return null;
    try {
      return buildStaticPreview({ entryPath, effective, loaded, scripts: false, nonce, origin });
    } catch {
      return { ok: false, reason: 'The preview could not be built.' };
    }
  }, [snapshot, entryPath, effective, loaded, nonce, origin]);

  const fileMap = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of loaded) { const c = effective(p); if (c !== undefined) out[p] = c; }
    return out;
  }, [loaded, effective]);
  const serverPreview = useServerPreview({ build: build && build.ok ? build : null, entryPath, synthesize, ...(build && build.ok ? { expectElements: build.elements } : {}), scripts: false, nonce, previewStyles: [], files: fileMap, contentKey });

  // Re-render once whenever the Preview pop-up's SandboxPanel goes away, so the ownership check below is read fresh.
  useEffect(() => onSandboxGone(() => bump((n) => n + 1)), []);

  // May this component publish the crew's measuring hooks right now? Only while no SandboxPanel already does,
  // and only for a static page (the synthesized-from-components document is shown, but is approximate and
  // never annotated for measurement — the same rule the client's own Component Workbench already follows).
  const canOwn = previewHandle.canMeasureNow === null;
  const canMeasure = canOwn && !!entryPath && pv.layout.status !== 'running' && !!build && build.ok;

  const runner = (): LayoutRunner | null => {
    const f = frame.current;
    if (!f || !build || !build.ok) return null;
    let waited = false;
    return {
      setWidth: (px) => { f.style.width = `${px}px`; },
      restore: () => { f.style.width = `${MINI_VIEWPORT.w}px`; }, // back to the full virtual desktop width after the three measuring widths
      measure: () => {
        const d = f.contentDocument;
        if (!d || !f.contentWindow || d.readyState !== 'complete' || !d.documentElement) return null;
        if (!isLoadedPreviewUrl(d.URL)) return null;
        return gatherMeasurements(d, f.contentWindow);
      },
      ready: async () => { const d = f.contentDocument; if (!d) return undefined; const first = !waited; waited = true; return first ? waitForAssets(d) : waitForAssets(d, 0, 0); },
      elements: build.elements,
      contentKey,
    };
  };
  const check = (widths: number[]): boolean => { const r = runner(); if (!r) return false; void preview.checkLayout(r, widths, () => contentKey); return true; };

  useEffect(() => {
    if (!canOwn || !entryPath) return undefined;
    const hooks = createCrewHooks({ store: studioStore, frameReady: () => !!frame.current && !!build && build.ok, startCheck: check, setScripts: () => undefined });
    previewHandle.canMeasureNow = hooks.canMeasureNow;
    previewHandle.ensureMeasurable = hooks.ensureMeasurable;
    previewHandle.checkAll = hooks.checkAll;
    return () => {
      // Clear only if nothing newer (a SandboxPanel that mounted meanwhile) has already replaced these.
      if (previewHandle.canMeasureNow === hooks.canMeasureNow) clearCrewHooks();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canOwn, entryPath, build && build.ok ? build.html : null, contentKey]);

  const card = previewCardFor(studioStore.getState());
  const frameKey = `${entryPath ?? ''}-${synthesize ? 's' : ''}-${contentKey}-${nonce}`;

  // Scale: the 1280 px wide virtual window is shrunk to the panel's width (a callback ref, so a later switch from the facts
  // card to a page still gets observed).
  const [boxEl, setBoxEl] = useState<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(0.35);
  useEffect(() => {
    if (!boxEl || typeof ResizeObserver === 'undefined') return undefined;
    const fit = () => setScale(Math.max(0.1, boxEl.clientWidth / MINI_VIEWPORT.w));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(boxEl);
    return () => ro.disconnect();
  }, [boxEl]);

  // The frame is created once the server has answered for THIS page (a few milliseconds) or SERVER_WAIT_MS has passed, so
  // it never switches from `srcDoc` to `src=` after it is showing (that would reload it under a measurement).
  const serverPending = typeof window !== 'undefined' && !!entryPath && !!build && build.ok && !serverPreview.settled;
  const [gaveUp, setGaveUp] = useState('');
  useEffect(() => {
    if (!serverPending) return undefined;
    const t = window.setTimeout(() => setGaveUp(frameKey), SERVER_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [serverPending, frameKey]);
  const frameReadyToCreate = !serverPending || gaveUp === frameKey;
  const choice = useRef<{ key: string; url: string | null } | null>(null);
  if (frameReadyToCreate && choice.current?.key !== frameKey) choice.current = { key: frameKey, url: serverPreview.url };
  const chosenUrl = choice.current?.key === frameKey ? choice.current.url : null;

  // Piece 3: a pure backend or library project (no page, no components at all) never says "no page was
  // found" — it shows the crew's active file instead, a plain path-and-line line, never a snippet or AI text.
  if (pureBackend) {
    return (
      <div className="s5-mini-preview" aria-label="Mini preview of the loaded app">
        {currentFile ? (
          <p className="s5-mini-preview-facts note">
            <strong>Working on:</strong> {currentFile.path}{currentFile.line > 0 ? `, line ${currentFile.line}` : ''}
          </p>
        ) : (
          <p className="s5-mini-preview-facts note">{snapshot ? 'No page or component UI was found. This looks like a backend or a library.' : 'No project is loaded yet.'}</p>
        )}
      </div>
    );
  }

  // Server synthesis path (no client-side `build`): once the server call settles with no usable URL, there is
  // nothing to show but the facts card (the same message a build failure already used).
  if (synthesize) {
    if (!serverPreview.url) {
      return (
        <div className="s5-mini-preview" aria-label="Mini preview of the loaded app">
          <p className="s5-mini-preview-facts note">{serverPreview.settled ? 'The preview could not be built from the project\'s components.' : cardFactsLine(card)}</p>
        </div>
      );
    }
    return (
      <div className="s5-mini-preview" aria-label="Mini preview of the loaded app" ref={setBoxEl}>
        <div className="s5-mini-scale" style={{ transform: `scale(${scale})` }}>
          <iframe key={frameKey} className="s5-mini-preview-frame" sandbox="allow-same-origin" scrolling="no" src={serverPreview.url} title="" tabIndex={-1} aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (!entryPath || !build || !build.ok) {
    return (
      <div className="s5-mini-preview" aria-label="Mini preview of the loaded app">
        <p className="s5-mini-preview-facts note">{cardFactsLine(card)}</p>
      </div>
    );
  }
  const okBuild = build;

  // `allow-same-origin` (and nothing else) so the crew can read the frame's own document to measure it; the page's
  // scripts are off (no `allow-scripts`, and the policy header/meta forbids them), so same-origin gives it no reach.
  return (
    <div className="s5-mini-preview" aria-label="Mini preview of the loaded app" ref={setBoxEl}>
      <div className="s5-mini-scale" style={{ transform: `scale(${scale})` }}>
        {frameReadyToCreate && (
          <iframe
            key={frameKey}
            ref={frame}
            className="s5-mini-preview-frame"
            sandbox="allow-same-origin"
            scrolling="no"
            {...(chosenUrl ? { src: chosenUrl } : { srcDoc: okBuild.html })}
            title=""
            tabIndex={-1}
            aria-hidden="true"
            onLoad={() => { if (canMeasure) bump((n) => n + 1); }}
          />
        )}
      </div>
    </div>
  );
}
