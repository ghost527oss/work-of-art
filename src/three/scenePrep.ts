// @node: F1.7
// @node: F17.2 (Screen 4's pictures are prepared by Loading A; Screen 5 adds its parts in F17.11 and F17.12)
// @node: F17.11 (the Screen 5 code part)
// @node: F17.3 (`task` parts: real work that is not a download, such as loading a screen's code chunk)
// @node: F17.7 (Screen 4's 3D kit parts; releaseScreen also frees what a screen's own loaders hold)
// Phase 4: staged preparation of the next screens' heavy parts (3D models, textures, images),
// so a later screen opens without a long freeze and a 4 GB laptop never holds every screen's
// parts at once.
// Levels per part:
//   1. fetched  - downloaded into the browser's HTTP cache (cheap: no decoded memory kept)
//   2. decoded  - image -> ImageBitmap, model -> parsed glTF, held for the screen that uses it
//   3. compiled - a model's shaders prepared ahead with renderer.compileAsync (needs WebGL)
// Memory rule: only the NEXT screen is decoded and compiled; screens further away are at
// most fetched (prefetchScreen). Screen 2 prepares Screen 3; Screen 3 will prepare Screen 4,
// and so on (those screens add their parts to PREP_PARTS when they are built).
// Never blocks: each part has PART_TIMEOUT_MS; a failure or timeout marks it skipped with a
// reason and preparation goes on. Progress is reported as real counts only.
// This file imports nothing from three.js at load time; loaders are imported only when a
// model part exists.

import { SCREEN4_ASSETS } from '../config/screen4Limits';

export type PrepScreen = 3 | 4 | 5;
export type PrepKind = 'model' | 'image' | 'task';

export interface PrepPart {
  id: string;
  screen: PrepScreen;
  kind: PrepKind;
  url: string;
  /** Plain words for the progress list, e.g. "Spider model". */
  label: string;
  /** `task` parts only: the work itself. It keeps its own result; nothing is cached here. Must honour `signal`. */
  run?(signal: AbortSignal): Promise<void>;
}

export type PartStatus = 'pending' | 'active' | 'done' | 'skipped';

export interface PartView {
  id: string;
  label: string;
  status: PartStatus;
  /** Why a part was skipped, in plain words. */
  reason?: string;
}

export interface PrepView {
  status: 'pending' | 'active' | 'done';
  done: number;
  total: number;
  skipped: number;
  parts: PartView[];
}

/**
 * The parts each screen needs, in the order they are prepared. Screen 3 (@node: F16.3): the
 * sitting skeleton model (decoded and compiled ahead), then the ground and lava pictures
 * (warmed into the HTTP cache; Screen 3 closes their decoded copies when it opens).
 */
