// @node: F17.9
// The Screen 4 3D scene, drawn on the app's one shared WebGL canvas over the picture (the canvas takes no pointer
// events; the skeletons' DOM buttons sit on top). It shows:
//   - the volcanic portal at the bottom-left, under the preview box, its violet vortex turning (the portal viewer's
//     shader) with Unreal Bloom on the whole time, standing on a solid black floor;
//   - four skeletons: on the visit from Screen 3 they come out of the portal one after another (the stair and lava glow
//     spikes from 0.8 to 1.2 for a split second as each comes out); they wait at the bottom centre roaming a little and
//     looking around, and stand on the sill of the window they are placed on;
//   - burning spiders crawling along every window's sill (their number follows the bug count), and one large still
//     spider in the top-right corner.
// @node: F17.13 The victory on one window: its skeletons step out onto the sill's front lip, stand looking down, and
// jump down one after another (skeletonDirector.ts); as each lands, its share of that sill's spiders play `die`, their
// flames burn out over 0.3 s, and they shrink away. The screen sends each skeleton back as it lands (onVictoryLanded).
// Each window has its own spider slots, so one window clearing never moves the spiders on the others.
// Budget: at most 30 frames a second, pixel ratio at most 1.25 (the bloom follows it), nothing drawn while the tab is
// hidden, everything freed on dispose. A lost GPU context ends the scene and the screen falls back to skull buttons.
import { Box3, Group, LoopOnce, LoopRepeat, MathUtils, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type AnimationAction } from 'three';
import { SCREEN4_3D, SCREEN4_FRAMES, SCREEN4_WINDOWS } from '../config/screen4Limits';
import type { AreaId } from '../store/shellView';
import { sillOf } from '../components/screen4/windowModel';
import { disposeCrewKit, type CrewKit } from './crewPrep';
import type { SkeletonCopy } from './crewKit';
import { cameraDistance, FOV_DEG, pictureToWorld, project, skeletonBox, worldToPicture, type View } from './crewSceneLayout';
import { GROUND_FEET_Y } from '../components/screen4/crewSlots';
import { CREW_EXPOSURE, CREW_TONE_MAPPING, makeCrewLights } from './crewLights';
import { consoleBudgetLog, createBudgetCheck } from './budgetCheck';
import { createFlameField } from './flameField';
import { lavaGlow, pruneSpikes } from './lavaGlow';
import { PORTAL_PATH } from './portalKit';
import { acquireRenderer, type RendererLease } from './sharedRenderer';
import { initialStates, startVictory4, stepDirector, type Home, type PortalPath, type SkelState } from './skeletonDirector';
import type { SpiderCopy } from './spiderKit';
import { startCrawl, stepCrawl, type CrawlState, type Sill } from './spiderMotion';

const S3 = SCREEN4_3D;
const FRAME_MS = 1000 / S3.maxFps;
const SPIDER_Z = 46;

export interface CrewSceneOptions {
  emergeVisit: boolean;
  reduced: boolean;
  view(): View;
  homes(): Home[];
  drag(): { index: number; x: number; y: number } | null;
  /** The picked skeleton's index (0 to 3), or null. */
  picked(): number | null;
  spiders(): Record<AreaId, number>;
  /** Each skeleton's screen box for its DOM button (null while hidden). */
  onBox(index: number, box: { x: number; y: number; w: number; h: number } | null): void;
  onLost(why: string): void;
  /** @node: F17.13 A skeleton of a window victory landed on the ground (or left the victory another way). */
  onVictoryLanded?(index: number): void;
}

export interface CrewSceneHandle {
  canvas: HTMLCanvasElement;
  /** The renderer's numbers right now (draw calls, triangles, memory), for the budget check. */
  info(): { calls: number; triangles: number; geometries: number; textures: number; bloomOn: boolean; landed: number; victories: number; sillSpiders: Record<AreaId, number> };
  /** @node: F17.13 Play the victory on one window for these skeletons (indices 0 to 3, in jump order), each landing on `landX`. */
  victory(area: AreaId, skeletons: readonly number[], landX?: readonly number[]): void;
  dispose(): void;
}

