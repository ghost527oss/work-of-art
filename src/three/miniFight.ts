// @node: F17.12
// Phase 5 E2: the mini spiders of the Screen 5 fight, as pure numbers (no three.js), so tests can step it with a fixed dt.
// While the crew works on a bug of this area, the boss spider spawns small black spiders at its mouth. Each one crawls
// toward a skeleton that is free; that skeleton runs out to meet it, strikes it (Throw or Interact), the spider plays dead
// and shrinks away, and the skeleton walks back to its place on the arc. A bug the crew really fixes kills the oldest mini
// spider at once (director event); a victory kills them all. Reduced motion: none are made. The same seed gives the same
// moves. World units: a skeleton is 1 tall; the boss's mouth is at z = MINI.mouthZ (the arena's centre is the origin).
import { seeded } from './seeded';

export const MINI = {
  /** At most this many alive at once. */
  maxAlive: 5,
  spawnMinS: 2.2,
  spawnMaxS: 3.4,
  /** Where they come out: in front of the boss's face, spread a little sideways. */
  mouthZ: -1.4,
  mouthSpreadX: 0.9,
  /** Seconds a new spider takes to grow out of the mouth. */
  growS: 0.55,
  scale: 0.45,
  /** Units a second. */
  crawlSpeed: 1.15,
  runSpeed: 3.3,
  backSpeed: 2.2,
  /** The skeleton stops this far from the spider to strike. */
  reach: 0.85,
  strikeS: 0.8,
  /** The blow lands this long after the strike starts. */
  hitS: 0.4,
  dieS: 1.33,
  shrinkS: 0.4,
} as const;

export type MiniMode = 'grow' | 'crawl' | 'struck' | 'dying';
export interface Mini { id: number; x: number; z: number; yaw: number; scale: number; mode: MiniMode; t: number; skeleton: number }

export type SortieMode = 'out' | 'strike' | 'back';
export type SortieClip = 'Running_A' | 'Throw' | 'Interact' | 'Walking_A';
export interface Sortie { skeleton: number; mini: number; mode: SortieMode; t: number; x: number; z: number; yaw: number; clip: SortieClip; struck: boolean }

export interface Home { x: number; z: number; yaw: number }

export interface MiniFight {
  t: number;
  minis: Mini[];
  sorties: Sortie[];
  nextSpawn: number;
  nextId: number;
  /** How many were struck down by a skeleton. */
  struck: number;
  rand: () => number;
}

export function startMinis(seed: number): MiniFight {
  return { t: 0, minis: [], sorties: [], nextSpawn: 0.9, nextId: 1, struck: 0, rand: seeded(seed) };
}

export interface MiniInput {
  dt: number;
  /** The crew is working on a bug of this area right now. */
  fighting: boolean;
  /** Skeletons on this area (0 to 4). */
  skeletons: number;
  /** Most spiders alive at once (the bugs left, at most MINI.maxAlive). */
  cap: number;
  reduced: boolean;
  /** Where skeleton `i` stands when it is not on a sortie. */
  home(i: number): Home;
}

export const alive = (m: MiniFight): number => m.minis.filter((x) => x.mode !== 'dying').length;
const sortieOf = (m: MiniFight, skeleton: number) => m.sorties.find((s) => s.skeleton === skeleton);
const miniOf = (m: MiniFight, id: number) => m.minis.find((x) => x.id === id);

/** The oldest spider that is not already dying plays dead (a bug was really fixed). Returns false when none was alive. */
export function killOldest(m: MiniFight): boolean {
  const x = m.minis.find((s) => s.mode !== 'dying');
  if (!x) return false;
  x.mode = 'dying';
  x.t = 0;
  return true;
}

/** Every spider plays dead (the victory). */
export function killAll(m: MiniFight): void {
  for (const x of m.minis) if (x.mode !== 'dying') { x.mode = 'dying'; x.t = 0; }
}

/** Seconds from the start of `dying` until the spider is gone. */
export const DYING_TOTAL_S = MINI.dieS + MINI.shrinkS;

function heading(dx: number, dz: number, fallback: number): number {
  return Math.hypot(dx, dz) < 1e-6 ? fallback : Math.atan2(dx, dz);
}

