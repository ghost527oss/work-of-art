// @node: F3.2
// @node: F17.1 (Screen 4 and Screen 5 are reached through the loading screen; a restored Screen 4 or 5 too)
// The screen store (plain data, NOT saved in 2A), its selector hook, the actions, and the
// effect that returns to the Studio screen whenever the experience leaves `studio`.
import { useEffect, useSyncExternalStore } from 'react';
import { createStore, useStudioStore, type Store } from '../store/useStudioStore';
import {
  INITIAL_VIEW,
  backToSkeleton,
  backToStudio,
  consumeVictory,
  loadingBack,
  loadingDone,
  openDomain,
  openSkeleton,
  viaLoading,
  viewWhenStudio,
  type AreaId,
  type ShellView,
} from '../store/shellView';

export const shellStore: Store<ShellView> = createStore<ShellView>(INITIAL_VIEW);

export function useShellView(): ShellView {
  return useSyncExternalStore(shellStore.subscribe, shellStore.getState, shellStore.getState);
}

export const shellActions = {
  openSkeleton: (): void => shellStore.update((v) => viaLoading(v, openSkeleton(v))),
  openDomain: (area: AreaId): void => shellStore.update((v) => viaLoading(v, openDomain(v, area))),
  /** @node: F17.13 `victory`: the windows won on Screen 5 (Screen 4 plays them once, then calls consumeVictory). */
  backToSkeleton: (victory?: readonly AreaId[]): void => shellStore.update((v) => viaLoading(v, backToSkeleton(v, victory))),
  consumeVictory: (): void => shellStore.update(consumeVictory),
  backToStudio: (): void => shellStore.update(backToStudio),
  /** The loading screen faded to black: show its target screen. */
  loadingDone: (): void => shellStore.update(loadingDone),
  /** Back on the loading screen. */
  loadingBack: (): void => shellStore.update(loadingBack),
  /** A session restore set Screen 4 or 5 directly: show its loading screen first (Back then returns to Screen 3). */
  loadRestored: (): void => shellStore.update((v) => viaLoading(INITIAL_VIEW, v)),
  reset: (): void => shellStore.setState(INITIAL_VIEW),
};

/** Call once near the root. Sets the view back to Screen 3 whenever the experience is not `studio`. */
export function useShellReset(): void {
  const isStudio = useStudioStore((s) => s.experience === 'studio');
  useEffect(() => {
    shellStore.update((v) => viewWhenStudio(v, isStudio));
  }, [isStudio]);
}
