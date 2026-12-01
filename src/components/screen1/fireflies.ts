// @node: F1.7
// Phase 4 Screen 1: 56 fireflies on one 2D canvas, modelled on a real meadow at night.
// - Look: one bright core with a short soft edge (no wide outer halo ring).
// - Fake 3D depth: each firefly has a depth z (0 = far, 1 = near). Far ones are small,
//   slightly dimmer and slow; near ones are larger and quick. Drawn far-to-near,
//   with no keep-apart force, so fireflies at different depths cross over each other.
// - Flash: a steady glow with a smooth half-second flash once per personal rhythm.
// - Height: most hover low over the grass and the lower sky; only a few drift high.
// - Randomness: every firefly wobbles around a wandering home, takes random "kicks" in new
//   directions every 0.5-2.2s, and has its own reaction speed and agility.
// - Cursor stream: the cursor's recent path is remembered. Each follower aims at a point some
//   time back along that path (most close to the cursor, a few far back) with a sideways
//   spread that grows with distance, so the swarm is dense at the cursor and fans out and
//   thins along its trail like dust. Followers dim slightly so the crowd is not brighter
//   than the resting scene. A few fast ones leave a faint curved streak.
// - Smoothness: physics runs in sub-steps of at most 1/120 s, and the streak is one smooth
//   curve through about a fifth of a second of recent positions.
import type { PointerState } from './pointer';

const COUNT = 56;
const FOLLOW_SHARE = 0.62;
/** Share of followers that may draw a motion streak when fast. */
const STREAK_SHARE = 0.25;
/** Fireflies keep following the cursor this long after it stops moving. */
const CURSOR_HOLD_MS = 2500;
/** How far back (seconds) along the cursor path the stream can reach. */
const LAG_MAX = 1.3;
/** Cursor path memory, seconds. */
const PATH_SECONDS = LAG_MAX + 0.4;
/** Position samples kept for the curved streak (one per sub-step of at most 1/120 s). */
const HIST = 24;
/** Longest physics sub-step, seconds. */
const MAX_SUBSTEP = 1 / 120;
/** Followers lose up to this share of brightness, so a crowd is not hotter than idle. */
const FOLLOW_DIM = 0.32;
const MAX_DPR = 1.5;
const TAU = Math.PI * 2;

interface Fly {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hx: number;
  hy: number;
  ax: number;
  ay: number;
  f1: number;
  f2: number;
  p1: number;
  p2: number;
  period: number;
  phase: number;
  flashLen: number;
  /** Depth: 0 far .. 1 near. */
  z: number;
  near: boolean;
  /** Sprite draw size in CSS px. */
  size: number;
  /** Agility: spring stiffness and top speed scale (far = slow, like parallax). */
  mob: number;
  follow: boolean;
  streaky: boolean;
  /** Seconds back along the cursor path this firefly aims at. */
  lag: number;
  /** How quickly it notices the cursor and lets go of it (per second). */
  react: number;
  /** 0 = ignoring the cursor, 1 = fully in the stream. */
  engage: number;
  spread: number;
  sa: number;
  sw: number;
  /** Random kick: target direction and the eased current offset. */
  kx: number;
  ky: number;
  kox: number;
  koy: number;
  nextKick: number;
  /** Recent positions, newest first: x0,y0,x1,y1,... */
  hist: Float32Array;
  /** How many hist samples are real (grows after a reset). */
  histLen: number;
}

export interface FireflyField {
  resize(w: number, h: number): void;
  /** Advance the simulation; t and dt in seconds. */
  step(dt: number, t: number, pointer: PointerState, now: number): void;
  /** Place every firefly on its idle target with no motion (reduced motion). */
  settle(t: number): void;
  draw(t: number): void;
  dispose(): void;
}

function rand(min: number, max: number) {
  return min + Math.random() * (max - min);
}

/**
 * One firefly sprite: a bright #FFF7C2 core, a thin #E9FF70 rim, then a short soft edge that
 * is gone by half the radius. Nothing beyond that, so there is no blurry outer circle.
 */
function makeSprite(px: number, core: number): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = s.height = px;
  const g = s.getContext('2d');
  if (!g) return s;
  const c = px / 2;
  const grad = g.createRadialGradient(c, c, 0, c, c, c);
  grad.addColorStop(0, 'rgba(255, 247, 194, 1)'); // #FFF7C2
  grad.addColorStop(core, 'rgba(255, 247, 194, 1)');
  grad.addColorStop(core + 0.1, 'rgba(233, 255, 112, 0.85)'); // #E9FF70
  grad.addColorStop(core + 0.22, 'rgba(228, 240, 96, 0.25)');
  grad.addColorStop(0.5, 'rgba(225, 230, 90, 0)');
  grad.addColorStop(1, 'rgba(225, 230, 90, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, px, px);
  return s;
}

