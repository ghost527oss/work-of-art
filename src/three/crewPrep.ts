// @node: F17.7
// The Screen 4 and Screen 5 3D kits, filled step by step by the loading screens' parts and then handed to the screen.
// Screen 4 (Loading A):
//   Portal -> Skeleton model -> Skeleton moves (General rig) -> Walk and jump moves (Movement rig) -> Spider and fur
//   -> 3D shaders (every material and the bloom pass compiled ahead with the shared renderer, nothing drawn).
// Each part does real work and is "done" only when its thing is in memory. A part that fails is skipped by the
// preloader with its reason, and the screen uses its fallback. Only ONE kit exists: Screen 4 takes it (and then owns
// and disposes it); a kit nobody took is freed by releaseCrewKit (Back on the loading screen, or another screen).
// Loaded only through dynamic import(), so three.js stays out of the main bundle.
import { Group, PerspectiveCamera, Scene, TextureLoader, LoadingManager, SRGBColorSpace, type AnimationClip, type Material, type Object3D, type Texture } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SCREEN4_ASSETS } from '../config/screen4Limits';
import { createBloom, type BloomHandle } from './bloomControl';
import { buildSkeletonKit, type SkeletonKit } from './crewKit';
import { CREW_TONE_MAPPING, makeCrewLights } from './crewLights';
import { createFlameField } from './flameField';
import { buildPortalKit, type PortalKit } from './portalKit';
import { peekRenderer } from './sharedRenderer';
import { buildSpiderKit, type SpiderKit } from './spiderKit';
import { onReleaseScreen } from './scenePrep';

const BASE = import.meta.env.BASE_URL;
const url = (p: string) => `${BASE}${p}`;
export const SKELETON_URL = url(SCREEN4_ASSETS.skeleton);
export const GENERAL_RIG_URL = url(SCREEN4_ASSETS.generalRig);
export const MOVEMENT_RIG_URL = url(SCREEN4_ASSETS.movementRig);
/** A 1 x 1 picture the FBX loader is pointed at instead of any file the model names (the fur is loaded separately). */
export const BLANK_IMAGE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/%3E";

/** The FBX loader's URL modifier: any picture the model names becomes the blank image; other URLs pass through. */
export function fbxTextureUrl(u: string): string {
  return /\.(png|jpe?g|tga|bmp|gif|dds|psd)$/i.test(u) ? BLANK_IMAGE : u;
}

export interface CrewKit {
  portal: PortalKit | null;
  skeletonModel: Object3D | null;
  rigs: Array<{ scene: Object3D; animations: AnimationClip[] }>;
  skeletons: SkeletonKit | null;
  spiders: SpiderKit | null;
  /** Screen 4's always-on Unreal Bloom (null on Screen 5, or if it could not be made: the screen then draws directly). */
  bloom: BloomHandle | null;
  /** The scene and camera the bloom was prepared with (the screen draws into them). */
  scene: Scene;
  camera: PerspectiveCamera;
}

/**
 * @node: F17.12 One kit slot per 3D screen: Screen 4 (portal, skeletons with walk and jump moves, spiders, bloom) and
 * Screen 5 (skeletons with the fight moves of the General rig, the spider; no portal, no bloom). Loading A fills the
 * first, Loading B the second; the screen takes its kit, and a kit nobody took is freed when its screen is released.
 */
export type KitScreen = 4 | 5;
const slots: Record<KitScreen, CrewKit | null> = { 4: null, 5: null };
/** Rig files each screen's skeleton kit is built from (Phase 5: Screen 5 also needs the Movement rig, so a skeleton can run out to a spider). */
const RIGS_NEEDED: Record<KitScreen, number> = { 4: 2, 5: 2 };

// Leaving for another screen, or Back on a loading screen, frees a kit nobody took.
onReleaseScreen(4, () => releaseCrewKit(4));
onReleaseScreen(5, () => releaseCrewKit(5));

function kit(screen: KitScreen): CrewKit {
  slots[screen] ??= { portal: null, skeletonModel: null, rigs: [], skeletons: null, spiders: null, bloom: null, scene: new Scene(), camera: new PerspectiveCamera(30, 16 / 9, 1, 20000) };
  return slots[screen]!;
}

async function bytes(u: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(u, { signal, cache: 'force-cache' });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.arrayBuffer();
}

async function gltf(u: string, signal: AbortSignal): Promise<GLTF> {
  const data = await bytes(u, signal);
  return new GLTFLoader().parseAsync(data, u.slice(0, u.lastIndexOf('/') + 1));
}

/** The glTF material index of a material (a vertex-colour clone keeps its source's association). */
function materialIndexOf(g: GLTF): (m: Material) => number | undefined {
  return (m) => (g.parser.associations.get(m) as { materials?: number } | undefined)?.materials;
}

