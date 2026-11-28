// @node: F14.13
// A whole 3B-3 run in memory: the real store, the real assistant controller, the real crew run controller (with the AI stage and the
// audit stage), the real `/api/assistant` handler, and a scriptable fake PROVIDER behind it (fakeProviderServer.ts). The browser's
// `requestAssistant` is the bridge, so every AI request goes browser build -> API handler -> router -> provider -> parser -> browser check.
// Only the clock, the Sandbox hooks, the tab-visibility source, and the browser storage (a recording fake) are faked.
import { vi } from 'vitest';
import { makeAiEligible } from '../../src/engine/crewEligibility';
import { createAiStageHandler } from '../../src/hooks/crewAiStage';
import { createAssistantController } from '../../src/hooks/useAssistant';
import { createCrewRunController, DEFAULT_STAGE_HANDLERS, waitingRateLimitSeam, type CrewClock, type CrewRunController, type StartOptions } from '../../src/hooks/useCrewRun';
import { buildJournal } from '../../src/journal/journalModel';
import { buildJournalMarkdown } from '../../src/export/journalExport';
import { buildLogJson, buildLogMarkdown } from '../../src/export/logExport';
import { buildPatch, planPatchExport } from '../../src/export/patchExport';
import { practiceContent } from '../../src/engine/practiceScript';
import { journalInputOf } from '../../src/hooks/useJournal';
import { createRunResumeController } from '../../src/hooks/useRunResume';
import { createRunBookmarkPort, loadRun, RUN_KEY, type RunBookmarkPort } from '../../src/store/runStorage';
import { createSessionStore } from '../../src/store/sessionStore';
import { summaryLines } from '../../src/store/crewRunState';
import { buildRecord, saveWork } from '../../src/store/workStorage';
import { createStore, type Store, type StudioState } from '../../src/store/useStudioStore';
import { runCommand } from '../../src/store/workActions';
import type { AIResult } from '../../src/types/contracts';
import { fakeVisibility, jumpClock } from './crewAiWorld';
import { drive, fakePreview, tick } from './clockHarness';
import { scannedState } from './crewWorld';
import { createProviderServer, LIVE_ENV, serverBackedRequestAssistant, type ProviderServer, type ServerBridge } from './fakeProviderServer';
import { recordingStorage } from './sessionFakes';

export interface E2EOpts {
  files: Record<string, string>;
  over?: Parameters<typeof scannedState>[1];
  /** Defaults to a fresh provider server (its default answers are empty audits and one-line explanations). */
  provider?: ProviderServer;
  env?: Readonly<Record<string, string | undefined>>;
  /** The AI panel says live and ready (default true). */
  live?: boolean;
  preview?: ReturnType<typeof fakePreview>;
  /** Wire the run bookmark to a recording storage (default true). */
  bookmark?: boolean;
  /** Reuse an existing storage (a refresh). */
  storage?: ReturnType<typeof recordingStorage>;
  /** Run `fn` on the raw store before the run starts. */
  prepare?: (store: Store<StudioState>) => void;
}

