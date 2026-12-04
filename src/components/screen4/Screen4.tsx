// @node: F17.3
// @node: F17.4 (the four staggered windows with their counts; the scan starts here, as the old Screen 4 did)
// @node: F17.5 (the static preview card in the painted box, and the four silk strands to the windows)
// @node: F17.6 (placing skeletons by drag, tap or keyboard; lit windows come from the assignment store)
// @node: F17.9 (the 3D scene: portal, skeletons, burning sill spiders, watcher; the skull tray until it is ready, or if it fails)
// @node: F17.13 (the window victory: on Complete, or once on arrival from a Screen 5 victory; victory4.ts)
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
import { announce, screen4Ui, setArrivedFrom, setMap } from './screen4Ui';
import { useEscapeToStudio } from './useEscapeToStudio';
import { assignStore, crewAssignActions, useAssign } from '../../hooks/useCrewAssign';
import { areaCrewActions, areaCrewStore, itemWindowsIn, useAreaCrewState, type StopWindowResult } from '../../hooks/useAreaCrew';
import { shellStore } from '../../hooks/useShell';
import { victoryOf } from '../../store/shellView';
import { spidersShown, victory4 } from './victory4';
import { windowStates } from '../../store/areaCrew';
import { litAreas, type SkeletonId } from '../../store/crewAssign';
import { areaLabel } from '../../store/shellView';
import { dragStore, hitsBridge, SkeletonHits } from './SkeletonHits';
import { homeOf } from './crewSlots';
import { SKELETON_IDS } from '../../store/crewAssign';
import { studioStore } from '../../store/useStudioStore';
import { startCrewSceneEffect } from './crewSceneEffect';
import { clearPreviewCard, previewCardFor } from '../../preview/previewCard';
import { PreviewCard } from './PreviewCard';
import { WebStrands } from './WebStrands';
import { DIM_HINT, WindowBlock } from './WindowBlock';
import { windowData } from './windowData';
import { windowLine, type WindowState } from './windowModel';

const BG_URL = `${import.meta.env.BASE_URL}${SCREEN4_ASSETS.background}`;

/** @node: F17.10 The spoken line after Stop on a window, true to what happened. */
export function stopLine(label: string, result: StopWindowResult | void): string {
  if (result === 'window') return `${label} stopped. The other windows keep working.`;
  if (result === 'run') return `${label} stopped. The run stopped: no other window was in it.`;
  return `${label} stopped.`;
}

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
  /** Lit windows. Default: the windows that have a skeleton (the assignment store). Tests pass them directly. */
  lit?: readonly AreaId[];
  /** Extra state lines per window (waiting, stopped, complete). Default: the area crew (F17.10). Tests pass them directly. */
  states?: Partial<Record<AreaId, WindowState>>;
  /** Per-window Stop and Complete. Default: the area crew (F17.10), whose answer picks the spoken line. */
  onStop?(area: AreaId): StopWindowResult | void;
  onComplete?(area: AreaId): StopWindowResult | void;
}


/**
 * Takes the 3D kit Loading A prepared and runs the scene in the host (see crewSceneEffect.ts for who owns the kit).
 * Until it is ready, and whenever it cannot run (no WebGL, no skeleton model, a lost GPU context), the skeletons are
 * the skull buttons of the tray.
 */
function useCrewScene(host: React.RefObject<HTMLDivElement | null>, setMode: (m: 'tray' | '3d') => void): void {
  useEffect(() => {
    const el = host.current;
    if (!el || typeof window === 'undefined') return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    return startCrewSceneEffect(el, setMode, {
      load: async () => {
        const [scene, prep] = await Promise.all([import('../../three/crewScene'), import('../../three/crewPrep')]);
        return { createCrewScene: scene.createCrewScene, takeCrewKit: prep.takeCrewKit, disposeCrewKit: prep.disposeCrewKit, releaseCrewKit: prep.releaseCrewKit };
      },
      options: (h, onLost) => ({
        emergeVisit: screen4Ui.getState().arrivedFrom === 'studio',
        reduced,
        view: () => ({ w: h.clientWidth || window.innerWidth, h: h.clientHeight || window.innerHeight, map: screen4Ui.getState().map }),
        homes: () => SKELETON_IDS.map((id) => { const s = assignStore.getState(); const p = homeOf(s, id); return { x: p.x, y: p.y, onSill: s.place[id] !== null }; }),
        drag: () => { const d = dragStore.getState(); return d ? { index: d.id - 1, x: d.x, y: d.y } : null; },
        picked: () => { const p = assignStore.getState().picked; return p === null ? null : p - 1; },
        spiders: () => {
          const s = studioStore.getState();
          return spidersShown(windowData(s).spiders, areaCrewStore.getState().completed, s.scan.result ?? null, victory4.running());
        },
        onBox: (i, box) => hitsBridge.place?.(SKELETON_IDS[i]!, box),
        onLost,
        onVictoryLanded: (i) => victory4.landed(i),
      }),
      started: () => setArrivedFrom(null), // the emergence plays once per arrival
      log: (m) => console.info(`[screen4] ${m}`),
      onHandle: (h) => victory4.attach(h),
      noScene: () => victory4.noScene(),
    });
  }, [host, setMode]);
}