const ASSET3 = `${import.meta.env.BASE_URL}asset/screen3/`;
const BASE = import.meta.env.BASE_URL;
export const PREP_PARTS: readonly PrepPart[] = [
  { id: 's3-skeleton', screen: 3, kind: 'model', url: `${ASSET3}Skeleton_Warrior.glb`, label: 'Skeleton model' },
  { id: 's3-ground', screen: 3, kind: 'image', url: `${ASSET3}pumpkin-ground.png`, label: 'Ground and pumpkin picture' },
  { id: 's3-lava', screen: 3, kind: 'image', url: `${ASSET3}lava-header.jpg`, label: 'Lava bar picture' },
  // Screen 4 (@node: F17.2): its pictures, decoded by Loading A and closed again once Screen 4 shows them from the cache.
  // Later tasks add the Screen 4 code, window data, preview card, portal, skeletons, spider and shaders.
  { id: 's4-bg', screen: 4, kind: 'image', url: `${BASE}${SCREEN4_ASSETS.background}`, label: 'Screen 4 background' },
  { id: 's4-window', screen: 4, kind: 'image', url: `${BASE}${SCREEN4_ASSETS.windowFrame}`, label: 'Window frame picture' },
  // @node: F17.3 The Screen 4 code chunk, so the screen shows at once after the fade.
  { id: 's4-code', screen: 4, kind: 'task', url: 'task:s4-code', label: 'Screen 4 code', run: async () => { await import('../components/screen4/Screen4'); } },
  // @node: F17.4 The windows' bug counts and Security matches, computed before the screen shows.
  { id: 's4-data', screen: 4, kind: 'task', url: 'task:s4-data', label: 'Window data', run: async () => { (await import('../components/screen4/windowData')).prepareWindowData(); } },
  // @node: F17.5 The still start page for the preview card, built once.
  { id: 's4-card', screen: 4, kind: 'task', url: 'task:s4-card', label: 'Preview card', run: async () => {
    const [{ previewCardFor }, { studioStore }] = await Promise.all([import('../preview/previewCard'), import('../store/useStudioStore')]);
    previewCardFor(studioStore.getState());
  } },
  // @node: F17.7 The 3D kit, one real step at a time (crewPrep.ts holds the result until Screen 4 takes it).
  { id: 's4-portal', screen: 4, kind: 'task', url: 'task:s4-portal', label: 'Portal', run: async (s) => { await (await import('./crewPrep')).loadPortal(s); } },
  { id: 's4-skeleton', screen: 4, kind: 'task', url: 'task:s4-skeleton', label: 'Skeleton model', run: async (s) => { await (await import('./crewPrep')).loadSkeletonModel(s); } },
  { id: 's4-moves', screen: 4, kind: 'task', url: 'task:s4-moves', label: 'Skeleton moves', run: async (s) => { await (await import('./crewPrep')).loadRig('general', s); } },
  { id: 's4-walk', screen: 4, kind: 'task', url: 'task:s4-walk', label: 'Walk and jump moves', run: async (s) => { await (await import('./crewPrep')).loadRig('movement', s); } },
  { id: 's4-spider', screen: 4, kind: 'task', url: 'task:s4-spider', label: 'Spider and fur', run: async (s) => { await (await import('./crewPrep')).loadSpider(s); } },
  { id: 's4-shaders', screen: 4, kind: 'task', url: 'task:s4-shaders', label: '3D shaders', run: async (s) => { await (await import('./crewPrep')).compileKit(s); } },
  // @node: F17.11 Screen 5's code chunk (Loading B); the fight kit parts come with F17.12.
  { id: 's5-code', screen: 5, kind: 'task', url: 'task:s5-code', label: 'Screen 5 code', run: async () => { await import('../components/screen5/Screen5'); } },
  // @node: F17.12 The fight kit (crewPrep's Screen 5 slot): the skeletons with the General rig's fight moves, the spider.
  { id: 's5-skeleton', screen: 5, kind: 'task', url: 'task:s5-skeleton', label: 'Skeleton model', run: async (s) => { await (await import('./crewPrep')).loadSkeletonModel(s, 5); } },
  { id: 's5-moves', screen: 5, kind: 'task', url: 'task:s5-moves', label: 'Fight moves', run: async (s) => { await (await import('./crewPrep')).loadRig('general', s, 5); } },
  { id: 's5-walk', screen: 5, kind: 'task', url: 'task:s5-walk', label: 'Run moves', run: async (s) => { await (await import('./crewPrep')).loadRig('movement', s, 5); } },
  { id: 's5-spider', screen: 5, kind: 'task', url: 'task:s5-spider', label: 'Spider and fur', run: async (s) => { await (await import('./crewPrep')).loadSpider(s, 5); } },
  { id: 's5-shaders', screen: 5, kind: 'task', url: 'task:s5-shaders', label: '3D shaders', run: async (s) => { await (await import('./crewPrep')).compileKit(s, 5); } },
];

/** Screen 3 opened: close the decoded copies of its pictures (the page shows them from the cache). */
export function releasePictures(screen: PrepScreen): void {
  for (const part of partsFor(screen)) {
    if (part.kind !== 'image') continue;
    const d = decoded.get(part.url);
    if (d?.kind === 'image') d.bitmap.close();
    decoded.delete(part.url);
  }
}

export const PART_TIMEOUT_MS = 10_000;

type Decoded = { kind: 'image'; bitmap: ImageBitmap } | { kind: 'model'; gltf: unknown };

const decoded = new Map<string, Decoded>();

export function partsFor(screen: PrepScreen, list: readonly PrepPart[] = PREP_PARTS): PrepPart[] {
  return list.filter((p) => p.screen === screen);
}

function viewOf(parts: readonly PrepPart[], status: Map<string, PartView>): PrepView {
  const views = parts.map((p) => status.get(p.id) ?? { id: p.id, label: p.label, status: 'pending' as const });
  const done = views.filter((v) => v.status === 'done' || v.status === 'skipped').length;
  const skipped = views.filter((v) => v.status === 'skipped').length;
  return { status: done === parts.length ? 'done' : done > 0 || views.some((v) => v.status === 'active') ? 'active' : 'pending', done, total: parts.length, skipped, parts: views };
}

/** Rejects after `ms` (or when `signal` aborts) unless `work` settles first. */
function withTimeout<T>(work: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  const ctl = new AbortController();
  const onOuter = () => ctl.abort();
  outer?.addEventListener('abort', onOuter, { once: true });
  let timer = 0;
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      ctl.abort();
      reject(new Error(`took longer than ${Math.round(ms / 1000)} s`));
    }, ms);
  });
  return Promise.race([work(ctl.signal), timeout]).finally(() => {
    window.clearTimeout(timer);
    outer?.removeEventListener('abort', onOuter);
  });
}

