# Design: 15 patchbay-visual-gate

```
tools/patchbay-mcp/
  package.json        private, type=module, no dependencies, "test": "node --test"
  index.mjs           stdio transport (readline, one message per line, sequential queue)
  lib/server.mjs      createServer({root}) -> handle(message) -> response | null; tool registry
  lib/common.mjs      ToolError, resolveInside, collectFiles, comment blanking, line locator, brace matcher
  lib/audit.mjs       audit_animation_performance
  lib/wcag.mjs        verify_wcag_palette
  lib/budget.mjs      check_asset_budget
  test/*.test.mjs     node:test
.kiro/settings/mcp.json   { mcpServers: { "patchbay-visual-gate": { command: "node", args: ["tools/patchbay-mcp/index.mjs"], autoApprove: [3 tools] } } }
```

- **Root.** Default is the repo root derived from `index.mjs`'s location (not the process cwd, which varies by client). `PATCHBAY_MCP_ROOT` overrides it. Relative tool paths resolve against it.
- **Tool result.** `content: [{type:"text", text: JSON}]` plus `structuredContent`. Status values: `pass | warn | fail`. Any failed tool precondition (bad input, outside root, missing path) is `isError: true` with a plain message.
- **Audit.** Comments are blanked (offsets and newlines preserved) so line numbers stay exact. `@keyframes` bodies are brace-matched (strings skipped). Per-file analysis returns findings and animation/fallback facts. The scan-level pass then decides the reduced-motion verdict and the scan-wide counts. Confidence: `high` for declarations inside keyframes, `medium` for transitions and counts, `low` for cross-file or inferred cases.
- **WCAG.** Pure functions: `parseColor`, `contrastRatio`, `evaluatePair`. Theme parsing is a flat `selector { --x: y }` scan; non-`:root` blocks inherit `:root` tokens.
- **Budget.** Raster headers are read with a 1 MiB read (no full decode). SVG nodes are counted by opening tags after stripping comments, CDATA, `<style>` and `<script>` bodies.
- **Decision log.** No SDK: the handshake works with plain readline in the Kiro Web sandbox (checked before building). Static regex/brace scanning is heuristic: the tool says so in `notes`, and the live check stays with Chrome DevTools MCP.
