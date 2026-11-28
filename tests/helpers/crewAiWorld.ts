// @node: F14.10
// A real store, the real assistant controller, and the real crew run controller, with only the provider (`requestAssistant`), the
// clock, the Sandbox hooks, and the `visibilitychange` source faked. Used by the wait, quota, and Deep Audit tests.
import { AssistantError } from '../../src/engine/aiAssistant';
import { makeAiEligible } from '../../src/engine/crewEligibility';
import { createAiStageHandler } from '../../src/hooks/crewAiStage';
import { createAssistantController } from '../../src/hooks/useAssistant';
import { createCrewRunController, DEFAULT_STAGE_HANDLERS, waitingRateLimitSeam, type CrewClock, type CrewRunController, type VisibilityHook } from '../../src/hooks/useCrewRun';
import { summaryLines } from '../../src/store/crewRunState';
import { createStore, type Store, type StudioState } from '../../src/store/useStudioStore';
import { runCommand } from '../../src/store/workActions';
import type { AIRequest, AIResult } from '../../src/types/contracts';
import { createFakeClock, drive, fakePreview, type FakeClock } from './clockHarness';
import { scannedState } from './crewWorld';

export type Script = (request: AIRequest, n: number) => AIResult | Error | Promise<AIResult>;

export const limited = (retryAfterSeconds?: number, limit: 'minute' | 'day' | 'unknown' | undefined = 'minute'): AssistantError =>
  new AssistantError('rate_limited', 'The free AI is busy.', undefined, { ...(retryAfterSeconds !== undefined ? { retryAfterSeconds } : {}), ...(limit !== undefined ? { limit } : {}) });

export interface FakeVisibility extends VisibilityHook {
  /** The tab became visible: every registered listener runs. */
  fire(): void;
  count(): number;
}

export function fakeVisibility(): FakeVisibility {
  const listeners = new Set<() => void>();
  return {
    add: (fn) => { listeners.add(fn); },
    remove: (fn) => { listeners.delete(fn); },
    fire: () => { for (const fn of [...listeners]) fn(); },
    count: () => listeners.size,
  };
}

/** The fake clock with a jump: `jump(ms)` moves `now()` forward without firing any timer (a sleeping tab, or the system clock changed). */
export interface JumpClock extends FakeClock {
  jump(ms: number): void;
  /** How many timers were ever set (a loop-turn counter). */
  timersSet(): number;
}

export function jumpClock(base: FakeClock = createFakeClock()): JumpClock {
  let offset = 0;
  let set = 0;
  return {
    now: () => base.now() + offset,
    setTimer: (fn, ms) => { set++; return base.setTimer(fn, ms); },
    clearTimer: (h) => base.clearTimer(h),
    pendingCount: () => base.pendingCount(),
    advance: (ms) => base.advance(ms),
    fireAll: () => base.fireAll(),
    jump: (ms) => { offset += ms; },
    timersSet: () => set,
  };
}

export interface WorldOpts {
  files: Record<string, string>;
  over?: Parameters<typeof scannedState>[1];
  script: Script;
  live?: boolean;
  consent?: boolean;
  acceptNotice?: boolean;
  /** Replaces the accept or decline of the first-live-request notice: called (in a microtask) each time the notice opens, with how many times it has opened. */
  onNotice?: (opened: number, actions: ReturnType<typeof createAssistantController>['actions']) => void;
  /** Called with the store before the run starts. */
  prepare?: (store: Store<StudioState>) => void;
  /** Leave the audit sender out of the controller (the audit is then skipped as unavailable). */
  noSender?: boolean;
}

