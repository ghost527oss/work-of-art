// @node: F16.12
// Settings: repository name, Save, Save and Stop (asks first while automation runs), Reset (asks save or not), Back to Start.
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SettingsWindow, { automationRunning } from '../src/components/screen3/SettingsWindow';
import { SavePanel } from '../src/components/screen3/SavePanel';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { createSessionController } from '../src/hooks/useSessionRestore';
import { saveAllNow } from '../src/store/saveNow';
import { SESSION_KEY } from '../src/store/sessionRecord';
import { createSessionStore } from '../src/store/sessionStore';
import { INITIAL_VIEW } from '../src/store/shellView';
import { beginIngestion, completeIngestion, createStore, initialState, studioStore } from '../src/store/useStudioStore';
import { WORK_KEY } from '../src/store/workStorage';

const noop = () => undefined;
const html = (e: ReactElement) => renderToStaticMarkup(e);
const target = { owner: 'sample', repo: 'static-site', source: 'sample' as const, sampleId: 'static-site' };

function loaded() {
  const s1 = beginIngestion(initialState(), target, 1);
  return completeIngestion(s1, s1.ingestion.runId, buildSampleSnapshot('static-site', 1), 2);
}
function memoryStorage() {
  const m = new Map<string, string>();
  return { map: m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}

beforeEach(() => studioStore.setState(loaded()));
afterEach(() => studioStore.setState(initialState()));

describe('Settings window', () => {
  const full = { onClose: noop, onBackToStart: noop, onReset: noop, onSave: () => ({ ok: true, message: 'Saved.' }), onZip: () => ({ ok: true, message: 'Downloaded.' }), preview: { setWidth: noop } as never };
  it('has three sections: General (repository name, Save, Save and Stop, Reset), Sandbox, and Studio (Back to Start)', () => {
    const m = html(createElement(SettingsWindow, full));
    for (const h of ['General', 'Sandbox', 'Studio']) expect(m).toContain(`>${h}</h3>`);
    expect(m).toContain('Repository: static-site');
    for (const b of ['Save', 'Save and Stop', 'Reset session', 'Phone', 'Tablet', 'Laptop', 'Code and Code Files', 'Back to Start']) expect(m).toContain(`aria-label="${b}"`);
  });
  it('Save and Stop asks whether to stop while automation runs, with stop, keep running, and cancel', () => {
    expect(automationRunning({ status: 'running' }, false)).toBe(true);
    expect(automationRunning({ status: 'finished' }, false)).toBe(false);
    expect(automationRunning(null, true)).toBe(true);
    const m = html(createElement(SettingsWindow, { ...full, initialAsk: 'stop' }));
    expect(m).toContain('aria-label="Stop the automation?"');
    for (const b of ['Stop it, then save', 'Keep it running, save', 'Cancel']) expect(m).toContain(`>${b}</button>`);
  });
  it('Reset Session asks "Do you want to save or not?" first', () => {
    const m = html(createElement(SettingsWindow, { ...full, initialAsk: 'reset' }));
    expect(m).toContain('Do you want to save or not?');
    for (const b of ['Save, then reset', 'Do not save, reset', 'Cancel']) expect(m).toContain(`>${b}</button>`);
  });
  it('the Save panel offers save, the repository zip, a patch, and the Log', () => {
    const m = html(createElement(SavePanel, { exports: { patchPlan: () => null, patchName: () => 'p', exportPatch: () => false as const, exportLog: () => false as const, exportJournal: () => false as const } }));
    for (const b of ['Save', 'Download .zip', 'Download patch', 'Download Log']) expect(m).toContain(`aria-label="${b}"`);
  });
});

describe('Save now', () => {
  it('writes the session record and the saved work at once', () => {
    const storage = memoryStorage();
    const r = saveAllNow({ studio: studioStore, shell: createStore(INITIAL_VIEW), session: createSessionStore(), storage, now: () => 5 });
    expect(r.ok).toBe(true);
    expect(storage.map.has(SESSION_KEY)).toBe(true);
    expect(storage.map.has(WORK_KEY)).toBe(true);
  });
  it('says so plainly without storage or without a loaded project', () => {
    expect(saveAllNow({ studio: studioStore, shell: createStore(INITIAL_VIEW), session: createSessionStore(), storage: undefined, now: () => 5 }).ok).toBe(false);
    studioStore.setState(initialState());
    expect(saveAllNow({ studio: studioStore, shell: createStore(INITIAL_VIEW), session: createSessionStore(), storage: memoryStorage(), now: () => 5 }).message).toBe('Nothing is loaded to save.');
  });
});

describe('Back to Start keeps the saved work', () => {
  it('goes back to the start and keeps the resume record and the saved work, unlike Reset', () => {
    const storage = memoryStorage();
    saveAllNow({ studio: studioStore, shell: createStore(INITIAL_VIEW), session: createSessionStore(), storage, now: () => 5 });
    const session = createSessionStore();
    const backToStart = vi.fn(() => studioStore.setState({ ...studioStore.getState(), experience: 'start' }));
    const c = createSessionController({ studio: studioStore, shell: createStore(INITIAL_VIEW), session, ingestion: { restore: () => null, backToStart }, preview: { setWidth: noop, setMode: noop, setEntry: noop, setComponent: noop }, storage, setTimer: () => 0, clearTimer: noop, now: () => 6, page: { started: true } });
    c.actions.backToStartKeep();
    expect(backToStart).toHaveBeenCalledTimes(1);
    expect(storage.map.has(SESSION_KEY)).toBe(true);
    expect(storage.map.has(WORK_KEY)).toBe(true);
    expect(session.getState().record).toBeDefined();
    c.actions.resetSession();
    expect(storage.map.has(SESSION_KEY)).toBe(false);
    expect(storage.map.has(WORK_KEY)).toBe(false);
    c.dispose();
  });
});
