// @node: F1.7
// Phase 4 Screen 1: ~56 fireflies on one 2D canvas, plus a static star fill for the sky the
// background image does not cover (portrait screens).
// Motion: each firefly is a damped spring chasing a target. Idle targets wander around a
// jittered-grid home, so they start spread out; a soft separation force keeps them apart.
// When the pointer moves, most of them take a slot on a loose rotating ring around it, and
// small groups of four peel off to trace a little circle nearby before gliding back.
import type { PointerState } from './pointer';

const COUNT = 56;
const FOLLOW_SHARE = 0.72;
/** Fireflies keep circling the cursor this long after it stops moving. */
const CURSOR_HOLD_MS = 2500;
const PEEL_SIZE = 4;
const PEEL_EVERY_S = 2.4;
const PEEL_LIFE_S = 3.6;
const MAX_SPEED = 240;
const MAX_DPR = 1.5;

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
  blinkPeriod: number;
  blinkPhase: number;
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
  resize(w: number, h: number, skyBottom: number): void;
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

function makeSprite(): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = s.height = 64;
  const g = s.getContext('2d');
  if (!g) return s;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 252, 220, 1)');
  grad.addColorStop(0.12, 'rgba(255, 238, 150, 0.95)');
  grad.addColorStop(0.32, 'rgba(214, 255, 120, 0.32)');
  grad.addColorStop(1, 'rgba(180, 255, 100, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return s;
}

export function createFireflies(canvas: HTMLCanvasElement, stars: HTMLCanvasElement): FireflyField {
  const ctx = canvas.getContext('2d');
  const sctx = stars.getContext('2d');
  const sprite = makeSprite();
  const flies: Fly[] = [];
  let w = 0;
  let h = 0;
  let sep = 56;
  let nextPeel = 0;

  for (let i = 0; i < COUNT; i++) {
    flies.push({
      x: 0, y: 0, vx: 0, vy: 0, hx: 0, hy: 0, ax: 0, ay: 0,
      f1: rand(0.05, 0.13), f2: rand(0.11, 0.23), p1: rand(0, 6.283), p2: rand(0, 6.283),
      blinkPeriod: rand(2.2, 5.2), blinkPhase: rand(0, 1),
      size: rand(14, 22),
      follow: i / COUNT < FOLLOW_SHARE,
      // Golden-angle slots so ring positions start evenly spread around the cursor.
      ringR: 0, ringA: i * 2.39996, ringW: rand(0.14, 0.3),
      peelUntil: 0, peelOx: 0, peelOy: 0, peelPhase: 0,
    });
  }
  // Shuffle who follows so the followers are not all in one area of the grid.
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

  function resize(nw: number, nh: number, skyBottom: number) {
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const first = w === 0;
    const scaleX = first ? 1 : nw / w;
    const scaleY = first ? 1 : nh / h;
    w = nw;
    h = nh;
    for (const c of [canvas, stars]) {
      c.width = Math.round(nw * dpr);
      c.height = Math.round(nh * dpr);
    }
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    sctx?.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Homes on a jittered grid over the band above the ground (22%..94% of the height).
    const top = nh * 0.22;
    const band = nh * 0.72;
    const cols = Math.max(4, Math.round(Math.sqrt((COUNT * nw) / band)));
    const rows = Math.ceil(COUNT / cols);
    const cw = nw / cols;
    const ch = band / rows;
    sep = Math.max(38, Math.min(70, Math.min(nw, nh) * 0.075));
    const order = flies.map((_, i) => i).sort(() => Math.random() - 0.5);
    order.forEach((fi, k) => {
      const f = flies[fi];
      if (!f) return;
      const c = k % cols;
      const r = Math.floor(k / cols);
      f.hx = (c + rand(0.25, 0.75)) * cw;
      f.hy = top + (r + rand(0.25, 0.75)) * ch;
      f.ax = cw * 0.38;
      f.ay = ch * 0.34;
      const ringScale = Math.min(nw, nh);
      f.ringR = ringScale * rand(0.11, 0.3);
      if (first) {
        f.x = f.hx;
        f.y = f.hy;
      } else {
        f.x *= scaleX;
        f.y *= scaleY;
      }
    });
    drawStars(skyBottom);
  }

  function drawStars(skyBottom: number) {
    if (!sctx) return;
    sctx.clearRect(0, 0, w, h);
    if (skyBottom <= 0) return;
    const n = Math.round((w * skyBottom) / 2600);
    for (let i = 0; i < n; i++) {
      const x = Math.random() * w;
      const y = Math.random() * skyBottom;
      const big = Math.random() < 0.08;
      sctx.globalAlpha = big ? rand(0.6, 0.9) : rand(0.25, 0.6);
      sctx.fillStyle = Math.random() < 0.2 ? '#cfe0ff' : '#ffffff';
      const s = big ? 1.6 : rand(0.6, 1.1);
      sctx.fillRect(x, y, s, s);
    }
    sctx.globalAlpha = 1;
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
      let ax = (tx - f.x) * 2.6 - f.vx * 2.3;
      let ay = (ty - f.y) * 2.6 - f.vy * 2.3;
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
      f.vx = f.vy = 0;
    }
  }

  function draw(t: number) {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const f of flies) {
      const ph = ((t / f.blinkPeriod + f.blinkPhase) % 1) * 6.283;
      const pulse = 0.5 + 0.5 * Math.sin(ph);
      const b = 0.32 + 0.68 * pulse * pulse;
      const s = f.size * (0.75 + 0.35 * b);
      ctx.globalAlpha = b;
      ctx.drawImage(sprite, f.x - s / 2, f.y - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  function dispose() {
    ctx?.clearRect(0, 0, w, h);
    sctx?.clearRect(0, 0, w, h);
    canvas.width = canvas.height = 0;
    stars.width = stars.height = 0;
    sprite.width = sprite.height = 0;
    flies.length = 0;
  }

  return { resize, step, settle, draw, dispose };
}