export async function e2eWorld(o: E2EOpts) {
  const quiet = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const quietErr = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const raw = createStore(await scannedState(o.files, o.over ?? {}));
  o.prepare?.(raw);
  const provider = o.provider ?? createProviderServer();
  const clock = jumpClock();
  const bridge: ServerBridge = serverBackedRequestAssistant(o.env ?? LIVE_ENV, provider, { clock: { now: () => clock.now() } });
  const visibility = fakeVisibility();
  const preview = o.preview ?? fakePreview({});
  const storage = o.storage ?? recordingStorage();
  let reqSeq = 0;
  const assistantCtl = createAssistantController(raw, {
    requestAssistant: (request, { signal }) => bridge.call(request, { signal }),
    now: () => clock.now(),
    newId: () => `req-${++reqSeq}`,
    fetchStatus: async () => ({ kind: 'live', ready: o.live !== false, providers: [] }),
  });
  const actions = assistantCtl.actions;
  await actions.refreshStatus!();
  const ui = actions.ui!;
  ui.subscribe(() => { if (ui.getState().noticeOpen) queueMicrotask(() => actions.acceptNotice!()); });
  const eligible = makeAiEligible(() => raw.getState(), () => raw.getState().crewRun?.measure.done === true);
  let n = 0;
  const newId = () => `id${++n}`;
  /** After `unload()` the old page's controller can no longer write (its JavaScript is gone). */
  const alive = { on: true };
  const realPort = createRunBookmarkPort(storage);
  const gatedPort: RunBookmarkPort = {
    save: (b) => (alive.on ? realPort.save(b) : { ok: true }),
    clear: () => { if (alive.on) realPort.clear(); },
    load: () => realPort.load(),
    present: () => realPort.present(),
  };
  const makeController = (port: RunBookmarkPort): CrewRunController => createCrewRunController({
    store: raw, clock: clock as CrewClock, visibility, newId, preview, selfEditing: () => false, cancelAI: () => actions.cancel(),
    aiLive: () => o.live !== false,
    aiEligible: eligible,
    sendAI: (input) => actions.send(input),
    ...(o.bookmark === false ? {} : { bookmark: port }),
    stageHandlers: {
      recipe: DEFAULT_STAGE_HANDLERS.recipe,
      ai: createAiStageHandler({ assistant: actions, eligible, onRateLimited: waitingRateLimitSeam }),
    },
  });
  const ctl = makeController(gatedPort);
  const st = () => raw.getState();
  const cctx = () => ({ now: clock.now(), mode: 'automation' as const, newId });
  const terminal = () => ['finished', 'stopped', 'paused_quota'].includes(st().crewRun?.status ?? '');
  /** Saves the work record the way the app does (so a test can read what would be on disk). */
  const saveWorkRecord = (): boolean => { const rec = buildRecord(st(), clock.now()); return rec ? saveWork(storage, rec) : false; };
  return {
    raw, clock, visibility, ctl, preview, provider, bridge, storage, actions, assistantCtl, st,
    start: (opts: StartOptions = {}) => ctl.start({ codeConsent: true, ...opts }),
    approve: () => raw.update((s) => runCommand(s, { name: 'approve' }, cctx()).state),
    reject: () => raw.update((s) => runCommand(s, { name: 'reject' }, cctx()).state),
    command: (name: string, arg?: string) => raw.update((s) => runCommand(s, { name: name as never, ...(arg ? { arg: arg as never } : {}) }, cctx()).state),
    waitProposal: () => drive(clock, () => st().work.proposal !== null),
    ended: () => drive(clock, terminal),
    item: (path: string) => st().crewRun!.items.find((i) => i.path === path)!,
    logActions: () => st().log.map((e) => e.action),
    bookmark: () => loadRun(storage),
    hasBookmark: () => storage.data.has(RUN_KEY),
    saveWorkRecord,
    /** Lets the run work with the 20 ms gap moving the clock, until `done()`. */
    reach: async (done: () => boolean, rounds = 200): Promise<void> => {
      for (let i = 0; i < rounds; i++) {
        await tick();
        if (done()) return;
        clock.advance(20);
      }
      throw new Error(`reach: never reached; the run is ${st().crewRun?.status}`);
    },
    /** A browser refresh: the old controller stops writing and is disposed; the page comes back with the saved work and a fresh scan, no run. */
    unload: () => { alive.on = false; ctl.dispose(); raw.update((s) => ({ ...s, crewRun: null, work: { ...s.work, run: null } })); },
    /** After `unload()`: a new page's controllers over the same store and storage, with the Resume run controller attached. */
    reload: () => {
      const fresh = makeController(createRunBookmarkPort(storage));
      const resume = createRunResumeController({ studio: raw, session: createSessionStore(), bookmark: createRunBookmarkPort(storage), start: (opts) => fresh.start(opts), now: () => clock.now() });
      const off = resume.attach();
      return { ctl: fresh, resume, done: () => { off(); resume.dispose(); fresh.dispose(); } };
    },
    dispose: () => { ctl.dispose(); assistantCtl.dispose(); quiet.mockRestore(); quietErr.mockRestore(); },
  };
}
export type E2EWorld = Awaited<ReturnType<typeof e2eWorld>>;