async function fetchBytes(url: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { signal, cache: 'force-cache' });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.arrayBuffer();
}

async function decodePart(part: PrepPart, bytes: ArrayBuffer): Promise<Decoded> {
  if (part.kind === 'image') {
    const bitmap = await createImageBitmap(new Blob([bytes]));
    return { kind: 'image', bitmap };
  }
  const [{ GLTFLoader }, { peekRenderer }, three] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('./sharedRenderer'),
    import('three'),
  ]);
  const base = part.url.slice(0, part.url.lastIndexOf('/') + 1);
  const gltf = await new GLTFLoader().parseAsync(bytes, base);
  // Prepare the shaders now so the first frame on the next screen does not stall. Skipped
  // quietly when no WebGL renderer exists (that screen shows its plain fallback anyway).
  const renderer = peekRenderer();
  if (renderer) {
    const cam = new three.PerspectiveCamera();
    await renderer.compileAsync(gltf.scene, cam);
  }
  return { kind: 'model', gltf };
}

function reasonOf(err: unknown): string {
  if (err instanceof DOMException && err.name === 'AbortError') return 'stopped';
  if (err instanceof Error && err.message) return err.message;
  return 'it could not be loaded';
}

/**
 * Fetch, decode and compile every part of `screen`, one at a time (so peak memory stays one
 * part above what is kept). Resolves with the final view; never rejects.
 */
export async function prepareScreen(
  screen: PrepScreen,
  opts: { onUpdate?(view: PrepView): void; signal?: AbortSignal; list?: readonly PrepPart[]; timeoutMs?: number } = {},
): Promise<PrepView> {
  const parts = partsFor(screen, opts.list);
  const status = new Map<string, PartView>();
  const emit = () => opts.onUpdate?.(viewOf(parts, status));
  emit();
  for (const part of parts) {
    if (opts.signal?.aborted) break;
    if (part.kind !== 'task' && decoded.has(part.url)) {
      status.set(part.id, { id: part.id, label: part.label, status: 'done' });
      emit();
      continue;
    }
    status.set(part.id, { id: part.id, label: part.label, status: 'active' });
    emit();
    try {
      if (part.kind === 'task') {
        const run = part.run;
        if (!run) throw new Error('it has nothing to do');
        await withTimeout((signal) => run(signal), opts.timeoutMs ?? PART_TIMEOUT_MS, opts.signal);
      } else {
        const d = await withTimeout(async (signal) => decodePart(part, await fetchBytes(part.url, signal)), opts.timeoutMs ?? PART_TIMEOUT_MS, opts.signal);
        decoded.set(part.url, d);
      }
      status.set(part.id, { id: part.id, label: part.label, status: 'done' });
    } catch (err) {
      status.set(part.id, { id: part.id, label: part.label, status: 'skipped', reason: reasonOf(err) });
    }
    emit();
  }
  return viewOf(parts, status);
}

/** Level 1 only: download a later screen's parts into the HTTP cache, nothing decoded. */
export async function prefetchScreen(screen: PrepScreen, signal?: AbortSignal, list?: readonly PrepPart[]): Promise<void> {
  for (const part of partsFor(screen, list)) {
    if (signal?.aborted) return;
    if (part.kind === 'task') continue; // nothing to download
    try {
      await withTimeout((s) => fetchBytes(part.url, s), PART_TIMEOUT_MS, signal);
    } catch {
      // A later screen retries the part when it needs it.
    }
  }
}

/** Hand a decoded part to the screen that uses it (it then owns and disposes it). */
export function takeDecoded(url: string): Decoded | undefined {
  const d = decoded.get(url);
  decoded.delete(url);
  return d;
}

const releasers = new Map<PrepScreen, Set<() => void>>();

/** A screen's own loaders (for example the Screen 4 3D kit) register what releaseScreen must also free. */
export function onReleaseScreen(screen: PrepScreen, fn: () => void): () => void {
  const set = releasers.get(screen) ?? new Set();
  set.add(fn);
  releasers.set(screen, set);
  return () => { set.delete(fn); };
}

/** Free every decoded part of a screen that is no longer next (bitmaps are closed). */
export function releaseScreen(screen: PrepScreen, list?: readonly PrepPart[]): void {
  for (const fn of releasers.get(screen) ?? []) fn();
  for (const part of partsFor(screen, list)) {
    const d = decoded.get(part.url);
    if (d?.kind === 'image') d.bitmap.close();
    decoded.delete(part.url);
  }
}