export async function loadPortal(signal: AbortSignal): Promise<void> {
  const k = kit(4);
  if (k.portal) return;
  const g = await gltf(url(SCREEN4_ASSETS.portal), signal);
  k.portal = buildPortalKit(g.scene, materialIndexOf(g));
}

export async function loadSkeletonModel(signal: AbortSignal, screen: KitScreen = 4): Promise<void> {
  const k = kit(screen);
  if (k.skeletonModel || k.skeletons) return;
  k.skeletonModel = (await gltf(SKELETON_URL, signal)).scene;
}

export async function loadRig(which: 'general' | 'movement', signal: AbortSignal, screen: KitScreen = 4): Promise<void> {
  const k = kit(screen);
  if (k.skeletons) return;
  const g = await gltf(which === 'general' ? GENERAL_RIG_URL : MOVEMENT_RIG_URL, signal);
  k.rigs.push({ scene: g.scene, animations: g.animations });
  // With the screen's rigs read, build the four-copy kit now (the rigs' meshes are disposed inside).
  if (k.skeletonModel && k.rigs.length >= RIGS_NEEDED[screen]) {
    k.skeletons = buildSkeletonKit(k.skeletonModel, k.rigs);
    k.rigs = [];
    k.skeletonModel = null;
  }
}

export async function loadSpider(signal: AbortSignal, screen: KitScreen = 4): Promise<void> {
  const k = kit(screen);
  if (k.spiders) return;
  const [data, fur] = await Promise.all([
    bytes(url(SCREEN4_ASSETS.spider), signal),
    new TextureLoader().loadAsync(url(SCREEN4_ASSETS.spiderFur)).then((t: Texture) => { t.colorSpace = SRGBColorSpace; t.anisotropy = 2; return t; }),
  ]);
  if (signal.aborted) { fur.dispose(); throw new DOMException('stopped', 'AbortError'); }
  const manager = new LoadingManager();
  manager.setURLModifier(fbxTextureUrl);
  const fbx = new FBXLoader(manager).parse(data, url(SCREEN4_ASSETS.spiderFolder));
  k.spiders = buildSpiderKit(fbx, fbx.animations, fur);
}

/**
 * Every material of the kit and the bloom pass, compiled with the shared renderer under Screen 4's lights and tone
 * mapping (so the programs match what Screen 4 draws). Nothing is drawn on screen.
 */
export async function compileKit(signal: AbortSignal, screen: KitScreen = 4): Promise<void> {
  const k = kit(screen);
  const renderer = peekRenderer();
  if (!renderer) throw new Error('there is no 3D renderer here');
  const parts: Object3D[] = [];
  if (k.portal) parts.push(k.portal.group);
  const sk = k.skeletons?.make();
  if (sk) parts.push(sk.holder);
  const sp = k.spiders?.make(false);
  if (sp) parts.push(sp.holder);
  const flames = createFlameField(1);
  parts.push(flames.mesh);
  const lights = makeCrewLights({ lava: screen === 4 });
  parts.push(...lights.all);
  // The parts stand in the kit's own scene (the one the screen and the bloom draw) only while compiling.
  const holder = new Group();
  for (const p of parts) holder.add(p);
  k.scene.add(holder);
  try {
    // compileAsync builds the programs synchronously, so the Loading screen's own tone mapping is back at once.
    const toneMapping = renderer.toneMapping;
    renderer.toneMapping = CREW_TONE_MAPPING;
    let ready: Promise<unknown>;
    try { ready = renderer.compileAsync(k.scene, k.camera); } finally { renderer.toneMapping = toneMapping; }
    await ready;
    if (signal.aborted) return;
    // The bloom shaders (Screen 4 only): one 64 x 64 frame into the composer's own target (never on screen).
    if (screen === 4 && !k.bloom) {
      k.bloom = createBloom(renderer, k.scene, k.camera);
      k.bloom.warm();
    }
  } finally {
    k.scene.remove(holder);
    holder.clear(); // the parts go back to the kit untouched; the extra copies are freed with the kit
    flames.dispose();
    lights.dispose();
  }
}

/** The screen takes its kit (and from then on owns and disposes it). */
export function takeCrewKit(screen: KitScreen = 4): CrewKit | null {
  const k = slots[screen];
  slots[screen] = null;
  return k;
}

/** Frees the kit nobody took. */
export function releaseCrewKit(screen: KitScreen = 4): void {
  const k = slots[screen];
  slots[screen] = null;
  if (k) disposeCrewKit(k);
}

export function disposeCrewKit(k: CrewKit): void {
  k.portal?.dispose();
  k.skeletons?.dispose();
  k.spiders?.dispose();
  k.bloom?.dispose();
  for (const r of k.rigs) r.scene.clear();
  k.scene.clear();
}
