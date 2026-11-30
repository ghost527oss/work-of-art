# Tasks: 15 patchbay-visual-gate

- [x] T1 Verify Node and a stdio handshake in the Kiro Web sandbox (Node v22, plain readline works).
- [x] T2 `lib/common.mjs`, `lib/server.mjs`, `index.mjs` (R2, R3).
- [x] T3 `lib/audit.mjs` (R4).
- [x] T4 `lib/wcag.mjs` (R5).
- [x] T5 `lib/budget.mjs` (R6).
- [x] T6 `.kiro/settings/mcp.json`, root script `test:mcp`, `build-phases.md` phase line (R1, R7).
- [x] T7 Tests, then `node --test`, `npm test`, `tsc --noEmit`, `vite build`, `npm audit` (R8).
- [x] T8 README note, push branch, open PR into `main`.

Verify: `npm run test:mcp && npm test && npm run typecheck && npm run build && npm audit`
