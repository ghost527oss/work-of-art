# Design: 16 phase4-screen1-intro

Files:
- `src/styles/frankenstein-theme.css`: tokens only.
- `src/styles/start-scene.css`: every rule is scoped under `.start-scene`, so no other screen changes.
- `src/components/StartBackdrop.tsx`: decorative layers (grid, bulb, 8 sparks), `aria-hidden`.
- `src/components/FrankensteinMascot.tsx`: inline SVG, `aria-hidden` (decorative; the page heading names the screen).
- `src/components/StartScreen.tsx`: wraps the existing form in the scene; behavior untouched.
- `src/main.tsx`: two CSS imports after `styles.css`.

Motion budget (infinite declarations): bulb flicker, spark drift (one rule shared by 8 sparks), mascot breathe, blink, bolt pulse. Entrance and energize transitions are one-shot.

Energize: `.start-scene:has(#repo-input:focus, .start-go:hover, .start-go:focus-visible, .start-go:active)` raises the opacity of `.bolt-boost` and `.bulb-boost` layers (transition on opacity). Browsers without `:has()` simply skip the reaction.

Stitch surge: the button has an `::after` dashed border at opacity 0 that goes to 1 on hover/focus. No `box-shadow` animation.
