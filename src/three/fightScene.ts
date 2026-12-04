// @node: F17.12
// The Screen 5 fight arena, drawn on the app's one shared WebGL canvas inside the arena box (left of the side panel,
// so nothing can reach the panel). It shows:
//   - a dark floor disc with a faint ember rim;
//   - the enemy: the FBX spider, 2.2 x the skeleton height long, facing the skeletons;
//   - the skeletons of this area (1 to 4) on an arc in front of it at -40, -14, 14 and 40 degrees, facing it;
//   - up to 8 tiny burning spiders crawling on a ring behind it.
// The moves come from fightDirector.ts. Budget: at most 30 frames a second, pixel ratio at most 1.25, nothing drawn
// while the tab is hidden or the Preview pop-up is open, about 51 draw calls with four skeletons, everything freed on
// dispose. A lost GPU context ends the scene (the arena keeps its words).
import { Group, LoopOnce, LoopRepeat, Mesh, MeshBasicMaterial, CircleGeometry, PerspectiveCamera, Vector3, type AnimationAction } from 'three';
import { SCREEN4_3D } from '../config/screen4Limits';
import { disposeCrewKit, type CrewKit } from './crewPrep';
import type { SkeletonCopy } from './crewKit';
import { CREW_EXPOSURE, CREW_TONE_MAPPING, makeCrewLights } from './crewLights';
import { consoleBudgetLog, createBudgetCheck } from './budgetCheck';
import { createFlameField } from './flameField';
import { FIGHT_TIMES, spiderScale, startFight, stepFight, type FightEvent, type FightPhase } from './fightDirector';
import { acquireRenderer, type RendererLease } from './sharedRenderer';
import type { SpiderCopy } from './spiderKit';
import { makeFloorTexture } from './textures';

const FRAME_MS = 1000 / SCREEN4_3D.maxFps;

/** The arena in world units (a skeleton is 1 tall). */
export const ARENA = {
  enemyLength: 2.2,
  arcRadius: 2.55,
  /** Degrees, left to right, for 1, 2, 3 and 4 skeletons. */
  arcs: { 1: [0], 2: [-14, 14], 3: [-40, 0, 40], 4: [-40, -14, 14, 40] } as Record<number, number[]>,
  tinyRing: 2.15,
  tinyScale: 0.42,
  /** The ring behind the enemy: from this angle to its mirror (0 is straight toward the camera). */
  tinyFromDeg: 118,
  floorRadius: 3.7,
  flamesPerTiny: 3,
  maxTinies: 8,
} as const;

