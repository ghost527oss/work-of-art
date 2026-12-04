// @node: F17.11
// Phase 5 B4: the server-side sanitized static preview.
//
// The client already builds the practice-copy preview in the browser from `buildStaticPreview` (see
// `src/preview/previewDocument.ts`); this module runs the exact same pure sanitizer on the server instead,
// from the file text the client sends (never a repository reference: this endpoint makes no outbound request
// and reads no file from disk or from GitHub). Serving the result from `src=` on the same origin keeps the
// Sandbox same-origin (so the Edit overlay's `contentDocument` reads, the layout measurer, and Compare's
// scroll-link all keep working unmodified), while gaining two things a `srcDoc` string injected by the
// browser could never have: a real `Content-Security-Policy` response header (not just a `<meta>` tag and the
// iframe `csp` attribute) and `X-Content-Type-Options: nosniff`.
//
// Two routes, one file (so `vite.config.ts` needs only one new API_ROUTES entry):
//   POST /api/preview      — builds the sanitized document from the file text and stores it under a token.
//   GET  /api/preview?doc=<token> — the document itself, which the iframe's `src=` loads.
// Tokens are short-lived, in-memory, and per-process only (no database, no disk: free-tier and 4 GB
// friendly). A token is read back once, or until its short TTL passes, whichever is later within a small
// grace window (Compare mode and a slow connection can both load the same document twice).
//
// POST order of checks: method (405) -> content-type (400) -> body size (413, `oversized`) -> JSON parse
// (400) -> schema (400) -> build (200 with `ok:false` when the sanitizer itself refuses — that is never a
// server error, since the project's own file text can legitimately have nothing to show).
// Logs only the error code and class name, never a file path or file text.
import { Buffer } from 'node:buffer';
import { readBodyCapped } from '../src/engine/httpBody';
import { buildStaticPreview, type PreviewBuild } from '../src/preview/previewDocument';
import { cspFor } from '../src/preview/previewFlags';
import { buildWorkbench, listComponents } from '../src/preview/workbenchDocument';
import { MEDIA_HARD_MAX_TOTAL_BYTES, PREVIEW_MAX_TOTAL_FILE_BYTES, PreviewRequestSchema, type ApiError, type ApiErrorCode } from '../src/types/contracts';

/** File text, plus the pictures as base64 (4/3 of their bytes, with a little room per picture), plus the request's own shape. */
export const MAX_BODY_BYTES = PREVIEW_MAX_TOTAL_FILE_BYTES + Math.ceil((MEDIA_HARD_MAX_TOTAL_BYTES * 4) / 3) + 16 * 1024 + 64 * 1024;
export const TOKEN_TTL_MS = 2 * 60_000;
export const MAX_TOKENS = 50;

type Env = Readonly<Record<string, string | undefined>>;

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };

function jsonError(status: number, code: ApiErrorCode, message: string, extra: Record<string, string> = {}): Response {
  const body: { error: ApiError } = { error: { code, message } };
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

/** The server-safe equivalent of `SandboxPanel`'s `window.location.origin` guard: a plain fixed value, since this endpoint has no window. */
const SERVER_ORIGIN = 'http://localhost';

// ---------------------------------------------------------------------------
// The in-memory document store (module-scoped: one per server process/instance).
// ---------------------------------------------------------------------------

interface StoredDoc { html: string; csp: string; expiresAt: number }
const docStore = new Map<string, StoredDoc>();

function pruneExpired(now: number): void {
  for (const [k, v] of docStore) if (v.expiresAt < now) docStore.delete(k);
  while (docStore.size > MAX_TOKENS) {
    const oldest = docStore.keys().next().value;
    if (oldest === undefined) break;
    docStore.delete(oldest);
  }
}

function randomToken(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Stores a built document under a fresh token and returns the token. Exported so tests can seed the store directly. */
export function storePreviewDoc(html: string, scripts: boolean, now: number): string {
  pruneExpired(now);
  const token = randomToken();
  docStore.set(token, { html, csp: cspFor(scripts), expiresAt: now + TOKEN_TTL_MS });
  return token;
}

/** Test-only: drops every stored document. */
export function clearPreviewDocStore(): void {
  docStore.clear();
}

// ---------------------------------------------------------------------------
// POST /api/preview — build and store.
// ---------------------------------------------------------------------------

export async function handlePreviewRequest(request: Request, _env: Env): Promise<Response> {
  if (request.method !== 'POST') {
    return jsonError(405, 'invalid_request', 'Use POST.', { allow: 'POST' });
  }
  if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('application/json')) {
    return jsonError(400, 'invalid_request', 'Content-Type must be application/json.');
  }

  const text = await readBodyCapped(request, MAX_BODY_BYTES);
  if (text === null) return jsonError(413, 'oversized', `The request body must be at most ${MAX_BODY_BYTES} bytes.`);

  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return jsonError(400, 'invalid_request', 'The request body is not valid JSON.');
  }

  const parsed = PreviewRequestSchema.safeParse(json);
  if (!parsed.success) {
    return jsonError(400, 'invalid_request', 'The request must be { entryPath, files, scripts, nonce, previewStyles? } with no other fields.');
  }
  const { entryPath, files, scripts, nonce, previewStyles, componentKey, media } = parsed.data;
  // UTF-8 bytes, not UTF-16 units: the limit and its 413 message are both in bytes.
  const totalBytes = Object.values(files).reduce((n, v) => n + Buffer.byteLength(v, 'utf8'), 0);
  if (totalBytes > PREVIEW_MAX_TOTAL_FILE_BYTES) {
    return jsonError(413, 'oversized', `The loaded file text must be at most ${PREVIEW_MAX_TOTAL_FILE_BYTES} bytes in total.`);
  }

  const mediaBytes = (media ?? []).reduce((n, m) => n + m.bytes, 0);
  if (mediaBytes > MEDIA_HARD_MAX_TOTAL_BYTES) {
    return jsonError(413, 'oversized', `The pictures must be at most ${MEDIA_HARD_MAX_TOTAL_BYTES} bytes in total.`);
  }
  const mediaByPath = new Map((media ?? []).map((m) => [m.path, m] as const));
  const mediaOf = mediaByPath.size > 0 ? (p: string) => mediaByPath.get(p) : undefined;

  const effective = (p: string) => files[p];
  const paths = Object.keys(files);
  let build: PreviewBuild;
  try {
    if (entryPath) {
      // A plain static HTML page: the same sanitizer the client already builds with, unchanged.
      build = buildStaticPreview({ entryPath, effective, loaded: new Set(paths), scripts, nonce, origin: SERVER_ORIGIN, previewStyles, ...(mediaOf ? { media: mediaOf } : {}) });
    } else {
      // No static entry page: synthesize one from JSX/TSX/Vue/Svelte components (the same workbench the
      // client's "Component Workbench" mode already shows), so a React/Vite-style SPA still gets a real
      // preview document instead of "no page was found". `analysis` is left out on purpose: the server
      // path never receives the full import-edge graph; `cssFor` falls back to every loaded project CSS
      // file instead (see workbenchDocument.ts).
      const list = listComponents({ paths, effective });
      if (list.length === 0) {
        return new Response(JSON.stringify({ ok: false, reason: 'No component could be read.' }), { status: 200, headers: JSON_HEADERS });
      }
      const workbench = buildWorkbench({ paths, effective, componentKey, nonce, origin: SERVER_ORIGIN, previewStyles });
      build = workbench;
    }
  } catch (error) {
    // The sanitizer is pure and should never throw; a throw here is a bug, not a bad request. Logged by class
    // name only (the message could echo file text back).
    console.error(`[api/preview] unexpected failure: ${error instanceof Error ? error.name : 'unknown'}`);
    return new Response(JSON.stringify({ error: { code: 'upstream_failure', message: 'Unexpected server error.' } }), { status: 500, headers: JSON_HEADERS });
  }

  if (!build.ok) {
    return new Response(JSON.stringify({ ok: false, reason: build.reason }), { status: 200, headers: JSON_HEADERS });
  }

  const token = storePreviewDoc(build.html, scripts, Date.now());
  return new Response(JSON.stringify({ ok: true, token, elements: build.elements, notes: build.notes }), { status: 200, headers: JSON_HEADERS });
}

// ---------------------------------------------------------------------------
// GET /api/preview?doc=<token> — the document the iframe loads.
// ---------------------------------------------------------------------------

export async function handlePreviewDocRequest(request: Request, _env: Env, deps: { now?(): number } = {}): Promise<Response> {
  if (request.method !== 'GET') return jsonError(405, 'invalid_request', 'Use GET.', { allow: 'GET' });
  const now = deps.now?.() ?? Date.now();
  pruneExpired(now);
  const url = new URL(request.url);
  const token = url.searchParams.get('doc') ?? '';
  const doc = /^[0-9a-f]{32}$/.test(token) ? docStore.get(token) : undefined;
  if (!doc || doc.expiresAt < now) {
    return new Response('<!doctype html><html><body>This preview has expired. Reopen Preview to build a new one.</body></html>', {
      status: 404,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
    });
  }
  return new Response(doc.html, {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': doc.csp,
      'referrer-policy': 'no-referrer',
    },
  });
}

/** One entry point, dispatching on method: GET with `?doc=` serves the document, POST builds one, anything else is 405 (Allow: GET, POST). */
export async function handlePreviewEndpoint(request: Request, env: Env, deps: { now?(): number } = {}): Promise<Response> {
  if (request.method === 'GET') return handlePreviewDocRequest(request, env, deps);
  if (request.method === 'POST') return handlePreviewRequest(request, env);
  return jsonError(405, 'invalid_request', 'Use GET or POST.', { allow: 'GET, POST' });
}

export default {
  fetch(request: Request): Promise<Response> {
    return handlePreviewEndpoint(request, process.env);
  },
};