export async function aiWorld(o: WorldOpts) {
  const raw = createStore(await scannedState(o.files, o.over ?? {}));
  o.prepare?.(raw);
  const clock = jumpClock();
  const visibility = fakeVisibility();
  const preview = fakePreview({});
  const requests: AIRequest[] = [];
  let reqSeq = 0;
  const assistantCtl = createAssistantController(raw, {
    async requestAssistant(request) {
      requests.push(request);
      const r = await o.script(request, requests.length);
      if (r instanceof Error) throw r;
      return r;
    },
    now: () => clock.now(),
    newId: () => `req-${++reqSeq}`,
    fetchStatus: async () => ({ kind: 'live', ready: true, providers: [] }),
  });
  const actions = assistantCtl.actions;
  await actions.refreshStatus!();
  const ui = actions.ui!;
  let notices = 0;
  if (o.onNotice) ui.subscribe(() => { if (ui.getState().noticeOpen) { notices++; const n = notices; queueMicrotask(() => o.onNotice!(n, actions)); } });
  else if (o.acceptNotice !== false) ui.subscribe(() => { if (ui.getState().noticeOpen) { notices++; queueMicrotask(() => actions.acceptNotice!()); } });
  else ui.subscribe(() => { if (ui.getState().noticeOpen) { notices++; queueMicrotask(() => actions.discardHeld!()); } });
  const globalHandled: string[] = [];
  actions.setResultHandler!(() => { globalHandled.push('global'); });
  const real = makeAiEligible(() => raw.getState(), () => raw.getState().crewRun?.measure.done === true);
  let n = 0;
  const newId = () => `id${++n}`;
  const ctl: CrewRunController = createCrewRunController({
    store: raw, clock: clock as CrewClock, visibility, newId, preview, selfEditing: () => false, cancelAI: () => actions.cancel(),
    aiLive: () => o.live ?? true,
    aiEligible: real,
    ...(o.noSender ? {} : { sendAI: (input) => actions.send(input) }),
    stageHandlers: {
      recipe: DEFAULT_STAGE_HANDLERS.recipe,
      ai: createAiStageHandler({ assistant: actions, eligible: real, onRateLimited: waitingRateLimitSeam }),
    },
  });
  const st = () => raw.getState();
  const cctx = () => ({ now: clock.now(), mode: 'automation' as const, newId });
  const terminal = () => ['finished', 'stopped', 'paused_quota'].includes(st().crewRun?.status ?? '');
  return {
    raw, clock, visibility, ctl, preview, requests, actions, assistantCtl, globalHandled, st, notices: () => notices,
    start: (opts: Parameters<CrewRunController['start']>[0] = {}) => ctl.start({ codeConsent: o.consent ?? true, ...opts }),
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, cctx()).state),
    reject: () => raw.update((s) => runCommand(s, { name: 'reject' }, cctx()).state),
    waitProposal: () => drive(clock, () => st().work.proposal !== null),
    /** Runs until the run is finished, stopped, or paused for the daily limit. */
    ended: () => drive(clock, terminal),
    /** Runs until the run status is `status` (the clock is NOT moved by this, only microtasks run). */
    until: async (status: string, rounds = 60) => {
      for (let i = 0; i < rounds; i++) {
        if (st().crewRun?.status === status) return;
        await new Promise<void>((resolve) => setImmediate(resolve));
      }
      throw new Error(`never reached ${status}; it is ${st().crewRun?.status}`);
    },
    item: (path: string) => st().crewRun!.items.find((i) => i.path === path)!,
    logActions: () => st().log.map((e) => e.action),
    dispose: () => { ctl.dispose(); assistantCtl.dispose(); },
  };
}
export type AiWorld = Awaited<ReturnType<typeof aiWorld>>;

/** Everything a run can show or keep: the Log, the run state, the summary lines, and (in a real browser) nothing else. */
export const everything = (w: AiWorld): string => JSON.stringify({
  log: w.st().log,
  crew: w.st().crewRun,
  lines: w.st().crewRun?.summary ? summaryLines(w.st().crewRun!.summary!) : [],
  work: w.st().work.applied.map((e) => ({ ...e, diff: undefined })),
});

export const tickN = async (n = 5): Promise<void> => { for (let i = 0; i < n; i++) await new Promise<void>((resolve) => setImmediate(resolve)); };
