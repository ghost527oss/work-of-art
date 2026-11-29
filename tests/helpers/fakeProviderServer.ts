// @node: F14.13
// A scriptable fake for the PROVIDER side of PatchBay (the `fetchImpl` that `handleAssistantRequest` calls), plus a bridge that
// implements the browser's `requestAssistant` service by calling the REAL `handleAssistantRequest`. Together they let a test run
// browser request build -> api handler -> router -> provider call -> answer parser -> server checks -> browser validation, end to end.
// No network is touched. Delays use no timers unless a step asks for one.
import { handleAssistantRequest } from '../../api/assistant';
import { requestAssistant } from '../../src/engine/aiAssistant';
import type { Clock } from '../../src/engine/live/modelRouter';
import type { AIRequest, AIResult } from '../../src/types/contracts';
import { providerOfUrl } from './fakeProviders';

export type ProviderName = 'gemini' | 'groq' | 'openrouter';
export const PROVIDER_NAMES: readonly ProviderName[] = ['gemini', 'groq', 'openrouter'];

/** Keys the "server" holds. They must never appear anywhere in the browser's world. */
export const KEY_SENTINELS = {
  GEMINI_API_KEY: 'KEY_G_SENTINEL_crew_a1b2c3',
  GROQ_API_KEY: 'KEY_Q_SENTINEL_crew_d4e5f6',
  OPENROUTER_API_KEY: 'KEY_O_SENTINEL_crew_g7h8i9',
} as const;
export const LIVE_ENV: Readonly<Record<string, string>> = { AI_MODE: 'live', ...KEY_SENTINELS };

// ---------------------------------------------------------------------------------------------------------------------------------
// What the provider is told to do

export type Outcome =
  /** A good answer: `text` is the model's text (normally a JSON object). */
  | { kind: 'ok'; text: string }
  /** HTTP 429 with optional headers and body. `retryAfter` may be a string (seconds or date) or several header values. */
  | { kind: 'rate'; retryAfter?: string | string[]; headers?: Record<string, string>; body?: unknown }
  /** Any other HTTP answer: 5xx, 401, or a hostile body. */
  | { kind: 'http'; status: number; text?: string; headers?: Record<string, string> }
  /** The connection fails. */
  | { kind: 'network' }
  /** Never answers; only an abort ends it (use with fake timers, the router's own timer aborts it). */
  | { kind: 'hang' }
  /** A body larger than any cap. */
  | { kind: 'big'; bytes: number };

export const ok = (text: string): Outcome => ({ kind: 'ok', text });
export const okJson = (value: unknown): Outcome => ({ kind: 'ok', text: JSON.stringify(value) });
export const rate = (o: { retryAfter?: string | string[]; headers?: Record<string, string>; body?: unknown } = {}): Outcome => ({ kind: 'rate', ...o });
/** 429 with a Retry-After of this many seconds. */
export const rateSeconds = (seconds: number | string): Outcome => rate({ retryAfter: String(seconds) });
/** 429 whose body says the daily quota is used up (the wording a provider documents). */
export const rateDay = (retryAfter?: string): Outcome => rate({ ...(retryAfter !== undefined ? { retryAfter } : {}), body: { error: { message: 'Quota exceeded for requests per day (RPD).' } } });
/** 429 whose body says the per-minute quota is used up. */
export const rateMinute = (retryAfter?: string): Outcome => rate({ ...(retryAfter !== undefined ? { retryAfter } : {}), body: { error: { message: 'Rate limit reached on requests per minute (RPM).' } } });
export const serverError = (status = 503, text = '{"error":"upstream down"}'): Outcome => ({ kind: 'http', status, text });
export const network = (): Outcome => ({ kind: 'network' });
export const hang = (): Outcome => ({ kind: 'hang' });

// ---------------------------------------------------------------------------------------------------------------------------------
// The providers' wire formats (what the MODEL says; the server's parser turns it into an AIResponse)

export interface ModelEdit { start_line: number; end_line: number; new_text: string }
export interface ModelAuditFinding { path: string; line: number; quote: string; title?: string; explanation?: string }

export const explanationText = (summary: string, over: Record<string, unknown> = {}): string =>
  JSON.stringify({ kind: 'explanation', summary, evidence_paths: [], limitations: [], ...over });
export const patchText = (path: string, edits: ModelEdit[], over: Record<string, unknown> = {}): string =>
  JSON.stringify({ kind: 'patch', summary: 'A small fix', path, edits, tests: ['Run the checks'], risks: ['AI-written'], ...over });
