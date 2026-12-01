// @node: F1.7
// Phase 4 Screen 1: 56 fireflies on one 2D canvas, modelled on a real meadow at night:
// - Depth: most are far away (a 1-2px sharp yellow-green point with a tight glow); a few are
//   close to the viewer (larger, softer, slightly out of focus).
// - Flash: real fireflies glow faintly, then flash for about half a second, then fade. Each
//   one has its own rhythm.
// - Height: most hover low over the grass and the lower sky; only a few drift high.
// - Motion: a damped spring chasing a slowly wandering target around a spread-out home; a
//   soft separation force keeps them apart. Only fast movers (cursor sweeps) get a
//   tapered meteor tail with dust sparks; drifting fireflies are plain glowing circles.
// When the pointer moves, most of them take slots on a loose rotating ring around it, and
// groups of four peel off to trace a little circle nearby before gliding back.
import type { PointerState } from './pointer';

const COUNT = 56;
const NEAR_SHARE = 0.16;
const FOLLOW_SHARE = 0.72;
/** Fireflies keep circling the cursor this long after it stops moving. */
const CURSOR_HOLD_MS = 2500;
const PEEL_SIZE = 4;
const PEEL_EVERY_S = 2.4;
const PEEL_LIFE_S = 3.6;
const MAX_SPEED = 220;
const MAX_DPR = 1.5;

interface Fly {
  x: number;
  y: number;
  px: number;
  py: number;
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
  near: boolean;
  /** Sprite draw size in CSS px. */
  size: number;
  follow: boolean;
  ringR: number;
  ringA: number;
  ringW: number;
  peelUntil: number;
  peelOx: number;
  peelOy: number;
  peelPhase: number;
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

/** Far firefly: a crisp #FFF7C2 core, an #E9FF70 ring, and a wide soft amber-lime halo. */
function makeFarSprite(): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = s.height = 64;
  const g = s.getContext('2d');
  if (!g) return s;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 247, 194, 1)'); // #FFF7C2
  grad.addColorStop(0.07, 'rgba(255, 247, 194, 1)');
  grad.addColorStop(0.13, 'rgba(233, 255, 112, 0.95)'); // #E9FF70
  grad.addColorStop(0.26, 'rgba(225, 240, 90, 0.42)');
  grad.addColorStop(0.5, 'rgba(230, 200, 70, 0.14)'); // warm amber outer halo
  grad.addColorStop(1, 'rgba(220, 180, 60, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return s;
}

