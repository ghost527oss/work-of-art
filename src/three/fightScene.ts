// @node: F17.12
// The Screen 5 fight arena, drawn on the app's one shared WebGL canvas inside the arena box (left of the side panel,
// so nothing can reach the panel). Phase 5 E1 and E2:
//   - a dark floor disc with a faint ember rim;
//   - the boss: the FBX spider, about four times the old size, standing far back near the top edge so only its menacing
//     face and its front legs reach into the arena (the rest of its body is above the picture);
//   - the skeletons of this area (1 to 4) on an arc in front of it, facing it;
//   - small black spiders that the boss spawns at its mouth while the crew works on a bug. A free skeleton runs out to
//     meet each one, strikes it, and walks back (miniFight.ts); a bug the crew really fixes kills the oldest at once.
// The boss's own moves come from fightDirector.ts. Budget: at most 30 frames a second, pixel ratio at most 1.25, nothing
// drawn while the tab is hidden or the Preview is open, fewer than 100 draw calls, everything freed on dispose. A lost GPU
// context ends the scene (the arena keeps its words).
import { Group, LoopOnce, LoopRepeat, Mesh, MeshBasicMaterial, MeshStandardMaterial, CircleGeometry, PerspectiveCamera, Vector3, type AnimationAction } from 'three';
import { SCREEN4_3D } from '../config/screen4Limits';
import { disposeCrewKit, type CrewKit } from './crewPrep';
import type { SkeletonCopy } from './crewKit';
import { CREW_EXPOSURE, CREW_TONE_MAPPING, makeCrewLights } from './crewLights';
import { consoleBudgetLog, createBudgetCheck } from './budgetCheck';
import { createFightHold, FIGHT_MIN_S, spiderScale, startFight, stepFight, type FightEvent, type FightPhase } from './fightDirector';
import { alive, killAll, killOldest, miniClip, sortiePose, startMinis, stepMinis } from './miniFight';
import { acquireRenderer, type RendererLease } from './sharedRenderer';
import type { SpiderCopy } from './spiderKit';
import { makeFloorTexture } from './textures';

const FRAME_MS = 1000 / SCREEN4_3D.maxFps;

/** The arena in world units (a skeleton is 1 tall). */
export const ARENA = {
  /**
   * Phase 5 E1 made the boss four times the old enemy (2.2 -> 8.8); the fix pass brings it to 5.8 so its eyes, head and front legs
   * sit inside the top of the view (at 8.8 the head ran off the top edge and the legs past both sides of the 5.5-wide view).
   * Its body length is the model's longest side.
   */
  bossScale: 5.8,
  /** Where the boss's centre stands: behind the middle of the floor, its face a little behind the centre and well above the skeletons. */
  bossZ: -3.6,
  bossY: 0,
  arcRadius: 2.55,
  /** Degrees, left to right, for 1, 2, 3 and 4 skeletons. */
  arcs: { 1: [0], 2: [-14, 14], 3: [-40, 0, 40], 4: [-40, -14, 14, 40] } as Record<number, number[]>,
  floorRadius: 3.7,
  /** The most bugs the fight counts (the spiders the window shows). */
  maxTinies: 8,
} as const;

export interface FightSceneOptions {
  reduced: boolean;
  /** The arena box size in CSS px. */
  view(): { w: number; h: number };
  /** Skeletons on this area right now (0 to 4). */
  skeletons(): number;
  /** The bugs this area has when the scene starts (its spider count, at most 8): the most mini spiders the boss spawns. */
  tinies: number;
  /** Live count of this area's bugs (the same figure as `tinies`, read every frame): bugs the measuring finds after the scene started still get spiders. */
  bugsNow?(): number;
  phase(): FightPhase;
  kept(): number;
  /** True while the Preview pop-up is open: nothing is drawn. */
  paused(): boolean;
  /** The victory has begun (chosen, or the area was cleared while watched). */
  onVictoryStart?(): void;
  onVictoryDone(): void;
  onLost(why: string): void;
  seed?: number;
}

export interface FightSceneHandle {
  canvas: HTMLCanvasElement;
  /** Complete was chosen: play the victory now (onVictoryDone follows). */
  victory(): void;
  info(): { calls: number; triangles: number; phase: FightPhase; victory: boolean; tiniesAlive: number };
  dispose(): void;
}

/** Pure: where skeleton `i` of `n` stands, and the turn that faces it to the enemy at the origin. */
export function arcPlace(i: number, n: number): { x: number; z: number; yaw: number } {
  const deg = (ARENA.arcs[Math.max(1, Math.min(4, n))] ?? [0])[i] ?? 0;
  const a = (deg * Math.PI) / 180;
  const x = Math.sin(a) * ARENA.arcRadius;
  const z = Math.cos(a) * ARENA.arcRadius;
  return { x, z, yaw: Math.atan2(-x, -z) };
}

