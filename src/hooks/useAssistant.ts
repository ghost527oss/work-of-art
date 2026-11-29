// @node: F2.6
// @node: F11.8 (Phase 3A: status, notice, held request, session cache, result hand-off)
// @node: F13.5 (3B-2: the Repo Map builder for live requests; one fixed Log line about the outline)
// @node: F14.9 (3B-3: queue-owned sends with per-send callbacks; the failed state keeps the two wait values)
// @node: F14.10 (3B-3: a queue-owned send may carry a prebuilt, already validated request: the Deep Audit window)
// Owns the AbortController for the current AI request and coordinates between the
// client service, the store, and the UI. Same pattern as createIngestionController.
//
// Phase 3A additions (all optional for callers, so Phase 2 callers and tests are unchanged):
// - In mock mode (or when the controller has no status service) a request is built and sent exactly as in Phase 2.
// - In live mode (or when the mode could not be checked) the request is built by the Context Engine, a saved answer is reused
//   when there is one, the first-request notice must be accepted, and a live answer is saved for the session.
// - While the notice is open the typed request is HELD here (memory only). It is discarded on cancel, clear, stop, reset,
//   dispose, a snapshot change, a mode change, a newer send, and when the panel unmounts. It is sent only by `acceptNotice`.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  isAssistantAbortError, requestAssistant, buildAIRequest, buildLiveRequest,
  type BuildLiveRequestOptions, type AIRequest, type AIResult, AssistantError,
} from '../engine/aiAssistant';
import { cacheKey, createAnswerCache, type AnswerCache } from '../engine/aiCache';
import { validateAIRequest } from '../engine/aiValidate';
import { practiceContent } from '../engine/practiceScript';
import { fetchAIStatus, type AIStatusState } from '../engine/aiStatus';
import { repoMapBuilderFor } from './repoMapForState';
import { createStore, studioStore, withLog, type Store, type StudioState } from '../store/useStudioStore';
import { beginAIRequest, cancelAIRequest, clearAI, completeAIRequest, failAIRequest, reuseAIAnswer } from '../store/aiActions';
import type { RepoSnapshot, ApiError } from '../types/contracts';

export type SendInput = BuildLiveRequestOptions & {
  snapshot: RepoSnapshot;
  requestId?: string;
  /** "Ask again": skip the saved-answer lookup and replace the entry. */
  bypassCache?: boolean;
  /** The finding's id, so the result hand-off can count fix attempts. */
  findingId?: string;
  /**
   * 3B-3. Set ONLY by the crew run's AI stage, in code. The result or error then goes to `onResult` / `onError` and NOT to the
   * global hand-off, so AI Chat does not also act on it. It exists on this input only: no request field, answer field, or
   * saved value can carry it, and it is never copied into the request.
   */
  queueOwned?: boolean;
  /** Queue-owned sends only. Called once with the answer (live or mock) instead of the global hand-off. */
  onResult?: ResultHandler;
  /** Queue-owned sends only. Called once with the failed request's error (code, message, and the two wait values). */
  onError?: (error: ApiError) => void;
  /** Queue-owned sends only. Called once if the request never ends in a result or error: `notice` (the first-live-request notice was declined, discarded, cancelled, or cleared) or `cancelled` (the request in flight was cancelled). */
  onDiscard?: (why: 'notice' | 'cancelled' | 'replaced') => void;
  /**
   * 3B-3 (Deep Audit). A request the crew run built itself. It is honoured ONLY together with `queueOwned: true`; otherwise it is ignored
   * and the request is built from the other fields as always. It goes through `validateAIRequest` again, then through the same notice,
   * cancel, and timeout path as any request. It never reads or writes the saved-answer cache, and the global hand-off never sees it.
   */
  prebuilt?: AIRequest;
};

export interface ResultInfo {
  fromCache: boolean;
  findingId?: string;
}
export type ResultHandler = (result: AIResult, request: AIRequest, info: ResultInfo) => void;

export interface AssistantUiState {
  status: AIStatusState;
  /** True while the first-request notice is open and a request is held. */
  noticeOpen: boolean;
}

export interface AssistantActions {
  /** Builds and sends a request. Returns an error message for inline validation, or null when started (or held for the notice). */
  send(input: SendInput): string | null;
  cancel(): void;
  clear(): void;
  /** Phase 3A. Present on every real controller; optional so stubs and Phase 2 callers keep working. */
  ui?: Store<AssistantUiState>;
  refreshStatus?(): Promise<void>;
  acceptNotice?(): void;
  discardHeld?(): void;
  /** Forgets saved answers and any held request (the `reset` command). */
  reset?(): void;
  setResultHandler?(handler: ResultHandler | null): () => void;
}

