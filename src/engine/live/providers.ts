// @node: F11.3
// @node: F14.2 (429 wait-time passthrough: only a wait in seconds and a limit word leave this file)
// The three provider adapters. Server only. Each call: a fixed endpoint, the key in a header, no redirects, an output cap,
// a body size cap, and an outcome WORD on failure (never a status text, a header, or any part of a body).
import { AI_LIVE } from '../../config/aiLive';
import { PROVIDERS, isValidModelName, type AIProviderId } from '../../config/aiProviders';
import { MAX_RETRY_AFTER_SECONDS, type RateLimitKind } from '../../types/contracts';

export type CallFailure = 'rate_limited' | 'timeout' | 'error' | 'key_rejected' | 'aborted';
/** What a 429 may tell us, already reduced to two small values. Never any provider text. */
export interface RateLimitHint { waitSeconds?: number; limit?: RateLimitKind }
export type CallResult =
  | { ok: true; text: string; truncated?: boolean }
  | ({ ok: false; outcome: CallFailure } & RateLimitHint);

export interface CallArgs {
  provider: AIProviderId;
  model: string;
  apiKey: string;
  system: string;
  user: string;
  maxOutputTokens: number;
  timeoutMs: number;
  /** The browser's request signal: when it aborts, the call stops with `aborted`. */
  signal?: AbortSignal;
  fetchImpl: typeof fetch;
  /** The clock used to turn an HTTP date or an epoch reset time into seconds. Defaults to `Date.now`. */
  now?: () => number;
}

// ---------------------------------------------------------------------------
// 429 hints (A2, design 10). Server only. Reads three places, in this order of trust, and keeps two values.
//
// Public documentation checked on 2026-11-27 (header and body names are what the docs and public reports show;
// the real answers are Unverified until a live run):
// - Gemini API (Google AI Studio): the 429 body is a Google error with `error.details[]`. A `RetryInfo` entry carries
//   `retryDelay` as a duration string such as "12s". A `QuotaFailure` entry lists `violations[].quotaId`, whose names read
//   like `GenerateRequestsPerMinutePerProjectPerModel-FreeTier` or `GenerateRequestsPerDayPerProjectPerModel-FreeTier`.
//   Daily quotas reset at midnight Pacific time. No Retry-After header is documented.
//   https://aistudio.google.com/docs/rate-limits and https://aistudio.google.com/docs/troubleshooting
// - Groq: `retry-after` (seconds, set on 429 only), `x-ratelimit-reset-requests` (the per-DAY requests window, a duration
//   such as "2m59.56s") and `x-ratelimit-reset-tokens` (the per-MINUTE tokens window, such as "7.66s").
//   The limits are named RPM, RPD, TPM, TPD. https://console.groq.com/docs/rate-limits
// - OpenRouter: 429 body `{ error: { code: 429, message, metadata: { error_type } } }`; when OpenRouter itself limits, the
//   response has `X-RateLimit-Limit`, `X-RateLimit-Remaining` and `X-RateLimit-Reset` (epoch milliseconds), and a
//   `Retry-After` header when every upstream provider gave a hint. Free `:free` models: 20 per minute and 50 or 1000 per day.
//   https://openrouter.ai/docs/api_reference/limits
// Anything else is ignored. Nothing here throws.
// ---------------------------------------------------------------------------

const DURATION_PART = /(\d+(?:\.\d+)?)(ms|h|m|s)/gi;
const DURATION_ALL = /^(?:\d+(?:\.\d+)?(?:ms|h|m|s))+$/i;
const HTTP_DATE = /^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/;
const DAY_WORDS = /per[\s_-]*day|daily|\b(?:rpd|tpd)\b/i;
const MINUTE_WORDS = /per[\s_-]*minute|\b(?:rpm|tpm)\b/i;
const MAX_TEXT = 2000;
const MAX_WALK_NODES = 400;
const MAX_WALK_DEPTH = 8;

/** Seconds as a whole number in 0..86400, or undefined when the number is not usable. */
function clampSeconds(n: number): number | undefined {
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(n));
}

/** "12s", "12.5s", "1m30s", "2m59.56s", "250ms", "1h2m3s", or a plain number of seconds. Anything else is undefined. */
function parseDuration(raw: string): number | undefined {
  const t = raw.trim();
  if (t.length === 0 || t.length > 40) return undefined;
  if (/^\d+(?:\.\d+)?$/.test(t)) return clampSeconds(Number(t));
  if (!DURATION_ALL.test(t)) return undefined;
  let total = 0;
  for (const m of t.matchAll(DURATION_PART)) {
    const n = Number(m[1]);
    const unit = (m[2] ?? '').toLowerCase();
    total += unit === 'h' ? n * 3600 : unit === 'm' ? n * 60 : unit === 'ms' ? n / 1000 : n;
  }
  return clampSeconds(total);
}

