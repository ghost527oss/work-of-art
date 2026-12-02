// @node: F16.3
// @node: F16.14 (never disappears: rebuilds itself after a lost GPU context or a taken renderer, and on return to the tab)
// The lazy part that shows the sitting skeleton in the bottom-right corner. It never takes a click (pointer-events
// none), renders nothing without WebGL or when the model cannot load, stops drawing while the tab is hidden, and
// frees the 3D view when Screen 3 closes.
import { useEffect, useRef } from 'react';
import { hasWebGL } from '../../three/sharedRenderer';

export const SKELETON_URL = `${import.meta.env.BASE_URL}asset/screen3/Skeleton_Warrior.glb`;
/** The plain skull without a helmet (switch by using this constant instead). */
export const SKELETON_MINION_URL = `${import.meta.env.BASE_URL}asset/screen3/Skeleton_Minion.glb`;
/** Wait before rebuilding a lost 3D view, and how many rebuilds are tried before giving up quietly. */
export const REBUILD_MS = 900;
export const MAX_REBUILDS = 5;

export default function SkeletonGuard({ url = SKELETON_URL }: { url?: string }) {
  const host = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof window === 'undefined' || !hasWebGL()) return undefined;
    let disposed = false;
    let building = false;
    let rebuilds = 0;
    let retry: number | undefined;
    let handle: import('../../three/studioSkeleton').StudioSkeletonHandle | null = null;
    let ro: ResizeObserver | null = null;
    let px = window.innerWidth * 0.3;
    let py = window.innerHeight * 0.3;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const visible = () => document.visibilityState !== 'hidden';

    const drop = () => { ro?.disconnect(); ro = null; handle?.dispose(); handle = null; };
    const later = () => {
      if (disposed || retry !== undefined || rebuilds >= MAX_REBUILDS) return;
      rebuilds += 1;
      retry = window.setTimeout(() => { retry = undefined; if (visible()) build(); }, REBUILD_MS);
    };
    function build(): void {
      if (disposed || building || (handle && handle.alive())) return;
      drop();
      building = true;
      void import('../../three/studioSkeleton')
        .then((m) => m.createStudioSkeleton(el!, url, { onLost: () => { if (!disposed) { drop(); later(); } } }))
        .then((h) => {
          building = false;
          if (disposed) { h.dispose(); return; }
          handle = h;
          h.setReducedMotion(!!mq?.matches);
          h.setPointer(px, py);
          const size = () => { const r = el!.getBoundingClientRect(); h.resize(r.width, r.height); };
          size();
          if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(size); ro.observe(el!); }
          el!.dataset.ready = 'true';
          h.setRunning(visible());
        })
        .catch((err: unknown) => {
          building = false;
          // Decoration only: the screen works without it. Try again a few times (for example after a lost context).
          console.warn(`[screen3] the skeleton is not shown: ${err instanceof Error ? err.message : 'unknown error'}`);
          later();
        });
    }

    const onMove = (e: PointerEvent) => { px = e.clientX; py = e.clientY; handle?.setPointer(px, py); };
    const onVis = () => {
      if (!visible()) { handle?.setRunning(false); return; }
      if (handle && handle.alive()) handle.setRunning(true);
      else { rebuilds = 0; build(); }
    };
    const onMq = () => handle?.setReducedMotion(!!mq?.matches);
    build();
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    mq?.addEventListener?.('change', onMq);
    return () => {
      disposed = true;
      if (retry !== undefined) window.clearTimeout(retry);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
      mq?.removeEventListener?.('change', onMq);
      drop();
    };
  }, [url]);
  return <div ref={host} className="s3-skeleton" aria-hidden="true" />;
}