/** Brightness floor between flashes: high enough that every firefly stays visible. */
const GLOW_MIN = 0.48;

/** 0..1 brightness: a steady glow most of the time, a smooth half-second flash once a cycle. */
function flash(f: Fly, t: number): number {
  const u = ((t / f.period + f.phase) % 1) * f.period; // seconds into this cycle
  if (u >= f.flashLen) return GLOW_MIN;
  const k = Math.sin((u / f.flashLen) * Math.PI);
  return GLOW_MIN + (1 - GLOW_MIN) * k * k;
}

/** Below this speed (px/s) a firefly is just a glowing circle: idle drift is ~20-60 px/s. */
const TAIL_MIN_SPEED = 140;
/** At this speed the streak reaches full (still faint) strength. */
const TAIL_FULL_SPEED = 200;

/**
 * Faint curved streak along the firefly's last few positions: tapers from the inner halo's
 * width to a point and fades from #FFF7C2 to #E9FF70 to nothing. Additive ('lighter').
 */
function drawStreak(ctx: CanvasRenderingContext2D, f: Fly, size: number, speed: number, b: number) {
  const k = Math.min(1, (speed - TAIL_MIN_SPEED) / (TAIL_FULL_SPEED - TAIL_MIN_SPEED));
  const strength = k * k * (3 - 2 * k) * b * 0.55;
  if (strength < 0.02) return;
  const half = size * (f.near ? 0.07 : 0.09);
  const hs = f.hist;
  const n = Math.min(HIST, f.histLen);
  if (n < 3) return;
  // Quadratic curves through the midpoints of the samples: one smooth bend, no corners.
  // Each piece is drawn thinner and fainter toward the tail; round caps hide the joins.
  const mx = (i: number) => ((hs[i * 2] ?? f.x) + (hs[i * 2 + 2] ?? f.x)) / 2;
  const my = (i: number) => ((hs[i * 2 + 1] ?? f.y) + (hs[i * 2 + 3] ?? f.y)) / 2;
  let px = hs[0] ?? f.x;
  let py = hs[1] ?? f.y;
  for (let i = 1; i < n - 1; i++) {
    const u = i / (n - 1);
    const ex = mx(i);
    const ey = my(i);
    ctx.globalAlpha = strength * Math.pow(1 - u, 1.4);
    ctx.lineWidth = Math.max(0.35, half * 2 * (1 - u));
    ctx.strokeStyle = i < 3 ? '#fff7c2' : '#e9ff70';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.quadraticCurveTo(hs[i * 2] ?? f.x, hs[i * 2 + 1] ?? f.y, ex, ey);
    ctx.stroke();
    px = ex;
    py = ey;
  }
}

