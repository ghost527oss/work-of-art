// @node: F1.7
// @node: F2.7
// @node: F3.5
// @node: F4.9 (calls useHarness once)
// @node: F11.9 (calls useAIHandoff once)
// @node: F5.11 (calls useUnderstanding once)
// @node: F6.11 (calls useScan once)
// @node: F7.10 (calls usePreview once)
// @node: F8.8 (calls useEditPad once)
// @node: F9.10 (calls useJournal and useExports once)
// @node: F10.7 (calls useSessionRestore once; composes Back to Start and Reset session)
// @node: F14.12 (calls useCrewRun and useRunResume once; registers the controller with the harness)
// @node: F17.10 (calls useAreaCrew once; the harness's `start crew` goes through it)
// Switches between the Start, Loading, and Studio screens from the store's experience
// stage. One ingestion hook instance and one assistant hook instance serve every screen.
// Phase 4 Screen 2: the loading street stays up after the store moves to the Studio, until
// the warrior's leap ends in black; then the Studio mounts under a short fade from black.
// The store and its stage rules are unchanged.
import { LoadingStreet } from './components/screen2/LoadingStreet';
import { StartScreen } from './components/StartScreen';
import { StudioLayout } from './components/StudioLayout';
import { useIngestion } from './hooks/useIngestion';
import { useAIHandoff } from './hooks/useAIHandoff';
import { useAssistant } from './hooks/useAssistant';
import { useHarness, type CrewBridge } from './hooks/useHarness';
import { useCrewRun } from './hooks/useCrewRun';
import { areaCrewActions, useAreaCrew } from './hooks/useAreaCrew';
import { useRunResume } from './hooks/useRunResume';
import { useUnderstanding } from './hooks/useUnderstanding';
import { useScan } from './hooks/useScan';
import { usePreview } from './hooks/usePreview';
import { useEditPad } from './hooks/useEditPad';
import { useExports, useJournal } from './hooks/useJournal';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSessionRestore, useSessionView } from './hooks/useSessionRestore';
import { describeSavedData } from './store/sessionRecord';
import { browserStorage } from './store/layoutStorage';
import { useLayoutPersistence } from './hooks/useLayout';
import { useShellReset } from './hooks/useShell';
import { useStudioStore } from './store/useStudioStore';

export function App() {
  const experience = useStudioStore((s) => s.experience);
  const ingestion = useIngestion();
  const assistant = useAssistant();
  // One crew experience: the harness sends `start crew` and Stop to this controller (registered below), and the Run panel uses it directly.
  const crewBridge = useRef<CrewBridge | null>(null);
  const harness = useHarness(assistant, crewBridge);
  const crewRun = useCrewRun({ assistant });
  // F17.10: Resume run works on the lit windows too, so Stop and Complete per window keep working after a resume.
  const resumeCrew = useMemo(() => ({ start: (opts?: Parameters<typeof crewRun.actions.start>[0]) => areaCrewActions.start(opts) }), []);
  const runResume = useRunResume(resumeCrew);
  useEffect(() => {
    // F17.10: `start crew` works on the lit Screen 4 windows (all findings when none is lit).
    crewBridge.current = { start: (opts) => areaCrewActions.start(opts), stop: crewRun.actions.stop };
    return () => { crewBridge.current = null; };
  }, [crewRun.actions]);
  // @node: F17.10 Automation only on lit windows, with Stop and Complete per window.
  const areaCrewRun = useMemo(() => ({
    start: crewRun.actions.start, stop: crewRun.actions.stop, rejectRecipe: crewRun.actions.rejectRecipe,
    recipeWaiting: () => crewRun.ui.getState().recipeWaiting,
  }), [crewRun.actions, crewRun.ui]);
  const areaHarness = useMemo(() => ({ stop: harness.stop, run: (name: 'reject') => harness.run(name) }), [harness]);
  useAreaCrew(areaCrewRun, areaHarness);
  const crew = useMemo(() => ({ run: crewRun, resume: runResume }), [crewRun, runResume]);
  useAIHandoff(assistant, harness);
  const understanding = useUnderstanding();
  const scan = useScan();
  const preview = usePreview();
  const editPad = useEditPad();
  const journalActions = useJournal();
  const exports = useExports();
  const journal = useMemo(() => ({ actions: journalActions, exports }), [journalActions, exports]);
  const session = useSessionRestore(ingestion, preview);
  const sessionView = useSessionView();
  const ingestionRunId = useStudioStore((s) => s.ingestion.runId);
  const studioSession = useMemo(() => ({ onReset: session.resetSession, savedRows: () => describeSavedData(browserStorage()), onBackKeep: session.backToStartKeep }), [session]); // @node: F16.12 (Back to Start keeps the saved work)
  useLayoutPersistence();
  useShellReset();

  // Screen 2 hand-off: 'street' while the loading street is up (also after the store reaches
  // the Studio, until the leap ends), 'reveal' while the Studio fades in from black.
  const [street, setStreet] = useState<'off' | 'street' | 'reveal'>('off');
  useEffect(() => {
    if (experience === 'loading') setStreet('street');
    else if (experience === 'start') setStreet('off');
  }, [experience]);
  useEffect(() => {
    if (street !== 'reveal') return;
    const t = window.setTimeout(() => setStreet('off'), 360);
    return () => window.clearTimeout(t);
  }, [street]);

  // The Loading screen is in restore mode while the restore load runs, and in its failure panel.
  const restoring = sessionView.status === 'pending' || (sessionView.status === 'failed' && sessionView.pendingRunId === ingestionRunId);

  const showStreet = experience === 'loading' || (experience === 'studio' && street === 'street');
  if (showStreet) {
    return (
      <LoadingStreet
        finished={experience === 'studio'}
        onDark={() => setStreet('reveal')}
        onCancel={ingestion.cancel}
        onRetry={restoring ? session.retry : ingestion.retry}
        onSample={ingestion.startSample}
        onBack={session.backToStart}
        restore={restoring && sessionView.record ? { record: sessionView.record, onReset: session.resetSession } : undefined}
      />
    );
  }

  switch (experience) {
    case 'studio':
      return (
        <>
        <StudioLayout
          onLoadFolders={ingestion.loadFolders}
          onCancel={ingestion.cancel}
          onRetry={ingestion.retry}
          onDismissError={ingestion.dismissError}
          onBack={session.backToStart}
          assistant={assistant}
          harness={harness}
          understanding={understanding}
          scan={scan}
          preview={preview}
          editPad={editPad}
          journal={journal}
          session={studioSession}
          crew={crew}
        />
        {street === 'reveal' && <div className="s2-reveal" aria-hidden="true" />}
        </>
      );
    default:
      return (
        <StartScreen
          onSubmit={ingestion.submitInput}
          onSample={ingestion.startSample}
          session={{ record: sessionView.record, restoring: sessionView.status === 'pending' || sessionView.status === 'applying', notice: sessionView.notice, savedRows: describeSavedData(browserStorage()), onResume: session.resume, onReset: session.resetSession }}
        />
      );
  }
}
