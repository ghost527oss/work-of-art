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
// Loaded lazily: Loading B imports this chunk first ("Screen 5 code").
import { useEffect, useMemo, useRef, useState } from 'react';
import { areaCrewActions, itemWindowsIn, useAreaCrewState } from '../../hooks/useAreaCrew';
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
import { onSandboxGone, previewHandle } from '../../edit/previewHandle';
import { isActive } from '../../store/workSlice';
import type { CrewRunLive } from '../CrewRunPanel';
import { LiveScreen5 } from '../DomainScreen';
import { Icon } from '../screen3/icons';
import { saveNowInBrowser } from '../screen3/saveActions';
import { leave } from '../screen4/leave';
import { useEscapeToStudio } from '../screen4/useEscapeToStudio';
import { useScreenLock } from '../StudioLayout';
import type { ReactNode } from 'react';
import { ApprovalPopup } from './ApprovalPopup';
import { PreviewPopup } from './PreviewPopup';
import { StopMenu, type StopChoice } from './StopMenu';

export interface Screen5Live {
  harness: HarnessActions;
  scan?: ScanActions;
  crew?: CrewRunLive;
  preview?: PreviewActions;
  notice?: ReactNode;
  onLearnMore?(lessonId: string): void;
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

/** Pure: the arena's second line from the window state and the count. */
export function arenaState(state: ReturnType<typeof windowStates>[AreaId], bugs: number, scanDone: boolean): string {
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

/** What each menu choice does, in order (R11.4). The Screen 5 victory before leaving comes with F17.12. */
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
  // The Sandbox clears its measuring hooks as it unmounts (after this screen's last render): draw again then.
  const [, setSandboxGone] = useState(0);
  useEffect(() => onSandboxGone(() => setSandboxGone((n) => n + 1)), []);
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
  const winState = windowStates(crewWindows, state.crewRun, windowsOf)[area];

  const blocked = useRef(false);
  blocked.current = previewOpen || approvalOpen;
  const back = () => leave(() => shellActions.backToSkeleton());
  const home = () => leave(() => shellActions.backToStudio());
  useEscapeToStudio(home, () => blocked.current);

  // The Run panel's Start works on the lit windows (F17.10); everything else is the crew as given.
  const crew = live?.crew;
  const scopedCrew = useMemo<CrewRunLive | undefined>(() => (crew
    ? { ...crew, run: { ...crew.run, actions: { ...crew.run.actions, start: (o) => areaCrewActions.start(o, area) } } }
    : undefined), [crew, area]);

  const choose = (c: StopChoice) => runStopChoice(c, label, {
    stopAndKeep: () => crew?.run.actions.stop({ keepBookmark: true }),
    saveNow: () => { saveNowInBrowser(); },
    stop: () => live?.harness.stop(),
    complete: () => areaCrewActions.completeWindow(area),
    back,
    say,
  });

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
          <button type="button" className="s5-pill" aria-haspopup="dialog" aria-expanded={previewOpen} onClick={() => setPreviewOpen(true)}>
            <Icon name="eye" size={16} />
            <span>Preview</span>
          </button>
          <StopMenu crewActive={crewActive} stoppable={stoppable} hasSkeleton={ids.length > 0} onChoose={choose} />
        </div>
      </header>

      <section className="s5-arena" aria-label="Arena">
        <div className="s5-3d" aria-hidden="true" />
        <div className="s5-arena-text">
          <p className="s5-arena-line">{arenaLine(ids)}</p>
          <p className="s5-arena-state">{arenaState(winState, bugs, state.scan.status === 'done')}</p>
        </div>
      </section>

      <aside className="s5-side" aria-label={`${label} run controls`}>
        <div className="s5-side-body">
          {mounted && approvalHidden && proposal && (
            <p className="s5-waiting">
              <button type="button" onClick={() => { held.current.set(proposal.id, false); setDismissed(null); }}>Show the change that waits for your Approve</button>
            </p>
          )}
          {/* Design 6.3: with the Preview closed the crew cannot measure the page (visual fixes are skipped). */}
          {live && !previewOpen && previewHandle.canMeasureNow === null && <p className="s5-hint">Open Preview to let the crew measure the page.</p>}
          {live
            ? (
              <LiveScreen5
                area={area}
                inlineApproval={false}
                narrationInControls
                onOpenArea={(a) => leave(() => shellActions.openDomain(a))}
                live={{
                  harness: live.harness,
                  onOpened: home,
                  onLearnMore: live.onLearnMore,
                  scan: live.scan,
                  controls: live.scan ? { harness: live.harness, scan: live.scan, crew: scopedCrew, notice: live.notice } : undefined,
                }}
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