/** `Retry-After`: whole seconds, or an HTTP date turned into seconds from `nowMs`. Anything else is undefined. */
function parseRetryAfter(raw: string, nowMs: number): number | undefined {
  const t = raw.trim();
  if (/^\d{1,15}$/.test(t)) return clampSeconds(Number(t));
  if (t.length > 40 || !HTTP_DATE.test(t)) return undefined;
  const at = Date.parse(t);
  if (Number.isNaN(at)) return undefined;
  return clampSeconds(Math.max(0, (at - nowMs) / 1000));
}

/** A reset header: seconds, a duration string, epoch seconds, or epoch milliseconds. */
function parseReset(raw: string, nowMs: number): number | undefined {
  const t = raw.trim();
  if (/^\d{1,16}(?:\.\d+)?$/.test(t)) {
    const n = Number(t);
    if (n >= 1e11) return clampSeconds(Math.max(0, (n - nowMs) / 1000));
    if (n >= 1e9) return clampSeconds(Math.max(0, n - nowMs / 1000));
    return clampSeconds(n);
  }
  return parseDuration(t);
}

function classify(text: string): RateLimitKind | undefined {
  if (DAY_WORDS.test(text)) return 'day';
  if (MINUTE_WORDS.test(text)) return 'minute';
  return undefined;
}

/** Walks a parsed 429 body (bounded) and gathers a retry delay and the words that name the quota. Values are used, never returned. */
function readBody(bodyText: string | undefined): { wait?: number; limit?: RateLimitKind } {
  if (bodyText === undefined || bodyText.length === 0) return {};
  let json: unknown;
  try { json = JSON.parse(bodyText); } catch { return {}; }
  let wait: number | undefined;
  let nodes = 0;
  const words: string[] = [];
  const visit = (value: unknown, depth: number): void => {
    if (depth > MAX_WALK_DEPTH || nodes++ > MAX_WALK_NODES || value === null || typeof value !== 'object') return;
    if (Array.isArray(value)) { for (const v of value) visit(v, depth + 1); return; }
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (typeof v === 'string') {
        const s = v.slice(0, MAX_TEXT);
        if (k === 'retryDelay') {
          const d = parseDuration(s);
          if (d !== undefined && (wait === undefined || d < wait)) wait = d;
        } else if (k === 'quotaId' || k === 'quotaMetric' || k === 'message') {
          words.push(s);
          const m = /try again in ((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i.exec(s);
          const d = m?.[1] !== undefined ? parseDuration(m[1]) : undefined;
          if (d !== undefined && (wait === undefined || d < wait)) wait = d;
        }
      } else if (typeof v === 'object') {
        visit(v, depth + 1);
      }
    }
  };
  visit(json, 0);
  const limit = classify(words.join(' '));
  return { ...(wait !== undefined ? { wait } : {}), ...(limit !== undefined ? { limit } : {}) };
}

/** Reduces a 429 to `{waitSeconds?, limit?}`. Pure and lenient: unparseable input is ignored, nothing throws. */
export function readRateLimitHint(headers: Headers | undefined, bodyText: string | undefined, nowMs: number): RateLimitHint {
  try {
    const body = readBody(bodyText);
    let wait: number | undefined;
    const ra = headers?.get('retry-after');
    if (typeof ra === 'string') wait = parseRetryAfter(ra, nowMs);
    if (wait === undefined) wait = body.wait;
    if (wait === undefined && headers) {
      for (const name of ['x-ratelimit-reset-requests', 'x-ratelimit-reset-tokens', 'x-ratelimit-reset']) {
        const raw = headers.get(name);
        const d = typeof raw === 'string' ? parseReset(raw, nowMs) : undefined;
        if (d !== undefined && (wait === undefined || d < wait)) wait = d;
      }
    }
    return { ...(wait !== undefined ? { waitSeconds: wait } : {}), ...(body.limit !== undefined ? { limit: body.limit } : {}) };
  } catch {
    return {};
  }
}

function statusOutcome(status: number): CallFailure {
  if (status === 429) return 'rate_limited';
  if (status === 401 || status === 403) return 'key_rejected';
  return 'error';
}

/** Reads at most `max` bytes of the response body as text, or returns undefined when it is larger. */
async function readCapped(response: Response, max: number): Promise<string | undefined> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) return undefined;
      chunks.push(value);
    }
  } finally {
    void reader.cancel().catch(() => undefined);
  }
  const all = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { all.set(c, off); off += c.length; }
  return new TextDecoder().decode(all);
}