export interface AssistantServices {
  requestAssistant(request: AIRequest, options: { signal: AbortSignal }): Promise<AIResult>;
  now(): number;
  newId(): string;
  /** Phase 3A. When absent the mode is taken to be mock and nothing else changes. */
  fetchStatus?(): Promise<AIStatusState>;
  cache?: AnswerCache;
}

const defaultServices: AssistantServices = {
  requestAssistant,
  now: () => Date.now(),
  newId: () => `ai-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6)}`,
  fetchStatus: () => fetchAIStatus(),
};

export interface AssistantController {
  actions: AssistantActions;
  dispose(): void;
}

function toApiError(error: unknown): ApiError {
  if (error instanceof Error && 'code' in error) {
    const ae = error as AssistantError;
    // Forwards resetAt, retryAfterSeconds, and limit (a number and a word), as the failed AI state expects.
    if (typeof ae.toApiError === 'function') return ae.toApiError();
    return ae.resetAt !== undefined ? { code: ae.code, message: ae.message, resetAt: ae.resetAt }
      : { code: ae.code, message: ae.message };
  }
  return { code: 'upstream_failure', message: 'An unexpected error occurred.' };
}

interface Held {
  request: AIRequest;
  input: SendInput;
  key: string | undefined;
  /** The store's snapshot when the request was held. The request is sent only if it is still the current one. */
  storeSnapshot: StudioState['snapshot'];
}

