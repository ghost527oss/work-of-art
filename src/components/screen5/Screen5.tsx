// @node: F17.11
// Screen 5 (one area): full screen, locked, on the Screen 3 charcoal gradient, with no lava bar and no toolbar.
//   - top row: Return to Studio and Back to Skeleton Crew (through Loading A) on the left, the area title in the
//     middle, Preview and the Stop / Complete menu on the right;
//   - the arena on the left (the fight scene arrives with F17.12; until then it says who works here);
//   - the side panel on the right, which scrolls inside itself and holds every run control (R10.2): the counts,
//     findings and details with Learn more, the command bar, the scan line, the area map, the worker slots, the
//     first-live-request notice, the Run panel (Resume run, Review / Autopilot, consent, Deep Audit, Start crew run,
//     Stop, Undo this run, recipe Apply / Not now), the crew narration, What was checked, Changes made, Request trace;
//   - the approve / reject card opens by itself in a pop-up; Preview opens the live Sandbox in a pop-up (mounted only
//     while open).
// A run started here (Run panel, worker slots, `start crew`) works on the lit Screen 4 windows (F17.10); the Run panel's
// Start also makes this window live again if it was stopped or done.
// Every way off the screen saves first. Escape returns to the Studio unless a pop-up, the menu or a text field has it.
// The arena (F17.12): the fight scene from fightScene.ts, the skeletons of this area against the spider. Complete (the
// menu) and a cleared area play the victory (the spiders play dead), then the screen goes back through Loading A.
// Loaded lazily: Loading B imports this chunk first ("Screen 5 code").
import { useEffect, useMemo, useRef, useState } from 'react';
import { areaCrewActions, areaCrewStore, itemWindowsIn, useAreaCrewState } from '../../hooks/useAreaCrew';
import { assignStore } from '../../hooks/useCrewAssign';
import { studioStore, type StudioState } from '../../store/useStudioStore';
import { FIGHT_MIN_S, fightPhase, keptIn, type FightPhase } from '../../three/fightDirector';
import type { FightSceneHandle, FightSceneOptions } from '../../three/fightScene';
import { startCrewSceneEffect } from '../screen4/crewSceneEffect';
import { windowData } from '../screen4/windowData';
import { useAssign } from '../../hooks/useCrewAssign';
import type { HarnessActions } from '../../hooks/useHarness';
import type { PreviewActions } from '../../hooks/usePreview';
import type { ScanActions } from '../../hooks/useScan';
import { shellActions } from '../../hooks/useShell';
import { areaBugCounts } from '../../engine/areaBugs';
import { mergedFindings } from '../../engine/scanView';
import { applyCorrections } from '../../engine/understandingView';
import { runOver, windowStates } from '../../store/areaCrew';
import { onWindow } from '../../store/crewAssign';
import { areaLabel, type AreaId } from '../../store/shellView';
import { useStudioStore } from '../../store/useStudioStore';
import { isActive } from '../../store/workSlice';
import type { CrewRunLive } from '../CrewRunPanel';
import { Icon } from '../screen3/icons';
import { IconButton } from '../screen3/IconButton';
import { saveNowInBrowser } from '../screen3/saveActions';
import { leave } from '../screen4/leave';
import { useEscapeToStudio } from '../screen4/useEscapeToStudio';
import { useScreenLock } from '../StudioLayout';
import type { ReactNode } from 'react';
import type { AssistantActions } from '../../hooks/useAssistant';
import type { RepoSnapshot } from '../../types/contracts';
import { ApprovalPopup } from './ApprovalPopup';
import { PreviewPopup } from './PreviewPopup';
import { Screen5Dashboard } from './Screen5Dashboard';
import { StopMenu, type StopChoice } from './StopMenu';
import { clearedWhileWatched, createVictoryFlow, type VictoryFlow } from './victoryFlow';

