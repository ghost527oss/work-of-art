// @node: F17.9
// The Screen 4 3D scene, drawn on the app's one shared WebGL canvas over the picture (the canvas takes no pointer
// events; the skeletons' DOM buttons sit on top). It shows:
//   - the volcanic portal at the bottom-left, under the preview box, its violet vortex turning;
//   - four skeletons: on the visit from Screen 3 they come out of the portal one after another, with Unreal Bloom on
//     from 1.0 s until the fourth has landed (off before and after: direct rendering); they wait at the bottom centre
//     looking around, and stand on the sill of the window they are placed on;
//   - burning spiders crawling along every window's sill (their number follows the bug count), and one large still
//     spider in the top-right corner.
// Budget: at most 30 frames a second, pixel ratio at most 1.25 (1 while bloom is on), nothing drawn while the tab is
// hidden, everything freed on dispose. A lost GPU context ends the scene and the screen falls back to skull buttons.
import { Group, LoopOnce, LoopRepeat, MathUtils, Vector3, type AnimationAction } from 'three';
import { SCREEN4_3D, SCREEN4_FRAMES, SCREEN4_WINDOWS } from '../config/screen4Limits';
import type { AreaId } from '../store/shellView';
import { sillOf } from '../components/screen4/windowModel';
import { bloomWanted } from './bloomControl';
import { disposeCrewKit, type CrewKit } from './crewPrep';
import type { SkeletonCopy } from './crewKit';
import { cameraDistance, FOV_DEG, pictureToWorld, skeletonBox, worldToPicture, type View } from './crewSceneLayout';
import { CREW_EXPOSURE, CREW_TONE_MAPPING, makeCrewLights } from './crewLights';
import { createFlameField } from './flameField';
import { PORTAL_PATH } from './portalKit';
import { acquireRenderer, type RendererLease } from './sharedRenderer';
import { initialStates, stepDirector, type Home, type PortalPath, type SkelState } from './skeletonDirector';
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
}

export interface CrewSceneHandle {
  canvas: HTMLCanvasElement;
  /** The renderer's numbers right now (draw calls, triangles, memory), for the budget check. */
  info(): { calls: number; triangles: number; geometries: number; textures: number; bloomOn: boolean; landed: number };
  dispose(): void;
}