export const auditText = (findings: ModelAuditFinding[], limitations: string[] = ['Only a window of the file was read.'], over: Record<string, unknown> = {}): string =>
  JSON.stringify({ kind: 'audit_findings', findings: findings.map((f) => ({ title: 'A title', explanation: 'An explanation.', ...f })), limitations, ...over });

export const explanation = (summary: string, over: Record<string, unknown> = {}): Outcome => ok(explanationText(summary, over));
export const patch = (path: string, edits: ModelEdit[], over: Record<string, unknown> = {}): Outcome => ok(patchText(path, edits, over));
export const audit = (findings: ModelAuditFinding[], limitations?: string[], over: Record<string, unknown> = {}): Outcome => ok(auditText(findings, limitations, over));

// ---------------------------------------------------------------------------------------------------------------------------------
// What the provider received

export interface ProviderCall {
  index: number;
  provider: ProviderName;
  url: string;
  /** The key the server put in the header (the provider is allowed to see it; nothing else is). */
  apiKey: string;
  system: string;
  /** The whole prompt text the model got. */
  user: string;
  /** The task word from the prompt (`TASK: audit (light tier)`). */
  task: string | undefined;
  /** The files named in the FILES block. */
  paths: string[];
  /** The raw JSON request body, as sent. */
  body: string;
}

export interface ProviderServer {
  /** Pass this as `fetchImpl` to `handleAssistantRequest`. */
  fetch: typeof fetch;
  /** Every call the provider side received, in order. */
  readonly log: ProviderCall[];
  /** Queue outcomes for one provider (or `all`): each call to that provider takes the next one. */
  queue(provider: ProviderName | 'all', ...outcomes: Outcome[]): ProviderServer;
  /** A function that decides an outcome per call (used when a provider's queue is empty). Return `undefined` to fall through. */
  script(fn: (call: ProviderCall) => Outcome | undefined): ProviderServer;
  /** What happens when nothing else decides. The default is a valid empty audit answer for an audit and a one-line explanation otherwise. */
  fallback(fn: (call: ProviderCall) => Outcome): ProviderServer;
  /** Calls whose prompt was for this task (and optionally this file). */
  calls(task?: string, path?: string): ProviderCall[];
  /** How many outcomes are still queued. */
  queued(): number;
  /** The whole text every call carried (system, prompt, body), for "was X ever sent" checks. */
  sentText(): string;
}

const taskOf = (user: string): string | undefined => /^TASK: (\w+)/m.exec(user)?.[1];
function filesOf(user: string): string[] {
  const m = /<data name="files">\n([\s\S]*?)\n<\/data>/.exec(user);
  if (!m) return [];
  return m[1]!.split('\n').map((l) => l.replace(/^- /, '')).filter((l) => l && l !== '(none selected)');
}

function parseCall(url: string, init: RequestInit, index: number): ProviderCall {
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries((init.headers ?? {}) as Record<string, string>)) headers[k.toLowerCase()] = v;
  const raw = String(init.body ?? '{}');
  const j = JSON.parse(raw) as Record<string, any>;
  const provider = providerOfUrl(url);
  let system = '';
  let user = '';
  if (provider === 'gemini') {
    system = String(j.systemInstruction?.parts?.[0]?.text ?? '');
    user = String(j.contents?.[0]?.parts?.[0]?.text ?? '');
  } else {
    system = String(j.messages?.[0]?.content ?? '');
    user = String(j.messages?.[1]?.content ?? '');
  }
  const apiKey = headers['x-goog-api-key'] ?? (headers.authorization ?? '').replace(/^Bearer /, '');
  return { index, provider: provider === 'other' ? 'gemini' : provider, url, apiKey, system, user, task: taskOf(user), paths: filesOf(user), body: raw };
}

const wire = (provider: ProviderName, text: string): unknown =>
  provider === 'gemini' ? { candidates: [{ content: { parts: [{ text }] } }] } : { choices: [{ message: { content: text } }] };