export function createFireflies(canvas: HTMLCanvasElement): FireflyField {
  const ctx = canvas.getContext('2d');
  const far = makeSprite(48, 0.1);
  const near = makeSprite(64, 0.13);
  const flies: Fly[] = [];
  let w = 0;
  let h = 0;
  // Cursor path samples (oldest first).
  const pathX: number[] = [];
  const pathY: number[] = [];
  const pathT: number[] = [];

  for (let i = 0; i < COUNT; i++) {
    // Skewed toward far: about 13% end up near (z > 0.82).
    const z = Math.pow(Math.random(), 1.4);
    const isNear = z > 0.82;
    const follow = Math.random() < FOLLOW_SHARE;
    flies.push({
      x: 0, y: 0, vx: 0, vy: 0, hx: 0, hy: 0, ax: 0, ay: 0,
      f1: rand(0.04, 0.12), f2: rand(0.09, 0.22), p1: rand(0, TAU), p2: rand(0, TAU),
      period: rand(2.6, 6.2), phase: rand(0, 1), flashLen: rand(0.45, 0.9),
      z,
      near: isNear,
      // Visible glow is about half the sprite: far 7-12 px across, near 15-19 px.
      size: isNear ? 30 + ((z - 0.82) / 0.18) * 8 : 15 + (z / 0.82) * 9,
      mob: (0.55 + 0.75 * z) * rand(0.8, 1.2),
      follow,
      streaky: follow && Math.random() < STREAK_SHARE,
      // Most aim close behind the cursor, a few far back: dense head, thin fanned tail.
      lag: Math.min(LAG_MAX, LAG_MAX * Math.pow(Math.random(), 1.8) + (1 - z) * 0.12),
      react: rand(0.6, 3.5),
      engage: 0,
      spread: rand(0.5, 1.3),
      sa: rand(0, TAU),
      sw: rand(-0.9, 0.9),
      kx: 0, ky: 0, kox: 0, koy: 0, nextKick: rand(0, 2),
      hist: new Float32Array(HIST * 2),
      histLen: 0,
    });
  }
  // Draw far first so near bokeh lights sit on top.
  const drawOrder = [...flies].sort((a, b) => a.z - b.z);

  function idleTarget(f: Fly, t: number): [number, number] {
    return [
      f.hx + f.ax * (Math.sin(f.f1 * TAU * t + f.p1) * 0.7 + Math.sin(f.f2 * TAU * t + f.p2) * 0.3),
      f.hy + f.ay * (Math.sin(f.f2 * TAU * t + f.p1) * 0.6 + Math.sin(f.f1 * TAU * t + f.p2) * 0.4),
    ];
  }

  function fillHist(f: Fly) {
    for (let i = 0; i < HIST; i++) {
      f.hist[i * 2] = f.x;
      f.hist[i * 2 + 1] = f.y;
    }
    f.histLen = 1;
  }

  /** Cursor position at sim time `at`, interpolated along the remembered path. */
  function pathAt(at: number): [number, number] {
    const n = pathT.length;
    for (let i = n - 1; i > 0; i--) {
      const t1 = pathT[i] ?? 0;
      const t0 = pathT[i - 1] ?? 0;
      if (at >= t0) {
        const u = t1 > t0 ? Math.min(1, (at - t0) / (t1 - t0)) : 1;
        const x0 = pathX[i - 1] ?? 0;
        const y0 = pathY[i - 1] ?? 0;
        return [x0 + ((pathX[i] ?? x0) - x0) * u, y0 + ((pathY[i] ?? y0) - y0) * u];
      }
    }
    return [pathX[0] ?? 0, pathY[0] ?? 0];
  }

  function resize(nw: number, nh: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const first = w === 0;
    const scaleX = first ? 1 : nw / w;
    const scaleY = first ? 1 : nh / h;
    w = nw;
    h = nh;
    canvas.width = Math.round(nw * dpr);
    canvas.height = Math.round(nh * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    pathX.length = pathY.length = pathT.length = 0;

    // Homes on a jittered grid over 30%..95% of the height, with rows packed toward the
    // ground (like the reference meadow), so the sky keeps only a few high drifters.
    const top = nh * 0.3;
    const band = nh * 0.65;
    const cols = Math.max(4, Math.round(Math.sqrt((COUNT * nw) / band)));
    const rows = Math.ceil(COUNT / cols);
    const cw = nw / cols;
    const rowY = (r: number) => top + band * (1 - Math.pow(1 - r / rows, 1.35));
    const order = flies.map((_, i) => i).sort(() => Math.random() - 0.5);
    order.forEach((fi, k) => {
      const f = flies[fi];
      if (!f) return;
      const c = k % cols;
      const r = Math.floor(k / cols);
      const y0 = rowY(r);
      const y1 = rowY(r + 1);
      f.hx = (c + rand(0.15, 0.85)) * cw;
      f.hy = y0 + rand(0.1, 0.9) * (y1 - y0);
      f.ax = cw * 0.4;
      f.ay = Math.max(14, (y1 - y0) * 0.45);
      if (first) {
        f.x = f.hx;
        f.y = f.hy;
      } else {
        f.x *= scaleX;
        f.y *= scaleY;
      }
      fillHist(f);
    });
  }

  function step(dt: number, t: number, p: PointerState, now: number) {
    const n = Math.max(1, Math.min(6, Math.ceil(dt / MAX_SUBSTEP)));
    const sub = dt / n;
    for (let i = 0; i < n; i++) subStep(sub, t - dt + sub * (i + 1), p, now);
  }

  function subStep(dt: number, t: number, p: PointerState, now: number) {
    const cursorOn = p.inside && now - p.lastMove < CURSOR_HOLD_MS;
    if (cursorOn) {
      pathX.push(p.x);
      pathY.push(p.y);
      pathT.push(t);
    }
    while (pathT.length > 2 && (pathT[0] ?? t) < t - PATH_SECONDS) {
      pathX.shift();
      pathY.shift();
      pathT.shift();
    }
    const span = Math.min(w, h);
    const hasPath = pathT.length > 0;

    for (const f of flies) {
      const goal = cursorOn && f.follow && hasPath ? 1 : 0;
      f.engage += (goal - f.engage) * Math.min(1, dt * f.react);

      // Random kicks: a new wander direction every so often, eased in (never a jerk).
      if (t >= f.nextKick) {
        f.nextKick = t + rand(0.5, 2.2);
        const a = rand(0, TAU);
        const r = rand(0.3, 1);
        f.kx = Math.cos(a) * r;
        f.ky = Math.sin(a) * r;
      }
      const ke = Math.min(1, dt * 1.6);
      f.kox += (f.kx - f.kox) * ke;
      f.koy += (f.ky - f.koy) * ke;

      let [tx, ty] = idleTarget(f, t);
      tx += f.kox * f.ax * 0.6;
      ty += f.koy * f.ay * 0.6;
      // Velocity of the point being chased (feed-forward), so a follower matches the
      // stream's speed instead of trailing hundreds of pixels behind a quick sweep.
      let tvx = 0;
      let tvy = 0;

      if (f.engage > 0.001 && hasPath) {
        const [cx, cy] = pathAt(t - f.lag);
        const [bx, by] = pathAt(t - f.lag - 0.06);
        tvx = ((cx - bx) / 0.06) * f.engage;
        tvy = ((cy - by) / 0.06) * f.engage;
        const ln = f.lag / LAG_MAX;
        // Sideways spread grows along the stream: a small loose cloud at the cursor (so a
        // resting cursor gets a soft swarm, not one hot dot), fanned out further behind.
        const sr = span * (0.035 + 0.16 * ln) * f.spread;
        const a = f.sa + t * f.sw;
        const loose = span * 0.05 * (0.4 + ln);
        const fx = cx + Math.cos(a) * sr + f.kox * loose;
        const fy = cy + Math.sin(a) * sr * 0.8 + f.koy * loose;
        tx += (fx - tx) * f.engage;
        ty += (fy - ty) * f.engage;
      }

      // Slightly under-damped spring; agility from depth, plus a little random jitter.
      // In the stream they pull harder and fly faster, so the dense head keeps up with a
      // quick cursor sweep (about 1000 px/s) instead of lagging far behind it.
      const k = 3.2 * f.mob * (1 + 1.4 * f.engage);
      const c = 2 * Math.sqrt(k) * 0.8;
      // Jitter scaled by sqrt(step) so its wobble is the same at any sub-step size.
      const jit = 70 * f.mob * Math.sqrt(1 / 60 / Math.max(1e-4, dt));
      const ax = (tx - f.x) * k - (f.vx - tvx) * c + (Math.random() - 0.5) * jit;
      const ay = (ty - f.y) * k - (f.vy - tvy) * c + (Math.random() - 0.5) * jit;
      f.vx += ax * dt;
      f.vy += ay * dt;
      const maxSpeed = 150 + 110 * f.z + 380 * f.engage;
      const sp = Math.hypot(f.vx, f.vy);
      if (sp > maxSpeed) {
        f.vx *= maxSpeed / sp;
        f.vy *= maxSpeed / sp;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.hist.copyWithin(2, 0, HIST * 2 - 2);
      f.hist[0] = f.x;
      f.hist[1] = f.y;
      if (f.histLen < HIST) f.histLen++;
    }
  }

  function settle(t: number) {
    for (const f of flies) {
      [f.x, f.y] = idleTarget(f, t);
      f.vx = f.vy = 0;
      f.engage = 0;
      f.kox = f.koy = 0;
      fillHist(f);
    }
  }

  function draw(t: number) {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (const f of drawOrder) {
      const fl = flash(f, t);
      const b = fl * (1 - FOLLOW_DIM * f.engage);
      const s = f.size * (0.85 + 0.25 * fl);
      if (f.streaky) {
        const speed = Math.hypot(f.vx, f.vy);
        if (speed > TAIL_MIN_SPEED) drawStreak(ctx, f, s, speed, b);
      }
      // Far fireflies are a touch dimmer than near ones (depth cue).
      ctx.globalAlpha = b * (0.75 + 0.25 * f.z);
      ctx.drawImage(f.near ? near : far, f.x - s / 2, f.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function dispose() {
    ctx?.clearRect(0, 0, w, h);
    canvas.width = canvas.height = 0;
    far.width = far.height = 0;
    near.width = near.height = 0;
    flies.length = 0;
    drawOrder.length = 0;
    pathX.length = pathY.length = pathT.length = 0;
  }

  return { resize, step, settle, draw, dispose };
}
