// @node: F8.6
// @node: F14.8 (hooks the crew run uses: canMeasureNow, ensureMeasurable, checkAll; waitForStore)
// @node: F14.9 (recipeInfo getter and onSandboxGone, so the crew run can use recipes without the Edit panel)
// The link between the Sandbox panel (which owns the iframe) and the Edit pad (which edits through it).
// Plain data goes in a small store; the iframe element itself is kept outside any store.
import { CREW_RUN_LIMITS } from '../config/crewRunLimits';
import { hashText } from '../engine/diffApply';
import { createStore, type Store, type StudioState } from '../store/useStudioStore';
import type { ElementEntry } from '../preview/previewDocument';

export interface PreviewInfo {
  /** Increases every time the Sandbox builds a new document. */
  buildId: number;
  /** True when the current document is a look-only static page or a workbench picture (editing possible). */
  editable: boolean;
  mode: 'static' | 'workbench' | 'source';
  scope: string;
  path?: string;
  elements: ElementEntry[];
  /** Hash of the page's effective content the element table was built from. */
  tableHash: string;
  ready: boolean;
  /** 2F: the file and lines that "Open in viewer" asked the Source viewer to show. `n` changes on every request. */
  viewerTarget?: { path: string; first: number; last: number; n: number };
}

export const previewInfoStore: Store<PreviewInfo> = createStore<PreviewInfo>({ buildId: 0, editable: false, mode: 'source', scope: '', elements: [], tableHash: '', ready: false });

/** 2F (@node: F9.10): ask the Sandbox panel to show a file in the Source viewer at a line. */
export function requestViewer(path: string, first: number, last = first): void {
  previewInfoStore.update((i) => ({ ...i, viewerTarget: { path, first, last, n: (i.viewerTarget?.n ?? 0) + 1 } }));
}

/**
 * The key of the page content the Sandbox shows: the snapshot, the applied changes, and the page. The panel stamps every layout
 * result with it, and `markContent` drops a result whose key is stale. One formula, shared (A14 gate fix, @node: F14.8).
 */
export function previewContentKey(snapshotId: string | undefined, appliedIds: readonly string[], entryPath: string | undefined): string {
  return hashText(`${snapshotId}|${appliedIds.join(',')}|${entryPath}`);
}

/** The three widths of "Check at all widths". */
export const CHECK_ALL_WIDTHS: readonly number[] = [375, 768, 1024];

export interface EnsureMeasurableResult { ok: boolean; switchedToLookOnly: boolean }
export interface CheckAllResult { status: 'done' | 'timeout' | 'unavailable' }

/** What the crew run needs from the Sandbox panel (3B-3). Each call reads the live state. */
export interface CrewPreviewHooks {
  /** Static look-only page loaded and ready, and no layout check running right now. */
  canMeasureNow(): boolean;
  /** Switches Run scripts OFF (never on) when needed. `ok` only when the static preview is ready to measure. */
  ensureMeasurable(): Promise<EnsureMeasurableResult>;
  /**
   * Does what the "Check at all widths" button does and resolves when the check leaves `running`. When `signal` aborts (Stop or dispose)
   * every wait inside is cancelled at once (its store subscription and timer are removed), no new check is started, and the result is `unavailable`.
   */
  checkAll(signal?: AbortSignal): Promise<CheckAllResult>;
}

export const previewHandle: {
  frame: HTMLIFrameElement | null;
  /** Runs the layout check at the current width; resolves with the number of layout findings, or null when it could not run. */
  recheck: (() => Promise<number | null>) | null;
  /** Scroll offsets to restore after the next rebuild. */
  pendingScroll: { x: number; y: number } | null;
  /** 3B-3: published by the Sandbox panel while it is mounted; cleared on unmount. */
  canMeasureNow: CrewPreviewHooks['canMeasureNow'] | null;
  ensureMeasurable: CrewPreviewHooks['ensureMeasurable'] | null;
  checkAll: CrewPreviewHooks['checkAll'] | null;
  /** 3B-3: the page info a recipe needs (element table, hash). Published while the Sandbox panel is mounted; cleared on unmount. */
  recipeInfo: (() => PreviewInfo | null) | null;
} = { frame: null, recheck: null, pendingScroll: null, canMeasureNow: null, ensureMeasurable: null, checkAll: null, recipeInfo: null };

