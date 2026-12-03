// @node: F17.3
// @node: F17.4 (the four staggered windows with their counts; the scan starts here, as the old Screen 4 did)
// @node: F17.5 (the static preview card in the painted box, and the four silk strands to the windows)
// Screen 4 (Skeleton Crew): a full-screen, locked, minimal scene drawn over the user's screen4-bg.webp blueprint.
// It shows only: the hollow Return to Studio button in the painted top-left ring, the static preview card in the
// gold-bordered box (F17.5), the four staggered wooden windows (F17.4), and, from F17.9, the 3D portal, skeletons and
// spiders. No Stop bar, no pop-up buttons, no global Stop / Complete: every run control lives on Screen 5.
// Everything that sits on a painted shape is placed through one background map, kept in CSS variables on the root
// and updated by one ResizeObserver. Loaded lazily: Loading A imports this chunk first ("Screen 4 code").
import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { SCREEN4_ASSETS, SCREEN4_WINDOWS } from '../../config/screen4Limits';
import type { ScanActions } from '../../hooks/useScan';
import { shellActions } from '../../hooks/useShell';
import type { AreaId } from '../../store/shellView';
import { useStudioStore } from '../../store/useStudioStore';
import { useScreenLock } from '../StudioLayout';
import { bgMap, bgVars, type BgMap } from './bgMap';
import { leave } from './leave';
import { ReturnButton } from './ReturnButton';
import { announce, screen4Ui, setMap } from './screen4Ui';
import { useEscapeToStudio } from './useEscapeToStudio';
import { clearPreviewCard, previewCardFor } from '../../preview/previewCard';
import { PreviewCard } from './PreviewCard';
import { WebStrands } from './WebStrands';
import { DIM_HINT, WindowBlock } from './WindowBlock';
import { windowData } from './windowData';
import { windowLine, type WindowState } from './windowModel';

const BG_URL = `${import.meta.env.BASE_URL}${SCREEN4_ASSETS.background}`;

function firstMap(): BgMap {
  return typeof window === 'undefined' ? screen4Ui.getState().map : bgMap(window.innerWidth, window.innerHeight);
}

/** Keeps the background map in step with the root's size (one ResizeObserver, removed on unmount). */
function useBgMap(root: React.RefObject<HTMLElement | null>): BgMap {
  const [map, setLocal] = useState<BgMap>(firstMap);
  useEffect(() => {
    const el = root.current;
    if (!el) return undefined;
    const apply = () => {
      const m = bgMap(el.clientWidth, el.clientHeight);
      setLocal((old) => (old.s === m.s && old.x === m.x && old.y === m.y ? old : m));
      setMap(m);
    };
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [root]);
  return map;
}

export interface Screen4Props {
  /** Starts the scan (idempotent) so the windows have counts. */
  scan?: ScanActions;
  /** Areas with at least one skeleton (lit windows). The assignment store provides them from F17.6. */
  lit?: readonly AreaId[];
  /** Extra state lines per window (waiting, stopped, complete), from F17.10 and F17.13. */
  states?: Partial<Record<AreaId, WindowState>>;
  /** Per-window Stop and Complete (connected in F17.10). */
  onStop?(area: AreaId): void;
  onComplete?(area: AreaId): void;
}

const none = () => undefined;

export default function Screen4({ scan, lit = [], states = {}, onStop = none, onComplete = none }: Screen4Props) {
  const root = useRef<HTMLElement | null>(null);
  const state = useStudioStore((s) => s);
  const data = windowData(state);
  const scanStatus = state.scan.status;
  const snapshotId = state.snapshot?.id;
  const analysisStatus = state.understanding.status;
  useEffect(() => { scan?.ensure(); }, [scan, analysisStatus, snapshotId]);
  // Built during Loading A ("Preview card"); only read here. Dropped when Screen 4 closes (Loading A builds it again).
  const card = previewCardFor(state);
  useEffect(() => clearPreviewCard, []);
  const map = useBgMap(root);
  const [noBg, setNoBg] = useState(false);
  const said = useSyncExternalStore(screen4Ui.subscribe, () => screen4Ui.getState().said, () => screen4Ui.getState().said);
  useScreenLock();
  const back = () => leave(shellActions.backToStudio);
  useEscapeToStudio(back);

  const style = bgVars(map) as CSSProperties;
  return (
    <main ref={root} className={noBg ? 's4-root s4--nobg' : 's4-root'} style={style} aria-label="Skeleton Crew">
      <h1 className="s4-sr">Skeleton Crew</h1>
      <img className="s4-bg" src={BG_URL} alt="" aria-hidden="true" decoding="async" onError={() => setNoBg(true)} />
      <WebStrands map={map} lit={lit} />
      <PreviewCard card={card} />
      <div className="s4-windows">
        {SCREEN4_WINDOWS.map((place) => (
          <WindowBlock
            key={place.area}
            place={place}
            lit={lit.includes(place.area)}
            line={windowLine({ scanStatus, count: data.bugs[place.area], state: states[place.area] })}
            onOpen={(area) => leave(() => shellActions.openDomain(area))}
            onDim={() => announce(DIM_HINT)}
            onStop={onStop}
            onComplete={onComplete}
          />
        ))}
      </div>
      <ReturnButton onReturn={back} />
      <p className="s4-sr" role="status" aria-live="polite" key={said.n}>{said.text}</p>
    </main>
  );
}
