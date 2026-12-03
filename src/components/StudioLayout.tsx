// @node: F3.5
// @node: F4.9 (Stop bar, History and Edit panels, optional harness prop)
// @node: F9.10 (Journal panel, Export changes, log downloads, Learn more)
// @node: F10.7 (Reset session and Saved in this browser, now in the Settings window)
// @node: F14.12 (the crew run controller is passed to the Skeleton Crew screen)
// @node: F16.10 (the merged Project section, lazy, in the Project panel)
// @node: F16.15 (the Edit workspace: ribbon tabs and canvas, lazy, in the Edit panel)
// @node: F16.4 (Screen 3 redesign: lava bar, Sandbox stage, one right panel with tabs, round icon toolbar, locked page)
// @node: F17.1 (the loading view between screens; no Stop bar on it)
// @node: F17.2 (Loading A and B draw the loading view; the target fades in from black; Screen 4 closes its decoded pictures)
// @node: F17.3 (the new minimal Screen 4, lazy and without the Stop bar; the run controls go to Screen 5)
// @node: F17.6 (the Screen 4 skeleton places are loaded and saved while the Studio is shown)
// The Studio shell. Screen 3 is the locked, non-scrolling Halloween studio: the lava oval bar on top (Project icon
// and the Start/Stop toggle), the Sandbox stage on the left, one right-hand panel, and the round icon toolbar on the
// far right edge, with the ground layer and the sitting skeleton drawn on top (they never take a click).
// Screens 4 and 5 keep their earlier look and the Stop bar. The screen comes from the screen store and the layout
// from the layout store; this component owns no screen state of its own apart from which pop-up is open. The AI
// panel is always rendered (hidden when another panel is open) so its form and request survive switching.
import { layoutStore, useLayout } from '../hooks/useLayout';
import { shellActions, useShellView } from '../hooks/useShell';
import { useAssistantUi, type AssistantActions } from '../hooks/useAssistant';
import type { HarnessActions } from '../hooks/useHarness';
import type { UnderstandingActions } from '../hooks/useUnderstanding';
import type { ScanActions } from '../hooks/useScan';
import type { PreviewActions } from '../hooks/usePreview';
import type { EditActions } from '../hooks/useEditPad';
import { SandboxPanel } from './SandboxPanel';
import { closePanel, openPanelById, setCollapsed, toggleWidth, togglePanel, type PanelId } from '../store/layoutSlice';
import { useStudioStore, type StudioState } from '../store/useStudioStore';
import type { LayoutState } from '../store/layoutSlice';
import type { WorkState } from '../store/workSlice';
import type { RepoSnapshot } from '../types/contracts';
import { AIAssistantPanel } from './AIAssistantPanel';
import { AINotice } from './AINotice';
import { DomainScreen } from './DomainScreen';
import { EditPanel } from './EditPanel';
import { HistoryPanel } from './HistoryPanel';
import { StopBar } from './StopBar';
import { LogPanel } from './LogPanel';
import { PanelFrame } from './PanelFrame';
import { JournalPanel } from './JournalPanel';
import { useJournalModel, useJournalState, type ExportActions, type JournalActions } from '../hooks/useJournal';
import { requestViewer } from '../edit/previewHandle';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { SandboxPlaceholder } from './SandboxPlaceholder';
import type { CrewRunLive } from './CrewRunPanel';
import { StudioToolbar } from './StudioToolbar';
import { GroundLayer } from './screen3/GroundLayer';
import { HintLayer } from './screen3/HoverHint';
import { IconButton } from './screen3/IconButton';
import { LavaBar } from './screen3/LavaBar';
import { SandboxEmpty } from './screen3/SandboxEmpty';
import { SavePanel } from './screen3/SavePanel';
import { downloadRepoZip, saveNowInBrowser } from './screen3/saveActions';
import { useScreen3Ui } from './screen3/CompareView';
import { closePopup, openPopup, setSplit } from '../store/screen3Ui';
import { SplitDivider } from './screen3/SplitDivider';
import { LazyPart } from './screen3/LazyPart';
import { releasePictures } from '../three/scenePrep';
import { useCrewAssignPersistence } from '../hooks/useCrewAssign';
import { TransitionLoading } from './loading/TransitionLoading';