/** Pure: the camera distance that keeps the whole arena in view for this box shape (fov 30, a little above). */
export function fightCameraDistance(aspect: number): number {
  const t = Math.tan((15 * Math.PI) / 180);
  const halfW = 2.75;
  const halfH = 1.55;
  return Math.max(halfH / t, halfW / (t * Math.max(0.3, aspect))) + 1.2;
}

/**
 * The camera looks from the front, high enough to see over the skeletons onto the enemy (so no skeleton hides another
 * or the spider), at the middle of the formation.
 */
export const FIGHT_CAMERA = { orbitDeg: 0, rise: 0.62, target: [0, 0.15, 0.55] as const };

function pixelRatio(): number {
  const small = Math.min(window.innerWidth, window.innerHeight) < 560 || window.matchMedia('(pointer: coarse)').matches;
  return Math.min(window.devicePixelRatio || 1, small ? 1 : SCREEN4_3D.maxPixelRatio);
}

interface Actor { holder: Group; mixer: { update(dt: number): void } | null; actions: Map<string, AnimationAction>; current: AnimationAction | null; base: string; backAt: number }
interface MiniActor extends Actor { clip: string }
/** `sortie` is the move of the skeleton's current sortie ('' while it stands at its place). */
interface SkeletonActor extends Actor { sortie: string }

function play(a: Actor, name: string, once: boolean, t: number): void {
  const next = a.actions.get(name);
  if (!next) return;
  const cur = a.current;
  next.reset();
  next.setLoop(once ? LoopOnce : LoopRepeat, Infinity);
  next.clampWhenFinished = once;
  next.enabled = true;
  next.play();
  if (cur && cur !== next) cur.crossFadeTo(next, 0.15, false);
  a.current = next;
  a.backAt = once ? t + Math.max(0.3, next.getClip().duration - 0.12) : Infinity;
}

export function createFightScene(host: HTMLElement, kit: CrewKit, opts: FightSceneOptions): FightSceneHandle {
  if (!kit.skeletons) throw new Error('the skeleton model is not loaded');
  let revoked = () => {};
  const lease = acquireRenderer('s5-canvas', () => revoked());
  try {
    return startScene(host, kit, opts, lease, (fn) => { revoked = fn; });
  } catch (err) {
    lease.release();
    throw err;
  }
}