export function createAssistantController(
  store: Store<StudioState> = studioStore,
  services: AssistantServices = defaultServices,
): AssistantController {
  let current: AbortController | null = null;
  let currentId: string | null = null;
  let unsub: (() => void) | null = null;
  // Bumped by dispose(). A status answer that arrives for an older epoch is ignored (React StrictMode runs effects twice).
  let epoch = 0;
  let accepted = false;
  let held: Held | null = null;
  let unsubHeld: (() => void) | null = null;
  let handler: ResultHandler | null = null;
  const cache = services.cache ?? createAnswerCache();
  const ui = createStore<AssistantUiState>({ status: services.fetchStatus ? { kind: 'checking' } : { kind: 'mock' }, noticeOpen: false });

  function releaseSub(): void {
    unsub?.();
    unsub = null;
  }

  /** Calls a per-send callback of a queue-owned request. A throw in it never breaks the controller. */
  function safely(fn: () => void): void {
    try { fn(); } catch { /* the stage handler's own problem; the controller goes on */ }
  }

  /** The queue-owned request now in flight (at most one). Its `onDiscard` fires if the request is cancelled before it ends. */
  let owned: { id: string; input: SendInput } | null = null;

  function dropOwned(): void {
    const o = owned;
    owned = null;
    if (o?.input.onDiscard) { const fn = o.input.onDiscard; safely(() => fn('cancelled')); }
  }

  /**
   * Drops the held request. `notice`: it will never be sent (the notice was declined, or the project or mode changed). `replaced`: another
   * send took its place (an AI Chat question while the notice was open), which is NOT a decline. `false`: nobody is told.
   */
  function discardHeld(why: 'notice' | 'replaced' | false = 'notice'): void {
    const h = held;
    held = null;
    unsubHeld?.();
    unsubHeld = null;
    if (ui.getState().noticeOpen) ui.update((s) => ({ ...s, noticeOpen: false }));
    // A queue-owned request that waited for the notice and will never be sent: tell its owner, once.
    if (why !== false && h?.input.queueOwned === true && h.input.onDiscard) { const fn = h.input.onDiscard; safely(() => fn(why)); }
  }

  function cancel(logIt = true): void {
    current?.abort();
    current = null;
    currentId = null;
    releaseSub();
    discardHeld();
    dropOwned();
    if (logIt) store.update((s) => cancelAIRequest(s, services.now()));
  }

  // Subscribe to the store and abort if the pending request changes externally
  // (e.g. the snapshot was replaced, Back to Start, or dispose was called).
  function watchRun(id: string): void {
    releaseSub();
    unsub = store.subscribe(() => {
      const ai = store.getState().ai;
      if (ai.requestId !== id || ai.status !== 'pending') {
        // The request was cancelled from outside (snapshot change, etc.)
        current?.abort();
        current = null;
        currentId = null;
        releaseSub();
        dropOwned();
      }
    });
  }

  // A new or cleared repository ends the session cache and any held request.
  // A change to the practice copy (Approve, Undo, Redo, an Edit pad change) also ends the saved answers: they describe older text.
  function subscribeSnapshot(): () => void {
    let lastSnapshot = store.getState().snapshot;
    let lastApplied = store.getState().work.applied;
    let lastUndone = store.getState().work.undone;
    return store.subscribe(() => {
      const s = store.getState();
      if (s.snapshot !== lastSnapshot) {
        lastSnapshot = s.snapshot;
        lastApplied = s.work.applied;
        lastUndone = s.work.undone;
        cache.clear();
        discardHeld();
      } else if (s.work.applied !== lastApplied || s.work.undone !== lastUndone) {
        lastApplied = s.work.applied;
        lastUndone = s.work.undone;
        cache.clear();
      }
    });
  }
  let unsubSnapshot: (() => void) | null = subscribeSnapshot();

  function modeNow(): 'mock' | 'live' | 'unknown' {
    const k = ui.getState().status.kind;
    return k === 'mock' ? 'mock' : k === 'live' ? 'live' : 'unknown';
  }

  function hand(result: AIResult, request: AIRequest, info: ResultInfo): void {
    // Mock answers are shown exactly as in Phase 2: nothing is queued or run for them.
    if (!handler || result.mode !== 'live') return;
    try {
      handler(result, request, info);
    } catch (error) {
      const name = error instanceof Error ? error.name : 'Error';
      store.update((s) => ({ ...s, ...withLog(s, services.now(), {
        action: 'ai_handoff_failed', status: 'failed', message: `The AI answer could not be handed on (${name}).`, affectedPaths: [],
      }) }));
    }
  }

  function start(request: AIRequest, input: SendInput, key: string | undefined): void {
    const id = request.requestId;
    current?.abort();
    dropOwned();
    const controller = new AbortController();
    current = controller;
    currentId = id;

    const summary = {
      taskType: input.taskType,
      selectedCount: request.selectedPaths.length,
      includesContent: input.includeContent && request.selectedPaths.length > 0,
    };
    store.update((s) => beginAIRequest(s, id, summary, services.now()));
    owned = input.queueOwned === true ? { id, input } : null;
    watchRun(id);

    void (async () => {
      try {
        const result = await services.requestAssistant(request, { signal: controller.signal });
        if (currentId === id) {
          // The request ended with a result: it is no longer "in flight", so the store update below cannot read as a cancel.
          if (owned?.id === id) owned = null;
          store.update((s) => completeAIRequest(s, id, result, services.now()));
          releaseSub();
          current = null;
          currentId = null;
          if (key !== undefined && result.mode === 'live') cache.put(key, result);
          const info: ResultInfo = { fromCache: false, ...(input.findingId !== undefined ? { findingId: input.findingId } : {}) };
          if (input.queueOwned === true) {
            // Queue-owned: the answer goes to the stage handler only. The global hand-off (AI Chat) never sees it.
            const fn = input.onResult;
            if (fn) safely(() => fn(result, request, info));
          } else {
            hand(result, request, info);
          }
        }
      } catch (error) {
        if (isAssistantAbortError(error)) return; // cancel/dispose already updated state
        if (currentId === id) {
          const apiError = toApiError(error);
          if (owned?.id === id) owned = null;
          store.update((s) => failAIRequest(s, id, apiError, services.now()));
          releaseSub();
          current = null;
          currentId = null;
          if (input.queueOwned === true) {
            const fn = input.onError;
            if (fn) safely(() => fn(apiError));
          }
        }
      }
    })();
  }

  const actions: AssistantActions = {
    send(input) {
      if (store.getState().ai.status === 'pending') return null; // ignore while pending
      if (ui.getState().status.kind === 'checking') return 'Still checking the AI mode. Try again in a moment.';
      const mode = modeNow();
      const id = input.requestId ?? services.newId();
      const current = store.getState();
      const contentOf = (p: string): string | undefined => practiceContent(input.snapshot, current.work.applied, p);
      let request: AIRequest;
      let key: string | undefined;
      if (input.queueOwned === true && input.prebuilt !== undefined) {
        // A prebuilt request (Deep Audit): checked again here, and never saved to or read from the answer cache.
        const checked = validateAIRequest(input.prebuilt);
        if (!checked.ok) return checked.message;
        request = checked.request;
        key = undefined;
      } else {
        const built = mode === 'mock'
          ? buildAIRequest(input.snapshot, input, id)
          : buildLiveRequest(input.snapshot, {
            ...input,
            contentOf: input.contentOf ?? contentOf,
            // 3B-2: the outline of the project, built only with the code-lines consent (the context engine decides), never for `act`.
            repoMap: input.repoMap !== undefined ? input.repoMap : input.taskType === 'act' ? undefined : repoMapBuilderFor(current, input.contentOf ?? contentOf),
          }, id);
        if (!built.ok) return built.message;
        request = built.request;
        // One fixed line in the Log for a typed or clicked request (never for the crew's many requests): counts only, no names.
        if (input.queueOwned !== true && 'notes' in built) {
          const note = (built.notes as string[]).find((n) => n.startsWith('A short outline') || n.startsWith('No outline'));
          if (note) store.update((s) => ({ ...s, ...withLog(s, services.now(), { action: 'ai_outline', status: 'info', message: note, affectedPaths: [] }) }));
        }
        key = mode === 'live' ? cacheKey('live', request) : undefined;
      }

      // A saved answer costs nothing: no notice and no request.
      if (key !== undefined && !input.bypassCache) {
        const hit = cache.get(key);
        if (hit) {
          const answer: AIResult = { ...hit, requestId: id };
          const summary = { taskType: input.taskType, selectedCount: request.selectedPaths.length, includesContent: input.includeContent && request.selectedPaths.length > 0 };
          store.update((s) => reuseAIAnswer(s, id, summary, answer, services.now()));
          hand(answer, request, { fromCache: true, ...(input.findingId !== undefined ? { findingId: input.findingId } : {}) });
          return null;
        }
      }

      // The first live request of the page session waits for the notice.
      if (mode !== 'mock' && !accepted) {
        discardHeld('replaced');
        held = { request, input, key, storeSnapshot: store.getState().snapshot };
        ui.update((s) => ({ ...s, noticeOpen: true }));
        unsubHeld = store.subscribe(() => {
          if (held && store.getState().snapshot !== held.storeSnapshot) discardHeld();
        });
        return null;
      }

      discardHeld();
      start(request, input, key);
      return null;
    },

    cancel() {
      cancel(true);
    },

    clear() {
      cancel(false);
      store.update((s) => clearAI(s));
    },

    ui,

    async refreshStatus() {
      // React StrictMode disposes and re-runs the effect that calls this: re-attach the snapshot watcher.
      if (!unsubSnapshot) unsubSnapshot = subscribeSnapshot();
      if (!services.fetchStatus) return;
      const mine = epoch;
      const before = ui.getState().status.kind;
      const next = await services.fetchStatus();
      if (mine !== epoch) return;
      ui.update((s) => ({ ...s, status: next }));
      const modeChanged = next.kind !== before && before !== 'checking';
      if (modeChanged) {
        cache.clear();
        discardHeld();
      }
    },

    acceptNotice() {
      accepted = true;
      const h = held;
      discardHeld(false);
      if (!h) return;
      // Send only the request that was held for this repository, and only if nothing else is running.
      if (store.getState().snapshot !== h.storeSnapshot || store.getState().ai.status === 'pending') {
        if (h.input.queueOwned === true && h.input.onDiscard) { const fn = h.input.onDiscard; safely(() => fn('notice')); }
        return;
      }
      start(h.request, h.input, h.key);
    },

    discardHeld() {
      discardHeld();
    },

    reset() {
      cache.clear();
      discardHeld();
    },

    setResultHandler(next) {
      handler = next;
      return () => { if (handler === next) handler = null; };
    },
  };

  return {
    actions,
    dispose() {
      epoch++;
      cancel(true);
      unsubSnapshot?.();
      unsubSnapshot = null;
      handler = null;
      cache.clear();
    },
  };
}

export function useAssistant(): AssistantActions {
  const controller = useMemo(() => createAssistantController(), []);
  useEffect(() => {
    void controller.actions.refreshStatus?.();
    return () => controller.dispose();
  }, [controller]);
  return controller.actions;
}

const FALLBACK_UI: Store<AssistantUiState> = createStore<AssistantUiState>({ status: { kind: 'mock' }, noticeOpen: false });

/** Reads the mode status and notice flag. Stubs without a `ui` store behave as mock mode. */
export function useAssistantUi(actions: AssistantActions): AssistantUiState {
  const store = actions.ui ?? FALLBACK_UI;
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
