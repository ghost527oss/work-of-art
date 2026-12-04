// @node: F3.4
// @node: F6.11 (live Screen 4 when `live` is given; otherwise the 2A empty page)
// @node: F14.12 (the Run panel, when the crew run controller is passed as `live.crew`)
// @node: F17.3 (the run controls now come from CrewControls, shared with Screen 5; the app shows the new Screen 4 instead of this page)
// Screen 4 (Skeleton Crew). The right-hand content only; the Studio shell supplies the left Sandbox.
import type { ReactNode } from 'react';
import type { HarnessActions } from '../hooks/useHarness';
import type { ScanActions } from '../hooks/useScan';
import { AREAS, type AreaId } from '../store/shellView';
import { useStudioStore } from '../store/useStudioStore';
import { CommandBar } from './CommandBar';
import { CrewControls, undoThisRun } from './CrewControls';
import type { CrewRunLive } from './CrewRunPanel';
import { CrewNarration } from './CrewNarration';
import { ProposalCard } from './ProposalCard';

export { undoThisRun };

export interface LiveCrew {
  harness: HarnessActions;
  scan: ScanActions;
  onOpened(): void;
  /** 3B-3: the crew run controller and Resume run, mounted once in App. When absent the Run panel is not shown. */
  crew?: CrewRunLive;
  /** The first-live-request notice (A14 gate fix), shown above the Run panel while a crew AI request waits for it. */
  notice?: ReactNode;
}

export interface SkeletonCrewScreenProps {
  onOpenArea(area: AreaId): void;
  onBack(): void;
  live?: LiveCrew;
}

function LiveScreen4({ live, onOpenArea, onBack }: { live: LiveCrew } & Pick<SkeletonCrewScreenProps, 'onOpenArea' | 'onBack'>) {
  const state = useStudioStore((s) => s);
  const crewLines = state.log.filter((e) => e.action.startsWith('crew_') && e.action !== 'crew_stopped').slice(-5);
  return (
    <>
      <p><button type="button" onClick={onBack}>Back to Studio</button></p>
      <CommandBar onSubmit={live.harness.submitText} replies={state.work.chat} onOpened={live.onOpened} />
      <CrewControls live={live} onOpenArea={onOpenArea}>
        <CrewNarration entries={crewLines} limit={5} />
        {state.work.proposal && (
          <ProposalCard proposal={state.work.proposal} onApprove={() => live.harness.run('approve')} onReject={() => live.harness.run('reject')} />
        )}
      </CrewControls>
    </>
  );
}

export function SkeletonCrewScreen({ onOpenArea, onBack, live }: SkeletonCrewScreenProps) {
  return (
    <section className="screen-right" aria-labelledby="skeleton-heading">
      <h1 id="skeleton-heading">Skeleton Crew</h1>
      {live ? (
        <LiveScreen4 live={live} onOpenArea={onOpenArea} onBack={onBack} />
      ) : (
        <>
          <p>The four-area map and the worker slots arrive in sub-phase 2D.</p>
          <p>
            {AREAS.map((a) => (
              <button key={a.id} type="button" onClick={() => onOpenArea(a.id)}>
                {a.label}
              </button>
            ))}
          </p>
          <p>
            <button type="button" onClick={onBack}>
              Back to Studio
            </button>
          </p>
        </>
      )}
    </section>
  );
}
