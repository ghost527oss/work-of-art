// @node: F17.9
// The Screen 4 effect that takes the 3D kit Loading A prepared and starts the scene in the host, written as a plain
// function (no React) so tests can drive its lifecycle. Ownership of the kit:
//   - before it is taken, the kit lives in crewPrep's slot;
//   - once taken, it is this effect's until createCrewScene returns, then the scene's (its dispose frees it);
//   - if the scene cannot start (no skeletons, a throw), the effect frees the kit it took;
//   - if the screen goes away before the kit is taken, the release waits one task, so React StrictMode's second run
//     of the effect can still take it; with no Screen 4 left by then, the kit is freed. A run that took the kit never
//     releases the slot (it may hold the next visit's kit by then).
// Until the scene runs, and whenever it cannot, the skeletons are the skull buttons of the tray.
import type { CrewKit } from '../../three/crewPrep';
import type { CrewSceneHandle, CrewSceneOptions } from '../../three/crewScene';

/** @node: F17.12 The same ownership rules serve the Screen 5 fight scene (its own options and handle). */
export interface CrewSceneModules<O = CrewSceneOptions, H extends { dispose(): void } = CrewSceneHandle> {
  createCrewScene(host: HTMLElement, kit: CrewKit, opts: O): H;
  takeCrewKit(): CrewKit | null;
  disposeCrewKit(kit: CrewKit): void;
  releaseCrewKit(): void;
}

export interface CrewSceneDeps<O = CrewSceneOptions, H extends { dispose(): void } = CrewSceneHandle> {
  /** The two lazy chunks (three.js stays out of the main bundle). */
  load(): Promise<CrewSceneModules<O, H>>;
  /** The scene options for this host; `onLost` is the effect's own. */
  options(host: HTMLElement, onLost: (why: string) => void): O;
  /** Called once the scene runs (Screen 4: the emergence plays once per arrival). */
  started(): void;
  log(message: string): void;
  /** The running scene, or null when it ends (Screen 5 asks it for the victory). */
  onHandle?(handle: H | null): void;
  /** What the screen shows without 3D, for the log lines. Default: Screen 4's skull buttons. */
  fallback?: string;
  /** @node: F17.13 The scene could not start, or was lost: this visit has no 3D. */
  noScene?(): void;
}

/** Scene effects mounted right now, per kit (StrictMode mounts, unmounts and mounts again). */
const live = new Map<string, number>();

export function startCrewSceneEffect<O = CrewSceneOptions, H extends { dispose(): void } = CrewSceneHandle>(host: HTMLElement, setMode: (m: 'tray' | '3d') => void, deps: CrewSceneDeps<O, H>, slot = 'screen4'): () => void {
  live.set(slot, (live.get(slot) ?? 0) + 1);
  let handle: H | null = null;
  // Only a real change is reported: a run that never had a scene (StrictMode's first mount) says nothing.
  const setHandle = (h: H | null) => { if (h === handle) return; handle = h; deps.onHandle?.(h); };
  let gone = false;
  // Once this run took the kit, the slot may already hold the NEXT visit's kit (Loading B to another area), which a
  // late release must not free.
  let took = false;
  const fallback = deps.fallback ?? 'Screen 4 uses the skull buttons.';
  void (async () => {
    let mods: CrewSceneModules<O, H> | null = null;
    let kit: CrewKit | null = null;
    try {
      mods = await deps.load();
      if (gone) return; // the cleanup below frees the untaken kit
      kit = mods.takeCrewKit();
      took = true;
      if (!kit?.skeletons) {
        if (kit) mods.disposeCrewKit(kit);
        kit = null;
        deps.log(`the 3D skeletons are not loaded; ${fallback}`);
        deps.noScene?.();
        return;
      }
      setHandle(mods.createCrewScene(host, kit, deps.options(host, (why) => {
        deps.log(`${why}; ${fallback}`);
        handle?.dispose();
        setHandle(null);
        deps.noScene?.();
        if (!gone) setMode('tray');
      })));
      kit = null; // the scene owns it now
      deps.started();
      setMode('3d');
    } catch (err) {
      deps.log(`the 3D scene could not start (${err instanceof Error ? err.message : 'unknown'}); ${fallback}`);
      (handle as H | null)?.dispose(); // set through setHandle, which TypeScript cannot follow
      setHandle(null);
      if (kit && mods) mods.disposeCrewKit(kit);
      if (!gone) deps.noScene?.();
    }
  })();
  return () => {
    gone = true;
    live.set(slot, (live.get(slot) ?? 1) - 1);
    handle?.dispose();
    setHandle(null);
    if (took) return;
    setTimeout(() => {
      if ((live.get(slot) ?? 0) > 0) return;
      deps.load().then((m) => m.releaseCrewKit(), (err: unknown) => deps.log(`the 3D kit could not be freed (${err instanceof Error ? err.message : 'unknown'})`));
    }, 0);
  };
}