/** Near firefly: out of focus, a bright bokeh disc with a wide warm glow. */
function makeNearSprite(): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = s.height = 96;
  const g = s.getContext('2d');
  if (!g) return s;
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, 'rgba(255, 247, 194, 1)'); // #FFF7C2
  grad.addColorStop(0.14, 'rgba(255, 247, 194, 0.95)');
  grad.addColorStop(0.26, 'rgba(233, 255, 112, 0.7)'); // #E9FF70
  grad.addColorStop(0.5, 'rgba(228, 215, 80, 0.2)');
  grad.addColorStop(1, 'rgba(220, 180, 60, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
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
/** At this speed the meteor tail reaches full strength (MAX_SPEED is 220). */
const TAIL_FULL_SPEED = 200;
/** Tail length = speed x this many seconds (about 40px at full speed). */
const TAIL_SECONDS = 0.19;

/**
 * Meteor tail: a filled wedge as wide as the inner halo right behind the head, tapering to a
 * sharp point, coloured by a gradient from #FFF7C2 through #E9FF70 to transparent, plus 3
 * tiny fading dust sparks. Drawn with the canvas already in 'lighter' (additive) mode.
 */
function drawMeteorTail(
  ctx: CanvasRenderingContext2D,
  f: Fly,
  size: number,
  speed: number,
  b: number,
  t: number,
) {
  // Smooth fade-in above the threshold so tails never pop on or off.
  const k = Math.min(1, (speed - TAIL_MIN_SPEED) / (TAIL_FULL_SPEED - TAIL_MIN_SPEED));
  const strength = k * k * (3 - 2 * k) * b;
  if (strength < 0.02) return;
  const ux = -f.vx / speed; // unit vector pointing backwards along the path
  const uy = -f.vy / speed;
  const nx = -uy; // perpendicular
  const ny = ux;
  const len = speed * TAIL_SECONDS * (0.6 + 0.4 * k);
  const half = size * (f.near ? 0.16 : 0.2); // about the inner halo's half-width
  const ex = f.x + ux * len;
  const ey = f.y + uy * len;

  const grad = ctx.createLinearGradient(f.x, f.y, ex, ey);
  grad.addColorStop(0, 'rgba(255, 247, 194, 0.95)'); // #FFF7C2
  grad.addColorStop(0.18, 'rgba(233, 255, 112, 0.75)'); // #E9FF70
  grad.addColorStop(0.55, 'rgba(225, 235, 95, 0.25)');
  grad.addColorStop(1, 'rgba(220, 220, 80, 0)');
  ctx.globalAlpha = strength * 0.9;
  ctx.fillStyle = grad;
  ctx.beginPath();
  // Rounded shoulder behind the head, straight edges converging to the tail point.
  ctx.arc(f.x, f.y, half, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(ex, ey);
  ctx.closePath();
  ctx.fill();

  // Dust sparks: fixed spots along the wake per firefly, with a gentle shimmer.
  ctx.fillStyle = 'rgb(255, 247, 194)';
  for (let i = 0; i < 3; i++) {
    const along = 0.38 + i * 0.22;
    const side = Math.sin(f.p1 * 7 + i * 2.1) * half * (1.4 + i * 0.5);
    const shimmer = 0.6 + 0.4 * Math.sin(t * 14 + f.p2 + i * 1.7);
    const r = Math.max(0.5, 1.1 - i * 0.25);
    ctx.globalAlpha = strength * (1 - along) * shimmer;
    ctx.beginPath();
    ctx.arc(f.x + ux * len * along + nx * side, f.y + uy * len * along + ny * side, r, 0, 6.283);
    ctx.fill();
  }
}

export function createFireflies(canvas: HTMLCanvasElement): FireflyField {
  const ctx = canvas.getContext('2d');
  const far = makeFarSprite();
  const near = makeNearSprite();
  const flies: Fly[] = [];
  let w = 0;
  let h = 0;
  let sep = 56;
  let nextPeel = 0;

  for (let i = 0; i < COUNT; i++) {
    const isNear = i < COUNT * NEAR_SHARE;
    flies.push({
      x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0, hx: 0, hy: 0, ax: 0, ay: 0,
      f1: rand(0.04, 0.1), f2: rand(0.09, 0.19), p1: rand(0, 6.283), p2: rand(0, 6.283),
      period: rand(2.6, 6.2), phase: rand(0, 1), flashLen: rand(0.45, 0.9),
      near: isNear,
      // Larger sprites carry the wider halo; the crisp core stays about 2px.
      size: isNear ? rand(30, 42) : rand(16, 24),
      follow: i / COUNT < FOLLOW_SHARE,
      // Golden-angle slots so ring positions start evenly spread around the cursor.
      ringR: 0, ringA: i * 2.39996, ringW: rand(0.14, 0.3),
      peelUntil: 0, peelOx: 0, peelOy: 0, peelPhase: 0,
    });
  }
  // Shuffle who follows and who is near, so neither group clusters in one area of the grid.
  for (let i = flies.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const a = flies[i];
    const b = flies[j];
    if (a && b) [a.follow, b.follow] = [b.follow, a.follow];
  }

  function idleTarget(f: Fly, t: number): [number, number] {
    return [
      f.hx + f.ax * (Math.sin(f.f1 * 6.283 * t + f.p1) * 0.7 + Math.sin(f.f2 * 6.283 * t + f.p2) * 0.3),
      f.hy + f.ay * (Math.sin(f.f2 * 6.283 * t + f.p1) * 0.6 + Math.sin(f.f1 * 6.283 * t + f.p2) * 0.4),
    ];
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

    // Homes on a jittered grid over 30%..95% of the height, with rows packed toward the
    // ground (like the reference meadow), so the sky keeps only a few high drifters.
    const top = nh * 0.3;
    const band = nh * 0.65;
    const cols = Math.max(4, Math.round(Math.sqrt((COUNT * nw) / band)));
    const rows = Math.ceil(COUNT / cols);
    const cw = nw / cols;
    sep = Math.max(34, Math.min(64, Math.min(nw, nh) * 0.07));
    const rowY = (r: number) => top + band * (1 - Math.pow(1 - r / rows, 1.35));
    const order = flies.map((_, i) => i).sort(() => Math.random() - 0.5);
    order.forEach((fi, k) => {
      const f = flies[fi];
      if (!f) return;
      const c = k % cols;
      const r = Math.floor(k / cols);
      const y0 = rowY(r);
      const y1 = rowY(r + 1);
      f.hx = (c + rand(0.2, 0.8)) * cw;
      f.hy = y0 + rand(0.2, 0.8) * (y1 - y0);
      f.ax = cw * 0.4;
      f.ay = Math.max(14, (y1 - y0) * 0.4);
      f.ringR = Math.min(nw, nh) * rand(0.11, 0.3);
      if (first) {
        f.x = f.px = f.hx;
        f.y = f.py = f.hy;
      } else {
        f.x *= scaleX;
        f.y *= scaleY;
        f.px = f.x;
        f.py = f.y;
      }
    });
  }

  function step(dt: number, t: number, p: PointerState, now: number) {
    const cursorOn = p.inside && now - p.lastMove < CURSOR_HOLD_MS;
    if (cursorOn && t >= nextPeel) {
      nextPeel = t + PEEL_EVERY_S;
      const free = flies.filter((f) => f.follow && f.peelUntil <= t);
      const ang = rand(0, 6.283);
      const dist = Math.min(w, h) * rand(0.16, 0.24);
      for (let k = 0; k < PEEL_SIZE && free.length; k++) {
        const f = free.splice(Math.floor(Math.random() * free.length), 1)[0];
        if (!f) break;
        f.peelUntil = t + PEEL_LIFE_S;
        f.peelOx = Math.cos(ang) * dist;
        f.peelOy = Math.sin(ang) * dist;
        f.peelPhase = (k / PEEL_SIZE) * 6.283;
      }
    }
    const peelR = Math.max(34, Math.min(w, h) * 0.06);

    for (const f of flies) {
      f.px = f.x;
      f.py = f.y;
      let tx: number;
      let ty: number;
      if (cursorOn && f.follow) {
        if (f.peelUntil > t) {
          const a = t * 1.5 + f.peelPhase;
          tx = p.x + f.peelOx + Math.cos(a) * peelR;
          ty = p.y + f.peelOy + Math.sin(a) * peelR;
        } else {
          const a = f.ringA + f.ringW * t;
          tx = p.x + Math.cos(a) * f.ringR;
          ty = p.y + Math.sin(a) * f.ringR * 0.8;
        }
      } else {
        [tx, ty] = idleTarget(f, t);
      }
      // Spring toward the target, damped a little under critical for a soft, floaty glide.
      let ax = (tx - f.x) * 2.4 - f.vx * 2.3;
      let ay = (ty - f.y) * 2.4 - f.vy * 2.3;
      for (const o of flies) {
        if (o === f) continue;
        const dx = f.x - o.x;
        const dy = f.y - o.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < sep * sep && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const push = ((sep - d) / sep) * 140;
          ax += (dx / d) * push;
          ay += (dy / d) * push;
        }
      }
      f.vx += ax * dt;
      f.vy += ay * dt;
      const sp = Math.hypot(f.vx, f.vy);
      if (sp > MAX_SPEED) {
        f.vx *= MAX_SPEED / sp;
        f.vy *= MAX_SPEED / sp;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
  }

  function settle(t: number) {
    for (const f of flies) {
      [f.x, f.y] = idleTarget(f, t);
      f.px = f.x;
      f.py = f.y;
      f.vx = f.vy = 0;
    }
  }

  function draw(t: number) {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const f of flies) {
      const b = flash(f, t);
      const s = f.size * (0.85 + 0.25 * b);
      const speed = Math.hypot(f.vx, f.vy);
      if (speed > TAIL_MIN_SPEED) drawMeteorTail(ctx, f, s, speed, b, t);
      ctx.globalAlpha = f.near ? b * 0.85 : b;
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
  }

  return { resize, step, settle, draw, dispose };
}
