// @node: F16.2
// @node: F16.14 (the still lava picture replaces the GIF)
// The wide oval bar across the top of Screen 3. It shows the user's sharp lava picture
// (public/asset/screen3/lava-header.jpg, 1440 x 180) fitted to the bar, and holds only two icons on the left:
// Project (the merged Inventory, Coverage and Project Understanding section) and the Start/Stop toggle.
// A still picture: nothing animates, so nothing needs pausing and no frames are held in memory.
import type { HarnessActions } from '../../hooks/useHarness';
import { useStudioStore } from '../../store/useStudioStore';
import { IconButton } from './IconButton';
import { StartStopToggle, startStopView } from './StartStopToggle';

export const LAVA_URL = `${import.meta.env.BASE_URL}asset/screen3/lava-header.jpg`;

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
  const view = startStopView(run ? { kind: run.kind, status: run.status, position: run.position, total: run.steps.length } : null, aiPending, !!harness);
  return (
    <header className="s3-lava" style={{ backgroundImage: `url("${LAVA_URL}")` }}>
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
