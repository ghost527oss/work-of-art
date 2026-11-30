# Requirements: 15 patchbay-visual-gate (Phase 4 dev tooling)

Active phase: **Phase 4** (`build-phases.md` updated by the human's authorization of 2026-11-30).
`patchbay-visual-gate` is **dev tooling only**. It is not part of PatchBay's browser bundle, API routes, or runtime. It makes no network calls and holds no keys.

## 1. Purpose
A local stdio MCP server that gives static pre-checks while building the Phase 4 animated screens, next to Chrome DevTools MCP (live browser checks). Target: smooth on a 4 GB RAM laptop, WCAG dark-mode contrast.

## 2. Requirements

**R1 Isolation.** Lives in `tools/patchbay-mcp/`. Root `package.json` gets 0 new dependencies (one script `test:mcp` only). `npm audit` stays at 0 vulnerabilities. `tsc --noEmit` and `vite build` do not see it.

**R2 Protocol.** Zero-dependency Node `.mjs`, newline-delimited JSON-RPC 2.0 over stdio. Methods: `initialize` (echoes the client's `protocolVersion`), `notifications/initialized` (no reply), `ping`, `tools/list`, `tools/call`. Protocol output only on `stdout`, logs only on `stderr`. Tool failures are returned as `isError: true` results. Unknown methods give `-32601`, bad JSON gives `-32700`, unknown tool names give `-32602`. Fall back to `@modelcontextprotocol/sdk` inside `tools/patchbay-mcp/` only if the zero-dependency handshake fails in Kiro Web (it did not; see the PR).

**R3 Safety.** Read-only. Every path is resolved inside the repo root (or `PATCHBAY_MCP_ROOT`); outside paths, missing paths, and symlinks that escape are rejected. Skips `node_modules`, `.git`, `dist`, `build`, `coverage`, `.vercel`. Caps: 2,000 files for audit, 5,000 for budget, 1.5 MB read per text file.

**R4 `audit_animation_performance`** (input `filePath`: a file or directory). Scans `.css .scss .tsx .jsx .html .svg`. Returns `pass`/`warn`/`fail` findings with `file`, `line`, `rule`, `confidence`:
1. Brace-matched `@keyframes` animating `width height top left right bottom inset margin* padding*` (fail); transitions on the same properties (warn).
2. Animated `filter`/`backdrop-filter: blur(...)` (fail at 10px or more, or backdrop; else warn) and animated `box-shadow` (fail at 24px or more, else warn); `filter: url(#...)` inside keyframes (fail).
3. SVG `feGaussianBlur` / `feTurbulence` whose `stdDeviation`, `baseFrequency`, `seed`, `numOctaves` are animated (fail); present in a file that also animates (warn, low confidence).
4. `will-change`: on `*`/`html`/`body` (fail), on layout properties or more than 3 properties (warn), counts per file (warn at 7 or more, fail at 16 or more) and per scan (warn at 13 or more, fail at 31 or more).
5. Infinite animations (`infinite`, `repeatCount="indefinite"`): per file warn at 8 or more, fail at 20 or more; per scan warn at 15 or more, fail at 40 or more. Counts declarations, not DOM elements (stated in the finding).
6. Animation present but no effective `prefers-reduced-motion` fallback anywhere in the scan (fail). A `reduce` block that does not mention animation or transition (warn).

**R5 `verify_wcag_palette`** (input `pairs[]` of `{fg, bg, kind?, label?}`, and/or `themePath` with optional `themePairs[]`, default `kind`). `kind`: `text` 4.5:1, `large` 3:1, `ui` 3:1 (WCAG 1.4.11). Ratios use WCAG 2.1 relative luminance and are truncated, never rounded up, to 2 decimals. Translucent colors (`rgba` with alpha below 1, `#rgba`/`#rrggbbaa` with alpha below ff, `transparent`, `/ alpha`) are **rejected**, not computed. Theme files: `--fg-*`/`--text-*`/`--foreground*` (text), `--ui-*`/`--focus*`/`--ring*`/`--outline*`/`--border*`/`--stroke*`/`--control*` (ui), against `--bg-*`/`--background*`/`--surface-*`, per selector block, `var()` resolved (depth 5). Names containing `large`, `heading`, `display`, `title` are `large`.

**R6 `check_asset_budget`** (input `dirPath`; optional `maxSvgKb` 50, `maxSvgNodes` 1500, `maxTotalKb` 2048, `maxDecodedMb` 8). Reports per-SVG size, element count, path count; per-raster file size and **decoded memory = width x height x 4 bytes** (PNG, JPEG, GIF, WebP read from file headers; others reported as unknown dimensions). Raster file size: warn above 500 KB, fail above 2048 KB. Warn at 75% of any limit (50% for decoded memory).

**R7 Registration.** `.kiro/settings/mcp.json` gets a `patchbay-visual-gate` entry, merged into any existing config, with the three read-only tools auto-approved.

**R8 Tests.** `node --test` suites under `tools/patchbay-mcp/test/` cover protocol (spawned child process), each tool's pass/warn/fail paths, and path safety. Existing `npm test`, `tsc --noEmit`, `vite build`, `npm audit` stay green.

## 3. Out of scope
Building any Phase 4 screen; changing PatchBay runtime code; JS-driven animation (Web Animations API, `requestAnimationFrame`) analysis; computing contrast on gradients or images; measuring real GPU/RAM use (that is Chrome DevTools MCP's job).
