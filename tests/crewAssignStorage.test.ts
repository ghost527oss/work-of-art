// @node: F17.6
// The saved skeleton places (patchbay.crew4.v1): only places and a repository key; damaged or foreign records are
// ignored; saved 300 ms after a change (a pick alone is not saved); loaded again when the repository changes;
// removed by Reset session and listed in the saved-data inventory.
import { describe, expect, it } from 'vitest';
import { attachCrewAssignPersistence, SAVE_DEBOUNCE_MS } from '../src/hooks/useCrewAssign';
import { assign, INITIAL_ASSIGN, pick, type AssignState } from '../src/store/crewAssign';
import { CREW4_KEY, loadCrew4, saveCrew4 } from '../src/store/crewAssignStorage';
import { clearAllSession, CREW4_KEY_NAME, SAVED_PARTS } from '../src/store/sessionRecord';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { createStore, initialState, type StudioState } from '../src/store/useStudioStore';
import { repoKeyOf } from '../src/store/workStorage';

function mem(initial: Record<string, string> = {}) {
  const m = new Map(Object.entries(initial));
  return { m, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
}

describe('the record', () => {
  it('holds only the repository key and four places', () => {
    const st = mem();
    expect(saveCrew4(st, 'sample:sample/static-site@main', assign(INITIAL_ASSIGN, 2, 'security').state)).toBe(true);
    expect(JSON.parse(st.m.get(CREW4_KEY)!)).toEqual({ version: 1, repoKey: 'sample:sample/static-site@main', place: { 1: null, 2: 'security', 3: null, 4: null } });
  });
  it('round-trips for the same repository; another repository starts empty', () => {
    const st = mem();
    const s = assign(assign(INITIAL_ASSIGN, 1, 'frontend').state, 4, 'api_data').state;
    saveCrew4(st, 'k1', s);
    expect(loadCrew4(st, 'k1')).toEqual({ place: s.place, picked: null });
    expect(loadCrew4(st, 'k2')).toBe(INITIAL_ASSIGN);
  });
  it('a damaged or unexpected record is ignored; a storage that throws never breaks the screen', () => {
    for (const bad of ['{', '{"version":2}', JSON.stringify({ version: 1, repoKey: 'k', place: { 1: 'kitchen', 2: null, 3: null, 4: null } }), JSON.stringify({ version: 1, repoKey: 'k', place: { 1: null, 2: null, 3: null, 4: null }, extra: 1 })])
      expect(loadCrew4(mem({ [CREW4_KEY]: bad }), 'k')).toBe(INITIAL_ASSIGN);
    const throwing = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('full'); } };
    expect(loadCrew4(throwing, 'k')).toBe(INITIAL_ASSIGN);
    expect(saveCrew4(throwing, 'k', INITIAL_ASSIGN)).toBe(false);
  });
  it('Reset session removes it, and the saved-data list names it', () => {
    expect(CREW4_KEY_NAME).toBe(CREW4_KEY);
    const st = mem({ [CREW4_KEY]: 'x' });
    clearAllSession(st);
    expect(st.m.has(CREW4_KEY)).toBe(false);
    expect(SAVED_PARTS.find((p) => p.key === CREW4_KEY)?.label).toBe('Skeleton places on Screen 4');
  });
});

describe('loading and saving while the Studio is shown', () => {
  function world(storage = mem()) {
    const timers: Array<{ fn: () => void; ms: number; live: boolean }> = [];
    const studio = createStore<StudioState>(initialState());
    const assignS = createStore<AssignState>(INITIAL_ASSIGN);
    const off = attachCrewAssignPersistence({
      studio, assign: assignS, storage,
      setTimer: (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; },
      clearTimer: (h) => { (h as { live: boolean }).live = false; },
    });
    const flush = () => { for (const t of timers.splice(0)) if (t.live) t.fn(); };
    return { studio, assignS, storage, timers, flush, off };
  }
  const snap = buildSampleSnapshot('static-site', 1);
  const key = repoKeyOf(snap);

  it('loads the saved places when the repository appears', () => {
    const st = mem();
    saveCrew4(st, key, assign(INITIAL_ASSIGN, 3, 'backend').state);
    const w = world(st);
    w.studio.setState({ ...initialState(), experience: 'studio', snapshot: snap });
    expect(w.assignS.getState().place[3]).toBe('backend');
    w.off();
  });
  it('saves 300 ms after a change, once for a burst; a pick alone is not saved', () => {
    const w = world();
    w.studio.setState({ ...initialState(), experience: 'studio', snapshot: snap });
    w.assignS.update((s) => pick(s, 1));
    expect(w.timers).toHaveLength(0);
    w.assignS.update((s) => assign(s, 1, 'frontend').state);
    w.assignS.update((s) => assign(s, 2, 'frontend').state);
    expect(w.timers.filter((t) => t.live)).toHaveLength(1);
    expect(w.timers.find((t) => t.live)!.ms).toBe(SAVE_DEBOUNCE_MS);
    w.flush();
    expect(loadCrew4(w.storage, key).place).toMatchObject({ 1: 'frontend', 2: 'frontend' });
    w.off();
  });
  it('leaving the repository (Reset, Back to Start) empties the places in memory', () => {
    const w = world();
    w.studio.setState({ ...initialState(), experience: 'studio', snapshot: snap });
    w.assignS.update((s) => assign(s, 1, 'frontend').state);
    w.studio.setState(initialState());
    expect(w.assignS.getState()).toBe(INITIAL_ASSIGN);
    expect(w.timers.every((t) => !t.live)).toBe(true); // the pending save for the old repository was dropped
    w.off();
  });
});
