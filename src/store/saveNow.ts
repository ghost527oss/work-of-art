// @node: F16.12
// "Save" in the Settings window: write the session record and the saved work (your changes, the Log, a paused
// practice run) to this browser right now, instead of waiting for the next change. Uses the same builders and the
// same refusals (likely secret, too large) as the automatic saving. Never throws.
import { detectPreviewMode } from '../preview/previewMode';
import type { KeyValueStorage } from './layoutStorage';
import { buildSessionRecord, saveSession } from './sessionRecord';
import type { SessionStoreState } from './sessionStore';
import type { ShellView } from './shellView';
import type { Store, StudioState } from './useStudioStore';
import { buildRecord, historyHasSecret, saveWork, SECRET_MESSAGE, TOO_BIG_MESSAGE, trimRecord } from './workStorage';

export interface SaveNowDeps {
  studio: Pick<Store<StudioState>, 'getState'>;
  shell: Pick<Store<ShellView>, 'getState'>;
  session: Pick<Store<SessionStoreState>, 'getState'>;
  storage: KeyValueStorage | undefined;
  now(): number;
}

export interface SaveNowResult { ok: boolean; message: string }

export function saveAllNow(deps: SaveNowDeps): SaveNowResult {
  try {
    if (!deps.storage) return { ok: false, message: 'This browser does not allow saving.' };
    const state = deps.studio.getState();
    if (!state.snapshot) return { ok: false, message: 'Nothing is loaded to save.' };
    let entry: string | undefined;
    try { entry = detectPreviewMode(state.snapshot).entryPath; } catch { entry = undefined; }
    const body = buildSessionRecord({ state, view: deps.shell.getState(), detectedEntry: entry, restoreStatus: deps.session.getState().status, loadedTarget: state.ingestion.target });
    const sessionSaved = body ? saveSession(deps.storage, { ...body, savedAt: deps.now() }) !== null : false;
    if (historyHasSecret(state)) return { ok: sessionSaved, message: SECRET_MESSAGE };
    const record = buildRecord(state, deps.now());
    if (!record) return { ok: sessionSaved, message: sessionSaved ? 'Saved.' : 'Nothing could be saved right now.' };
    const t = trimRecord(record);
    if (t.tooBig) return { ok: sessionSaved, message: TOO_BIG_MESSAGE };
    const workSaved = saveWork(deps.storage, t.record);
    if (!workSaved) return { ok: false, message: 'Saving failed: the browser storage is full or blocked.' };
    return { ok: true, message: `Saved ${state.work.applied.length} change${state.work.applied.length === 1 ? '' : 's'}${t.trimmed ? ' (the oldest Log lines were left out to fit)' : ''}.` };
  } catch {
    return { ok: false, message: 'Saving failed.' };
  }
}