interface Crawler { copy: SpiderCopy; crawl: CrawlState; area: AreaId; current: AnimationAction | null; dieAt: number }

/** Seconds a dying sill spider plays `die`, then shrinks; its flames burn out in the first 0.3 s (design 13.2). */
export const SILL_DIE = { dieS: 1.33, shrinkS: 0.4, flameOutS: 0.3 } as const;

/** Pure: how many of a sill's `alive` spiders die when one of its `pending` victory skeletons lands (the last takes the rest). */
export function spidersPerLanding(alive: number, pending: number): number {
  if (alive <= 0) return 0;
  return pending <= 1 ? alive : Math.ceil(alive / pending);
}

function pixelRatio(): number {
  const small = Math.min(window.innerWidth, window.innerHeight) < 560 || window.matchMedia('(pointer: coarse)').matches;
  return Math.min(window.devicePixelRatio || 1, small ? 1 : S3.maxPixelRatio);
}

/**
 * Starts the scene. On success the handle owns the kit (dispose frees it). If it throws, the lease it took is
 * released and the canvas removed; the kit stays the caller's to free.
 */
export function createCrewScene(host: HTMLElement, kit: CrewKit, opts: CrewSceneOptions): CrewSceneHandle {
  if (!kit.skeletons) throw new Error('the skeleton model is not loaded');
  let revoked = () => {};
  const lease = acquireRenderer('s4-canvas', () => revoked());
  try {
    return startScene(host, kit, opts, lease, (fn) => { revoked = fn; });
  } catch (err) {
    lease.release();
    throw err;
  }
}

