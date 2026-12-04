// @node: F3.2
// @node: F17.1 (the loading view between screens: Loading A before Screen 4, Loading B before Screen 5)
// Pure screen navigation for the Studio: Screen 3 (studio), Screen 4 (skeleton), and
// Screen 5 (domain, with one of four areas). The view is plain data so a later sub-phase
// can save it as it is. A move that is not allowed returns the SAME object.
// F17.1: a heavy screen is reached through `loading` ({ to, from }); the existing moves keep their
// results and `viaLoading` wraps them. A loading view is saved as its target (`savedScreenOf`).
// Imports nothing from React, the engine, or the stores.

export type AreaId = 'frontend' | 'backend' | 'security' | 'api_data';

export const AREAS: ReadonlyArray<{ id: AreaId; label: string }> = [
  { id: 'frontend', label: 'Frontend' },
  { id: 'backend', label: 'Backend' },
  { id: 'security', label: 'Security' },
  { id: 'api_data', label: 'APIs & Data' },
];

export type StudioView = { screen: 'studio' };
/**
 * @node: F17.13 `victory`: the windows won on Screen 5, for Screen 4 to play their victory once on arrival
 * (`consumeVictory` clears it). Memory only: the session record saves just `{ screen: 'skeleton' }`.
 */
export type SkeletonView = { screen: 'skeleton'; victory?: readonly AreaId[] };
export type DomainView = { screen: 'domain'; area: AreaId };
/** A screen that is reached through a loading screen. */
export type LoadTarget = SkeletonView | DomainView;
/** Loading A (to Screen 4) or Loading B (to Screen 5); `from` is where Back returns to. */
export type LoadingView = { screen: 'loading'; to: LoadTarget; from: StudioView | SkeletonView | DomainView };

export type ShellView = StudioView | SkeletonView | DomainView | LoadingView;

export const INITIAL_VIEW: ShellView = { screen: 'studio' };

export function isAreaId(value: unknown): value is AreaId {
  return AREAS.some((a) => a.id === value);
}

export function areaLabel(area: AreaId): string {
  return AREAS.find((a) => a.id === area)?.label ?? area;
}

/** Allowed from the Studio screen only. */
export function openSkeleton(view: ShellView): ShellView {
  return view.screen === 'studio' ? { screen: 'skeleton' } : view;
}

/** Allowed from Skeleton Crew or from another domain screen. */
export function openDomain(view: ShellView, area: AreaId): ShellView {
  if (view.screen === 'studio' || view.screen === 'loading' || !isAreaId(area)) return view;
  if (view.screen === 'domain' && view.area === area) return view;
  return { screen: 'domain', area };
}

/** Allowed from a domain screen only. `victory` (F17.13): the windows just won there, for Screen 4 to play. */
export function backToSkeleton(view: ShellView, victory?: readonly AreaId[]): ShellView {
  if (view.screen !== 'domain') return view;
  const won = victory ? AREAS.map((a) => a.id).filter((a) => victory.includes(a)) : [];
  return won.length > 0 ? { screen: 'skeleton', victory: won } : { screen: 'skeleton' };
}

/** @node: F17.13 Screen 4 has taken the victory: drop it, so nothing replays it. The same object when there is none. */
export function consumeVictory(view: ShellView): ShellView {
  return view.screen === 'skeleton' && view.victory ? { screen: 'skeleton' } : view;
}

/** @node: F17.13 The windows Screen 4 should play a victory for on arrival (none while loading or elsewhere). */
export function victoryOf(view: ShellView): readonly AreaId[] {
  return view.screen === 'skeleton' ? view.victory ?? [] : [];
}

/** Allowed from Skeleton Crew, a domain screen, and a loading screen (which it cancels). */
export function backToStudio(view: ShellView): ShellView {
  return view.screen === 'studio' ? view : INITIAL_VIEW;
}

/**
 * Puts the loading screen between `from` and `next` when `next` is Screen 4 or Screen 5.
 * Returns `from` itself when the move was not allowed (`next === from`).
 */
export function viaLoading(from: ShellView, next: ShellView): ShellView {
  if (next === from || from.screen === 'loading') return from;
  if (next.screen === 'skeleton' || next.screen === 'domain') return { screen: 'loading', to: next, from };
  return next;
}

/** The loading screen finished: show its target. */
export function loadingDone(view: ShellView): ShellView {
  return view.screen === 'loading' ? view.to : view;
}

/** Back on the loading screen: return to where the user came from. */
export function loadingBack(view: ShellView): ShellView {
  return view.screen === 'loading' ? view.from : view;
}

/** The screen a session record saves: a loading view is saved as its target. */
export function savedScreenOf(view: ShellView): StudioView | SkeletonView | DomainView {
  return view.screen === 'loading' ? view.to : view;
}

/** Keeps the view while the Studio is shown, and returns the initial view otherwise. */
export function viewWhenStudio(view: ShellView, isStudio: boolean): ShellView {
  if (isStudio) return view;
  return view.screen === 'studio' ? view : INITIAL_VIEW;
}

/** The toolbar is shown on the Studio screen only. */
export function toolbarVisible(view: ShellView): boolean {
  return view.screen === 'studio';
}
