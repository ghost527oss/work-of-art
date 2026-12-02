// @node: F16.2
// The wide oval bar across the top of Screen 3. It plays the user's lava loop (public/asset/screen3/lava-header.gif)
// and holds only two icons on the left: Project (the merged Inventory, Coverage and Project Understanding section)
// and the Start/Stop toggle. While the tab is hidden or the user asks for less motion, the bar shows a still
// first frame instead (a plain picture cannot be paused, so the still is drawn once to a small canvas).
import { useEffect, useState } from 'react';
import type { HarnessActions } from '../../hooks/useHarness';
import { useStudioStore } from '../../store/useStudioStore';
import { IconButton } from './IconButton';
import { StartStopToggle, startStopView } from './StartStopToggle';

export const LAVA_URL = `${import.meta.env.BASE_URL}asset/screen3/lava-header.gif`;

/** The picture the bar shows: the still frame when motion should stop and a still exists, else the loop. */
export function lavaSource(opts: { hidden: boolean; reduced: boolean; still: string | null }, gif: string = LAVA_URL): string {
  return (opts.hidden || opts.reduced) && opts.still ? opts.still : gif;
}

function captureStill(url: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth || 300;
          c.height = img.naturalHeight || 110;
          const g = c.getContext('2d');
          if (!g) { resolve(null); return; }
          g.drawImage(img, 0, 0);
          const data = c.toDataURL('image/jpeg', 0.86);
          c.width = c.height = 0; // free the canvas memory at once
          resolve(data);
        } catch { resolve(null); }
      };
      img.onerror = () => resolve(null);
      img.src = url;
    } catch { resolve(null); }
  });
}

function useLavaPicture(): string {
  const [hidden, setHidden] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [still, setStill] = useState<string | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const onVis = () => setHidden(document.visibilityState === 'hidden');
    const onMq = () => setReduced(!!mq?.matches);
    onVis();
    onMq();
    document.addEventListener('visibilitychange', onVis);
    mq?.addEventListener?.('change', onMq);
    return () => { document.removeEventListener('visibilitychange', onVis); mq?.removeEventListener?.('change', onMq); };
  }, []);
  useEffect(() => {
    if (still || !(hidden || reduced)) return undefined;
    let live = true;
    void captureStill(LAVA_URL).then((s) => { if (live && s) setStill(s); });
    return () => { live = false; };
  }, [hidden, reduced, still]);
  return lavaSource({ hidden, reduced, still });
}

export interface LavaBarProps {
  harness?: HarnessActions;
  projectOpen: boolean;
  onProject(): void;
  /** Called after Start, so the run's questions (in AI Chat) are in view. */
  onStarted?(): void;
}

export function LavaBar({ harness, projectOpen, onProject, onStarted }: LavaBarProps) {
  const run = useStudioStore((s) => s.work.run);
  const aiPending = useStudioStore((s) => s.ai.status === 'pending');
  const picture = useLavaPicture();
  const view = startStopView(run ? { kind: run.kind, status: run.status, position: run.position, total: run.steps.length } : null, aiPending, !!harness);
  return (
    <header className="s3-lava" style={{ backgroundImage: `url("${picture}")` }}>
      <div className="s3-lava-controls">
        <IconButton icon="layers" label="Project" hint="Project files and details" pressed={projectOpen} size="lg" onClick={onProject} data-lava="project" />
        <StartStopToggle
          view={view}
          onStart={() => { harness?.run('start'); onStarted?.(); }}
          onStop={() => harness?.stop()}
        />
      </div>
    </header>
  );
}