function startScene(host: HTMLElement, kit: CrewKit, opts: CrewSceneOptions, lease: RendererLease, onRevoke: (fn: () => void) => void): CrewSceneHandle {
  const skeletons = kit.skeletons!;
  let disposed = false;
  let raf = 0;
  onRevoke(() => { if (!disposed) { stop(); opts.onLost('the 3D view was taken by another screen'); } });
  const { renderer, canvas } = lease;
  // A bloom prepared on a renderer that was since replaced (a lost context) would draw nothing: drop it.
  if (kit.bloom && kit.bloom.renderer !== renderer) kit.bloom.dispose();
  canvas.setAttribute('aria-hidden', 'true');
  renderer.toneMapping = CREW_TONE_MAPPING;
  renderer.toneMappingExposure = CREW_EXPOSURE;
  let dpr = pixelRatio();
  renderer.setPixelRatio(dpr);
  host.appendChild(canvas);
  const memoryBefore = { ...renderer.info.memory };

  const scene = kit.scene;
  const camera = kit.camera;
  camera.fov = FOV_DEG;
  const world = new Group();
  scene.add(world);

  // Lights: a soft sky fill, a warm key from the top-left, a cool rim from behind, the vortex's violet glow, a warm
  // fill in front of the portal, and the viewer's two lava lights (the same rig Loading A compiled the shaders with).
  const lights = makeCrewLights({ lava: true });
  const vortexLight = lights.vortex;
  const portalFill = lights.portalFill;
  world.add(...lights.all);

  // ---- the black floor (Phase 5 D2): far behind everything, from the ground band's top edge to the bottom of the screen ----
  const floorMat = new MeshBasicMaterial({ color: 0x000000 });
  const floor = new Mesh(new PlaneGeometry(1, 1), floorMat);
  floor.name = 'screen4-black-floor';
  floor.frustumCulled = false;
  floor.renderOrder = -1;
  // Not added to the scene: the full-bleed background paints its own floor, and a solid black band would show as a hard
  // bar across the bottom (hiding it with `visible = false` is not enough: the bloom pass still draws it). Kept so the
  // layout and dispose code below stay unchanged.

  // ---- the portal ----
  const portal = kit.portal;
  const portalHolder = new Group();
  if (portal) { portalHolder.add(portal.group); world.add(portalHolder); }
  let path: PortalPath | null = null;
  let portalK = 1;
  let lastGlow = Number.NaN;

  // ---- the skeletons ----
  const copies: SkeletonCopy[] = [];
  const current: Array<AnimationAction | null> = [];
  for (let i = 0; i < 4; i++) {
    const c = skeletons.make();
    c.holder.visible = false;
    world.add(c.holder);
    copies.push(c);
    current.push(null);
  }
  const states: SkelState[] = initialStates(opts.homes(), opts.emergeVisit, opts.reduced);
  let landed = 0;

  // ---- the spiders (eight slots per window) ----
  const crawlers = new Map<AreaId, Crawler[]>();
  const active: Crawler[] = [];
  /** Windows in a victory: the spiders they showed when it began stay until they have died. */
  const held = new Map<AreaId, { count: number; pending: number[] }>();
  const shownCount = new Map<AreaId, number>();
  const flames = createFlameField(SCREEN4_3D.spider.flamesPerSpider * 32);
  world.add(flames.mesh);
  let watcher: Group | null = null;
  if (kit.spiders) {
    const still = kit.spiders.makeStill();
    watcher = new Group();
    watcher.add(still.holder);
    world.add(watcher);
  }
  let spiderSig = '';

  let view = opts.view();
  const sills = new Map<AreaId, Sill>();

  function layout() {
    view = opts.view();
    const { w, h, map } = view;
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const d = cameraDistance(h);
    camera.aspect = w / Math.max(1, h);
    camera.position.set(0, 0, d);
    camera.near = Math.max(1, d - 2000);
    camera.far = d + 2000;
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    for (const wnd of SCREEN4_WINDOWS) sills.set(wnd.area, sillOf(wnd));
    if (portal) {
      const P = S3.portal;
      const k = (P.width * map.s) / portal.modelWidth;
      const at = pictureToWorld(view, P.cx, P.footY, -70);
      portalHolder.position.set(at.x, at.y, at.z);
      portalHolder.rotation.set(P.pitch, P.yaw, 0, 'XYZ');
      portalHolder.scale.setScalar(k);
      portalHolder.updateMatrixWorld(true);
      // Phase 5 fix pass: ground it. The holder's origin is not the model's lowest point (the rock and lava slab hangs below
      // it), so the measured base was 42 units under the origin and ran off the bottom of the screen. Measure the scaled
      // model and lift it until its lowest point, at its nearest depth, shows on the same screen line as the waiting
      // skeletons' feet (the ground band's line, GROUND_FEET_Y), so its base and their feet share one ground.
      const box = new Box3().setFromObject(portalHolder);
      if (!box.isEmpty()) {
        const feetWorld = pictureToWorld(view, P.cx, GROUND_FEET_Y, 40);
        const footOnScreen = project(view, 0, feetWorld.y, 40).y;
        const nearK = project(view, 0, 0, box.max.z).k;
        portalHolder.position.y += (view.h / 2 - footOnScreen) / nearK - box.min.y;
        portalHolder.updateMatrixWorld(true);
      }
      portalK = k;
      const LL = S3.portal.lights;
      if (lights.stairWarm) { lights.stairWarm.position.copy(portalHolder.localToWorld(new Vector3(...LL.stairWarm.at))); lights.stairWarm.distance = LL.stairWarm.distance * k; }
      if (lights.platformLava) { lights.platformLava.position.copy(portalHolder.localToWorld(new Vector3(...LL.platformLava.at))); lights.platformLava.distance = LL.platformLava.distance * k; }
      lastGlow = Number.NaN; // the lights' strength depends on the scale: set again on the next frame
      const toPic = (p: readonly number[]) => {
        const v = portalHolder.localToWorld(new Vector3(p[0], p[1], p[2]));
        return worldToPicture(view, v.x, v.y, v.z);
      };
      path = { door: toPic(PORTAL_PATH.door), step: toPic(PORTAL_PATH.step), ground: toPic(PORTAL_PATH.ground) };
      const lp = portalHolder.localToWorld(new Vector3(0, 1.6, 0.2));
      vortexLight.position.copy(lp);
      vortexLight.distance = 260 * map.s;
      portalFill.position.copy(portalHolder.localToWorld(new Vector3(0, 2.2, 4.5)));
      portalFill.distance = 420 * map.s;
    }
    {
      // The floor sits far behind (z), so a screen point there is `1 / k` further from the centre than on the z = 0 plane.
      const G = S3.ground;
      const dist = cameraDistance(h);
      const z = G.z * map.s;
      const far = (dist - z) / dist;
      const topWorld = (h / 2 - (map.y + G.topY * map.s)) * far;
      const bottomWorld = -(h / 2) * far * 1.1;
      const widthWorld = w * far * 1.1;
      floor.position.set(0, (topWorld + bottomWorld) / 2, z);
      floor.scale.set(widthWorld, Math.max(1, topWorld - bottomWorld), 1);
    }
    if (watcher) {
      const W = SCREEN4_FRAMES.watcher;
      const at = pictureToWorld(view, W.cx, W.cy, 20);
      watcher.position.set(at.x, at.y, at.z);
      watcher.scale.setScalar(S3.spider.watcherPx * map.s);
      // Back toward the viewer, head pointing down toward the screen, legs spread to the corner's edges.
      watcher.rotation.set(1.2, 0, -0.7, 'ZXY');
    }
  }
  layout();

  function play(c: SkeletonCopy, i: number, name: string) {
    const next = c.actions.get(name) ?? c.actions.get('Idle_A') ?? null;
    const cur = current[i] ?? null;
    if (!next || next === cur) return;
    const once = name === 'Jump_Start' || name === 'Jump_Land';
    next.reset();
    next.setLoop(once ? LoopOnce : LoopRepeat, Infinity);
    next.clampWhenFinished = once;
    next.enabled = true;
    next.play();
    if (cur) cur.crossFadeTo(next, 0.18, false);
    current[i] = next;
  }

  function syncSpiders() {
    const counts = opts.spiders();
    const sig = SCREEN4_WINDOWS.map((w) => held.get(w.area)?.count ?? counts[w.area] ?? 0).join(',');
    if (sig === spiderSig || !kit.spiders) return;
    spiderSig = sig;
    active.length = 0;
    let n = 0; // the seed index runs over the windows in order, as it always has
    for (const wnd of SCREEN4_WINDOWS) {
      const want = Math.min(8, held.get(wnd.area)?.count ?? counts[wnd.area] ?? 0);
      const list = crawlers.get(wnd.area) ?? [];
      crawlers.set(wnd.area, list);
      const sill = sills.get(wnd.area)!;
      const before = shownCount.get(wnd.area) ?? 0;
      for (let j = 0; j < want; j++, n++) {
        let c = list[j];
        if (!c) {
          const copy = kit.spiders!.make(true);
          world.add(copy.holder);
          c = { copy, crawl: startCrawl(sill, j, want, 977 + n * 13), area: wnd.area, current: null, dieAt: Infinity };
          list.push(c);
        } else if (c.dieAt !== Infinity) {
          // A dead one back (a new scan, or the window placed again): alive, crawling again, the die pose gone.
          c.copy.mixer?.stopAllAction();
          c.current = null;
          c.dieAt = Infinity;
          c.crawl = startCrawl(sill, j, want, 977 + n * 13);
        } else if (j >= before) {
          // Newly shown on this sill: it starts its own crawl; the ones already crawling keep theirs.
          c.crawl = startCrawl(sill, j, want, 977 + n * 13);
        }
        c.copy.holder.visible = true;
        active.push(c);
      }
      for (let j = want; j < list.length; j++) list[j]!.copy.holder.visible = false;
      shownCount.set(wnd.area, want);
    }
  }

  /** Kills `n` living spiders of a sill (the right-most first). */
  function killSpiders(area: AreaId, n: number) {
    const list = crawlers.get(area);
    if (!list || n <= 0) return;
    const count = shownCount.get(area) ?? 0;
    for (let j = count - 1; j >= 0 && n > 0; j--) {
      const c = list[j]!;
      if (c.dieAt !== Infinity) continue;
      c.dieAt = shownMs;
      const die = c.copy.actions.get('die') ?? null;
      if (die) {
        die.reset(); die.setLoop(LoopOnce, 1); die.clampWhenFinished = true; die.play();
        if (c.current && c.current !== die) c.current.crossFadeTo(die, 0.15, false);
        c.current = die;
      }
      n--;
    }
  }
  const aliveOn = (area: AreaId) => {
    const list = crawlers.get(area) ?? [];
    let n = 0;
    for (let j = 0; j < (shownCount.get(area) ?? 0); j++) if (list[j]!.dieAt === Infinity) n++;
    return n;
  };
  /** Victory bookkeeping after the director's step: landings kill spiders; a fully dead sill is let go. */
  function stepVictories() {
    for (const [area, v] of held) {
      for (let k = v.pending.length - 1; k >= 0; k--) {
        const i = v.pending[k]!;
        const s = states[i]!;
        if (!s.vLanded && s.vOrder >= 0) continue;
        // Landed (or the victory was cancelled: moved, sent back early, dragged away).
        killSpiders(area, spidersPerLanding(aliveOn(area), v.pending.length));
        v.pending.splice(k, 1);
        opts.onVictoryLanded?.(i);
      }
      if (v.pending.length === 0 && aliveOn(area) > 0) killSpiders(area, 8);
      if (v.pending.length > 0) continue;
      const list = crawlers.get(area) ?? [];
      const n = shownCount.get(area) ?? 0;
      let gone = true;
      for (let j = 0; j < n; j++) if (shownMs - list[j]!.dieAt < (SILL_DIE.dieS + SILL_DIE.shrinkS) * 1000) gone = false;
      // Let the sill go, and read the screen's count again on the next frame (it may be the same number).
      if (gone) { held.delete(area); spiderSig = ''; }
    }
  }

  // Time on screen: only drawn frames count (a hidden tab does not move the emergence on).
  let shownMs = 0;
  let last = 0;
  let acc = 0;
  let shownLanded = -1;
  // Bloom is on the whole time; the layer says so on its own element (written only when it changes).
  let bloomOn = false;
  host.dataset.bloom = 'off';
  // The composer draws several passes: count them all, so the budget check sees the whole frame.
  const infoReset = (renderer.info as { autoReset?: boolean }).autoReset;
  (renderer.info as { autoReset?: boolean }).autoReset = false;
  // Phase 5 D3: when each skeleton came out of the portal (ms), for the split-second lava glow; and the glow last set.
  const spikes: number[] = [];
  const prevPhase: string[] = ['', '', '', ''];
  let reduced = opts.reduced;
  const budget = import.meta.env.DEV ? createBudgetCheck('screen4', consoleBudgetLog) : null;
  const look = { yaw: 0, pitch: 0 };

  function frame(ts: number) {
    raf = requestAnimationFrame(frame);
    if (document.hidden) { last = 0; return; }
    if (!last) last = ts;
    acc += ts - last;
    last = ts;
    if (acc < FRAME_MS - 1) return;
    const dt = Math.min(0.1, acc / 1000);
    acc = 0;
    shownMs += dt * 1000;
    const ms = shownMs;
    const v = opts.view();
    if (v.w !== view.w || v.h !== view.h || v.map.s !== view.map.s || v.map.x !== view.map.x || v.map.y !== view.map.y) layout();
    const { map } = view;

    // Skeletons
    for (let i = 0; i < 4; i++) prevPhase[i] = states[i]!.phase;
    landed = stepDirector(states, { dt, ms, emergeVisit: opts.emergeVisit, reduced, homes: opts.homes(), drag: opts.drag(), picked: opts.picked(), path, roam: true });
    // A skeleton that has just come out of the vortex makes the stairs and lava flare for a split second.
    for (let i = 0; i < 4; i++) if (prevPhase[i] === 'hidden' && states[i]!.phase === 'door') spikes.push(ms);
    stepVictories();
    for (let i = 0; i < 4; i++) {
      const s = states[i]!;
      const c = copies[i]!;
      const hidden = s.phase === 'hidden';
      c.holder.visible = !hidden;
      if (hidden) { opts.onBox(i, null); continue; }
      const at = pictureToWorld(view, s.x, s.y, s.z);
      c.holder.position.set(at.x, at.y, at.z);
      c.holder.scale.setScalar(S3.skeleton.heightPx * map.s * s.scale);
      c.holder.rotation.y = MathUtils.lerp(c.holder.rotation.y, s.yaw, Math.min(1, dt * 10));
      play(c, i, s.clip);
      c.mixer.update(reduced ? 0 : dt);
      look.yaw = s.lookYaw; look.pitch = s.lookPitch;
      if (look.yaw || look.pitch) {
        const share = S3.look.chestShare;
        c.chest?.rotateY(look.yaw * share);
        c.chest?.rotateX(-look.pitch * share);
        c.head?.rotateY(look.yaw * (1 - share));
        c.head?.rotateX(-look.pitch * (1 - share));
      }
      opts.onBox(i, skeletonBox(view, s.x, s.y, s.z, S3.skeleton.heightPx, s.scale));
    }

    // Spiders and their flames
    syncSpiders();
    const tiny = S3.spider.tinyPx * map.s;
    let f = 0;
    for (let j = 0; j < active.length; j++) {
      const c = active[j]!;
      const sill = sills.get(c.area)!;
      const dying = c.dieAt !== Infinity;
      if (!dying) {
        const clip = reduced ? 'idle' : stepCrawl(c.crawl, sill, dt);
        const action = c.copy.actions.get(clip) ?? null;
        if (action && action !== c.current) { action.reset().play(); if (c.current) c.current.crossFadeTo(action, 0.2, false); c.current = action; }
      }
      c.copy.mixer?.update(reduced ? 0 : dt);
      // A dying spider plays dead, then shrinks away; with reduced motion it is gone at once.
      const since = dying ? (ms - c.dieAt) / 1000 : 0;
      const k = !dying ? 1 : reduced ? 0 : since <= SILL_DIE.dieS ? 1 : Math.max(0, 1 - (since - SILL_DIE.dieS) / SILL_DIE.shrinkS);
      c.copy.holder.visible = k > 0.001;
      if (k <= 0.001) continue;
      const at = pictureToWorld(view, c.crawl.x, sill.y, SPIDER_Z);
      c.copy.holder.position.set(at.x, at.y, at.z);
      c.copy.holder.scale.setScalar(tiny * k);
      c.copy.holder.rotation.set(S3.spider.tilt, c.crawl.yaw, 0, 'XYZ');
      const burn = !dying ? 1 : reduced ? 0 : Math.max(0, 1 - since / SILL_DIE.flameOutS);
      if (burn <= 0) continue;
      for (let q = 0; q < S3.spider.flamesPerSpider; q++) {
        const off = (q - 1) * 0.22 * tiny;
        flames.place(f++, at.x + off, at.y + tiny * 0.22, at.z + 6, tiny * (q === 1 ? 0.36 : 0.28) * burn);
      }
    }
    flames.setCount(f);
    flames.tick(reduced ? 0 : ms / 1000);
    flames.commit();

    portal?.spin(reduced ? 0 : ms / 1000);
    pruneSpikes(spikes, ms);
    const glow = lavaGlow(ms, spikes);
    if (glow !== lastGlow) {
      lastGlow = glow;
      portal?.setGlow(glow);
      const LL = S3.portal.lights;
      if (lights.stairWarm) lights.stairWarm.intensity = LL.stairWarm.base * glow * Math.pow(portalK, LL.stairWarm.decay);
      if (lights.platformLava) lights.platformLava.intensity = LL.platformLava.base * glow * Math.pow(portalK, LL.platformLava.decay);
    }

    if (landed !== shownLanded) { shownLanded = landed; host.dataset.landed = String(landed); }
    renderer.info.reset?.();
    const bloom = kit.bloom && !kit.bloom.disposed ? kit.bloom : null;
    let drewBloom = false;
    if (bloom) {
      try { bloom.render(view.w, view.h, dpr); drewBloom = true; } catch { bloom.dispose(); }
    }
    if (!drewBloom) renderer.render(scene, camera);
    if (drewBloom !== bloomOn) { bloomOn = drewBloom; host.dataset.bloom = bloomOn ? 'on' : 'off'; }
    budget?.frame(renderer.info.render.calls, renderer.info.render.triangles, ms);
  }

  const onReduce = (e: MediaQueryListEvent) => { reduced = e.matches; };
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', onReduce);
  const onLost = (e: Event) => { e.preventDefault(); if (!disposed) { stop(); opts.onLost('the GPU context was lost'); } };
  canvas.addEventListener('webglcontextlost', onLost);
  const onResize = () => { dpr = pixelRatio(); renderer.setPixelRatio(dpr); layout(); };
  window.addEventListener('resize', onResize);

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
    (renderer.info as { autoReset?: boolean }).autoReset = infoReset ?? true;
  }
  raf = requestAnimationFrame(frame);

  return {
    canvas,
    info() {
      const r = renderer.info;
      const sillSpiders = { frontend: aliveOn('frontend'), backend: aliveOn('backend'), api_data: aliveOn('api_data'), security: aliveOn('security') };
      return { calls: r.render.calls, triangles: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, bloomOn, landed, victories: held.size, sillSpiders };
    },
    victory(area, skeletons, landX = []) {
      if (disposed) return;
      const wnd = SCREEN4_WINDOWS.find((w) => w.area === area);
      if (!wnd) return;
      // Before the first frame (arriving from a Screen 5 victory) the sill shows what the screen asks for.
      const v = held.get(area) ?? { count: shownCount.get(area) ?? Math.min(8, opts.spiders()[area] ?? 0), pending: [] };
      skeletons.forEach((i, order) => {
        const s = states[i];
        if (!s || v.pending.includes(i)) return;
        if (startVictory4(s, order, wnd.w, landX[order] ?? s.x)) v.pending.push(i);
        else opts.onVictoryLanded?.(i); // not on its way to that sill: nothing to play
      });
      held.set(area, v);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      mq.removeEventListener('change', onReduce);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('resize', onResize);
      for (let i = 0; i < 4; i++) opts.onBox(i, null);
      flames.dispose();
      lights.dispose();
      delete host.dataset.bloom;
      floor.geometry.dispose();
      floorMat.dispose();
      delete host.dataset.landed;
      world.clear();
      scene.remove(world);
      disposeCrewKit(kit);
      // Dev check (design 9.7): GPU geometries and textures when the scene started and after everything was freed.
      if (import.meta.env.DEV) console.info(`[screen4] scene_memory before ${JSON.stringify(memoryBefore)} after ${JSON.stringify(renderer.info.memory)}`);
      lease.release();
    },
  };
}