/** One frame. Moves everything in place. */
export function stepMinis(m: MiniFight, i: MiniInput): void {
  const dt = Math.max(0, i.dt);
  m.t += dt;
  if (i.reduced) { m.minis.length = 0; m.sorties.length = 0; return; }

  // A new spider, when the crew is at work and a skeleton is free to meet it.
  if (i.fighting && i.skeletons > 0 && m.t >= m.nextSpawn && alive(m) < Math.min(MINI.maxAlive, Math.max(0, i.cap))) {
    const free: number[] = [];
    for (let k = 0; k < i.skeletons; k++) if (!sortieOf(m, k) && !m.minis.some((x) => x.skeleton === k && x.mode !== 'dying')) free.push(k);
    if (free.length === 0) m.nextSpawn = m.t + 0.5;
    else {
      const skeleton = free[Math.floor(m.rand() * free.length) % free.length]!;
      m.minis.push({ id: m.nextId++, x: (m.rand() * 2 - 1) * MINI.mouthSpreadX, z: MINI.mouthZ, yaw: 0, scale: 0, mode: 'grow', t: 0, skeleton });
      m.nextSpawn = m.t + MINI.spawnMinS + m.rand() * (MINI.spawnMaxS - MINI.spawnMinS);
    }
  }

  // The spiders.
  for (let k = m.minis.length - 1; k >= 0; k--) {
    const x = m.minis[k]!;
    x.t += dt;
    if (x.mode !== 'dying' && x.skeleton >= i.skeletons) { x.mode = 'dying'; x.t = 0; } // its skeleton left the window
    if (x.mode === 'grow') {
      x.scale = MINI.scale * Math.min(1, x.t / MINI.growS);
      if (x.t >= MINI.growS) { x.mode = 'crawl'; x.t = 0; x.scale = MINI.scale; }
    } else if (x.mode === 'crawl') {
      if (!sortieOf(m, x.skeleton)) {
        const h = i.home(x.skeleton);
        m.sorties.push({ skeleton: x.skeleton, mini: x.id, mode: 'out', t: 0, x: h.x, z: h.z, yaw: h.yaw, clip: 'Running_A', struck: false });
      }
      const s = sortieOf(m, x.skeleton)!;
      const dx = s.x - x.x;
      const dz = s.z - x.z;
      const d = Math.hypot(dx, dz);
      const step = MINI.crawlSpeed * dt;
      if (d > MINI.reach * 0.9) { x.x += (dx / d) * Math.min(step, d); x.z += (dz / d) * Math.min(step, d); }
      x.yaw = heading(dx, dz, x.yaw);
    } else if (x.mode === 'dying') {
      const since = x.t - MINI.dieS;
      x.scale = since <= 0 ? MINI.scale : MINI.scale * Math.max(0, 1 - since / MINI.shrinkS);
      if (x.t >= DYING_TOTAL_S) m.minis.splice(k, 1);
    }
  }

  // The skeletons on a sortie.
  for (let k = m.sorties.length - 1; k >= 0; k--) {
    const s = m.sorties[k]!;
    s.t += dt;
    const target = miniOf(m, s.mini);
    if (s.skeleton >= i.skeletons) { m.sorties.splice(k, 1); continue; }
    if (s.mode === 'out') {
      if (!target || target.mode === 'dying') { s.mode = 'back'; s.t = 0; s.clip = 'Walking_A'; continue; }
      const dx = target.x - s.x;
      const dz = target.z - s.z;
      const d = Math.hypot(dx, dz);
      s.yaw = heading(dx, dz, s.yaw);
      if (d <= MINI.reach) {
        s.mode = 'strike'; s.t = 0; s.struck = false;
        s.clip = m.rand() < 0.5 ? 'Throw' : 'Interact';
        target.mode = 'struck'; target.t = 0;
      } else {
        const step = Math.min(d - MINI.reach, MINI.runSpeed * dt);
        s.x += (dx / d) * step;
        s.z += (dz / d) * step;
      }
    } else if (s.mode === 'strike') {
      if (target) { s.yaw = heading(target.x - s.x, target.z - s.z, s.yaw); }
      if (!s.struck && s.t >= MINI.hitS) {
        s.struck = true;
        if (target && target.mode !== 'dying') { target.mode = 'dying'; target.t = 0; m.struck++; }
      }
      if (s.t >= MINI.strikeS) { s.mode = 'back'; s.t = 0; s.clip = 'Walking_A'; }
    } else {
      const h = i.home(s.skeleton);
      const dx = h.x - s.x;
      const dz = h.z - s.z;
      const d = Math.hypot(dx, dz);
      const step = MINI.backSpeed * dt;
      if (d <= Math.max(0.02, step)) { m.sorties.splice(k, 1); continue; }
      s.x += (dx / d) * step;
      s.z += (dz / d) * step;
      s.yaw = heading(dx, dz, s.yaw);
    }
  }
}

/** Where skeleton `i` is while it is on a sortie (and the move it plays), or null when it is at its place. */
export function sortiePose(m: MiniFight, skeleton: number): Sortie | null {
  return sortieOf(m, skeleton) ?? null;
}

/** A spider struck by a skeleton waits (idle) until the blow lands; the others crawl. */
export function miniClip(x: Mini): 'idle' | 'walk' | 'die' {
  if (x.mode === 'dying') return 'die';
  return x.mode === 'crawl' ? 'walk' : 'idle';
}