export interface StudioLayoutProps {
  onLoadFolders(folders: string[]): void;
  onCancel(): void;
  onRetry(): void;
  onDismissError(): void;
  onBack(): void;
  assistant: AssistantActions;
  /** Sub-phase 2B. When absent the Studio looks as it did in 2A (no Stop bar). */
  harness?: HarnessActions;
  /** Sub-phase 2C. When absent the Project understanding section is not shown. */
  understanding?: UnderstandingActions;
  /** Sub-phase 2D. With `harness` it makes Screens 4 and 5 live. */
  scan?: ScanActions;
  /** Sub-phase 2E-1. When given, the Sandbox panel replaces the placeholder. */
  preview?: PreviewActions;
  /** Sub-phase 2E-2. With `preview` and `harness`, the Edit panel becomes the Edit pad. */
  editPad?: EditActions;
  /** Sub-phase 2F. When absent the Journal panel shows only a short note. */
  journal?: { actions: JournalActions; exports: ExportActions };
  /** Sub-phase 2G. */
  session?: { onReset(): void; savedRows(): readonly import('../store/sessionRecord').SavedRow[]; onBackKeep?(): void };
  /** 3B-3. The crew run controller and Resume run (mounted once in App). With `harness` and `scan` it adds the Run panel to Screen 4. */
  crew?: CrewRunLive;
}

const PANEL_TITLES: Record<PanelId, string> = {
  edit: 'Edit',
  ai: 'AI Chat',
  log: 'Log',
  history: 'History',
  journal: 'Journal',
  project: 'Project',
  save: 'Save and download',
};

/** Screen 3 locks the page to the screen size: nothing scrolls except pop-ups (and the previewed app inside its own frame). */
export const LOCK_CLASS = 's3-locked';

export function useScreenLock(): void {
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const nodes = [document.documentElement, document.body];
    for (const n of nodes) n.classList.add(LOCK_CLASS);
    return () => { for (const n of nodes) n.classList.remove(LOCK_CLASS); };
  }, []);
}

/** The two icon tabs at the top of the right panel, as in the reference picture: grid = Project, brush = Edit. */
function PanelTabs({ open }: { open: PanelId | null }) {
  return (
    <span className="s3-tabs" role="group" aria-label="Panel tabs">
      <IconButton icon="grid" size="sm" label="Project" hint="Project files and details" pressed={open === 'project'} onClick={() => layoutStore.update((s) => openPanelById(s, 'project'))} />
      <IconButton icon="brush" size="sm" label="Edit" hint="Edit" pressed={open === 'edit'} onClick={() => layoutStore.update((s) => openPanelById(s, 'edit'))} />
    </span>
  );
}

function HarnessBar({ harness }: { harness: HarnessActions }) {
  const run = useStudioStore((s) => s.work.run);
  const waiting = useStudioStore((s) => s.work.proposal !== null);
  const aiPending = useStudioStore((s) => s.ai.status === 'pending');
  const selfEditing = useLayout((l) => l.openPanel === 'edit');
  return (
    <StopBar
      mode={selfEditing ? 'self_editing' : 'automation'}
      run={run ? { kind: run.kind, status: run.status, position: run.position, total: run.steps.length, autoAdvance: run.autoAdvance } : null}
      waiting={waiting}
      aiPending={aiPending}
      onStop={harness.stop}
    />
  );
}