const goneListeners = new Set<() => void>();

/** Calls `fn` once whenever the Sandbox panel unmounts (the hooks are cleared). Returns the function that removes it. */
export function onSandboxGone(fn: () => void): () => void {
  goneListeners.add(fn);
  return () => { goneListeners.delete(fn); };
}

/** Removes the crew hooks (the panel calls this when it unmounts) and tells whoever waits for the panel to go. */
export function clearCrewHooks(): void {
  previewHandle.canMeasureNow = null;
  previewHandle.ensureMeasurable = null;
  previewHandle.checkAll = null;
  previewHandle.recipeInfo = null;
  for (const fn of [...goneListeners]) fn();
}

const NO_INFO: PreviewInfo = { buildId: 0, editable: false, mode: 'source', scope: '', elements: [], tableHash: '', ready: false };

/**
 * The page info as the crew run sees it: the Sandbox panel's own info while it is mounted, otherwise an empty, not-editable one.
 * Read-only: `setState` and `update` do nothing, so only the panel ever writes the info.
 */
export const crewInfoStore: Store<PreviewInfo> = {
  getState: () => previewHandle.recipeInfo?.() ?? NO_INFO,
  setState: () => undefined,
  update: () => undefined,
  subscribe: (listener) => previewInfoStore.subscribe(listener),
};

/** The hooks as the crew run sees them: each call reads the panel's current hook, and answers "not possible" when no panel is mounted. */
export const crewPreview: CrewPreviewHooks = {
  canMeasureNow: () => previewHandle.canMeasureNow?.() ?? false,
  ensureMeasurable: async () => (previewHandle.ensureMeasurable ? previewHandle.ensureMeasurable() : { ok: false, switchedToLookOnly: false }),
  checkAll: async (signal) => (previewHandle.checkAll ? previewHandle.checkAll(signal) : { status: 'unavailable' }),
};

export interface StoreWait {
  /** true when the test became true; false on timeout or cancel. Settles once. */
  promise: Promise<boolean>;
  cancel(): void;
}