export interface FightSceneOptions {
  reduced: boolean;
  /** The arena box size in CSS px. */
  view(): { w: number; h: number };
  /** Skeletons on this area right now (0 to 4). */
  skeletons(): number;
  /** Tiny spiders when the scene starts (this area's spider count, at most 8). */
  tinies: number;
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
  canvas.setAttribute('aria-hidden', 'true');
  renderer.toneMapping = CREW_TONE_MAPPING;
  renderer.toneMappingExposure = CREW_EXPOSURE;
  let dpr = pixelRatio();
  renderer.setPixelRatio(dpr);
  host.appendChild(canvas);
  // The Screen 4 bloom is never used here.
  if (kit.bloom) { if (!kit.bloom.disposed) kit.bloom.dispose(); kit.bloom = null; }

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
    c.holder.scale.setScalar(ARENA.enemyLength);
    world.add(c.holder);
    enemy = { holder: c.holder, mixer: c.mixer, actions: c.actions, current: null, base: 'idle', backAt: Infinity };
    play(enemy, 'idle', false, 0);
  }

  // The skeletons (made when needed, at most 4).
  const skeletons: Actor[] = [];
  const skeletonFor = (i: number): Actor => {
    while (skeletons.length <= i) {
      const c: SkeletonCopy = skeletonKit.make();
      world.add(c.holder);
      const a: Actor = { holder: c.holder, mixer: c.mixer, actions: c.actions, current: null, base: 'Idle_A', backAt: Infinity };
      play(a, 'Idle_A', false, 0);
      skeletons.push(a);
    }
    return skeletons[i]!;
  };

  // The tiny burning spiders on a ring behind the enemy.
  const tinyCount = Math.max(0, Math.min(ARENA.maxTinies, Math.trunc(opts.tinies)));
  const tinies: Array<Actor & { angle: number; speed: number; dir: 1 | -1; alive: boolean; dieAt: number }> = [];
  const flames = createFlameField(ARENA.maxTinies * ARENA.flamesPerTiny, 31);
  world.add(flames.mesh);
  const from = (ARENA.tinyFromDeg * Math.PI) / 180;
  const to = 2 * Math.PI - from;
  if (kit.spiders) {
    for (let k = 0; k < tinyCount; k++) {
      const c = kit.spiders.make(true);
      c.holder.scale.setScalar(ARENA.tinyScale);
      world.add(c.holder);
      const angle = from + ((k + 0.5) / tinyCount) * (to - from);
      const t = { holder: c.holder, mixer: c.mixer, actions: c.actions, current: null as AnimationAction | null, base: 'walk', backAt: Infinity, angle, speed: 0.09 + 0.04 * ((k * 7) % 5) / 4, dir: (k % 2 === 0 ? 1 : -1) as 1 | -1, alive: true, dieAt: Infinity };
      play(t, opts.reduced ? 'idle' : 'walk', false, 0);
      tinies.push(t);
    }
  }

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
      if (e.move === 'Idle_B') { a.base = 'Idle_B'; play(a, 'Idle_B', false, t); } else play(a, e.move, true, t);
    } else if (e.who === 'spider') {
      if (!enemy) return;
      if (e.move === 'die') { enemy.base = 'die'; play(enemy, 'die', true, t); enemy.backAt = Infinity; } else play(enemy, e.move, true, t);
    } else if (e.who === 'tiny') {
      const tiny = tinies[e.index];
      if (!tiny || !tiny.alive) return;
      tiny.alive = false;
      tiny.base = 'die';
      play(tiny, 'die', true, t);
      tiny.backAt = Infinity;
      tiny.dieAt = t;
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

    // Who stands where.
    const n = Math.max(0, Math.min(4, opts.skeletons()));
    for (let i = 0; i < Math.max(n, skeletons.length); i++) {
      if (i >= n) { skeletons[i]!.holder.visible = false; continue; }
      const a = skeletonFor(i);
      const p = arcPlace(i, n);
      a.holder.visible = true;
      a.holder.position.set(p.x, 0, p.z);
      a.holder.rotation.y = p.yaw;
    }

    // The director.
    events.length = 0;
    stepFight(director, { dt, phase: opts.phase(), kept: opts.kept(), skeletons: n, reduced, victory: victoryAsked }, events);
    victoryAsked = false;
    for (const e of events) apply(e, clock);
    if (host.dataset.fight !== director.phase) host.dataset.fight = director.phase;
    if (director.victoryAt !== null && host.dataset.victory !== 'on') { host.dataset.victory = 'on'; opts.onVictoryStart?.(); }

    // One-shot moves go back to the actor's own loop.
    const actors: Actor[] = enemy ? [enemy, ...skeletons, ...tinies] : [...skeletons, ...tinies];
    for (const a of actors) {
      if (clock >= a.backAt) { a.backAt = Infinity; play(a, a.base, a.base === 'die', clock); a.backAt = Infinity; }
      a.mixer?.update(reduced ? 0 : dt);
    }

    // The victory: spiders shrink away once they have played dead.
    const k = spiderScale(director);
    if (enemy) { enemy.holder.scale.setScalar(ARENA.enemyLength * k); enemy.holder.visible = k > 0.001; }

    // The tiny spiders crawl along their ring; dead ones shrink away; their flames follow them.
    let f = 0;
    for (const t of tinies) {
      if (t.alive && !reduced) {
        t.angle += t.dir * t.speed * dt;
        if (t.angle > to || t.angle < from) { t.angle = Math.min(to, Math.max(from, t.angle)); t.dir = t.dir === 1 ? -1 : 1; }
      }
      const x = Math.sin(t.angle) * ARENA.tinyRing;
      const z = Math.cos(t.angle) * ARENA.tinyRing;
      t.holder.position.set(x, 0, z);
      t.holder.rotation.y = t.angle + (t.dir === 1 ? Math.PI / 2 : -Math.PI / 2);
      const since = t.dieAt === Infinity ? 0 : clock - t.dieAt - FIGHT_TIMES.dieS;
      const ks = since <= 0 ? 1 : Math.max(0, 1 - since / FIGHT_TIMES.shrinkS);
      t.holder.scale.setScalar(ARENA.tinyScale * ks);
      t.holder.visible = ks > 0.001;
      // Its flames burn: a dying spider's flames shrink to nothing over 0.3 s (design 8.3), so the moment reads.
      const burn = t.alive ? 1 : Math.max(0, 1 - (clock - t.dieAt) / 0.3);
      if (burn > 0) {
        for (let q = 0; q < ARENA.flamesPerTiny; q++) {
          const off = (q - 1) * 0.13;
          flames.place(f++, x + off * Math.cos(t.angle), 0.17, z - off * Math.sin(t.angle), (q === 1 ? 0.16 : 0.12) * burn);
        }
      }
    }
    flames.setCount(f);
    flames.tick(reduced ? 0 : clock);
    flames.commit();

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
      return { calls: r.render.calls, triangles: r.render.triangles, phase: director.phase, victory: director.victoryAt !== null, tiniesAlive: tinies.filter((t) => t.alive).length };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stop();
      mq.removeEventListener('change', onReduce);
      canvas.removeEventListener('webglcontextlost', onLost);
      window.removeEventListener('resize', onResize);
      flames.dispose();
      lights.dispose();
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