export interface Screen5Live {
  harness: HarnessActions;
  scan?: ScanActions;
  crew?: CrewRunLive;
  preview?: PreviewActions;
  notice?: ReactNode;
  onLearnMore?(lessonId: string): void;
  /** F17.11 E4: the AI Chat drawer needs the assistant actions and the loaded snapshot. */
  assistant?: AssistantActions;
  snapshot?: RepoSnapshot;
}

export interface Screen5Props {
  area: AreaId;
  live?: Screen5Live;
}

/** Is the keyboard focus in a text field right now (where typing would be interrupted)? */
function typingNow(): boolean {
  if (typeof document === 'undefined') return false;
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

/** Pure: who works in this area, in plain words. */
export function arenaLine(ids: readonly number[]): string {
  if (ids.length === 0) return 'No skeleton is working here';
  const names = ids.map((i) => `Skeleton ${i}`);
  const list = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `${list} ${ids.length === 1 ? 'is' : 'are'} working here`;
}

/** Pure: the arena's second line from the window state, the count, and the fight. */
export function arenaState(state: ReturnType<typeof windowStates>[AreaId], bugs: number, scanDone: boolean, fight?: FightPhase | 'victory'): string {
  if (fight === 'victory') return 'The spiders are beaten';
  if (fight === 'fighting') return 'Fighting the spider';
  if (state && typeof state === 'object') return state.left > 0 ? `Complete, ${state.left} left` : 'Complete';
  if (state === 'stopped') return 'Stopped';
  if (state === 'pending') return 'Waiting for the current run';
  if (state === 'waiting') return 'Waiting for your Approve';
  if (!scanDone) return 'Not scanned yet';
  return bugs === 0 ? 'No bugs found' : bugs === 1 ? '1 bug' : `${bugs} bugs`;
}

/** Pure: does the waiting proposal belong to this area (its finding counts in this window)? */
export function proposalInArea(findingId: string | undefined, area: AreaId, windowsOf: (id: string) => ReadonlySet<AreaId> | null): boolean {
  return findingId ? (windowsOf(findingId)?.has(area) ?? false) : false;
}

export interface StopChoiceDeps {
  /** Stop and Save: the crew's own stop that keeps the bookmark (E2). */
  stopAndKeep(): void;
  saveNow(): void;
  /** Normal Stop: the harness's Stop. */
  stop(): void;
  /** Complete this window (F17.10: the other windows keep working). */
  complete(): void;
  /** Back to Skeleton Crew (through Loading A). */
  back(): void;
  say(text: string): void;
}

/** What each menu choice does, in order (R11.4). `back` is the Screen 5 victory, then Loading A (F17.12). */
export function runStopChoice(c: StopChoice, label: string, d: StopChoiceDeps): void {
  if (c === 'stopSave') {
    d.stopAndKeep();
    d.saveNow();
    d.say('The run stopped and was saved. Resume run offers the rest.');
  } else if (c === 'stop') {
    d.stop();
    d.say('The run stopped.');
  } else {
    d.complete();
    d.say(`${label} is complete.`);
    d.back();
  }
}

/** The windows of each finding, computed once per store state (the scene reads it every frame). */
function windowsReader(): (s: StudioState) => (id: string) => ReadonlySet<AreaId> | null {
  let last: { s: StudioState; fn: (id: string) => ReadonlySet<AreaId> | null } | null = null;
  return (s) => {
    if (!last || last.s !== s) last = { s, fn: itemWindowsIn(s) };
    return last.fn;
  };
}

/** The fight scene in the arena (F17.12), with the same kit rules as Screen 4's scene. */
function useFightScene(
  host: React.RefObject<HTMLDivElement | null>,
  area: AreaId,
  paused: React.RefObject<boolean>,
  onVictoryDone: React.RefObject<() => void>,
  handleRef: React.RefObject<FightSceneHandle | null>,
  onVictoryStart: React.RefObject<() => void>,
): void {
  useEffect(() => {
    const el = host.current;
    if (!el || typeof window === 'undefined') return undefined;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const windows = windowsReader();
    const phaseInput = () => { const s = studioStore.getState(); return { crew: s.crewRun, area, windowsOf: windows(s) }; };
    // Development builds only (removed from production): `?fightDemo` keeps the fight on and keeps a bug every 6 s, so
    // the moves can be checked on screen without a live AI run.
    const demoFrom = import.meta.env.DEV && new URLSearchParams(window.location.search).has('fightDemo') ? performance.now() : null;
    const demoKept = () => (demoFrom === null ? 0 : Math.floor((performance.now() - demoFrom) / 6000));
    return startCrewSceneEffect<FightSceneOptions, FightSceneHandle>(el, () => undefined, {
      load: async () => {
        const [scene, prep] = await Promise.all([import('../../three/fightScene'), import('../../three/crewPrep')]);
        return { createCrewScene: scene.createFightScene, takeCrewKit: () => prep.takeCrewKit(5), disposeCrewKit: prep.disposeCrewKit, releaseCrewKit: () => prep.releaseCrewKit(5) };
      },
      options: (h, onLost) => ({
        reduced,
        view: () => ({ w: h.clientWidth, h: h.clientHeight }),
        skeletons: () => onWindow(assignStore.getState(), area).length,
        tinies: demoFrom !== null ? 8 : (windowData(studioStore.getState()).spiders[area] ?? 0),
        bugsNow: () => (demoFrom !== null ? 8 : (windowData(studioStore.getState()).spiders[area] ?? 0)),
        phase: () => (demoFrom !== null ? 'fighting' : fightPhase(phaseInput())),
        kept: () => (demoFrom !== null ? demoKept() : keptIn(phaseInput())),
        paused: () => paused.current === true,
        onVictoryDone: () => onVictoryDone.current?.(),
        onVictoryStart: () => onVictoryStart.current?.(),
        onLost,
      }),
      started: () => undefined,
      log: (m) => console.info(`[screen5] ${m}`),
      fallback: 'Screen 5 shows the arena without 3D.',
      onHandle: (h) => { handleRef.current = h; },
    }, 'screen5');
  }, [host, area, paused, onVictoryDone, handleRef, onVictoryStart]);
}

export default function Screen5({ area, live }: Screen5Props) {
  useScreenLock();
  const label = areaLabel(area);
  const state = useStudioStore((s) => s);
  const assign = useAssign((a) => a);
  const crewWindows = useAreaCrewState((s) => s);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [said, setSaid] = useState({ n: 0, text: '' });
  // Pop-ups portal into this screen's own layer, which exists only after the first render.
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  const say = (text: string) => setSaid((s) => ({ n: s.n + 1, text }));

  const windowsOf = itemWindowsIn(state);
  const proposal = state.work.proposal;
  const proposalHere = proposalInArea(proposal?.findingId, area, windowsOf);
  // A proposal that arrives while you type (the command bar, a field) waits behind the side panel's button instead of
  // taking the focus; one that arrives otherwise opens by itself.
  const held = useRef(new Map<string, boolean>());
  if (proposal && proposalHere && !held.current.has(proposal.id)) held.current.set(proposal.id, typingNow());
  const approvalOpen = mounted && proposal !== null && proposalHere && dismissed !== proposal.id && held.current.get(proposal.id) !== true;
  const approvalHidden = proposal !== null && proposalHere && !approvalOpen;
  const crewActive = !runOver(state.crewRun);
  const stoppable = crewActive || isActive(state.work.run) || state.ai.status === 'pending';
  const ids = onWindow(assign, area);
  const files = state.understanding.result ? applyCorrections(state.understanding.result, state.understanding.corrections) : [];
  const bugs = areaBugCounts(mergedFindings(state), files)[area] ?? 0;
  // F17.11 E4: the crew narration drawer's lines for this area (the same rule DomainScreen's LiveScreen5 used).
  const lines = state.log.filter((e) => e.action === `crew_${area}`);
  const winState = windowStates(crewWindows, state.crewRun, windowsOf)[area];

  const blocked = useRef(false);
  blocked.current = previewOpen || approvalOpen;
  // ---- the fight and its victory (F17.12) ----
  const host3d = useRef<HTMLDivElement | null>(null);
  const fight = useRef<FightSceneHandle | null>(null);
  const previewPaused = useRef(false);
  previewPaused.current = previewOpen;
  const [victory, setVictory] = useState(false);
  const back = () => leave(() => shellActions.backToSkeleton());
  // The victory (design 13.1): this screen decides when to win; the scene only animates. Complete from the menu, or
  // the area cleared while you watch, starts it; then the window is complete (if it was not already) and the screen
  // goes back through Loading A, at once without 3D and never later than 6 s.
  const flow = useRef<VictoryFlow | null>(null);
  const flowArea = useRef<AreaId | null>(null);
  if (flowArea.current !== area) {
    flow.current?.dispose();
    flowArea.current = area;
    flow.current = createVictoryFlow({
      handle: () => fight.current,
      showVictory: () => setVictory(true),
      isComplete: () => Boolean(areaCrewStore.getState().completed[area]),
      complete: () => areaCrewActions.completeWindow(area),
      // Through Loading A with this window's victory, which Screen 4 plays once (F17.13).
      back: () => leave(() => shellActions.backToSkeleton([area])),
      setTimer: (fn, ms) => window.setTimeout(fn, ms),
      clearTimer: (id) => window.clearTimeout(id),
    });
  }
  useEffect(() => () => flow.current?.dispose(), []);
  const victoryDone = useRef<() => void>(() => undefined);
  victoryDone.current = () => flow.current?.done();
  const victoryStart = useRef<() => void>(() => undefined);
  victoryStart.current = () => flow.current?.start();
  const victoryThenBack = () => flow.current?.start();
  const home = () => leave(() => shellActions.backToStudio());
  useEscapeToStudio(home, () => blocked.current);

  // The Run panel's Start works on the lit windows (F17.10); everything else is the crew as given.
  const crew = live?.crew;
  const scopedCrew = useMemo<CrewRunLive | undefined>(() => (crew
    ? { ...crew, run: { ...crew.run, actions: { ...crew.run.actions, start: (o) => areaCrewActions.start(o, area) } } }
    : undefined), [crew, area]);

  const choose = (c: StopChoice) => (c === 'complete' && flow.current?.running) ? undefined : runStopChoice(c, label, {
    stopAndKeep: () => crew?.run.actions.stop({ keepBookmark: true }),
    saveNow: () => { saveNowInBrowser(); },
    stop: () => live?.harness.stop(),
    complete: () => areaCrewActions.completeWindow(area),
    back: victoryThenBack,
    say,
  });
  useFightScene(host3d, area, previewPaused, victoryDone, fight, victoryStart);
  const phaseNow = fightPhase({ crew: state.crewRun, area, windowsOf });
  // The area cleared while you watched: the same victory as Complete, with or without 3D (and while the Preview is open).
  const lastPhase = useRef<FightPhase | null>(null);
  // Phase 5 fix pass: the scene keeps a fight on screen for FIGHT_MIN_S (see createFightHold), so the victory waits for the
  // rest of that time instead of cutting the spiders off the moment a very quick run reports the area cleared.
  const fightFrom = useRef<number | null>(null);
  const victoryTimer = useRef<number | null>(null);
  const hasBugs = (windowData(state).spiders[area] ?? 0) > 0;
  useEffect(() => {
    const now = performance.now();
    if (phaseNow === 'idle') {
      fightFrom.current = null;
      if (victoryTimer.current !== null) { window.clearTimeout(victoryTimer.current); victoryTimer.current = null; }
    } else if (fightFrom.current === null && phaseNow !== 'cleared') fightFrom.current = now;
    if (clearedWhileWatched(lastPhase.current, phaseNow)) {
      const wait = hasBugs && fightFrom.current !== null ? Math.max(0, FIGHT_MIN_S * 1000 - (now - fightFrom.current)) : 0;
      if (victoryTimer.current !== null) window.clearTimeout(victoryTimer.current);
      if (wait <= 0) { victoryTimer.current = null; flow.current?.start(); }
      else victoryTimer.current = window.setTimeout(() => { victoryTimer.current = null; flow.current?.start(); }, wait);
    }
    lastPhase.current = phaseNow;
  }, [phaseNow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (victoryTimer.current !== null) window.clearTimeout(victoryTimer.current); }, []);

  return (
    <main className="s5-root" aria-label={`${label} debugging`}>
      <header className="s5-top">
        <nav className="s5-nav" aria-label="Leave this screen">
          <button type="button" className="s5-pill" onClick={home}>
            <Icon name="return" size={16} />
            <span>Return to Studio</span>
          </button>
          <button type="button" className="s5-pill" onClick={back}>
            <Icon name="skull" size={16} />
            <span>Back to Skeleton Crew</span>
          </button>
        </nav>
        <h1 className="s5-title">
          <Icon name="flame" size={18} className="s5-title-mark" />
          <span>{label}</span>
        </h1>
        <div className="s5-actions">
          <IconButton
            icon="undo"
            label="Undo"
            hint="Undo the last applied change"
            size="sm"
            disabled={state.work.applied.length === 0}
            onClick={() => live?.harness.run('undo')}
          />
          <IconButton
            icon="redo"
            label="Redo"
            hint="Re-apply the last undone change"
            size="sm"
            disabled={state.work.undone.length === 0}
            onClick={() => live?.harness.run('redo')}
          />
          <button type="button" className="s5-pill" aria-haspopup="dialog" aria-expanded={previewOpen} onClick={() => setPreviewOpen(true)}>
            <Icon name="eye" size={16} />
            <span>Preview</span>
          </button>
          <StopMenu crewActive={crewActive} stoppable={stoppable} hasSkeleton={ids.length > 0} onChoose={choose} />
        </div>
      </header>

      <section className="s5-arena" aria-label="Arena">
        <div className="s5-3d" ref={host3d} aria-hidden="true" />
        <div className="s5-arena-text">
          <p className="s5-arena-line">{arenaLine(ids)}</p>
          <p className="s5-arena-state">{arenaState(winState, bugs, state.scan.status === 'done', victory ? 'victory' : phaseNow)}</p>
        </div>
      </section>

      <aside className="s5-side" aria-label={`${label} run controls`}>
        <div className="s5-side-body">
          {mounted && approvalHidden && proposal && (
            <p className="s5-waiting">
              <button type="button" onClick={() => { held.current.set(proposal.id, false); setDismissed(null); }}>Show the change that waits for your Approve</button>
            </p>
          )}
          {/* Row S3 (Phase 5 B4): the mini preview now measures automatically while the pop-up is closed, so the
              old "Open Preview to let the crew measure the page" hint no longer applies and was removed. */}
          {live
            ? (
              <Screen5Dashboard
                area={area}
                harness={live.harness}
                scan={live.scan}
                crew={scopedCrew}
                assistant={live.assistant}
                snapshot={live.snapshot}
                preview={live.preview}
                notice={live.notice}
                narrationLines={lines}
                log={state.log}
                onLearnMore={live.onLearnMore}
                onOpenArea={(a) => leave(() => shellActions.openDomain(a))}
              />
            )
            : <p>Findings and live debugging are not available here.</p>}
        </div>
      </aside>

      <div className="s3-layer" />
      {mounted && previewOpen && <PreviewPopup preview={live?.preview} onClose={() => setPreviewOpen(false)} />}
      {approvalOpen && proposal && live && (
        <ApprovalPopup
          proposal={proposal}
          onApprove={() => live.harness.run('approve')}
          onReject={() => live.harness.run('reject')}
          onClose={() => setDismissed(proposal.id)}
        />
      )}
      <p className="s4-sr" role="status" aria-live="polite" key={said.n}>{said.text}</p>
    </main>
  );
}
