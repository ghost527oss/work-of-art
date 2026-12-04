// @node: F7.9
// @node: F12.6 (blocked list and outside-host note)
// @node: F12.11 (picture and font wait, lint summary)
// @node: F12.12 (a recipe being checked makes the automatic check run at all three widths)
// @node: F8.8 (edit overlay, Preview Only styles, Page selector, scroll restore)
// @node: F9.10 (Open in viewer target)
// @node: F14.8 (publishes canMeasureNow, ensureMeasurable, and checkAll for the crew run; clears them on unmount)
// @node: F14.9 (publishes recipeInfo for the crew run's recipe stage; cleared on unmount with the others)
// @node: F16.5 (the `stage` variant for Screen 3: only the live app, its controls published for the pop-ups)
// @node: F16.6 (Compare: the earlier version beside or instead of the current one, stage only)
// @node: F16.16 (double-buffered stage: a change loads in a hidden frame and swaps in when ready, so nothing flashes)
// The Sandbox panel: the locked preview iframe and its controls. The iframe is built from `srcdoc` only.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { applyCorrections } from '../engine/understandingView';
import { hashText } from '../engine/diffApply';
import { practiceContent } from '../engine/practiceScript';
import type { PreviewActions, LayoutRunner } from '../hooks/usePreview';
import { buildWorkbench } from '../preview/workbenchDocument';
import { buildStaticPreview, type PreviewBuild } from '../preview/previewDocument';
import { gatherMeasurements, waitForAssets } from '../preview/previewDom';
import { cspFor, IFRAME_ATTRS, isLoadedPreviewUrl, sandboxFlags } from '../preview/previewFlags';
import { detectPreviewMode, modeChoices, type PreviewMode } from '../preview/previewMode';
import { useServerPreview } from '../preview/useServerPreview';
import { useStudioStore } from '../store/useStudioStore';
import { ConsolePane, PreviewNotes, PreviewToolbar, ScriptsSwitch, SourceViewer, WorkbenchPicker } from './PreviewParts';
import { clearCrewHooks, createCrewHooks, previewContentKey, previewHandle, previewInfoStore } from '../edit/previewHandle';
import { setScroll } from '../edit/previewEditDom';
import type { EditActions } from '../hooks/useEditPad';
import { useLayout } from '../hooks/useLayout';
import { EditOverlay } from './EditOverlay';
import { BlockedList } from './BlockedList';
import { LintSummary } from './LintSummary';
import { findEntryPage } from '../preview/previewMode';
import { openPopup, sandboxControls } from '../store/screen3Ui';
import { SandboxEmpty } from './screen3/SandboxEmpty';
import { CompareControls, earlierApplied, linkScroll, useScreen3Ui, VersionTag } from './screen3/CompareView';

import { studioStore } from '../store/useStudioStore';
const studioStoreLayout = () => studioStore.getState().preview.layout;

/** The longest a new Sandbox page waits for the server's copy before it shows its own `srcDoc` build (ms). */
const SERVER_WAIT_MS = 2500;

