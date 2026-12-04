// @node: F17.6
// Saves where the four Screen 4 skeletons stand (patchbay.crew4.v1), per repository, so a refresh or a visit to
// Screen 3 or 5 keeps them. Holds only the repository key and four window ids: never file text or anything else.
// Strict schema; a damaged record or one for another repository is ignored. Never throws.
import { z } from 'zod';
import type { KeyValueStorage } from './layoutStorage';
import { INITIAL_ASSIGN, type AssignState } from './crewAssign';

export const CREW4_KEY = 'patchbay.crew4.v1';

const Area = z.enum(['frontend', 'backend', 'security', 'api_data']).nullable();
const Crew4Schema = z.strictObject({
  version: z.literal(1),
  repoKey: z.string().min(1).max(500),
  place: z.strictObject({ '1': Area, '2': Area, '3': Area, '4': Area }),
});

export function saveCrew4(storage: KeyValueStorage | undefined, repoKey: string, s: AssignState): boolean {
  try {
    if (!storage) return false;
    const record = { version: 1 as const, repoKey, place: { '1': s.place[1], '2': s.place[2], '3': s.place[3], '4': s.place[4] } };
    if (!Crew4Schema.safeParse(record).success) return false;
    storage.setItem(CREW4_KEY, JSON.stringify(record));
    return true;
  } catch {
    return false; // storage full or blocked: the places stay in memory for this visit
  }
}

/** The saved places for this repository, or the empty start when nothing (valid) was saved for it. */
export function loadCrew4(storage: KeyValueStorage | undefined, repoKey: string): AssignState {
  try {
    const raw = storage?.getItem(CREW4_KEY);
    if (!raw) return INITIAL_ASSIGN;
    const r = Crew4Schema.safeParse(JSON.parse(raw));
    if (!r.success || r.data.repoKey !== repoKey) return INITIAL_ASSIGN;
    const p = r.data.place;
    return { place: { 1: p['1'], 2: p['2'], 3: p['3'], 4: p['4'] }, picked: null };
  } catch {
    return INITIAL_ASSIGN;
  }
}