interface Crawler { copy: SpiderCopy; crawl: CrawlState; area: AreaId; current: AnimationAction | null }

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

  // Lights: a soft sky fill, a warm key from the top-left, a cool rim from behind, the vortex's violet glow, and a
  // warm fill in front of the portal (the same rig Loading A compiled the shaders with).
  const lights = makeCrewLights();
  const vortexLight = lights.vortex;
  const portalFill = lights.portalFill;
  world.add(...lights.all);

  // ---- the portal ----
  const portal = kit.portal;
  const portalHolder = new Group();
  if (portal) { portalHolder.add(portal.group); world.add(portalHolder); }
  let path: PortalPath | null = null;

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

  // ---- the spiders ----
  const crawlers: Crawler[] = [];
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
    const sig = SCREEN4_WINDOWS.map((w) => counts[w.area] ?? 0).join(',');
    if (sig === spiderSig || !kit.spiders) return;
    spiderSig = sig;
    let n = 0;
    for (const wnd of SCREEN4_WINDOWS) {
      const want = Math.min(8, counts[wnd.area] ?? 0);
      for (let j = 0; j < want; j++) {
        let c = crawlers[n];
        const sill = sills.get(wnd.area)!;
        if (!c) {
          const copy = kit.spiders.make(true);
          world.add(copy.holder);
          c = { copy, crawl: startCrawl(sill, j, want, 977 + n * 13), area: wnd.area, current: null };
          crawlers.push(c);
        } else if (c.area !== wnd.area) {
          c.area = wnd.area;
          c.crawl = startCrawl(sill, j, want, 977 + n * 13);
        }
        c.copy.holder.visible = true;
        n++;
      }
    }
    for (let j = n; j < crawlers.length; j++) crawlers[j]!.copy.holder.visible = false;
    activeCrawlers = n;
  }
  let activeCrawlers = 0;

  // Time on screen: only drawn frames count (a hidden tab does not move the emergence on).
  let shownMs = 0;
  let last = 0;
  let acc = 0;
  let bloomOn = false;
  let shownLanded = -1;
  // The layer says its state on its own element (written only when it changes): for tests and for the user's checks.
  host.dataset.bloom = 'off';
  let reduced = opts.reduced;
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
    landed = stepDirector(states, { dt, ms, emergeVisit: opts.emergeVisit, reduced, homes: opts.homes(), drag: opts.drag(), picked: opts.picked(), path });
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
    for (let j = 0; j < activeCrawlers; j++) {
      const c = crawlers[j]!;
      const sill = sills.get(c.area)!;
      const clip = reduced ? 'idle' : stepCrawl(c.crawl, sill, dt);
      const action = c.copy.actions.get(clip) ?? null;
      if (action && action !== c.current) { action.reset().play(); if (c.current) c.current.crossFadeTo(action, 0.2, false); c.current = action; }
      c.copy.mixer?.update(reduced ? 0 : dt);
      const at = pictureToWorld(view, c.crawl.x, sill.y, SPIDER_Z);
      c.copy.holder.position.set(at.x, at.y, at.z);
      c.copy.holder.scale.setScalar(tiny);
      c.copy.holder.rotation.set(S3.spider.tilt, c.crawl.yaw, 0, 'XYZ');
      for (let q = 0; q < S3.spider.flamesPerSpider; q++) {
        const off = (q - 1) * 0.22 * tiny;
        flames.place(f++, at.x + off, at.y + tiny * 0.22, at.z + 6, tiny * (q === 1 ? 0.36 : 0.28));
      }
    }
    flames.setCount(f);
    flames.tick(reduced ? 0 : ms / 1000);
    flames.commit();

    portal?.spin(reduced ? 0 : ms / 1000);

    // Timed bloom: on only while the skeletons come out, then freed for good.
    if (landed !== shownLanded) { shownLanded = landed; host.dataset.landed = String(landed); }
    const wantBloom = !!kit.bloom && !kit.bloom.disposed && bloomWanted({ ms, landed, emergeVisit: opts.emergeVisit, reduced });
    if (wantBloom) {
      if (!bloomOn) { bloomOn = true; host.dataset.bloom = 'on'; renderer.setPixelRatio(1); renderer.setSize(view.w, view.h, false); }
      kit.bloom!.render(view.w, view.h);
    } else {
      if (bloomOn) { bloomOn = false; host.dataset.bloom = 'off'; renderer.setPixelRatio(dpr); renderer.setSize(view.w, view.h, false); }
      // Once the emergence is over (or never happens on this visit), the bloom's memory is released.
      if (kit.bloom && !kit.bloom.disposed && (!opts.emergeVisit || reduced || landed >= 4)) kit.bloom.dispose();
      renderer.render(scene, camera);
    }
  }

  const onReduce = (e: MediaQueryListEvent) => { reduced = e.matches; };
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  mq.addEventListener('change', onReduce);
  const onLost = (e: Event) => { e.preventDefault(); if (!disposed) { stop(); opts.onLost('the GPU context was lost'); } };
  canvas.addEventListener('webglcontextlost', onLost);
  const onResize = () => { dpr = pixelRatio(); if (!bloomOn) renderer.setPixelRatio(dpr); layout(); };
  window.addEventListener('resize', onResize);

  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  raf = requestAnimationFrame(frame);

  return {
    canvas,
    info() {
      const r = renderer.info;
      return { calls: r.render.calls, triangles: r.render.triangles, geometries: r.memory.geometries, textures: r.memory.textures, bloomOn, landed };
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
