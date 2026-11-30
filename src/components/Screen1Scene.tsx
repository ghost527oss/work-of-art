// @node: F1.7
// Phase 4, Screen 1: decorative Halloween scene behind the Start console.
// Purely visual: aria-hidden, pointer-events none, no state, no handlers.
// Motion is CSS-only (transform + opacity) in src/styles/frankenstein-theme.css,
// and stops under prefers-reduced-motion.
import type { CSSProperties } from 'react';

const ASSET_BASE = `${import.meta.env.BASE_URL}assets/screen1/`;

interface BatSpec {
  x: string;
  y: string;
  size: string;
  dur: string;
  delay: string;
  flap: string;
}

/** Background bats drifting across the moon/sky (behind demon and plank). */
const BACK_BATS: readonly BatSpec[] = [
  { x: '18vw', y: '9vh', size: '2.1rem', dur: '34s', delay: '-4s', flap: '0.34s' },
  { x: '42vw', y: '16vh', size: '1.5rem', dur: '41s', delay: '-19s', flap: '0.28s' },
  { x: '57vw', y: '6vh', size: '1.8rem', dur: '37s', delay: '-11s', flap: '0.31s' },
  { x: '70vw', y: '22vh', size: '1.2rem', dur: '46s', delay: '-30s', flap: '0.26s' },
  { x: '30vw', y: '27vh', size: '1.4rem', dur: '39s', delay: '-25s', flap: '0.3s' },
];

/** Foreground bats that curl around the demon and swoop toward the viewer. */
const SWOOP_BATS: readonly Omit<BatSpec, 'x' | 'y' | 'size'>[] = [
  { dur: '9s', delay: '-1s', flap: '0.22s' },
  { dur: '13s', delay: '-6.5s', flap: '0.2s' },
  { dur: '17s', delay: '-12s', flap: '0.24s' },
];

const BAT_PATH =
  'M32 12L29.5 8.5L29 12.5C24 8 14 6 2 10C7 12 9 15 10 19C13 16.5 17 16.5 20 19.5C22.5 17.5 26 17.5 28 20C29.5 22 30.8 24 32 26C33.2 24 34.5 22 36 20C38 17.5 41.5 17.5 44 19.5C47 16.5 51 16.5 54 19C55 15 57 12 62 10C50 6 40 8 35 12.5L34.5 8.5Z';

function Bat({ flap }: { flap: string }) {
  return (
    <svg className="s1-bat__wings s1-anim" viewBox="0 0 64 32" style={{ '--s1-flap': flap } as CSSProperties} focusable="false">
      <use href="#s1-bat-shape" />
    </svg>
  );
}

export function Screen1Scene() {
  return (
    <div className="s1-scene" aria-hidden="true">
      <svg className="s1-defs" width="0" height="0" focusable="false">
        <defs>
          <symbol id="s1-bat-shape" viewBox="0 0 64 32">
            <path d={BAT_PATH} />
          </symbol>
        </defs>
      </svg>

      <img className="s1-bg" src={`${ASSET_BASE}bg-halloween.webp`} alt="" width={1440} height={804} decoding="async" />
      <div className="s1-vignette" />

      <div className="s1-bats-back">
        {BACK_BATS.map((b, i) => (
          <span
            key={i}
            className="s1-bat s1-anim"
            style={{ '--s1-x': b.x, '--s1-y': b.y, '--s1-size': b.size, '--s1-dur': b.dur, '--s1-delay': b.delay } as CSSProperties}
          >
            <Bat flap={b.flap} />
          </span>
        ))}
      </div>

      <div className="s1-plank s1-anim">
        <img src={`${ASSET_BASE}plank-web.webp`} alt="" width={172} height={656} decoding="async" />
      </div>

      <div className="s1-demon s1-anim">
        <span className="s1-demon__glow">
          <img src={`${ASSET_BASE}demon.webp`} alt="" width={718} height={768} decoding="async" />
        </span>
        <span className="s1-spark s1-anim" />
      </div>

      <div className="s1-bats-front">
        {SWOOP_BATS.map((b, i) => (
          <span key={i} className="s1-swoop s1-anim" style={{ '--s1-dur': b.dur, '--s1-delay': b.delay } as CSSProperties}>
            <Bat flap={b.flap} />
          </span>
        ))}
      </div>
    </div>
  );
}
