// @node: F16.3
// The lazy part that shows the sitting skeleton in the bottom-right corner. It never takes a click (pointer-events
// none), renders nothing without WebGL or when the model cannot load, stops drawing while the tab is hidden, and
// frees the 3D view when Screen 3 closes.
import { useEffect, useRef } from 'react';
import { hasWebGL } from '../../three/sharedRenderer';

export const SKELETON_URL = `${import.meta.env.BASE_URL}asset/screen3/Skeleton_Warrior.glb`;
/** The plain skull without a helmet (switch by using this constant instead). */
export const SKELETON_MINION_URL = `${import.meta.env.BASE_URL}asset/screen3/Skeleton_Minion.glb`;

export default function SkeletonGuard({ url = SKELETON_URL }: { url?: string }) {
  const host = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = host.current;
    if (!el || typeof window === 'undefined' || !hasWebGL()) return undefined;
    let disposed = false;
    let handle: import('../../three/studioSkeleton').StudioSkeletonHandle | null = null;
    let ro: ResizeObserver | null = null;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const onMove = (e: PointerEvent) => handle?.setPointer(e.clientX, e.clientY);
    const onVis = () => handle?.setRunning(document.visibilityState !== 'hidden');
    const onMq = () => handle?.setReducedMotion(!!mq?.matches);
    void import('../../three/studioSkeleton')
      .then((m) => m.createStudioSkeleton(el, url))
      .then((h) => {
        if (disposed) { h.dispose(); return; }
        handle = h;
        h.setReducedMotion(!!mq?.matches);
        const size = () => { const r = el.getBoundingClientRect(); h.resize(r.width, r.height); };
        size();
        if (typeof ResizeObserver !== 'undefined') { ro = new ResizeObserver(size); ro.observe(el); }
        el.dataset.ready = 'true';
        onVis();
      })
      .catch((err: unknown) => {
        // Decoration only: the screen works without it.
        console.warn(`[screen3] the skeleton is not shown: ${err instanceof Error ? err.message : 'unknown error'}`);
      });
    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    mq?.addEventListener?.('change', onMq);
    return () => {
      disposed = true;
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('visibilitychange', onVis);
      mq?.removeEventListener?.('change', onMq);
      ro?.disconnect();
      handle?.dispose();
      handle = null;
    };
  }, [url]);
  return <div ref={host} className="s3-skeleton" aria-hidden="true" />;
}
