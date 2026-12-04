// @node: F17.11
// Phase 5 E3/E4: the compact Screen 5 side panel. Top: a mini still preview of the loaded app (PreviewCard sizing).
// Middle: one locked row of 7 round icons (AI Chat, Journal/Log, Run Summary, Findings, Area Links, Crew Narration,
// Start/Stop) with one `.note` status line under it. Bottom: a drawer that opens the chosen view, below the icon
// row and the mini preview so neither is ever covered.
// The Start/Stop icon runs the crew fully automatic: Autopilot, Deep Audit, and the code-lines consent are all on
// from the first click (design decision, Phase 5 E4); there is no picker and no confirmation dialog here (the
// upfront permission for sending code to the AI lives on the Start Screen, B4). Stopping also ends Autopilot.
// `CrewControls` / `LiveScreen5` (the shared Screen 4 path, F17.3) are untouched: this file replaces only what
// Screen5.tsx itself puts in its side panel.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { mergedFindings, findingsForArea, linksBetweenAreas } from '../../engine/scanView';
import { applyCorrections } from '../../engine/understandingView';
import type { HarnessActions } from '../../hooks/useHarness';
import type { PreviewActions } from '../../hooks/usePreview';
import type { ScanActions } from '../../hooks/useScan';
import { practiceContent } from '../../engine/practiceScript';
import { detectPreviewMode } from '../../preview/previewMode';
import { AREAS, type AreaId } from '../../store/shellView';
import { useStudioStore } from '../../store/useStudioStore';
import type { CrewRunLive } from '../CrewRunPanel';
import { CrewNarration } from '../CrewNarration';
import { CrewRunSummary } from '../CrewRunSummary';
import { FindingDetail } from '../FindingDetail';
import { FindingsTable } from '../FindingsTable';
import { LogPanel } from '../LogPanel';
import { RequestTrace } from '../RequestTrace';
import { AIAssistantPanel } from '../AIAssistantPanel';
import type { AssistantActions } from '../../hooks/useAssistant';
import { offerLine, RESUME_CONSENT_HINT } from '../../store/runResume';
import type { RepoSnapshot, SessionLogEntry } from '../../types/contracts';
import { CREW_NOTES, currentItem } from '../../store/crewRunState';
import { autoCrewActive, autoCrewStatusLine, autoCrewVisual } from './autoCrewLabel';
import { Screen5MiniPreview } from './Screen5MiniPreview';
import { IconButton } from '../screen3/IconButton';

/** Row S3 (Phase 5 B4, and its follow-up piece 3): "No previewable HTML page was found, so visual fixes were
    skipped." is dropped from the Run Summary whenever it would be misleading:
      - always for the Security window (Security has no page of its own to measure; the note is about the
        project's whole page set, not a Security-specific limitation);
      - for every area, once the project is a genuinely pure backend or library (no page, no components at
        all): the crew already skips visual fixes silently there, so the summary should not call that out as
        if a page was expected and missing.
    Every other measure note (ok, scripts off, timeout, a real failure) still shows, unchanged. */
const NO_PAGE_SKIPPED_NOTE = CREW_NOTES.measureNoPage;

/** Pure: should the "no page found" measure note be hidden for this area and project shape? Exported so the
    rule itself (not just the rendered drawer) can be tested directly. */
export function hidesNoPageNote(area: AreaId, isPureBackendProject: boolean, measureNote: string): boolean {
  return (area === 'security' || isPureBackendProject) && measureNote === NO_PAGE_SKIPPED_NOTE;
}

export type DashboardView = 'chat' | 'journal' | 'summary' | 'findings' | 'links' | 'narration' | null;

