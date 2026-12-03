// @node: F17.9
// The Screen 4 effect that takes the 3D kit Loading A prepared and starts the scene in the host, written as a plain
// function (no React) so tests can drive its lifecycle. Ownership of the kit:
//   - before it is taken, the kit lives in crewPrep's slot;
//   - once taken, it is this effect's until createCrewScene returns, then the scene's (its dispose frees it);
//   - if the scene cannot start (no skeletons, a throw), the effect frees the kit it took;
//   - if the screen goes away before the kit is taken, the release waits one task, so React StrictMode's second run
//     of the effect can still take it; with no Screen 4 left by then, the kit is freed.
// Until the scene runs, and whenever it cannot, the skeletons are the skull buttons of the tray.
import type { CrewKit } from '../../three/crewPrep';
import type { CrewSceneHandle, CrewSceneOptions } from '../../three/crewScene';

export interface CrewSceneModules {
  createCrewScene(host: HTMLElement, kit: CrewKit, opts: CrewSceneOptions): CrewSceneHandle;
  takeCrewKit(): CrewKit | null;
  disposeCrewKit(kit: CrewKit): void;
  releaseCrewKit(): void;
}

export interface CrewSceneDeps {
  /** The two lazy chunks (three.js stays out of the main bundle). */
  load(): Promise<CrewSceneModules>;
  /** The scene options for this host; `onLost` is the effect's own. */
  options(host: HTMLElement, onLost: (why: string) => void): CrewSceneOptions;
  /** The emergence plays once per arrival: called once the scene runs. */
  started(): void;
  log(message: string): void;
}

/** Screen 4 effects mounted right now (StrictMode mounts, unmounts and mounts again). */
let live = 0;

export function startCrewSceneEffect(host: HTMLElement, setMode: (m: 'tray' | '3d') => void, deps: CrewSceneDeps): () => void {
  live++;
  let handle: CrewSceneHandle | null = null;
  let gone = false;
  void (async () => {
    let mods: CrewSceneModules | null = null;
    let kit: CrewKit | null = null;
    try {
      mods = await deps.load();
      if (gone) return; // the cleanup below frees the untaken kit
      kit = mods.takeCrewKit();
      if (!kit?.skeletons) {
        if (kit) mods.disposeCrewKit(kit);
        kit = null;
        deps.log('the 3D skeletons are not loaded; Screen 4 uses the skull buttons.');
        return;
      }
      handle = mods.createCrewScene(host, kit, deps.options(host, (why) => {
        deps.log(`${why}; Screen 4 uses the skull buttons.`);
        handle?.dispose();
        handle = null;
        if (!gone) setMode('tray');
      }));
      kit = null; // the scene owns it now
      deps.started();
      setMode('3d');
    } catch (err) {
      deps.log(`the 3D scene could not start (${err instanceof Error ? err.message : 'unknown'}); Screen 4 uses the skull buttons.`);
      handle?.dispose();
      handle = null;
      if (kit && mods) mods.disposeCrewKit(kit);
    }
  })();
  return () => {
    gone = true;
    live--;
    handle?.dispose();
    handle = null;
    setTimeout(() => {
      if (live > 0) return;
      deps.load().then((m) => m.releaseCrewKit(), (err: unknown) => deps.log(`the 3D kit could not be freed (${err instanceof Error ? err.message : 'unknown'})`));
    }, 0);
  };
}