/** Everything a run can show or keep in memory: the Log, the run state, the summary lines, the History without diffs, and `aiFail`. */
export const visibleState = (w: E2EWorld): string => JSON.stringify({
  log: w.st().log,
  crew: w.st().crewRun,
  lines: w.st().crewRun?.summary ? summaryLines(w.st().crewRun!.summary!) : [],
  work: { applied: w.st().work.applied.map((e) => ({ ...e, diff: undefined })), undone: w.st().work.undone.map((e) => ({ ...e, diff: undefined })), proposal: w.st().work.proposal ? { ...w.st().work.proposal, diff: undefined } : null, run: w.st().work.run, chat: w.st().work.chat },
  ai: { error: w.st().ai.error, proposalNote: w.st().ai.proposalNote, attempts: w.st().ai.attempts, summary: w.st().ai.summary },
  ui: w.ctl.ui.getState(),
});

export type { AIResult };

// ---------------------------------------------------------------------------------------------------------------------------------
// The leak scanner: every place a value could end up, and a function that reports which needle is in which place.

export interface Places { [place: string]: string }

/** The diff text of every History entry and proposal (the one place file and patch text may live, as today). */
export const diffsOf = (s: StudioState): string[] => [...s.work.applied, ...s.work.undone].map((e) => e.diff).concat(s.work.proposal ? [s.work.proposal.diff] : []);

/**
 * Every place text can end up, EXCEPT the allowed ones (History diffs and the labelled FindingDetail). Storage writes are listed one by one
 * (all keys, every write ever made), with the History diffs inside `patchbay.work.v1` blanked out. The exports are built from the live state.
 */
export function leakPlaces(w: E2EWorld, now = new Date(1_700_000_000_000)): Places {
  const places: Places = { state: visibleState(w) };
  w.storage.writes.forEach((wr, i) => {
    let text = wr.value;
    if (wr.key === 'patchbay.work.v1') {
      const rec = JSON.parse(text) as { applied: object[]; undone: object[]; proposal: object | null };
      text = JSON.stringify({ ...rec, applied: rec.applied.map((e) => ({ ...e, diff: '' })), undone: rec.undone.map((e) => ({ ...e, diff: '' })), proposal: rec.proposal ? { ...rec.proposal, diff: '' } : null });
    }
    places[`storage[${i}] ${wr.key}`] = text;
  });
  for (const [k, v] of w.storage.data) if (k !== 'patchbay.work.v1') places[`storage-now ${k}`] = v;
  const s = w.st();
  if (s.snapshot) {
    places['export log md'] = buildLogMarkdown(s, now);
    places['export log json'] = buildLogJson(s, now);
    places['export journal'] = buildJournalMarkdown(buildJournal(journalInputOf(s), 'practical'), s.snapshot, now);
  }
  return places;
}

/**
 * The HTTP answers the browser got. A good answer legitimately carries the AI's answer text, so these are scanned only for what the
 * server must never pass on: a provider's error text and every key.
 */
export function httpPlaces(w: E2EWorld): Places {
  const places: Places = {};
  w.bridge.responses.forEach((r, i) => { places[`http response ${i}`] = JSON.stringify({ status: r.status, headers: r.headers, text: r.text }); });
  return places;
}

/** The patch export text (it holds the practice copy's diff on purpose, so it is scanned only for what may never be there). */
export function patchExportText(w: E2EWorld): string {
  const s = w.st();
  const plan = planPatchExport(s.snapshot!, s.work.applied, (p) => practiceContent(s.snapshot!, s.work.applied, p), 0);
  return buildPatch(plan, new Set(plan.files.map((f) => f.path))).text;
}

/** `place: needle` for every needle found in any place. Empty means clean. */
export function findLeaks(places: Places, needles: readonly string[]): string[] {
  const out: string[] = [];
  for (const [place, text] of Object.entries(places)) for (const n of needles) if (n.length > 0 && text.includes(n)) out.push(`${place}: ${n.length > 60 ? `${n.slice(0, 60)}...` : n}`);
  return out;
}