export interface Screen5DashboardProps {
  area: AreaId;
  harness: HarnessActions;
  scan?: ScanActions;
  crew?: CrewRunLive;
  assistant?: AssistantActions;
  snapshot?: RepoSnapshot;
  /** Phase 5 B4: the mini preview doubles as the crew's measuring surface while the Preview pop-up is closed. Absent only when the shell gives no live preview at all (the dashboard then falls back to the still facts card, same as before). */
  preview?: PreviewActions;
  /** The first-live-request notice (A14 gate fix): shown above the dock while a crew request is held for it, so a run
      never waits on a notice nobody can see (the dashboard replaces Screen 5's old inline Run panel, where it showed). */
  notice?: ReactNode;
  /** The crew narration lines for this area (from the Log, filtered by `DomainScreen`'s rule: `action === 'crew_' + area`). */
  narrationLines: readonly SessionLogEntry[];
  /** The full session log, for the Journal / Log drawer. */
  log: SessionLogEntry[];
  onLearnMore?(lessonId: string): void;
  onOpenArea(area: AreaId): void;
}

function AutoCrewIcon({ crew, harness }: { crew?: CrewRunLive; harness: HarnessActions }) {
  const run = crew?.run.crewRun ?? null;
  const visual = autoCrewVisual(run);
  const active = autoCrewActive(run);
  const onClick = () => {
    if (active) {
      // Stop also ends Autopilot: the harness Stop ends the controller entirely (createHarnessController wires
      // services.crew().stop() into the 'stop' command), so there is nothing extra to turn off here.
      harness.stop();
      return;
    }
    void crew?.run.actions.start({ mode: 'autopilot', confirmed: true, deepAudit: true, codeConsent: true });
  };
  // A plain static ring, not a spinning one: Screens 4 and 5 use no @keyframes animation (R15.4); the status line
  // under the dock is what says the crew is working.
  const ring = visual === 'running' ? <span className="s5-auto-ring" aria-hidden="true" /> : null;
  return (
    <IconButton
      icon={active ? 'stop' : 'play'}
      label={active ? 'Stop the automatic crew' : 'Start the automatic crew'}
      hint={active ? 'Stop (also turns off Autopilot)' : 'Start: runs fully automatic (Autopilot, Deep Audit, AI)'}
      pressed={active}
      overlay={ring}
      className={visual === 'done' ? 's5-auto-done' : undefined}
      onClick={onClick}
    />
  );
}

const DOCK_ITEMS: ReadonlyArray<{ id: Exclude<DashboardView, null>; icon: 'bot' | 'book' | 'checks' | 'warning' | 'branch' | 'notebook'; label: string }> = [
  { id: 'chat', icon: 'bot', label: 'AI Chat' },
  { id: 'journal', icon: 'book', label: 'Journal and Log' },
  { id: 'summary', icon: 'checks', label: 'Run Summary' },
  { id: 'findings', icon: 'warning', label: 'Findings' },
  { id: 'links', icon: 'branch', label: 'Area Links' },
  { id: 'narration', icon: 'notebook', label: 'Crew Narration' },
];