export function createProviderServer(): ProviderServer {
  const log: ProviderCall[] = [];
  const queues = new Map<ProviderName, Outcome[]>();
  const scripts: Array<(call: ProviderCall) => Outcome | undefined> = [];
  let fb: (call: ProviderCall) => Outcome = (call) => (call.task === 'audit' ? audit([]) : explanation('A plain answer.'));

  const decide = (call: ProviderCall): Outcome => {
    const q = queues.get(call.provider);
    if (q && q.length > 0) return q.shift()!;
    for (const s of scripts) { const o = s(call); if (o) return o; }
    return fb(call);
  };

  const fetchImpl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const call = parseCall(String(input), init, log.length);
    log.push(call);
    const out = decide(call);
    const signal = init.signal as AbortSignal | undefined;
    const aborted = (): DOMException => new DOMException('The operation was aborted.', 'AbortError');
    if (signal?.aborted) throw aborted();
    switch (out.kind) {
      case 'network': throw new TypeError('fetch failed');
      case 'hang':
        return new Promise<Response>((_resolve, reject) => { signal?.addEventListener('abort', () => reject(aborted()), { once: true }); });
      case 'big': return new Response('x'.repeat(out.bytes), { status: 200 });
      case 'ok': return new Response(JSON.stringify(wire(call.provider, out.text)), { status: 200, headers: { 'content-type': 'application/json' } });
      case 'http': return new Response(out.text ?? '', { status: out.status, headers: { 'content-type': 'application/json', ...(out.headers ?? {}) } });
      case 'rate': {
        const h = new Headers({ 'content-type': 'application/json', ...(out.headers ?? {}) });
        const ra = out.retryAfter;
        if (Array.isArray(ra)) for (const v of ra) h.append('retry-after', v);
        else if (ra !== undefined) h.set('retry-after', ra);
        const body = out.body === undefined ? '' : typeof out.body === 'string' ? out.body : JSON.stringify(out.body);
        return new Response(body, { status: 429, headers: h });
      }
    }
  }) as typeof fetch;

  const server: ProviderServer = {
    fetch: fetchImpl,
    log,
    queue(provider, ...outcomes) {
      for (const p of provider === 'all' ? PROVIDER_NAMES : [provider]) queues.set(p, [...(queues.get(p) ?? []), ...outcomes]);
      return server;
    },
    script(fn) { scripts.push(fn); return server; },
    fallback(fn) { fb = fn; return server; },
    calls: (task, path) => log.filter((c) => (task === undefined || c.task === task) && (path === undefined || c.paths.includes(path))),
    queued: () => [...queues.values()].reduce((n, q) => n + q.length, 0),
    sentText: () => log.map((c) => `${c.system}\n${c.user}\n${c.body}`).join('\n'),
  };
  return server;
}

// ---------------------------------------------------------------------------------------------------------------------------------
// The bridge: the browser's `requestAssistant` service over the REAL API handler

export interface BridgeResponse { status: number; text: string; headers: Record<string, string> }

export interface ServerBridge {
  /** The browser service: pass it as `requestAssistant` (or call it as a script in the crew AI world). */
  call(request: AIRequest, options?: { signal?: AbortSignal }): Promise<AIResult>;
  /** The `fetch` the browser code uses (it goes to the real handler). */
  route: typeof fetch;
  /** Every request the browser built, as the handler received it. */
  readonly requests: AIRequest[];
  /** Every HTTP response the browser received (status, headers, text). */
  readonly responses: BridgeResponse[];
  /** Replace the server environment (for example to remove a key). */
  setEnv(env: Readonly<Record<string, string | undefined>>): void;
}

export function serverBackedRequestAssistant(
  env: Readonly<Record<string, string | undefined>> = LIVE_ENV,
  provider: ProviderServer = createProviderServer(),
  opts: { clock?: Clock } = {},
): ServerBridge {
  let current = env;
  const requests: AIRequest[] = [];
  const responses: BridgeResponse[] = [];
  const route = (async (input: RequestInfo | URL, init?: RequestInit) => {
    try { requests.push(JSON.parse(String(init?.body ?? '{}')) as AIRequest); } catch { /* a hostile body is still sent on */ }
    const res = await handleAssistantRequest(new Request(new URL(String(input), 'http://localhost'), init), current, {
      fetchImpl: provider.fetch,
      ...(opts.clock ? { clock: opts.clock } : {}),
    });
    const copy = res.clone();
    const headers: Record<string, string> = {};
    copy.headers.forEach((v, k) => { headers[k] = v; });
    responses.push({ status: copy.status, text: await copy.text(), headers });
    return res;
  }) as typeof fetch;
  return {
    call: (request, options = {}) => requestAssistant(request, { ...(options.signal ? { signal: options.signal } : {}), fetchImpl: route }),
    route,
    requests,
    responses,
    setEnv: (next) => { current = next; },
  };
}
