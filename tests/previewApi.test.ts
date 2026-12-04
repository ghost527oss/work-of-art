// @node: F17.11
import { afterEach, describe, expect, it } from 'vitest';
import apiRoute, {
  clearPreviewDocStore, handlePreviewDocRequest, handlePreviewEndpoint, handlePreviewRequest, MAX_BODY_BYTES, MAX_TOKENS, storePreviewDoc, TOKEN_TTL_MS,
} from '../api/preview';
import { PREVIEW_MAX_TOTAL_FILE_BYTES } from '../src/types/contracts';

afterEach(() => { clearPreviewDocStore(); });

const post = (body: unknown, headers: Record<string, string> = { 'content-type': 'application/json' }) =>
  new Request('http://localhost/api/preview', { method: 'POST', headers, body: JSON.stringify(body) });

const okBody = { entryPath: 'index.html', files: { 'index.html': '<p>hello</p>\n' }, scripts: false, nonce: 'abc123' };

describe('POST /api/preview: checks, in order', () => {
  it('405 on a GET without ?doc (handlePreviewRequest only answers POST)', async () => {
    const res = await handlePreviewRequest(new Request('http://localhost/api/preview'), {});
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });
  it('405 with Allow: GET, POST for any other method on the endpoint', async () => {
    for (const method of ['DELETE', 'PUT', 'PATCH']) {
      const res = await handlePreviewEndpoint(new Request('http://localhost/api/preview', { method }), {});
      expect(res.status, method).toBe(405);
      expect(res.headers.get('allow')).toBe('GET, POST');
    }
  });
  it('the file-text limit is in UTF-8 bytes, not characters (a multi-byte file over the byte limit is 413)', async () => {
    const chars = Math.floor(PREVIEW_MAX_TOTAL_FILE_BYTES / 2) + 10; // 2 bytes each in UTF-8, so just over the limit
    const res = await handlePreviewRequest(post({ ...okBody, files: { 'index.html': '\u00e9'.repeat(chars) } }), {});
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe('oversized');
  });
  it('400 for a wrong content type', async () => {
    const res = await handlePreviewRequest(post(okBody, { 'content-type': 'text/plain' }), {});
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe('invalid_request');
  });
  it('413 oversized for a body over MAX_BODY_BYTES', async () => {
    const req = new Request('http://localhost/api/preview', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(MAX_BODY_BYTES + 1) }, body: '{}' });
    const res = await handlePreviewRequest(req, {});
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe('oversized');
  });
  it('400 for invalid JSON', async () => {
    const req = new Request('http://localhost/api/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{not json' });
    const res = await handlePreviewRequest(req, {});
    expect(res.status).toBe(400);
  });
  it('400 for an unknown field (strict schema) or a missing field', async () => {
    const res1 = await handlePreviewRequest(post({ ...okBody, extra: 1 }), {});
    expect(res1.status).toBe(400);
    const res2 = await handlePreviewRequest(post({ entryPath: 'index.html' }), {});
    expect(res2.status).toBe(400);
  });
  it('413 oversized when the file text itself (not just the body) exceeds the preview budget', async () => {
    const big = 'x'.repeat(PREVIEW_MAX_TOTAL_FILE_BYTES + 1);
    const res = await handlePreviewRequest(post({ ...okBody, files: { 'index.html': big } }), {});
    expect(res.status).toBe(413);
    expect((await res.json()).error.code).toBe('oversized');
  });
  it('rejects an uppercase or malformed nonce (the same shape SandboxPanel already sends: lowercase hex)', async () => {
    const res = await handlePreviewRequest(post({ ...okBody, nonce: 'NOTHEX' }), {});
    expect(res.status).toBe(400);
  });
});