export default function Screen4({ scan, lit: litProp, states: statesProp, onStop = (a) => areaCrewActions.stopWindow(a), onComplete = (a) => areaCrewActions.completeWindow(a) }: Screen4Props) {
  const assign = useAssign((a) => a);
  const lit = litProp ?? litAreas(assign);
  const root = useRef<HTMLElement | null>(null);
  const state = useStudioStore((s) => s);
  // F17.10: each window's line (complete, stopped, waiting for the current run, waiting for you) from the area crew.
  const crewWindows = useAreaCrewState((s) => s);
  const states = statesProp ?? windowStates(crewWindows, state.crewRun, itemWindowsIn(state));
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
  const host3d = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<'tray' | '3d'>('tray');
  useCrewScene(host3d, setMode);
  // Arriving from a Screen 5 victory: play it once for those windows, then drop the flag (a refresh or a second mount
  // never replays it; the session record does not save it either).
  useEffect(() => {
    victory4.shown();
    const won = victoryOf(shellStore.getState());
    if (won.length === 0) return;
    for (const a of won) victory4.start(a);
    shellActions.consumeVictory();
  }, []);
  const said = useSyncExternalStore(screen4Ui.subscribe, () => screen4Ui.getState().said, () => screen4Ui.getState().said);
  useScreenLock();
  const back = () => leave(shellActions.backToStudio);
  useEscapeToStudio(back, () => assignStore.getState().picked !== null);

  // Placing skeletons (drag, tap, keyboard): every move is announced in plain words.
  const place = (id: SkeletonId, area: AreaId) => {
    const why = crewAssignActions.assign(id, area);
    announce(why ?? `Skeleton ${id} is on ${areaLabel(area)}.`);
  };
  const sendBackOne = (id: SkeletonId) => {
    const why = crewAssignActions.sendBack(id);
    announce(why ?? `Skeleton ${id} is back at the bottom.`);
  };
  const pickOne = (id: SkeletonId) => {
    crewAssignActions.pick(id);
    announce(assignStore.getState().picked === id ? `Skeleton ${id} picked. Choose a window.` : 'Pick cancelled.');
  };
  const cancel = () => { if (assignStore.getState().picked !== null) { crewAssignActions.cancelPick(); announce('Pick cancelled.'); } };
  const onWindow = (area: AreaId, open: () => void) => {
    const picked = assignStore.getState().picked;
    if (picked !== null) place(picked, area);
    else open();
  };
  // A click on the bare picture while a skeleton is picked: a sill skeleton goes back down, otherwise the pick ends.
  const onBackdrop = (e: React.MouseEvent) => {
    const picked = assignStore.getState().picked;
    if (picked === null || e.target !== e.currentTarget) return;
    if (assignStore.getState().place[picked]) sendBackOne(picked);
    else cancel();
  };

  const style = bgVars(map) as CSSProperties;
  return (
    <main ref={root} className={noBg ? 's4-root s4--nobg' : 's4-root'} style={style} aria-label="Skeleton Crew" onClick={onBackdrop}>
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
            onOpen={(area) => onWindow(area, () => leave(() => shellActions.openDomain(area)))}
            onDim={(area) => onWindow(area, () => announce(DIM_HINT))}
            onStop={(area) => announce(stopLine(areaLabel(area), onStop(area)))}
            onComplete={(area) => { onComplete(area); announce(`${areaLabel(area)} is complete.`); victory4.start(area); }}
            placing={assign.picked}
            state={states[place.area]}
          />
        ))}
      </div>
      <div className="s4-3d" ref={host3d} aria-hidden="true" />
      <SkeletonHits mode={mode} assign={assign} map={map} onPick={pickOne} onPlace={place} onSendBack={sendBackOne} onCancelPick={cancel} />
      <ReturnButton onReturn={back} />
      <p className="s4-sr" role="status" aria-live="polite" key={said.n}>{said.text}</p>
    </main>
  );
}