function randomHex(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 8; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface SandboxPanelProps {
  preview: PreviewActions;
  pad?: EditActions;
  /** `stage` (Screen 3): the live app only, nothing over it; the controls live in pop-ups. Default `full`. */
  variant?: 'full' | 'stage';
}

export function SandboxPanel({ preview, pad, variant = 'full' }: SandboxPanelProps) {
  const stage = variant === 'stage';
  const ui = useScreen3Ui();
  const beforeFrame = useRef<HTMLIFrameElement | null>(null);
  const edit = useStudioStore((s) => s.edit);
  const editOpen = useLayout((l) => l.openPanel === 'edit' && !l.collapsed);
  const snapshot = useStudioStore((s) => s.snapshot);
  const applied = useStudioStore((s) => s.work.applied);
  const pv = useStudioStore((s) => s.preview);
  const analysis = useStudioStore((s) => s.understanding.result);
  const corrections = useStudioStore((s) => s.understanding.corrections);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const loads = useRef(0);
  const autoRan = useRef('');
  const [reloadN, setReloadN] = useState(0);
  const keyRef = useRef('');
  const latest = useRef<{ check(widths: number[]): boolean; frameReady(): boolean }>({ check: () => false, frameReady: () => false });

  const effective = useMemo(() => (p: string) => (snapshot ? practiceContent(snapshot, applied, p) : undefined), [snapshot, applied]);
  const nonce = useMemo(() => randomHex(), [pv.scripts, snapshot?.id]);
  const origin = typeof window !== 'undefined' && /^https?:\/\//.test(window.location.origin) ? window.location.origin : 'http://localhost';
  const loaded = useMemo(() => new Set((snapshot?.files ?? []).filter((f) => typeof f.content === 'string').map((f) => f.path)), [snapshot]);
  const detection = useMemo(() => (snapshot ? detectPreviewMode(snapshot, effective) : null), [snapshot, effective]);
  const choices: PreviewMode[] = detection ? modeChoices(detection) : ['source'];
  const scope = pv.mode === 'workbench' ? (pv.component ?? 'workbench') : (pv.entryPath ?? '');
  const previewStyles = useMemo(() => [...edit.previewOnly, ...edit.suggestions].filter((c) => c.scope === scope).map((c) => ({ elementKey: c.elementKey, property: c.property, value: c.value })), [edit.previewOnly, edit.suggestions, scope]);
  const mediaMap = useMemo(() => new Map((snapshot?.media ?? []).map((m) => [m.path, m] as const)), [snapshot]);
  const mediaOf = useMemo(() => (p: string) => mediaMap.get(p), [mediaMap]);
  const mediaNote = useMemo(() => {
    const byPath = new Map((snapshot?.inventory.entries ?? []).filter((e) => e.reasonCode?.startsWith('media_') || e.reasonCode === 'excluded_media').map((e) => [e.path, e] as const));
    return (p: string) => {
      const e = byPath.get(p);
      if (!e) return undefined;
      if (e.reasonCode === 'media_too_large') return { text: `too large${e.sizeBytes ? `, ${Math.round(e.sizeBytes / 1024)} KB` : ''}`, reason: 'picture_too_large' as const };
      if (e.reasonCode === 'media_budget_reached') return { text: 'over the picture budget', reason: 'picture_budget' as const };
      if (e.reasonCode === 'media_failed') return { text: 'could not be loaded or not a real picture', reason: 'picture_failed' as const };
      return { text: 'not loaded', reason: 'image_not_loaded' as const };
    };
  }, [snapshot]);
  const pages = useMemo(() => [...loaded].filter((p) => /\.html?$/i.test(p)).sort().slice(0, 50), [loaded]);
  const contentKey = useMemo(() => previewContentKey(snapshot?.id, applied.map((a) => a.id), pv.entryPath), [snapshot?.id, applied, pv.entryPath]);

  // 2F (@node: F9.10): "Open in viewer" switches to the Source viewer at the asked file and line.
  const viewerTarget = useSyncExternalStore(previewInfoStore.subscribe, () => previewInfoStore.getState().viewerTarget, () => undefined);
  // On the Screen 3 stage the code opens in the Code and Code Files window instead (the stage shows only the app).
  useEffect(() => { if (!viewerTarget) return; if (stage) openPopup('code'); else preview.setMode('source'); }, [viewerTarget, preview, stage]);

  keyRef.current = contentKey;
  useEffect(() => { preview.init(); previewInfoStore.update((i) => (i.viewerTarget ? { ...i, viewerTarget: undefined } : i)); }, [preview, snapshot]);
  useEffect(() => () => { previewHandle.frame = null; previewHandle.recheck = null; previewHandle.pendingScroll = null; clearCrewHooks(); }, []);

  // Phase 5 B4: the same file text `build` was computed from, as a plain map the server endpoint can read
  // with no network and no disk access of its own (sent only when the mode is static: workbench pages are
  // generated markup, not a loaded page; the workbench sends the same map so the server can synthesize the same page).
  const fileMap = useMemo(() => {
    if (pv.mode !== 'static' && pv.mode !== 'workbench') return {};
    const out: Record<string, string> = {};
    for (const p of loaded) { const c = effective(p); if (c !== undefined) out[p] = c; }
    return out;
  }, [pv.mode, loaded, effective]);

  const build = useMemo<(PreviewBuild & { components?: Array<import('../preview/workbenchDocument').WorkbenchComponent>; chosen?: string }) | null>(() => {
    try {
      if (!snapshot) return null;
      if (pv.mode === 'static' && pv.entryPath) return buildStaticPreview({ entryPath: pv.entryPath, effective, loaded, scripts: pv.scripts, nonce, origin, previewStyles, media: mediaOf, mediaNote });
      if (pv.mode === 'workbench') return buildWorkbench({ paths: [...loaded], effective, analysis, componentKey: pv.component, nonce, origin, previewStyles });
      return null;
    } catch {
      return { ok: false, reason: 'The preview could not be built.' };
    }
  }, [snapshot, pv.mode, pv.entryPath, pv.scripts, pv.component, effective, loaded, nonce, origin, analysis, previewStyles, mediaOf, mediaNote]);

  // Phase 5 B4 + fix pass: ask the server to build and serve the same document from a same-origin `src=` URL, so the
  // real Content-Security-Policy header applies. Look-only static pages and component (workbench) pages are asked for;
  // a Run-scripts page stays on `srcDoc` (its inspector is bound to this page's own origin), and so does Compare's
  // "before" pane. The answer is tied to the exact input (see `useServerPreview`), and `srcDoc` remains the
  // fallback whenever the server does not answer, answers with a page whose elements differ, or is slow.
  const okBuild = build && build.ok ? build : null;
  const serverStatic = !!okBuild && pv.mode === 'static' && !pv.scripts;
  const serverWorkbench = !!okBuild && pv.mode === 'workbench' && !pv.scripts;
  // Only in a browser: a server-side render (and the unit tests' static markup) has no page to ask the server from.
  const serverWanted = (serverStatic || serverWorkbench) && typeof window !== 'undefined';
  const serverPreview = useServerPreview({
    build: serverStatic ? okBuild : null,
    entryPath: serverStatic ? pv.entryPath : undefined,
    synthesize: serverWorkbench,
    ...(serverWorkbench && pv.component ? { componentKey: pv.component } : {}),
    ...(serverWanted && okBuild ? { expectElements: okBuild.elements } : {}),
    scripts: false,
    nonce,
    previewStyles,
    files: fileMap,
    ...(snapshot?.media ? { media: snapshot.media } : {}),
    contentKey,
    epoch: reloadN,
  });

  // F16.6: the earlier version, built only while Compare is on (look-only, no Preview Only styles).
  const comparing = stage && ui.compare !== 'off' && applied.length > 0;
  const before = useMemo(() => {
    if (!comparing || !snapshot) return null;
    try {
      const kept = earlierApplied(applied, ui.base);
      const eff = (p: string) => practiceContent(snapshot, kept, p);
      if (pv.mode === 'static' && pv.entryPath) return buildStaticPreview({ entryPath: pv.entryPath, effective: eff, loaded, scripts: false, nonce, origin, previewStyles: [], media: mediaOf, mediaNote });
      if (pv.mode === 'workbench') return buildWorkbench({ paths: [...loaded], effective: eff, analysis, componentKey: pv.component, nonce, origin, previewStyles: [] });
      return null;
    } catch {
      return null;
    }
  }, [comparing, snapshot, applied, ui.base, pv.mode, pv.entryPath, pv.component, loaded, nonce, origin, mediaOf, mediaNote, analysis]);
  const side = comparing && ui.compare === 'side' && !!before && before.ok;
  useEffect(() => {
    if (!side || pv.scripts) return undefined;
    let off: (() => void) | null = null;
    const t = setTimeout(() => {
      const a = beforeFrame.current?.contentWindow;
      const b = frame.current?.contentWindow;
      try { if (a && b && a.document && b.document) off = linkScroll(a as unknown as Parameters<typeof linkScroll>[0], b as unknown as Parameters<typeof linkScroll>[0]); } catch { off = null; }
    }, 300);
    return () => { clearTimeout(t); off?.(); };
  }, [side, before, contentKey, pv.scripts, reloadN]);

  // Publish what the Edit pad needs (plain data) and the iframe handle.
  useEffect(() => {
    const ok = !!build && build.ok;
    const prev = previewInfoStore.getState();
    const page = pv.mode === 'static' ? pv.entryPath : undefined;
    previewInfoStore.setState({
      buildId: prev.buildId + 1, mode: pv.mode, scope, path: page,
      editable: ok && !pv.scripts && (pv.mode === 'static' || pv.mode === 'workbench'),
      elements: ok ? build!.elements : [], tableHash: page ? hashText(effective(page) ?? '') : '', ready: pv.status === 'ready', viewerTarget: prev.viewerTarget,
    });
  }, [build, pv.mode, pv.scripts, pv.entryPath, pv.status, scope, effective]);

  useEffect(() => {
    loads.current = 0;
    if (build) preview.setBuilt(build.ok, build.ok ? build.notes : [], build.ok ? undefined : build.reason);
  }, [build, preview]);

  useEffect(() => { preview.markContent(contentKey); }, [preview, contentKey]);

  useEffect(() => {
    if (!pv.scripts || !frame.current?.contentWindow) return undefined;
    preview.startBridge(frame.current.contentWindow, nonce);
    return () => preview.stopBridge();
  }, [preview, pv.scripts, nonce, build]);

  const canMeasure = pv.mode === 'static' && !pv.scripts && pv.status === 'ready' && !!build && build.ok && pv.layout.status !== 'running';
  const runner = (): LayoutRunner | null => {
    const f = frame.current;
    if (!f || !build || !build.ok) return null;
    // The full wait happens once per check: pictures still loading after it would only make every later width wait again.
    let waited = false;
    return {
      setWidth: (px) => { f.style.width = `${px}px`; },
      restore: () => { f.style.width = pv.width === 0 ? '100%' : `${pv.width}px`; },
      measure: () => {
        const d = f.contentDocument;
        // Not the built document yet (the frame briefly shows an empty page while it loads, from srcDoc or the server).
        if (!d || !f.contentWindow || d.readyState !== 'complete' || !d.documentElement || !isLoadedPreviewUrl(d.URL)) return null;
        return gatherMeasurements(d, f.contentWindow);
      },
      ready: async () => { const d = f.contentDocument; if (!d) return undefined; const first = !waited; waited = true; return first ? waitForAssets(d) : waitForAssets(d, 0, 0); },
      elements: build.elements,
      contentKey,
    };
  };
  const check = (widths: number[]): boolean => { const r = runner(); if (!r) return false; void preview.checkLayout(r, widths, () => keyRef.current); return true; };
  // 3B-3: what the crew run asks of this panel. "Check at all widths" and checkAll start the same check through `check`.
  // The refs keep a long wait from using a page that has since been rebuilt.
  latest.current = { check, frameReady: () => !!frame.current && !!build && build.ok };
  const crewHooks = createCrewHooks({ store: studioStore, frameReady: () => latest.current.frameReady(), startCheck: (w) => latest.current.check(w), setScripts: preview.setScripts });
  previewHandle.canMeasureNow = crewHooks.canMeasureNow;
  previewHandle.ensureMeasurable = crewHooks.ensureMeasurable;
  previewHandle.checkAll = crewHooks.checkAll;
  previewHandle.recipeInfo = () => previewInfoStore.getState();
  previewHandle.recheck = async () => {
    const r = runner();
    if (!r || !canMeasure) return null;
    await preview.checkLayout(r, [pv.width === 0 ? 1024 : pv.width], () => keyRef.current);
    const l = studioStoreLayout();
    return l.status === 'done' ? l.findings.length : null;
  };
  useEffect(() => {
    // While a recipe is being checked, the rebuilt page is measured at all three widths so before and after can be compared.
    // `autoRan` is set only when a check really started: the frame can appear a moment after the page is built (the new page
    // waits for the server's copy), and an attempt before it exists must be tried again on the next render, not given up.
    if (canMeasure && autoRan.current !== contentKey && pv.layout.status === 'idle') {
      if (check(pv.recipe?.status === 'measuring' ? [375, 768, 1024] : [pv.width === 0 ? 1024 : pv.width])) autoRan.current = contentKey;
    }
  });

  const noMeasureText = pv.scripts ? 'Not available while scripts run.' : pv.mode !== 'static' ? 'Only static pages can be measured.' : pv.status !== 'ready' ? 'Wait for the preview to load.' : null;
  const controlsRef = useRef({ check, reload: () => { loads.current = 0; setReloadN((n) => n + 1); } });
  controlsRef.current = { check, reload: () => { loads.current = 0; setReloadN((n) => n + 1); } };
  const entryPage = findEntryPage(pages) ?? pages[0];
  const comps = build && 'components' in build ? build.components : undefined;
  const chosenComp = pv.component ?? (build && 'chosen' in build ? build.chosen : undefined);
  const report = build && build.ok && pv.mode === 'static' ? build.report : undefined;
  useEffect(() => {
    if (!stage) return;
    sandboxControls.setState({
      choices, pages, entryPage, components: comps, chosenComponent: chosenComp,
      blocked: report ? { blocked: report.blocked, outsideStyles: report.outsideStyles, outsideScripts: report.outsideScripts } : undefined,
      canMeasure, measureReason: noMeasureText,
      reload: () => controlsRef.current.reload(),
      check: (w) => controlsRef.current.check(w),
    });
  }, [stage, choices.join('|'), pages, entryPage, comps, chosenComp, report, canMeasure, noMeasureText]);
  useEffect(() => () => { if (stage) sandboxControls.setState(null); }, [stage]);

  // F16.16: on the stage (look-only), each new build loads into a hidden second frame. When it has loaded, the
  // two swap in one step and the old one is removed, so the visible preview never blanks, flashes, or jumps.
  const buffered = stage && !pv.scripts;
  const builtHtml = build && build.ok ? build.html : undefined;
  const frameKey = `${pv.mode}-${contentKey}-${pv.component ?? ''}-${nonce}-${reloadN}`;
  // Phase 5 fix pass: a slot is created with `url` already decided and never changed after creation (swapping `src=`
  // on a frame already shown would reload it, which is exactly what double buffering exists to avoid). So a new
  // slot waits for the server's answer for ITS build (a few milliseconds, and the hidden frame is not shown until it
  // has loaded), or for SERVER_WAIT_MS at most, and only then picks `src=` (answered) or `srcDoc` (no answer).
  const serverPending = serverWanted && !serverPreview.settled;
  const [gaveUp, setGaveUp] = useState('');
  useEffect(() => {
    if (!serverPending) return undefined;
    const t = window.setTimeout(() => setGaveUp(frameKey), SERVER_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [serverPending, frameKey]);
  const serverReady = !serverPending || gaveUp === frameKey;
  const [slots, setSlots] = useState<{ active: 'a' | 'b'; a?: { html: string; key: string; url?: string }; b?: { html: string; key: string; url?: string } }>(() => ({ active: 'a', ...(builtHtml !== undefined && !serverWanted ? { a: { html: builtHtml, key: frameKey } } : {}) }));
  useEffect(() => {
    if (!buffered || builtHtml === undefined || !serverReady) return;
    const url = serverWanted ? serverPreview.url ?? undefined : undefined;
    setSlots((sl) => {
      const cur = sl[sl.active];
      if (!cur) return { ...sl, [sl.active]: { html: builtHtml, key: frameKey, ...(url ? { url } : {}) } };
      if (cur.key === frameKey) return sl;
      const other = sl.active === 'a' ? 'b' : 'a';
      if (sl[other]?.key === frameKey) return sl;
      return { ...sl, [other]: { html: builtHtml, key: frameKey, ...(url ? { url } : {}) } };
    });
    // `serverPreview.url` is read only when this effect creates a slot; the slot then keeps it for its whole life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buffered, builtHtml, frameKey, serverReady]);

  if (!snapshot) return null;
  const noMeasure = pv.scripts ? 'Not available while scripts run.' : pv.mode !== 'static' ? 'Only static pages can be measured.' : pv.status !== 'ready' ? 'Wait for the preview to load.' : null;
  const files = analysis ? applyCorrections(analysis, corrections) : [];
  const frameReady = (el: HTMLIFrameElement | null) => {
    // In look-only mode only the built document counts (an empty first page can fire load too).
    const d = el?.contentDocument;
    if (!pv.scripts && (!d || !isLoadedPreviewUrl(d.URL))) return false;
    frame.current = el;
    previewHandle.frame = el;
    if (!pv.scripts && previewHandle.pendingScroll && d?.defaultView) { setScroll(d.defaultView, previewHandle.pendingScroll); previewHandle.pendingScroll = null; }
    previewInfoStore.update((i) => ({ ...i, ready: true, buildId: i.buildId + 1 }));
    loads.current += 1;
    preview.onFrameLoad(loads.current);
    return true;
  };
  const slotFrame = (id: 'a' | 'b') => {
    const sl = slots[id];
    if (!sl) return null;
    const active = slots.active === id;
    return (
      <iframe
        key={id}
        ref={(el) => { if (active) { frame.current = el; if (el) previewHandle.frame = el; } }}
        className={active ? 's3-frame is-front' : 's3-frame is-back'}
        title={IFRAME_ATTRS.title}
        sandbox={sandboxFlags(false)}
        {...(sl.url ? { src: sl.url } : { srcDoc: sl.html })}
        referrerPolicy={IFRAME_ATTRS.referrerPolicy}
        allow={IFRAME_ATTRS.allow}
        {...(sl.url ? {} : { csp: cspFor(false) } as object)}
        {...(active ? {} : { 'aria-hidden': true, tabIndex: -1 })}
        style={{ width: pv.width === 0 ? '100%' : `${pv.width}px` }}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (active) { frameReady(el); return; }
          // The hidden frame finished: keep the reader's place, then swap and drop the old frame.
          const d = el.contentDocument;
          if (!d || !isLoadedPreviewUrl(d.URL)) return;
          const old = previewHandle.frame?.contentWindow;
          if (!previewHandle.pendingScroll && old) { try { previewHandle.pendingScroll = { x: old.scrollX, y: old.scrollY }; } catch { /* gone */ } }
          setSlots((cur) => (cur[id]?.key === sl.key ? { active: id, [id]: sl } as typeof cur : cur));
          frameReady(el);
        }}
      />
    );
  };
  const frameBox = (pv.mode !== 'source' && build && build.ok) ? (
    <div className="preview-frame-box" style={{ position: 'relative' }}>
      {buffered ? <>{slotFrame('a')}{slotFrame('b')}</> : (
      <iframe
        key={`${pv.mode}-${pv.scripts}-${contentKey}-${pv.component ?? ''}-${nonce}-${reloadN}`}
        ref={(el) => { frame.current = el; if (el) previewHandle.frame = el; }}
        title={IFRAME_ATTRS.title}
        sandbox={sandboxFlags(pv.scripts)}
        srcDoc={build.html}
        referrerPolicy={IFRAME_ATTRS.referrerPolicy}
        allow={IFRAME_ATTRS.allow}
        {...({ csp: cspFor(pv.scripts) } as object)}
        style={{ width: pv.width === 0 ? '100%' : `${pv.width}px` }}
        onLoad={() => {
          // In look-only mode only the built document counts (an empty first page can fire load too).
          const d = frame.current?.contentDocument;
          if (!pv.scripts && (!d || !isLoadedPreviewUrl(d.URL))) return;
          previewHandle.frame = frame.current;
          if (!pv.scripts && previewHandle.pendingScroll && d?.defaultView) { setScroll(d.defaultView, previewHandle.pendingScroll); previewHandle.pendingScroll = null; }
          previewInfoStore.update((i) => ({ ...i, ready: true, buildId: i.buildId + 1 }));
          loads.current += 1;
          preview.onFrameLoad(loads.current);
        }}
      />)}
      {pad && editOpen && <EditOverlay selection={edit.selection} tool={edit.tool} enabled={!pv.scripts && pv.status === 'ready'} pad={pad} />}
    </div>
  ) : null;

  if (stage) {
    const device = pv.width === 375 ? 'phone' : pv.width === 768 ? 'tablet' : 'laptop';
    const switching = comparing && ui.compare === 'switch' && !!before && before.ok;
    const showBefore = side || (switching && ui.showing === 'before');
    const earlier = (side || switching) && before && before.ok ? (
      <div className="s3-compare-pane" hidden={switching && ui.showing !== 'before'}>
        <VersionTag which="before" />
        <div className="preview-frame-box">
          <iframe
            ref={beforeFrame}
            title="Earlier version of the project preview"
            sandbox={sandboxFlags(false)}
            srcDoc={before.html}
            referrerPolicy={IFRAME_ATTRS.referrerPolicy}
            allow={IFRAME_ATTRS.allow}
            {...({ csp: cspFor(false) } as object)}
            style={{ width: pv.width === 0 ? '100%' : `${pv.width}px` }}
          />
        </div>
      </div>
    ) : null;
    return (
      <section className={`sandbox s3-stage s3-device-${device}${side ? ' s3-compare-side' : ''}${frameBox ? ' s3-has-bar' : ''}`} aria-label="Sandbox">
        {earlier}
        <div className="s3-compare-pane" hidden={switching && showBefore}>
          {(side || switching) && <VersionTag which="after" />}
          {frameBox ?? (build && !build.ok
            ? <SandboxEmpty failed onRetry={() => preview.setWidth(pv.width)} />
            : <SandboxEmpty source={pv.mode === 'source'} onOpenCode={() => openPopup('code')} />)}
        </div>
        {frameBox && <CompareControls changes={applied.length} />}
      </section>
    );
  }

  return (
    <section className="sandbox" aria-labelledby="sandbox-heading">
      <h2 id="sandbox-heading">Sandbox</h2>
      <PreviewToolbar
        mode={pv.mode} choices={choices} width={pv.width} scripts={pv.scripts} canMeasure={canMeasure} measureReason={noMeasure}
        onMode={preview.setMode} onWidth={preview.setWidth} onReload={() => { loads.current = 0; setReloadN((n) => n + 1); }}
        onCheck={() => check([pv.width === 0 ? 1024 : pv.width])} onCheckAll={() => check([375, 768, 1024])}
      />
      <PreviewNotes reason={pv.reason} mode={pv.mode} notes={pv.notes} invalid={pv.invalidMessages} />
      {build && build.ok && pv.mode === 'static' && <BlockedList blocked={build.report.blocked} outsideStyles={build.report.outsideStyles} outsideScripts={build.report.outsideScripts} />}
      {pv.layout.status === 'running' && <p role="status">Checking layout...</p>}
      {pv.layout.status === 'done' && <p>Layout check: {pv.layout.findings.length} findings at {pv.layout.widths.join(', ')} px.{pv.layout.partialReasons.length > 0 ? ` Partial result: ${pv.layout.partialReasons.join(' ')}` : ''}</p>}
      {pv.layout.status === 'stopped' && <p role="alert">{pv.layout.message}</p>}
      {pv.layout.status === 'idle' && pv.layout.message && <p className="note">{pv.layout.message}</p>}
      {pv.mode === 'static' && !pv.scripts && <LintSummary layout={pv.layout} />}
      {pv.mode === 'static' && pages.length > 1 && (
        <p><label>Page <select value={pv.entryPath ?? ''} onChange={(e) => { previewHandle.pendingScroll = null; pad?.clear(); preview.setEntry(e.target.value); }}>
          {[findEntryPage(pages) ?? pages[0]!, ...pages.filter((x) => x !== (findEntryPage(pages) ?? pages[0]))].map((p) => <option key={p} value={p}>{p}</option>)}
        </select></label></p>
      )}
      {pv.mode === 'static' && <ScriptsSwitch on={pv.scripts} available onTurnOn={() => preview.setScripts(true)} onStop={() => preview.setScripts(false)} />}
      {pv.mode === 'workbench' && build && 'components' in build && build.components && (
        <WorkbenchPicker components={build.components} chosen={pv.component ?? build.chosen} onPick={preview.setComponent} />
      )}
      {build && !build.ok && <p role="alert">The preview could not be built: {build.reason} <button type="button" onClick={() => preview.setWidth(pv.width)}>Try again</button></p>}
      {frameBox}
      {pv.scripts && <ConsolePane lines={pv.console} />}
      {(pv.mode === 'source' || (build && !build.ok)) && (
        <SourceViewer
          key={viewerTarget ? `t${viewerTarget.n}` : 'v'}
          highlight={viewerTarget ? { path: viewerTarget.path, first: viewerTarget.first, last: viewerTarget.last } : undefined}
          files={files} loaded={loaded} contentOf={effective}
          notReadReason={(p) => snapshot.inventory.entries.find((e) => e.path === p)?.reason}
        />
      )}
    </section>
  );
}