export function StudioLayout({ onLoadFolders, onCancel, onRetry, onDismissError, onBack, assistant, harness, understanding, scan, preview, editPad, journal, session, crew }: StudioLayoutProps) {
  const hasSnapshot = useStudioStore((s) => s.snapshot !== undefined);
  if (!hasSnapshot) return null;
  return (
    <StudioRoot harness={harness}>
      <StudioScreens
        onLoadFolders={onLoadFolders}
        onCancel={onCancel}
        onRetry={onRetry}
        onDismissError={onDismissError}
        onBack={onBack}
        assistant={assistant}
        harness={harness}
        understanding={understanding}
        scan={scan}
        preview={preview}
        editPad={editPad}
        journal={journal}
        session={session}
        crew={crew}
      />
    </StudioRoot>
  );
}

/** Screen 3 gets the locked Halloween root; Screens 4 and 5 keep the Stop bar above their page. */
function StudioRoot({ harness, children }: { harness?: HarnessActions; children: ReactNode }) {
  const view = useShellView();
  useCrewAssignPersistence();
  const studio = view.screen === 'studio';
  // F17.3: Screen 4 has no Stop bar (each lit window has its own Stop); Screen 5 keeps it until F17.11.
  const withBar = view.screen === 'domain';
  return (
    <div className={studio ? 'studio-root s3-root' : view.screen === 'skeleton' ? 'studio-root s4-host' : 'studio-root'}>
      {harness && withBar && <HarnessBar harness={harness} />}
      {children}
    </div>
  );
}

function StudioScreens({ onLoadFolders, onCancel, onRetry, onDismissError, onBack, assistant, harness, understanding, scan, preview, editPad, journal, session, crew }: StudioLayoutProps) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const log = useStudioStore((s) => s.log);
  const work = useStudioStore((s) => s.work);
  const view = useShellView();
  const layout = useLayout((l) => l);
  // @node: F14.8 (A14 gate fix) The first-live-request notice also shows on the Skeleton Crew screen, where a crew run's first AI request waits for it.
  const aiUi = useAssistantUi(assistant);
  const notice = aiUi.noticeOpen
    ? <AINotice status={aiUi.status} onOk={() => assistant.acceptNotice?.()} onCancel={() => assistant.discardHeld?.()} />
    : null;
  // A question held for the first-request notice is dropped when the AI panel is closed, collapsed, or replaced by another panel.
  // (The panel stays mounted while hidden, so its own unmount cleanup does not run.)
  const aiHidden = layout.openPanel !== 'ai' || layout.collapsed;
  useEffect(() => { if (aiHidden) assistant.discardHeld?.(); }, [aiHidden, assistant]);

  const reveal = useRevealAfterLoading(view.screen);
  // Screen 4 shows its pictures from the HTTP cache: close the copies Loading A decoded (R2.6).
  useEffect(() => { if (view.screen === 'skeleton') releasePictures(4); }, [view.screen]);
  const fade = reveal ? <div className="s2-reveal" aria-hidden="true" /> : null;

  if (!snapshot) return null;

  if (view.screen === 'loading') return <TransitionLoading key={`${view.to.screen}:${view.to.screen === 'domain' ? view.to.area : ''}`} view={view} />;

  if (view.screen === 'skeleton') {
    // Minimal Screen 4. The first-live-request notice is the only overlay it may show, and only while a request is held (R3.5).
    return (
      <>
        {fade}
        <LazyPart name="Skeleton Crew" load={() => import('./screen4/Screen4')} props={{ scan }} />
        {notice && <div className="s4-notice">{notice}</div>}
      </>
    );
  }

  if (view.screen === 'domain') {
    return (
      <main className="shell">
        {fade}
        <div className="shell-left">
          {preview ? <SandboxPanel preview={preview} /> : <SandboxPlaceholder />}
        </div>
        <DomainScreen area={view.area} onBackToSkeleton={shellActions.backToSkeleton} onBackToStudio={shellActions.backToStudio} live={harness ? { controls: scan ? { harness, scan, crew, notice } : undefined, harness, onOpened: shellActions.backToStudio, onLearnMore: journal?.actions.openLesson, scan } : undefined} />
      </main>
    );
  }

  return (
    <Screen3
      onLoadFolders={onLoadFolders} onCancel={onCancel} onRetry={onRetry} onDismissError={onDismissError} onBack={onBack}
      assistant={assistant} harness={harness} understanding={understanding} scan={scan} preview={preview} editPad={editPad}
      journal={journal} session={session} crew={crew} snapshot={snapshot} work={work} log={log} layout={layout}
    />
  );
}