function startScene(host: HTMLElement, kit: CrewKit, opts: FightSceneOptions, lease: RendererLease, onRevoke: (fn: () => void) => void): FightSceneHandle {
  const skeletonKit = kit.skeletons!;
  let disposed = false;
  let raf = 0;
  onRevoke(() => { if (!disposed) { stop(); opts.onLost('the 3D view was taken by another screen'); } });
  const { renderer, canvas } = lease;
  // The Screen 4 bloom is never used here.
  if (kit.bloom) { if (!kit.bloom.disposed) kit.bloom.dispose(); kit.bloom = null; }
  canvas.setAttribute('aria-hidden', 'true');
  renderer.toneMapping = CREW_TONE_MAPPING;
  renderer.toneMappingExposure = CREW_EXPOSURE;
  let dpr = pixelRatio();
  renderer.setPixelRatio(dpr);
  host.appendChild(canvas);

  const scene = kit.scene;
  const camera: PerspectiveCamera = kit.camera;
  camera.fov = 30;
  const world = new Group();
  scene.add(world);

  // Lights: the shared rig (the programs were compiled with it). The violet one is a rim behind the enemy, the warm one
  // a low fill from the front.
  const lights = makeCrewLights();
  lights.vortex.position.set(0, 1.6, -2.6);
  lights.vortex.distance = 7;
  lights.vortex.intensity = 2.2;
  // The warm fill comes from above the camera, so it reaches the enemy's face over the skeletons' heads.
  lights.portalFill.position.set(0, 3.4, 2.4);
  lights.portalFill.distance = 9;
  lights.portalFill.intensity = 1.5;
  world.add(...lights.all);

  // The floor disc (one unlit draw).
  const floorTex = makeFloorTexture();
  const floorGeo = new CircleGeometry(ARENA.floorRadius, 48);
  const floorMat = new MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false });
  const floor = new Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  floor.renderOrder = -1;
  world.add(floor);

  // The enemy.
  let enemy: Actor | null = null;
  if (kit.spiders) {
    const c: SpiderCopy = kit.spiders.make(true);
    c.holder.scale.setScalar(ARENA.bossScale);
    c.holder.position.set(0, ARENA.bossY, ARENA.bossZ);
    world.add(c.holder);
    enemy = { holder: c.holder, mixer: c.mixer, actions: c.actions, current: null, base: 'idle', backAt: Infinity };
    play(enemy, 'idle', false, 0);
  }

  // The skeletons (made when needed, at most 4).
  const skeletons: SkeletonActor[] = [];
  const skeletonFor = (i: number): SkeletonActor => {
    while (skeletons.length <= i) {
      const c: SkeletonCopy = skeletonKit.make();
      world.add(c.holder);
      const a: SkeletonActor = { holder: c.holder, mixer: c.mixer, actions: c.actions, current: null, base: 'Idle_A', backAt: Infinity, sortie: '' };
      play(a, 'Idle_A', false, 0);
      skeletons.push(a);
    }
    return skeletons[i]!;
  };

  // The mini spiders: small, black, and made on demand (at most five alive, so the pool stays small).
  const tinyCount = Math.max(0, Math.min(ARENA.maxTinies, Math.trunc(opts.tinies)));
  const blackMat = new MeshStandardMaterial({ color: 0x08080a, roughness: 0.55, metalness: 0.15 });
  const pool: MiniActor[] = [];
  const active = new Map<number, MiniActor>();
  const takeMini = (): MiniActor | null => {
    const spare = pool.pop();
    if (spare) return spare;
    if (!kit.spiders) return null;
    const c = kit.spiders.make(true);
    c.holder.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.material = blackMat; });
    world.add(c.holder);
    return { holder: c.holder, mixer: c.mixer, actions: c.actions, current: null, base: 'idle', backAt: Infinity, clip: '' };
  };
  const minis = startMinis((opts.seed ?? 4242) + 17);

  const director = startFight({ seed: opts.seed ?? 4242, kept: opts.kept(), tinies: tinyCount, phase: opts.phase() });
  const events: FightEvent[] = [];
  let victoryAsked = false;
  let victoryDoneSaid = false;

  let view = opts.view();
  function layout() {
    view = opts.view();
    const w = Math.max(1, view.w);
    const h = Math.max(1, view.h);
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.aspect = w / h;
    const d = fightCameraDistance(camera.aspect);
    const o = (FIGHT_CAMERA.orbitDeg * Math.PI) / 180;
    camera.position.set(-Math.sin(o) * d, d * FIGHT_CAMERA.rise, Math.cos(o) * d);
    camera.near = 0.1;
    camera.far = 100;
    camera.lookAt(new Vector3(...FIGHT_CAMERA.target));
    camera.updateProjectionMatrix();
  }
  layout();

  function apply(e: FightEvent, t: number) {
    if (e.who === 'skeleton') {
      const a = skeletons[e.index];
      if (!a) return;
      if (e.move === 'Idle_B') { a.base = 'Idle_B'; play(a, 'Idle_B', false, t); return; }
      // A skeleton out on a sortie is busy with its own spider: only the boss's blows reach it.
      if (a.sortie !== '' && e.move !== 'Hit_A' && e.move !== 'Hit_B') return;
      play(a, e.move, true, t);
    } else if (e.who === 'spider') {
      if (!enemy) return;
      if (e.move === 'die') { enemy.base = 'die'; play(enemy, 'die', true, t); enemy.backAt = Infinity; } else play(enemy, e.move, true, t);
    } else if (e.who === 'tiny') {
      // A bug the crew really fixed kills the oldest mini spider; the victory kills them all.
      if (director.victoryAt !== null) killAll(minis); else killOldest(minis);
    } else if (!victoryDoneSaid) {
      victoryDoneSaid = true;
      opts.onVictoryDone();
    }
  }

  let last = 0;
  let acc = 0;
  let clock = 0;
  host.dataset.fight = director.phase;
  let reduced = opts.reduced;
  const budget = import.meta.env.DEV ? createBudgetCheck('screen5', consoleBudgetLog) : null;

  // Phase 5 fix pass: once the crew has been seen fighting, the scene keeps showing the fight for FIGHT_MIN_S (see createFightHold).
  const bugsNow = () => Math.max(tinyCount, Math.max(0, Math.min(ARENA.maxTinies, Math.trunc(opts.bugsNow?.() ?? 0))));
  const holdFight = createFightHold(FIGHT_MIN_S, () => bugsNow() > 0);

  function frame(ts: number) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || opts.paused()) { last = 0; return; }
    if (!last) last = ts;
    acc += ts - last;
    last = ts;
    if (acc < FRAME_MS - 1) return;
    const dt = Math.min(0.1, acc / 1000);
    acc = 0;
    clock += dt;
    const v = opts.view();
    if (v.w !== view.w || v.h !== view.h) layout();

    // Who stands where: at the place on the arc, or out on a sortie against a mini spider.
    const n = Math.max(0, Math.min(4, opts.skeletons()));
    const phaseNow = holdFight(opts.phase(), clock);
    const fighting = phaseNow === 'fighting' && director.victoryAt === null;
    stepMinis(minis, { dt, fighting, skeletons: n, cap: Math.max(0, bugsNow() - director.kept), reduced, home: (i) => arcPlace(i, n) });
    for (let i = 0; i < Math.max(n, skeletons.length); i++) {
      if (i >= n) { skeletons[i]!.holder.visible = false; continue; }
      const a = skeletonFor(i);
      const p = arcPlace(i, n);
      const so = sortiePose(minis, i);
      a.holder.visible = true;
      if (so) {
        a.holder.position.set(so.x, 0, so.z);
        a.holder.rotation.y = so.yaw;
        if (a.sortie !== so.clip) {
          a.sortie = so.clip;
          const loop = so.clip === 'Running_A' || so.clip === 'Walking_A';
          if (loop) { a.base = so.clip; play(a, so.clip, false, clock); } else { a.base = 'Idle_A'; play(a, so.clip, true, clock); }
        }
      } else {
        a.holder.position.set(p.x, 0, p.z);
        a.holder.rotation.y = p.yaw;
        if (a.sortie !== '') { a.sortie = ''; a.base = 'Idle_A'; play(a, 'Idle_A', false, clock); }
      }
    }

    // The director.
    events.length = 0;
    stepFight(director, { dt, phase: phaseNow, kept: opts.kept(), skeletons: n, reduced, victory: victoryAsked }, events);
    victoryAsked = false;
    for (const e of events) apply(e, clock);
    if (host.dataset.fight !== director.phase) host.dataset.fight = director.phase;
    if (director.victoryAt !== null && host.dataset.victory !== 'on') { host.dataset.victory = 'on'; opts.onVictoryStart?.(); }

    // One-shot moves go back to the actor's own loop.
    const actors: Actor[] = enemy ? [enemy, ...skeletons, ...active.values()] : [...skeletons, ...active.values()];
    for (const a of actors) {
      if (clock >= a.backAt) { a.backAt = Infinity; play(a, a.base, a.base === 'die', clock); a.backAt = Infinity; }
      a.mixer?.update(reduced ? 0 : dt);
    }

    // The victory: spiders shrink away once they have played dead.
    const k = spiderScale(director);
    if (enemy) { enemy.holder.scale.setScalar(ARENA.bossScale * k); enemy.holder.visible = k > 0.001; }

    // The mini spiders: new ones come out of the mouth, finished ones go back to the pool.
    for (const x of minis.minis) {
      let a = active.get(x.id);
      if (!a) { const t = takeMini(); if (!t) continue; a = t; active.set(x.id, a); a.clip = ''; }
      a.holder.visible = x.scale > 0.001;
      a.holder.position.set(x.x, 0, x.z);
      a.holder.rotation.y = x.yaw;
      a.holder.scale.setScalar(Math.max(0.0001, x.scale));
      const clip = miniClip(x);
      if (a.clip !== clip) {
        a.clip = clip;
        a.base = clip;
        play(a, clip, clip === 'die', clock);
        if (clip === 'die') a.backAt = Infinity;
      }
    }
    for (const [id, a] of active) {
      if (minis.minis.some((x) => x.id === id)) continue;
      active.delete(id);
      a.holder.visible = false;
      a.current?.stop();
      a.current = null;
      pool.push(a);
    }

    renderer.render(scene, camera);
    budget?.frame(renderer.info.render.calls, renderer.info.render.triangles, clock * 1000);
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
  }
  raf = requestAnimationFrame(frame);

  return {
    canvas,
    victory() { if (!disposed && director.victoryAt === null) victoryAsked = true; },
    info() {
      const r = renderer.info;
      return { calls: r.render.calls, triangles: r.render.triangles, phase: director.phase, victory: director.victoryAt !== null, tiniesAlive: alive(minis) };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      mq.removeEventListener('change', onReduce);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('resize', onResize);
      lights.dispose();
      blackMat.dispose();
      floorGeo.dispose();
      floorMat.dispose();
      floorTex.dispose();
      delete host.dataset.fight;
      delete host.dataset.victory;
      world.clear();
      scene.remove(world);
      disposeCrewKit(kit);
      lease.release();
    },
  };
}
