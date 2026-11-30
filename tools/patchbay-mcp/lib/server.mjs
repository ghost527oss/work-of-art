// patchbay-visual-gate: JSON-RPC 2.0 dispatcher + tool registry (transport-free, so tests can call it directly).
import { ToolError } from './common.mjs';
import { auditAnimationPerformance } from './audit.mjs';
import { verifyWcagPalette } from './wcag.mjs';
import { checkAssetBudget } from './budget.mjs';

export const SERVER_INFO = { name: 'patchbay-visual-gate', version: '0.1.0' };
const DEFAULT_PROTOCOL = '2025-06-18';

const readOnly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

export const TOOLS = [
  {
    name: 'audit_animation_performance',
    title: 'Audit animation performance',
    description:
      'Static scan of CSS/SCSS/TSX/JSX/HTML/SVG for animation patterns that hurt a 4 GB RAM laptop: layout-property keyframes/transitions, animated blur/box-shadow, animated SVG feGaussianBlur/feTurbulence, broad will-change, many infinite animations, and a missing prefers-reduced-motion fallback. Returns pass/warn/fail findings with line numbers and confidence.',
    inputSchema: {
      type: 'object',
      properties: { filePath: { type: 'string', description: 'File or directory, relative to the repo root.' } },
      required: ['filePath'],
      additionalProperties: false,
    },
    annotations: readOnly,
    run: auditAnimationPerformance,
  },
  {
    name: 'verify_wcag_palette',
    title: 'Verify WCAG palette',
    description:
      'WCAG 2.1 contrast check. kind "text" needs 4.5:1, "large" 3:1, "ui" 3:1 (1.4.11). Accepts hex pairs and/or a CSS theme file with custom properties (--fg-*, --bg-*, --focus-*...). Translucent colors (rgba alpha < 1, #rrggbbaa, transparent) are rejected, not guessed.',
    inputSchema: {
      type: 'object',
      properties: {
        pairs: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              fg: { type: 'string' },
              bg: { type: 'string' },
              kind: { type: 'string', enum: ['text', 'large', 'ui'] },
              label: { type: 'string' },
            },
            required: ['fg', 'bg'],
            additionalProperties: false,
          },
        },
        themePath: { type: 'string', description: 'CSS file with custom properties, relative to the repo root.' },
        themePairs: {
          type: 'array',
          description: 'Explicit custom-property pairs from themePath. If omitted, every fg/ui token is checked against every bg token in the same selector block.',
          items: {
            type: 'object',
            properties: {
              fg: { type: 'string', description: 'e.g. --fg-text' },
              bg: { type: 'string', description: 'e.g. --bg-panel' },
              kind: { type: 'string', enum: ['text', 'large', 'ui'] },
              scope: { type: 'string', description: 'Selector block, default ":root".' },
            },
            required: ['fg', 'bg'],
            additionalProperties: false,
          },
        },
        kind: { type: 'string', enum: ['text', 'large', 'ui'], description: 'Default kind for pairs without one. Default "text".' },
      },
      additionalProperties: false,
    },
    annotations: readOnly,
    run: verifyWcagPalette,
  },
  {
    name: 'check_asset_budget',
    title: 'Check asset budget',
    description:
      'Checks a directory against a 4 GB RAM budget: SVG file size and DOM element/path node counts, raster file size and decoded memory (width x height x 4 bytes), and total size.',
    inputSchema: {
      type: 'object',
      properties: {
        dirPath: { type: 'string', description: 'Directory relative to the repo root.' },
        maxSvgKb: { type: 'number', description: 'Default 50.' },
        maxSvgNodes: { type: 'number', description: 'Default 1500.' },
        maxTotalKb: { type: 'number', description: 'Default 2048.' },
        maxDecodedMb: { type: 'number', description: 'Per-image decoded memory limit in MiB. Default 8.' },
      },
      required: ['dirPath'],
      additionalProperties: false,
    },
    annotations: readOnly,
    run: checkAssetBudget,
  },
];

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

export function createServer({ root, log = () => {} }) {
  /** Handle one parsed JSON-RPC message. Returns a response object, or null for notifications. */
  async function handle(msg) {
    if (!isObj(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return rpcError(isObj(msg) ? msg.id : null, -32600, 'Invalid Request');
    }
    const isNotification = !('id' in msg);
    const id = msg.id;
    if (!isNotification && typeof id !== 'string' && typeof id !== 'number') return rpcError(null, -32600, 'Invalid Request: id');
    const params = isObj(msg.params) ? msg.params : {};

    if (isNotification) return null; // notifications/initialized, notifications/cancelled, ...

    switch (msg.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: typeof params.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
          },
        };
      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };
      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: TOOLS.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
          },
        };
      case 'tools/call': {
        const tool = TOOLS.find((t) => t.name === params.name);
        if (!tool) return rpcError(id, -32602, `Unknown tool: ${String(params.name)}`);
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!isObj(args)) return rpcError(id, -32602, 'arguments must be an object');
        try {
          const out = await tool.run(args, { root });
          return {
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }], structuredContent: out },
          };
        } catch (err) {
          const safe = err instanceof ToolError;
          if (!safe) log(`tool ${tool.name} crashed: ${err?.stack ?? err}`);
          return {
            jsonrpc: '2.0',
            id,
            result: { content: [{ type: 'text', text: safe ? err.message : `Internal error: ${err?.message ?? 'unknown'}` }], isError: true },
          };
        }
      }
      default:
        return rpcError(id, -32601, `Method not found: ${msg.method}`);
    }
  }

  /** Handle one raw line of text. Returns a response string (no newline) or null. */
  async function handleLine(line) {
    if (line.trim() === '') return null;
    if (line.length > 1_000_000) return JSON.stringify(rpcError(null, -32600, 'Message too large'));
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return JSON.stringify(rpcError(null, -32700, 'Parse error'));
    }
    const res = await handle(msg);
    return res ? JSON.stringify(res) : null;
  }

  return { handle, handleLine };
}
