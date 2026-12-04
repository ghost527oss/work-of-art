// @node: F17.6
// Which skeleton stands on which Screen 4 window. Pure state and moves; no React, no storage, no timers.
// A skeleton is on one window at a time; a window holds one to four skeletons; a window with a skeleton is lit.
// A move that is refused returns the SAME state with a plain reason. `runAreas` (the areas the active crew run
// covers) is passed in by the caller: F17.10 connects the real one; until then it is empty.
import { AREAS, type AreaId } from './shellView';

export const SKELETON_IDS = [1, 2, 3, 4] as const;
export type SkeletonId = (typeof SKELETON_IDS)[number];

export interface AssignState {
  place: Record<SkeletonId, AreaId | null>;
  picked: SkeletonId | null;
}

export const INITIAL_ASSIGN: AssignState = { place: { 1: null, 2: null, 3: null, 4: null }, picked: null };

export const ASSIGN_REASONS = {
  stopRunFirst: 'Stop the run first',
  unknown: 'There is no such skeleton.',
} as const;

export interface AssignResult { state: AssignState; reason: string | null }

const ok = (state: AssignState): AssignResult => ({ state, reason: null });
const refuse = (state: AssignState, reason: string): AssignResult => ({ state, reason });

export function isSkeletonId(v: unknown): v is SkeletonId {
  return v === 1 || v === 2 || v === 3 || v === 4;
}

/** Puts a skeleton on a window (moving it off any other). Ends a pick. */
export function assign(s: AssignState, id: SkeletonId, area: AreaId, runAreas: readonly AreaId[] = []): AssignResult {
  if (!isSkeletonId(id) || !AREAS.some((a) => a.id === area)) return refuse(s, ASSIGN_REASONS.unknown);
  const from = s.place[id];
  if (from === area) return s.picked === null ? ok(s) : ok({ ...s, picked: null });
  if (from && runAreas.includes(from) && countOn(s, from) === 1) return refuse(s, ASSIGN_REASONS.stopRunFirst);
  return ok({ place: { ...s.place, [id]: area }, picked: null });
}

/** Sends a skeleton back to the bottom centre. Refused while the run covers its window and it is the last one there. */
export function sendBack(s: AssignState, id: SkeletonId, runAreas: readonly AreaId[] = []): AssignResult {
  if (!isSkeletonId(id)) return refuse(s, ASSIGN_REASONS.unknown);
  const from = s.place[id];
  if (from === null) return s.picked === null ? ok(s) : ok({ ...s, picked: null });
  if (runAreas.includes(from) && countOn(s, from) === 1) return refuse(s, ASSIGN_REASONS.stopRunFirst);
  return ok({ place: { ...s.place, [id]: null }, picked: null });
}

export function pick(s: AssignState, id: SkeletonId): AssignState {
  if (!isSkeletonId(id)) return s;
  return s.picked === id ? { ...s, picked: null } : { ...s, picked: id };
}

export function cancelPick(s: AssignState): AssignState {
  return s.picked === null ? s : { ...s, picked: null };
}

export function countOn(s: AssignState, area: AreaId): number {
  return SKELETON_IDS.filter((id) => s.place[id] === area).length;
}

/** Windows with at least one skeleton, in window order. */
export function litAreas(s: AssignState): AreaId[] {
  return AREAS.map((a) => a.id).filter((a) => countOn(s, a) > 0);
}

/** The skeletons on one window, in id order (their sill slot order). */
export function onWindow(s: AssignState, area: AreaId): SkeletonId[] {
  return SKELETON_IDS.filter((id) => s.place[id] === area);
}