/** F17.2: true for a short moment after a loading screen hands over, so the new screen fades in from black. */
function useRevealAfterLoading(screen: string): boolean {
  const prev = useRef(screen);
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    const was = prev.current;
    prev.current = screen;
    if (was !== 'loading' || screen === 'loading') return undefined;
    setReveal(true);
    const t = window.setTimeout(() => setReveal(false), 360);
    return () => window.clearTimeout(t);
  }, [screen]);
  return reveal;
}

type Screen3Props = StudioLayoutProps & {
  snapshot: RepoSnapshot;
  work: WorkState;
  log: StudioState['log'];
  layout: LayoutState;
};

function Screen3({ onLoadFolders, onCancel, onRetry, onDismissError, onBack, assistant, harness, understanding, preview, editPad, journal, session, snapshot, work, log, layout }: Screen3Props) {
  const root = useRef<HTMLElement | null>(null);
  const ui = useScreen3Ui();
  const body = useRef<HTMLDivElement | null>(null);
  useScreenLock();
  useEffect(() => { releasePictures(3); }, []);
  const open = layout.openPanel;
  const covered = open !== null && !layout.collapsed;
  // The Sandbox's share of the frame: dragged by the divider, else from the panel's Wide / Narrow setting.
  const split = ui.split ?? (layout.width === 'wide' ? 0.42 : 0.6);
  const shellClass = ['s3-shell', covered ? 's3-panel-open' : '', covered && layout.width === 'wide' ? 's3-wide' : '', layout.collapsed && open ? 's3-panel-folded' : ''].filter(Boolean).join(' ');
  return (
    <main ref={root} className={shellClass}>
      <LavaBar
        harness={harness}
        projectOpen={open === 'project' && !layout.collapsed}
        onProject={() => layoutStore.update((s) => togglePanel(s, 'project'))}
        onStarted={() => layoutStore.update((s) => openPanelById(s, 'ai'))}
      />
      <div ref={body} className={covered ? `s3-body has-split${split <= 0 ? ' fold-left' : split >= 1 ? ' fold-right' : ''}` : 's3-body'} style={covered ? ({ '--s3-left': String(split) } as React.CSSProperties) : undefined}>
        <div className="s3-stage-wrap">
          {preview ? <SandboxPanel preview={preview} pad={editPad} variant="stage" /> : <section className="sandbox s3-stage" aria-label="Sandbox"><SandboxEmpty /></section>}
        </div>
        {covered && (
          <SplitDivider
            frame={() => body.current}
            split={split}
            label={layout.width === 'narrow' ? 'Wide' : 'Narrow'}
            hint="Drag to resize. Drag to an edge to fold a side away"
            onClick={() => { setSplit(null); layoutStore.update(toggleWidth); }}
          />
        )}
        <PanelFrame
          title={PANEL_TITLES[open ?? 'ai']}
          open={open !== null}
          collapsed={layout.collapsed}
          width={layout.width}
          tabs={<PanelTabs open={open} />}
          onToggleCollapsed={() => layoutStore.update((s) => setCollapsed(s, !s.collapsed))}
          onToggleWidth={() => { setSplit(null); layoutStore.update(toggleWidth); }}
          onClose={() => {
            const id = open;
            layoutStore.update(closePanel);
            // Keep keyboard focus: move it to the toolbar button of the panel that was just closed.
            if (id && typeof document !== 'undefined') {
              requestAnimationFrame(() => document.querySelector<HTMLElement>(`nav.toolbar [data-panel="${id}"]`)?.focus());
            }
          }}
        >
          <div hidden={open !== 'ai'}>
            <AIAssistantPanel key={snapshot.id} snapshot={snapshot} assistant={assistant} harness={harness} />
          </div>
          {open === 'project' && (
            <LazyPart name="Project" load={() => import('./screen3/ProjectPanel')} props={{ understanding, onLoadFolders, onCancel, onRetry, onDismissError }} />
          )}
          {open === 'save' && <SavePanel exports={journal?.exports} />}
          {open === 'log' && <LogPanel entries={log} onDownload={journal?.exports.exportLog} />}
          {open === 'edit' && (editPad && preview && harness
            ? <LazyPart name="Edit workspace" load={() => import('./screen3/EditWorkspace')} props={{ pad: editPad, preview, harness }} />
            : <EditPanel mode="self_editing" pad={editPad} preview={preview} harness={harness} />)}
          {open === 'history' && <HistoryWithExport work={work} exports={journal?.exports} />}
          {open === 'journal' && (journal ? <JournalContainer journal={journal} understanding={understanding} /> : <section aria-label="Journal"><h3>Journal</h3><p>The Journal is not connected.</p></section>)}
        </PanelFrame>
      </div>
      <StudioToolbar
        openPanel={open}
        onTogglePanel={(id) => layoutStore.update((s) => togglePanel(s, id))}
        onSkeleton={shellActions.openSkeleton}
        onSettings={() => openPopup('settings')}
      />
      <GroundLayer />
      <LazyPart name="Skeleton" quiet load={() => import('./screen3/SkeletonGuard')} props={{}} />
      {ui.popup === 'settings' && (
        <LazyPart
          name="Settings"
          load={() => import('./screen3/SettingsWindow')}
          props={{
            onClose: closePopup,
            onBackToStart: () => { closePopup(); saveNowInBrowser(); (session?.onBackKeep ?? onBack)(); },
            onReset: session ? () => { closePopup(); session.onReset(); } : undefined,
            savedRows: session?.savedRows, harness, preview, onSave: saveNowInBrowser, onZip: downloadRepoZip,
          }}
        />
      )}
      {ui.popup === 'code' && <LazyPart name="Code files" load={() => import('./screen3/CodeFilesWindow')} props={{ onClose: closePopup }} />}
      <div className="s3-layer" />
      <HintLayer rootRef={root} />
    </main>
  );
}