export interface WaitTimers {
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

const realTimers: WaitTimers = { setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

/**
 * Waits for `test(state)` to be true, checking at once and after every store change. One subscription and at most one timer,
 * both removed as soon as it settles. No `timeoutMs` means no timer (it waits until true or cancelled). An aborted `signal`
 * settles it `false` at once (and an already aborted one never subscribes).
 */
export function waitForStore<S>(store: Store<S>, test: (state: S) => boolean, opts: { timeoutMs?: number; timers?: WaitTimers; signal?: AbortSignal } = {}): StoreWait {
  const timers = opts.timers ?? realTimers;
  let settle: (value: boolean) => void = () => undefined;
  let unsub: (() => void) | null = null;
  let timer: unknown = null;
  let done = false;
  const promise = new Promise<boolean>((resolve) => { settle = resolve; });
  const onAbort = (): void => finish(false);
  const finish = (value: boolean): void => {
    if (done) return;
    done = true;
    unsub?.();
    unsub = null;
    if (timer !== null) timers.clearTimer(timer);
    timer = null;
    opts.signal?.removeEventListener('abort', onAbort);
    settle(value);
  };
  if (test(store.getState())) { finish(true); return { promise, cancel: () => undefined }; }
  if (opts.signal?.aborted) { finish(false); return { promise, cancel: () => undefined }; }
  unsub = store.subscribe(() => { if (!done && test(store.getState())) finish(true); });
  if (opts.timeoutMs !== undefined) timer = timers.setTimer(() => finish(false), opts.timeoutMs);
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  return { promise, cancel: () => finish(false) };
}

export interface CrewHookDeps {
  store: Store<StudioState>;
  /** A page is built and its frame is mounted (the panel's own check). Read live. */
  frameReady(): boolean;
  /** Starts a layout check exactly as the panel's buttons do. False when no check could be started (no runner). */
  startCheck(widths: number[]): boolean;
  /** The panel's own Preview action: Run scripts on or off. */
  setScripts(on: boolean): void;
  timers?: WaitTimers;
  /** How long a wait may take. Default: CREW_RUN_LIMITS.measureTimeoutMs. */
  waitMs?: number;
}

/** Builds the three hooks from the panel's live pieces. Pure of React, so a test can drive it with fakes. */
export function createCrewHooks(deps: CrewHookDeps): CrewPreviewHooks {
  const wait = deps.waitMs ?? CREW_RUN_LIMITS.measureTimeoutMs;
  const waitOpts = { timeoutMs: wait, ...(deps.timers ? { timers: deps.timers } : {}) };
  const ready = (s: StudioState): boolean => s.preview.mode === 'static' && !s.preview.scripts && s.preview.status === 'ready' && !!s.preview.entryPath && deps.frameReady();
  const notRunning = (s: StudioState): boolean => s.preview.layout.status !== 'running';
  return {
    canMeasureNow: () => ready(deps.store.getState()) && notRunning(deps.store.getState()),
    async ensureMeasurable() {
      const s0 = deps.store.getState().preview;
      // Only the static page preview can be measured. A mode is never changed here, and scripts are never turned on.
      if (s0.mode !== 'static' || !s0.entryPath) return { ok: false, switchedToLookOnly: false };
      const switched = s0.scripts;
      if (switched) deps.setScripts(false);
      const ok = await waitForStore(deps.store, ready, waitOpts).promise;
      return { ok, switchedToLookOnly: switched };
    },
    async checkAll(signal) {
      const opts = { ...waitOpts, ...(signal ? { signal } : {}) };
      const stopped = (): boolean => signal?.aborted === true;
      // A14 gate fix (@node: F14.8). A change made just now (Autopilot applies a patch and measures at once) is not in the panel's page
      // until the panel has rendered again, and the panel then drops the old result (`markContent`). Wait for that (bounded) so this
      // check never measures the page as it was before the change.
      const s0 = deps.store.getState();
      const l0 = s0.preview.layout;
      if (stopped()) return { status: 'unavailable' };
      if (l0.status === 'done' && l0.contentKey !== '' && l0.contentKey !== previewContentKey(s0.snapshot?.id, s0.work.applied.map((a) => a.id), s0.preview.entryPath)) {
        await waitForStore(deps.store, (st) => st.preview.layout.status !== 'done' || st.preview.layout.contentKey !== l0.contentKey, opts).promise;
        if (stopped()) return { status: 'unavailable' };
      }
      if (!ready(deps.store.getState())) {
        // The page may still be loading after a switch: give it the bounded wait, then give up.
        const p = deps.store.getState().preview;
        if (p.mode !== 'static' || p.scripts || !(await waitForStore(deps.store, ready, opts).promise) || stopped()) return { status: 'unavailable' };
      }
      // Never start while another check is running: wait for it to leave `running` first.
      if (!notRunning(deps.store.getState())) {
        const idle = await waitForStore(deps.store, notRunning, opts).promise;
        if (stopped()) return { status: 'unavailable' };
        if (!idle) return { status: 'timeout' };
      }
      if (stopped() || !ready(deps.store.getState()) || !deps.startCheck(CHECK_ALL_WIDTHS.slice())) return { status: 'unavailable' };
      // The check may already be over by now (a very fast page). Anything but running or done means it never started.
      const started = deps.store.getState().preview.layout.status;
      if (started !== 'running' && started !== 'done') return { status: 'unavailable' };
      const finished = await waitForStore(deps.store, notRunning, opts).promise;
      if (stopped()) return { status: 'unavailable' };
      if (!finished) return { status: 'timeout' };
      const l = deps.store.getState().preview.layout;
      return l.status === 'done' && CHECK_ALL_WIDTHS.every((w) => l.widths.includes(w)) ? { status: 'done' } : { status: 'unavailable' };
    },
  };
}