function buildRequest(args: CallArgs): { url: string; headers: Record<string, string>; body: string } | undefined {
  const info = PROVIDERS[args.provider];
  if (!isValidModelName(args.provider, args.model)) return undefined;
  if (args.provider === 'gemini') {
    return {
      url: info.endpoint.replace('{model}', args.model),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': args.apiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: args.system }] },
        contents: [{ role: 'user', parts: [{ text: args.user }] }],
        generationConfig: { maxOutputTokens: args.maxOutputTokens, temperature: 0.2, responseMimeType: 'application/json' },
      }),
    };
  }
  // Groq and OpenRouter share the OpenAI chat format. JSON mode is not requested: not every model supports it,
  // so the parser accepts a JSON object that is optionally inside a code fence.
  return {
    url: info.endpoint,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${args.apiKey}` },
    body: JSON.stringify({
      model: args.model,
      messages: [{ role: 'system', content: args.system }, { role: 'user', content: args.user }],
      max_tokens: args.maxOutputTokens,
      temperature: 0.2,
    }),
  };
}

function extractText(provider: AIProviderId, json: unknown): { text: string; truncated: boolean } | undefined {
  const j = json as Record<string, unknown> | null;
  if (!j || typeof j !== 'object') return undefined;
  if (provider === 'gemini') {
    const cands = j.candidates;
    if (!Array.isArray(cands) || cands.length === 0) return undefined;
    const parts = (cands[0] as { content?: { parts?: unknown } } | undefined)?.content?.parts;
    if (!Array.isArray(parts)) return undefined;
    const text = parts.map((p) => (p && typeof (p as { text?: unknown }).text === 'string' ? (p as { text: string }).text : '')).join('');
    const finish = (cands[0] as { finishReason?: unknown }).finishReason;
    return text === '' ? undefined : { text, truncated: finish === 'MAX_TOKENS' };
  }
  const choices = j.choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const content = (choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content;
  const finish = (choices[0] as { finish_reason?: unknown } | undefined)?.finish_reason;
  return typeof content === 'string' && content !== '' ? { text: content, truncated: finish === 'length' } : undefined;
}

export async function callProvider(args: CallArgs): Promise<CallResult> {
  const req = buildRequest(args);
  if (!req) return { ok: false, outcome: 'error' };
  if (args.signal?.aborted) return { ok: false, outcome: 'aborted' };

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, args.timeoutMs);
  const onOuterAbort = (): void => controller.abort();
  args.signal?.addEventListener('abort', onOuterAbort, { once: true });
  try {
    const response = await args.fetchImpl(req.url, {
      method: 'POST',
      headers: req.headers,
      body: req.body,
      redirect: 'error',
      signal: controller.signal,
    });
    if (!response.ok) {
      if (response.status !== 429) {
        void response.body?.cancel().catch(() => undefined);
        return { ok: false, outcome: statusOutcome(response.status) };
      }
      // A 429: read the body through the same capped reader, keep only a wait and a limit word, drop the text.
      let errorBody: string | undefined;
      try { errorBody = await readCapped(response, AI_LIVE.maxProviderBodyBytes); } catch { errorBody = undefined; }
      return { ok: false, outcome: 'rate_limited', ...readRateLimitHint(response.headers, errorBody, (args.now ?? Date.now)()) };
    }
    const bodyText = await readCapped(response, AI_LIVE.maxProviderBodyBytes);
    if (bodyText === undefined) return { ok: false, outcome: 'error' };
    let json: unknown;
    try { json = JSON.parse(bodyText); } catch { return { ok: false, outcome: 'error' }; }
    const got = extractText(args.provider, json);
    return got === undefined ? { ok: false, outcome: 'error' } : { ok: true, text: got.text, ...(got.truncated ? { truncated: true } : {}) };
  } catch {
    if (args.signal?.aborted) return { ok: false, outcome: 'aborted' };
    if (timedOut) return { ok: false, outcome: 'timeout' };
    return { ok: false, outcome: 'error' };
  } finally {
    clearTimeout(timer);
    args.signal?.removeEventListener('abort', onOuterAbort);
  }
}