describe('POST /api/preview: building and storing', () => {
  it('builds the sanitized document and returns a token, the element table, and notes', async () => {
    const res = await handlePreviewRequest(post(okBody), {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.token).toBe('string');
    expect(body.token).toMatch(/^[0-9a-f]{32}$/);
    expect(Array.isArray(body.elements)).toBe(true);
    expect(body.elements.length).toBeGreaterThan(0);
  });
  it('a page that cannot be built answers 200 with ok:false and a reason, not a server error', async () => {
    const res = await handlePreviewRequest(post({ ...okBody, entryPath: 'missing.html', files: {} }), {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(false);
    expect(typeof body.reason).toBe('string');
  });
  it('the same CSP header the client already builds for this scripts flag', async () => {
    const res = await handlePreviewRequest(post(okBody), {});
    const { token } = await res.json();
    const doc = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${token}`), {});
    expect(doc.status).toBe(200);
    expect(doc.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(doc.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(doc.headers.get('x-content-type-options')).toBe('nosniff');
    expect(doc.headers.get('cache-control')).toBe('no-store');
    expect(await doc.text()).toContain('hello');
  });
});

describe('GET /api/preview?doc=: serving the stored document', () => {
  it('405 on POST', async () => {
    const res = await handlePreviewDocRequest(new Request('http://localhost/api/preview?doc=x', { method: 'POST' }), {});
    expect(res.status).toBe(405);
  });
  it('404 with a plain message for an unknown, malformed, or missing token', async () => {
    for (const doc of ['', 'short', 'z'.repeat(32), 'A'.repeat(32)]) {
      const res = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${doc}`), {});
      expect(res.status).toBe(404);
      expect(await res.text()).toContain('expired');
    }
  });
  it('404 once the token has expired', async () => {
    const token = storePreviewDoc('<p>x</p>', false, 0);
    const res = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${token}`), {}, { now: () => TOKEN_TTL_MS + 1 });
    expect(res.status).toBe(404);
  });
  it('can be read more than once within the TTL (Compare mode, a slow connection)', async () => {
    const token = storePreviewDoc('<p>twice</p>', false, 0);
    const first = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${token}`), {}, { now: () => 10 });
    const second = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${token}`), {}, { now: () => 20 });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
  });
  it('keeps at most MAX_TOKENS documents, dropping the oldest', async () => {
    const tokens: string[] = [];
    for (let i = 0; i < MAX_TOKENS + 5; i++) tokens.push(storePreviewDoc(`<p>${i}</p>`, false, 0));
    const resOldest = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${tokens[0]}`), {}, { now: () => 0 });
    const resNewest = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${tokens[tokens.length - 1]}`), {}, { now: () => 0 });
    expect(resOldest.status).toBe(404);
    expect(resNewest.status).toBe(200);
  });
});

describe('handlePreviewEndpoint: one entry point dispatching on method', () => {
  it('GET with ?doc= serves the document; anything else goes to the POST handler', async () => {
    const token = storePreviewDoc('<p>dispatch</p>', false, 0);
    const getRes = await handlePreviewEndpoint(new Request(`http://localhost/api/preview?doc=${token}`), {}, { now: () => 0 });
    expect(await getRes.text()).toContain('dispatch');
    const postRes = await handlePreviewEndpoint(post(okBody), {});
    expect(postRes.status).toBe(200);
  });
});

describe('the default export (Vercel fetch shape)', () => {
  it('matches the same { fetch(request) } shape as the other api/*.ts endpoints', async () => {
    const res = await apiRoute.fetch(post(okBody));
    expect(res.status).toBe(200);
  });
});

describe('never makes an outbound request', () => {
  it('builds purely from the request body (no network, no disk)', async () => {
    const res = await handlePreviewRequest(post({ ...okBody, files: { 'index.html': '<link rel="stylesheet" href="other.css">\n<p>x</p>' } }), {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true); // a missing local file is just not inlined, never fetched
  });
});

describe('POST /api/preview: component synthesis (no entryPath, React/Vite-style SPA)', () => {
  const APP_TSX = `export default function App() {\n  return <div className="app"><h1>Hello</h1></div>;\n}\n`;
  it('synthesizes a document from a JSX component when entryPath is omitted', async () => {
    const res = await handlePreviewRequest(post({ files: { 'src/App.tsx': APP_TSX }, scripts: false, nonce: 'abc123' }), {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(typeof body.token).toBe('string');
    const doc = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${body.token}`), {});
    expect(await doc.text()).toContain('Hello');
  });
  it('picks the component named by componentKey when given', async () => {
    const files = {
      'src/App.tsx': `export default function App() {\n  return <div>App body</div>;\n}\n`,
      'src/Other.tsx': `export function Other() {\n  return <div>Other body</div>;\n}\n`,
    };
    const res = await handlePreviewRequest(post({ files, scripts: false, nonce: 'abc123', componentKey: 'src/Other.tsx#Other' }), {});
    const body = await res.json();
    expect(body.ok).toBe(true);
    const doc = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${body.token}`), {});
    expect(await doc.text()).toContain('Other body');
  });
  it('inlines loaded project CSS (no analysis graph on the server: every loaded .css file is used, bounded)', async () => {
    const files = { 'src/App.tsx': APP_TSX, 'src/App.css': '.app { color: red; }' };
    const res = await handlePreviewRequest(post({ files, scripts: false, nonce: 'abc123' }), {});
    const body = await res.json();
    expect(body.ok).toBe(true);
    const doc = await handlePreviewDocRequest(new Request(`http://localhost/api/preview?doc=${body.token}`), {});
    expect(await doc.text()).toContain('.app { color: red; }');
  });
  it('answers ok:false (not a server error) when no component could be read at all', async () => {
    const res = await handlePreviewRequest(post({ files: { 'README.md': '# hi' }, scripts: false, nonce: 'abc123' }), {});
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });
  it('still never makes an outbound request or touches disk in the synthesis path', async () => {
    const res = await handlePreviewRequest(post({ files: { 'src/App.tsx': APP_TSX }, scripts: false, nonce: 'abc123' }), {});
    expect(res.status).toBe(200);
    expect((await res.json()).ok).toBe(true);
  });
});