export function Screen5Dashboard({ area, harness, scan, crew, assistant, snapshot, preview, notice, narrationLines, log, onLearnMore, onOpenArea }: Screen5DashboardProps) {
  const [view, setView] = useState<DashboardView>(null);
  const [selectedFinding, setSelectedFinding] = useState<string | undefined>();
  const state = useStudioStore((s) => s);
  useEffect(() => { scan?.ensure(); }, [scan, state.understanding.status, state.snapshot?.id]);
  const merged = mergedFindings(state);
  const findings = findingsForArea(merged, area);
  const files = state.understanding.result ? applyCorrections(state.understanding.result, state.understanding.corrections) : [];
  const links = useMemo(() => (state.understanding.result ? linksBetweenAreas(state.understanding.result, files) : []), [state.understanding.result, files]);
  const run = crew?.run.crewRun ?? null;
  const statusLine = autoCrewStatusLine(run);
  const resume = crew?.resume;
  const activeItem = run ? currentItem(run) : undefined;
  const currentFile = activeItem ? { path: activeItem.path, line: activeItem.line } : null;
  // Piece 3: a pure backend/library project has no page and no components at all, so the crew's
  // "no previewable page" note would be misleading there (it reads as a defect, not the expected shape).
  const isPureBackend = useMemo(() => {
    if (!state.snapshot) return false;
    const effective = (p: string) => practiceContent(state.snapshot!, state.work.applied, p);
    const d = detectPreviewMode(state.snapshot, effective);
    return !d.entryPath && !d.hasComponents;
  }, [state.snapshot, state.work.applied]);

  const toggle = (id: Exclude<DashboardView, null>) => setView((v) => (v === id ? null : id));

  return (
    <div className="s5-dash">
      <div className="s5-dash-preview">
        {preview ? <Screen5MiniPreview preview={preview} currentFile={currentFile} /> : <div className="s5-mini-preview" aria-label="Mini preview of the loaded app" />}
      </div>

      <div className="s5-dash-divider" aria-hidden="true" />

      {notice}

      {resume && resume.state.kind === 'offer' && (
        <div className="run-resume s5-dash-resume" role="group" aria-label="Resume run">
          <p>{offerLine(resume.state.left)}</p>
          {resume.state.codeConsent && <p className="note">{RESUME_CONSENT_HINT}</p>}
          <p className="button-row">
            <button type="button" onClick={() => void resume.actions.resume({ codeConsent: true })}>Resume run</button>{' '}
            <button type="button" onClick={resume.actions.dismiss}>Dismiss</button>
          </p>
        </div>
      )}
      {resume && resume.state.kind === 'refused' && (
        <div className="run-resume s5-dash-resume" role="group" aria-label="Saved run">
          <p role="status">{resume.state.reason}</p>
          <p className="button-row"><button type="button" onClick={resume.actions.dismissNotice}>Dismiss</button></p>
        </div>
      )}

      <div className="s5-dash-dock">
        <div className="s5-dock-row" role="toolbar" aria-label="Screen 5 tools">
          {DOCK_ITEMS.map((it) => (
            <IconButton key={it.id} icon={it.icon} label={it.label} pressed={view === it.id} onClick={() => toggle(it.id)} />
          ))}
          <AutoCrewIcon crew={crew} harness={harness} />
        </div>
        <p className="note s5-dock-status" role="status">{statusLine}</p>
      </div>

      <div className="s5-dash-divider" aria-hidden="true" />

      <div className="s5-dash-drawer">
        {view === null && <p className="note">Open a tool above to see it here.</p>}
        {view === 'chat' && assistant && snapshot && (
          <AIAssistantPanel key={snapshot.id} snapshot={snapshot} assistant={assistant} harness={harness} />
        )}
        {view === 'chat' && (!assistant || !snapshot) && <p>The AI Chat is not connected.</p>}
        {view === 'journal' && <LogPanel entries={log} />}
        {view === 'summary' && (run?.summary ? (
          <CrewRunSummary crew={hidesNoPageNote(area, isPureBackend, run.measure.note) ? { ...run, measure: { ...run.measure, note: '' } } : run} />
        ) : <p>No run summary yet. Start the crew to build one.</p>)}
        {view === 'findings' && (
          <>
            <FindingsTable area={area} findings={findings} selectedId={selectedFinding} onDetails={setSelectedFinding} />
            {selectedFinding && findings.find((f) => f.id === selectedFinding) && (
              <FindingDetail finding={findings.find((f) => f.id === selectedFinding)!} onLearnMore={onLearnMore} />
            )}
            {area === 'api_data' && state.understanding.result && <RequestTrace edges={state.understanding.result.edges} />}
          </>
        )}
        {view === 'links' && (
          links.length === 0 ? <p>No links between areas were found.</p> : (
            <div className="table-scroll"><table>
              <thead><tr><th scope="col">From</th><th scope="col">To</th><th scope="col">Links</th></tr></thead>
              <tbody>{links.map((l) => (
                <tr key={`${l.from}>${l.to}`}>
                  <td><button type="button" onClick={() => onOpenArea(l.from)}>{AREAS.find((a) => a.id === l.from)?.label ?? l.from}</button></td>
                  <td><button type="button" onClick={() => onOpenArea(l.to)}>{AREAS.find((a) => a.id === l.to)?.label ?? l.to}</button></td>
                  <td>{l.count}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )
        )}
        {view === 'narration' && <CrewNarration entries={narrationLines} limit={30} />}
      </div>
    </div>
  );
}
