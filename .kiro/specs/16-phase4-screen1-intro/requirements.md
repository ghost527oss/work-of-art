# Requirements: 16 phase4-screen1-intro (Phase 4, Screen 1 of 5)

Active phase: **Phase 4**. Scope is the shared theme tokens and the Start screen only. Screens 2 to 5 (Loading, Studio, and their panels) keep the Phase 1 wireframe CSS in `src/styles.css`.

## R1 Theme file
`src/styles/frankenstein-theme.css` defines CSS custom properties on `:root`: `--bg-lab #0A0D14`, `--bg-panel #121826`, `--bg-input` (dark), `--fg-text #F8FAFC`, `--fg-muted`, `--fg-danger`, `--accent-stitch #4ADE80`, `--accent-stitch-deep #22C55E`, `--accent-amber #F59E0B`, `--border-stitch`, `--focus-ring`, `--danger`, `--on-accent`. All solid hex. `verify_wcag_palette` reports 0 failures (text 4.5:1, large/UI 3:1). Pairs the token names cannot express (dark text on the green button) are checked as explicit pairs.

## R2 Scene (Start screen only)
- Layered background (all `aria-hidden`, `pointer-events: none`): stitched blueprint grid, warm bulb glow with flicker, drifting dust sparks. Animations use `transform` and `opacity` only. No animated blur, `box-shadow`, or SVG filter. No `feGaussianBlur` or `feTurbulence`.
- Inline-SVG mascot beside the console (above it at 768px and narrower), under 40 elements: idle breathing, periodic blink, pulsing neck bolts. It energizes (brighter bolts, stronger bulb) when the repository input has focus or the main button is hovered, focused, or pressed. Done with CSS `:has()` and opacity/transform transitions, no new React state.
- Console keeps every Start behavior: label, input, validation message (`role="alert"`), `Enter Repository` button, sample select and `Use sample` button, cancel note, notice, Resume banner, Saved in this browser panel. Existing ids, labels, and button text do not change.
- Electric stitch-border surge on the main button (hover/focus), switch-style sample button, staggered entrance, a visible amber focus ring.
- `@media (prefers-reduced-motion: reduce)` removes every animation and transition and leaves a complete static scene.
- No horizontal overflow and a readable layout at 1024, 768, and 375 px. Touch targets at least 44 px.

## R3 Limits
0 new npm dependencies. No WebGL, canvas, or image files. No change to the store, hooks, API routes, or Screens 2 to 5. New CSS lives in new files, not in `src/styles.css`.

## R4 Gates
`audit_animation_performance` (Screen 1 CSS, TSX), `verify_wcag_palette`, and `check_asset_budget` report 0 failures. A live headless-browser check at 1024/768/375 shows 0 console errors and 0 horizontal overflow. `npm run test:mcp && npm test && npm run typecheck && npm run build && npm audit` pass.