function HistoryWithExport({ work, exports }: { work: { applied: import('../store/workSlice').HistoryEntry[]; undone: import('../store/workSlice').HistoryEntry[] }; exports?: ExportActions }) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const previewOnly = useStudioStore((s) => s.edit.previewOnly.length);
  // Rebuilt only when the History, the snapshot, or the Preview Only count changes.
  const plan = useMemo(() => (exports ? exports.patchPlan() : null), [exports, work.applied, snapshot, previewOnly]);
  return (
    <HistoryPanel
      applied={work.applied}
      undone={work.undone}
      exporter={exports && plan ? { plan, fileName: exports.patchName(), onDownload: exports.exportPatch } : undefined}
    />
  );
}

function JournalContainer({ journal, understanding }: { journal: { actions: JournalActions; exports: ExportActions }; understanding?: UnderstandingActions }) {
  const { level, focusLesson } = useJournalState();
  const model = useJournalModel(level);
  const error = useStudioStore((s) => (s.understanding.status === 'failed' ? s.understanding.error : undefined));
  return (
    <JournalPanel
      model={model}
      onLevel={journal.actions.setLevel}
      focus={focusLesson}
      onFocus={(id) => journal.actions.openLesson(id)}
      onFocusDone={journal.actions.clearFocus}
      onOpenViewer={(path, line) => requestViewer(path, line)}
      onDownload={() => journal.exports.exportJournal(model)}
      analysisError={error}
      onRetry={understanding?.run}
    />
  );
}
