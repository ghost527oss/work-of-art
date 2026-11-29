// @node: F14.2
// 429 wait-time passthrough: a provider's "busy for N seconds" reaches the browser as two small values
// (retryAfterSeconds, limit) and a Retry-After header, and nothing else from the provider does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleAssistantRequest } from '../api/assistant';
import { AI_LIVE } from '../src/config/aiLive';
import { requestAssistant, AssistantError } from '../src/engine/aiAssistant';
import { combineRateLimits, type Attempt } from '../src/engine/live/modelRouter';
import { callProvider, readRateLimitHint, type CallArgs } from '../src/engine/live/providers';
import { aiBegin, aiFail, idleAI } from '../src/store/aiSlice';
import { beginAIRequest, failAIRequest } from '../src/store/aiActions';
import { initialState } from '../src/store/useStudioStore';
import { ApiErrorSchema, IngestEventSchema, type AIRequest, type ApiError } from '../src/types/contracts';
import { IMG_FIXTURE, makeSystem } from './helpers/aiHarness';
import { providerOfUrl } from './helpers/fakeProviders';

// ---------------------------------------------------------------------------
// A fake fetch that can set response headers (the shared helper cannot). No network is touched.
// ---------------------------------------------------------------------------
type Provider = 'gemini' | 'groq' | 'openrouter';
interface Step { status?: number; headers?: Record<string, string>; text?: string; json?: unknown }
function fakeFetch(script: (provider: Provider | 'other') => Step) {
  const calls: string[] = [];
  const fetchImpl = (async (input: RequestInfo | URL) => {
    const provider = providerOfUrl(String(input));
    calls.push(provider);
    const step = script(provider);
    const body = step.text ?? (step.json !== undefined ? JSON.stringify(step.json) : '');
    return new Response(body, { status: step.status ?? 429, headers: { 'content-type': 'application/json', ...step.headers } });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const KEYS = { GEMINI_API_KEY: 'KEY_G_sentinel', GROQ_API_KEY: 'KEY_Q_sentinel', OPENROUTER_API_KEY: 'KEY_O_sentinel' };
const LIVE = { AI_MODE: 'live', ...KEYS };
const baseReq = { requestId: 'req-1', instruction: 'Explain this file.', taskType: 'explain', selectedPaths: ['src/main.ts'] };
const post = (body: unknown = baseReq) =>
  new Request('http://localhost/api/assistant', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const T0 = Date.parse('Sun, 06 Nov 1994 08:49:37 GMT');
const fixedClock = { now: () => T0 };

interface Answer { status: number; error: Record<string, unknown>; retryAfter: string | null; headers: Record<string, string>; text: string }
async function ask(script: (p: Provider | 'other') => Step, env: Record<string, string> = LIVE, clock = fixedClock): Promise<Answer & { calls: string[] }> {
  const f = fakeFetch(script);
  const res = await handleAssistantRequest(post(), env, { fetchImpl: f.fetchImpl, clock });
  const text = await res.text();
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  return { status: res.status, error: (JSON.parse(text) as { error: Record<string, unknown> }).error, retryAfter: res.headers.get('retry-after'), headers, text, calls: f.calls };
}
const ALL_BUSY = 'Gemini, Groq and OpenRouter are at their free limit right now. Try again in a minute.';

beforeEach(() => { vi.spyOn(console, 'info').mockImplementation(() => undefined); });
afterEach(() => vi.restoreAllMocks());

describe('end to end: handleAssistantRequest', () => {
  it('Retry-After: 7 from every provider gives retryAfterSeconds 7, limit unknown, and a Retry-After header', async () => {
    const a = await ask(() => ({ headers: { 'retry-after': '7' } }));
    expect(a.status).toBe(429);
    expect(a.calls).toEqual(['gemini', 'groq', 'openrouter']);
    expect(a.error).toEqual({ code: 'rate_limited', message: ALL_BUSY, retryAfterSeconds: 7, limit: 'unknown' });
    expect(a.retryAfter).toBe('7');
    expect(ApiErrorSchema.safeParse(a.error).success).toBe(true);
    expect(a.headers['cache-control']).toBe('no-store');
  });

  it('a bare 429 keeps the old answer, with limit unknown, no wait, and no Retry-After header', async () => {
    const a = await ask(() => ({}));
    expect(a.status).toBe(429);
    expect(a.error).toEqual({ code: 'rate_limited', message: ALL_BUSY, limit: 'unknown' });
    expect(a.retryAfter).toBeNull();
  });

  it('Retry-After as an HTTP date becomes seconds from the injected clock; a past date is 0', async () => {
    const future = new Date(T0 + 30_000).toUTCString();
    const a = await ask(() => ({ headers: { 'retry-after': future } }));
    expect(a.error.retryAfterSeconds).toBe(30);
    expect(a.retryAfter).toBe('30');
    const past = new Date(T0 - 60_000).toUTCString();
    const b = await ask(() => ({ headers: { 'retry-after': past } }));
    expect(b.error.retryAfterSeconds).toBe(0);
    expect(b.retryAfter).toBe('0');
  });

  it('two or three providers combine: the shortest wait wins; a provider with no wait does not hide the others', async () => {
    const waits: Record<string, string> = { gemini: '20', groq: '9', openrouter: '15' };
    const a = await ask((p) => ({ headers: { 'retry-after': waits[p] ?? '999' } }));
    expect(a.error.retryAfterSeconds).toBe(9);
    expect(a.retryAfter).toBe('9');
    const b = await ask((p) => (p === 'groq' ? { headers: { 'retry-after': '40' } } : {}));
    expect(b.error.retryAfterSeconds).toBe(40);
    const c = await ask(() => ({}));
    expect('retryAfterSeconds' in c.error).toBe(false);
  });

  it('limit: day only if every limited provider said day; minute if any said minute; otherwise unknown', async () => {
    const dayBody = { error: { message: 'Quota exceeded for requests per day (RPD).' } };
    const minuteBody = { error: { message: 'Rate limit reached on tokens per minute (TPM).' } };
    const a = await ask(() => ({ json: dayBody }));
    expect(a.error.limit).toBe('day');
    const b = await ask((p) => ({ json: p === 'groq' ? minuteBody : dayBody }));
    expect(b.error.limit).toBe('minute');
    const c = await ask((p) => (p === 'openrouter' ? {} : { json: dayBody }));
    expect(c.error.limit).toBe('unknown');
    const d = await ask((p) => (p === 'openrouter' ? { json: minuteBody } : {}));
    expect(d.error.limit).toBe('minute');
  });

  it('Gemini style: retryDelay and the quota id in error.details', async () => {
    const body = (quotaId: string, retryDelay: string) => ({
      error: {
        code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED',
        details: [
          { '@type': 'type.googleapis.com/google.rpc.QuotaFailure', violations: [{ quotaMetric: 'generativelanguage.googleapis.com/generate_content_free_tier_requests', quotaId }] },
          { '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay },
        ],
      },
    });
    const only = { AI_MODE: 'live', GEMINI_API_KEY: 'KEY_G_sentinel' };
    const m = await ask(() => ({ json: body('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '12s') }), only);
    expect(m.error).toMatchObject({ retryAfterSeconds: 12, limit: 'minute' });
    const frac = await ask(() => ({ json: body('GenerateRequestsPerMinutePerProjectPerModel-FreeTier', '12.5s') }), only);
    expect(frac.error.retryAfterSeconds).toBe(13);
    const d = await ask(() => ({ json: body('GenerateRequestsPerDayPerProjectPerModel-FreeTier', '70236s') }), only);
    expect(d.error).toMatchObject({ retryAfterSeconds: 70236, limit: 'day' });
    expect(d.retryAfter).toBe('70236');
  });

  it('Groq style: reset headers (duration strings), and retry-after wins when present', async () => {
    const only = { AI_MODE: 'live', GROQ_API_KEY: 'KEY_Q_sentinel' };
    const a = await ask(() => ({ headers: { 'x-ratelimit-reset-requests': '2m59.56s', 'x-ratelimit-reset-tokens': '7.66s' } }), only);
    expect(a.error.retryAfterSeconds).toBe(8);
    const b = await ask(() => ({ headers: { 'retry-after': '2', 'x-ratelimit-reset-requests': '2m59.56s', 'x-ratelimit-reset-tokens': '7.66s' } }), only);
    expect(b.error.retryAfterSeconds).toBe(2);
    const c = await ask(() => ({ headers: { 'x-ratelimit-reset-requests': '1m30s' } }), only);
    expect(c.error.retryAfterSeconds).toBe(90);
  });

  it('OpenRouter style: X-RateLimit-Reset as epoch milliseconds, and a per-day name in the error body', async () => {
    const only = { AI_MODE: 'live', OPENROUTER_API_KEY: 'KEY_O_sentinel' };
    const body = { error: { code: 429, message: 'Rate limit exceeded: free-models-per-day', metadata: { error_type: 'rate_limit_exceeded' } } };
    const a = await ask(() => ({ json: body, headers: { 'x-ratelimit-reset': String(T0 + 45_000), 'x-ratelimit-limit': '50', 'x-ratelimit-remaining': '0' } }), only);
    expect(a.error).toMatchObject({ retryAfterSeconds: 45, limit: 'day' });
  });

  it('non-429 failures are unchanged: no wait fields and no Retry-After header, even with hints present', async () => {
    for (const status of [500, 503, 401, 403, 400]) {
      const a = await ask(() => ({ status, headers: { 'retry-after': '7' }, json: { error: { message: 'requests per day', retryDelay: '5s' } } }));
      expect(a.status, String(status)).toBe(502);
      expect(a.error).toMatchObject({ code: 'upstream_failure' });
      expect('retryAfterSeconds' in a.error).toBe(false);
      expect('limit' in a.error).toBe(false);
      expect(a.retryAfter).toBeNull();
    }
    // A mix of a 429 and a 500 is still an upstream failure, not a rate limit.
    const mixed = await ask((p) => (p === 'gemini' ? { headers: { 'retry-after': '7' } } : { status: 500 }));
    expect(mixed.status).toBe(502);
    expect('retryAfterSeconds' in mixed.error).toBe(false);
    expect(mixed.retryAfter).toBeNull();
  });
});

describe('hostile values are clamped or ignored', () => {
  it('Retry-After 99999999 is clamped to one day, in the body and the header', async () => {
    const a = await ask(() => ({ headers: { 'retry-after': '99999999' } }));
    expect(a.error.retryAfterSeconds).toBe(86_400);
    expect(a.retryAfter).toBe('86400');
  });

  it('negative, NaN, words, exponent forms, huge strings, and odd dates are ignored', () => {
    const bad = ['-5', 'NaN', 'Infinity', 'abc', '1e9', '12abc', ' ', '', '9'.repeat(10_000), '0x10', '1.5.2', 'Sun, 99 Foo 2020 99:99:99 GMT', 'tomorrow'];
    for (const v of bad) {
      const h = new Headers({ 'retry-after': v });
      expect(readRateLimitHint(h, undefined, T0), JSON.stringify(v.slice(0, 20))).toEqual({});
    }
    // The same through the server answer.
    return ask(() => ({ headers: { 'retry-after': '-5' } })).then((a) => {
      expect('retryAfterSeconds' in a.error).toBe(false);
      expect(a.retryAfter).toBeNull();
    });
  });

  it('hostile reset headers are ignored or clamped', () => {
    const h = (name: string, v: string) => readRateLimitHint(new Headers({ [name]: v }), undefined, T0);
    expect(h('x-ratelimit-reset-requests', 'soon')).toEqual({});
    expect(h('x-ratelimit-reset-tokens', '-3s')).toEqual({});
    expect(h('x-ratelimit-reset-tokens', '1m1m1m1m')).toEqual({ waitSeconds: 240 });
    expect(h('x-ratelimit-reset', '99999999999999')).toEqual({ waitSeconds: 86_400 });
    expect(h('x-ratelimit-reset', String(T0 - 5000))).toEqual({ waitSeconds: 0 });
    expect(h('x-ratelimit-reset', '5')).toEqual({ waitSeconds: 5 });
    expect(h('x-ratelimit-reset-tokens', '250ms')).toEqual({ waitSeconds: 1 });
    expect(h('x-ratelimit-reset-requests', '1h2m3s')).toEqual({ waitSeconds: 3723 });
  });

  it('odd bodies are ignored without throwing: arrays, null, strings, numbers, deep nesting, wrong types', () => {
    const body = (v: unknown) => readRateLimitHint(undefined, typeof v === 'string' ? v : JSON.stringify(v), T0);
    for (const v of [[1, 2, 3], null, 'plain text', '"quoted"', 42, true, '', '{', '[[[[[[', [{ retryDelay: 5 }], { retryDelay: { s: 5 } }, { error: { details: 'x' } }]) {
      expect(body(v), JSON.stringify(v)).toEqual({});
    }
    let deep: unknown = { retryDelay: '5s' };
    for (let i = 0; i < 60; i++) deep = { a: deep };
    expect(body(deep)).toEqual({});
    expect(body({ error: { details: [{ retryDelay: '99999999999s' }] } })).toEqual({ waitSeconds: 86_400 });
    expect(body({ error: { details: [{ retryDelay: '-5s' }] } })).toEqual({});
    expect(body({ error: { details: [{ retryDelay: '5 seconds' }] } })).toEqual({});
    expect(body({ error: { message: 'Please try again in 7m12s. Limit 6000 tokens per minute (TPM)' } })).toEqual({ waitSeconds: 432, limit: 'minute' });
  });

  it('a body larger than the cap is dropped, but the headers still count, and nothing throws', async () => {
    const big = JSON.stringify({ error: { message: 'requests per day', details: [{ retryDelay: '5s' }], pad: 'x'.repeat(AI_LIVE.maxProviderBodyBytes) } });
    const f = fakeFetch(() => ({ text: big, headers: { 'retry-after': '11' } }));
    const args: CallArgs = { provider: 'groq', model: 'openai/gpt-oss-20b', apiKey: 'K', system: 's', user: 'u', maxOutputTokens: 100, timeoutMs: 1000, fetchImpl: f.fetchImpl };
    expect(await callProvider(args)).toEqual({ ok: false, outcome: 'rate_limited', waitSeconds: 11 });
  });

  it('a body that fails mid-read still ends as rate_limited with the header values', async () => {
    const fetchImpl = (async () => {
      const stream = new ReadableStream<Uint8Array>({ pull() { throw new Error('PROVIDER_STREAM_SENTINEL'); } });
      return new Response(stream, { status: 429, headers: { 'retry-after': '4' } });
    }) as typeof fetch;
    const r = await callProvider({ provider: 'groq', model: 'openai/gpt-oss-20b', apiKey: 'K', system: 's', user: 'u', maxOutputTokens: 100, timeoutMs: 1000, fetchImpl });
    expect(r).toEqual({ ok: false, outcome: 'rate_limited', waitSeconds: 4 });
  });
});

describe('combineRateLimits (pure)', () => {
  const limited = (provider: Attempt['provider'], rateLimit?: Attempt['rateLimit']): Attempt => ({ provider, outcome: 'rate_limited', ...(rateLimit ? { rateLimit } : {}) });
  it('smallest wait present; omitted when none', () => {
    expect(combineRateLimits([limited('gemini', { waitSeconds: 30 }), limited('groq', { waitSeconds: 5 }), limited('openrouter')])).toEqual({ retryAfterSeconds: 5, limit: 'unknown' });
    expect(combineRateLimits([limited('gemini'), limited('groq')])).toEqual({ limit: 'unknown' });
    expect(combineRateLimits([limited('gemini', { waitSeconds: 0 })])).toEqual({ retryAfterSeconds: 0, limit: 'unknown' });
    expect(combineRateLimits([])).toEqual({ limit: 'unknown' });
  });
  it('day only if every limited provider said day; minute if any said minute', () => {
    const day = (p: Attempt['provider']) => limited(p, { limit: 'day' });
    expect(combineRateLimits([day('gemini'), day('groq')]).limit).toBe('day');
    expect(combineRateLimits([day('gemini'), limited('groq')]).limit).toBe('unknown');
    expect(combineRateLimits([day('gemini'), limited('groq', { limit: 'minute' })]).limit).toBe('minute');
    expect(combineRateLimits([limited('gemini', { limit: 'unknown' }), limited('groq', { limit: 'minute' })]).limit).toBe('minute');
  });
  it('keeps one hint per provider and ignores attempts that were not rate limited', () => {
    const attempts: Attempt[] = [limited('gemini', { waitSeconds: 50 }), limited('gemini', { waitSeconds: 20 }), { provider: 'groq', outcome: 'error' }, { provider: 'openrouter', outcome: 'timeout', rateLimit: { waitSeconds: 1, limit: 'minute' } }];
    expect(combineRateLimits(attempts)).toEqual({ retryAfterSeconds: 20, limit: 'unknown' });
  });
});

describe('provider text never leaves the adapter', () => {
  const BODY = 'PROVIDER_BODY_SENTINEL_61';
  const HDR = 'PROVIDER_HEADER_SENTINEL_62';

  it('sentinels in the 429 body and headers are absent from the response JSON, its headers, and the server log', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const a = await ask(() => ({
      headers: { 'retry-after': '7', 'x-request-id': HDR, 'x-ratelimit-reset-tokens': `5s`, 'x-custom-note': `${HDR} KEY_G_sentinel` },
      json: { error: { code: 429, message: `${BODY} requests per minute KEY_Q_sentinel`, details: [{ retryDelay: '3s', note: BODY }, { '@type': BODY }], extra: BODY } },
    }));
    expect(a.error).toEqual({ code: 'rate_limited', message: ALL_BUSY, retryAfterSeconds: 7, limit: 'minute' });
    const surfaces = [a.text, JSON.stringify(a.headers), spies.flatMap((s) => s.mock.calls.map((c) => c.join(' '))).join('\n')].join('\n');
    for (const bad of [BODY, HDR, 'KEY_', 'x-request-id', 'x-custom-note']) expect(surfaces, bad).not.toContain(bad);
    expect(Object.keys(a.error).sort()).toEqual(['code', 'limit', 'message', 'retryAfterSeconds']);
    expect(Object.keys(a.headers).sort()).toEqual(['cache-control', 'content-type', 'retry-after', 'x-content-type-options']);
  });

  it('the adapter result holds a number and a word only', async () => {
    const f = fakeFetch(() => ({ headers: { 'retry-after': '7', 'x-note': HDR }, json: { error: { message: `${BODY} per day`, retryDelay: '3s' } } }));
    const r = await callProvider({ provider: 'gemini', model: 'gemini-3.1-flash-lite', apiKey: 'K', system: 's', user: 'u', maxOutputTokens: 100, timeoutMs: 1000, fetchImpl: f.fetchImpl });
    expect(r).toEqual({ ok: false, outcome: 'rate_limited', waitSeconds: 7, limit: 'day' });
    expect(JSON.stringify(r)).not.toContain(BODY);
  });

  it('end to end through the browser controller: the Log, the failed AI state, and the console hold no provider text', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const sys = await makeSystem({
      env: LIVE,
      files: IMG_FIXTURE,
      script: () => ({ status: 429, text: JSON.stringify({ error: { message: `${BODY} KEY_G_sentinel`, details: [{ retryDelay: '3s' }] } }) }),
    });
    sys.send({ taskType: 'explain', selectedPaths: ['index.html'], includeContent: false, finding: undefined, findingId: undefined });
    sys.actions.acceptNotice!();
    await sys.settle();
    const s = sys.store.getState();
    expect(s.ai.status).toBe('failed');
    expect(s.ai.error).toMatchObject({ code: 'rate_limited' });
    const text = [JSON.stringify(s.ai), JSON.stringify(s.log), spies.flatMap((x) => x.mock.calls.map((c) => c.join(' '))).join('\n')].join('\n');
    for (const bad of [BODY, 'KEY_G_sentinel']) expect(text, bad).not.toContain(bad);
    expect(s.log[s.log.length - 1]!.message).toBe('AI request failed: rate_limited.');
  });
});

describe('contracts: older answers still parse', () => {
  it('ApiError with and without the new fields; bad values are refused', () => {
    expect(ApiErrorSchema.parse({ code: 'rate_limited', message: 'Busy.' })).toEqual({ code: 'rate_limited', message: 'Busy.' });
    expect(ApiErrorSchema.parse({ code: 'rate_limited', message: 'Busy.', resetAt: '2030-01-01T00:00:00.000Z' })).toMatchObject({ resetAt: '2030-01-01T00:00:00.000Z' });
    expect(ApiErrorSchema.parse({ code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 7, limit: 'minute' })).toEqual({ code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 7, limit: 'minute' });
    expect(ApiErrorSchema.safeParse({ code: 'rate_limited', message: 'x', retryAfterSeconds: 0, limit: 'day' }).success).toBe(true);
    expect(ApiErrorSchema.safeParse({ code: 'rate_limited', message: 'x', retryAfterSeconds: 86_400 }).success).toBe(true);
    for (const retryAfterSeconds of [86_401, -1, 1.5, '7', Number.NaN, null]) {
      expect(ApiErrorSchema.safeParse({ code: 'rate_limited', message: 'x', retryAfterSeconds }).success, String(retryAfterSeconds)).toBe(false);
    }
    for (const limit of ['week', '', 'DAY', 1, null]) {
      expect(ApiErrorSchema.safeParse({ code: 'rate_limited', message: 'x', limit }).success, String(limit)).toBe(false);
    }
  });
  it('an ingest error event still parses with and without the fields', () => {
    expect(IngestEventSchema.safeParse({ type: 'error', error: { code: 'rate_limited', message: 'm' } }).success).toBe(true);
    expect(IngestEventSchema.safeParse({ type: 'error', error: { code: 'rate_limited', message: 'm', retryAfterSeconds: 3, limit: 'unknown' } }).success).toBe(true);
  });
});

describe('browser: requestAssistant copies the two fields', () => {
  const request: AIRequest = { requestId: 'req-1', instruction: 'Explain this file.', taskType: 'explain', selectedPaths: ['src/main.ts'] };
  const serverSays = (status: number, body: string): typeof fetch => (async () => new Response(body, { status })) as typeof fetch;
  const caught = async (fetchImpl: typeof fetch): Promise<AssistantError> => {
    try { await requestAssistant(request, { fetchImpl }); } catch (e) { return e as AssistantError; }
    throw new Error('expected a failure');
  };

  it('copies a valid number and word into AssistantError and toApiError', async () => {
    const e = await caught(serverSays(429, JSON.stringify({ error: { code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 7, limit: 'minute' } })));
    expect(e).toBeInstanceOf(AssistantError);
    expect(e.code).toBe('rate_limited');
    expect(e.retryAfterSeconds).toBe(7);
    expect(e.limit).toBe('minute');
    expect(e.toApiError()).toEqual({ code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 7, limit: 'minute' });
  });

  it('an older answer without the fields gives an error without them', async () => {
    const e = await caught(serverSays(429, JSON.stringify({ error: { code: 'rate_limited', message: 'Busy.' } })));
    expect(e.retryAfterSeconds).toBeUndefined();
    expect(e.limit).toBeUndefined();
    expect(e.toApiError()).toEqual({ code: 'rate_limited', message: 'Busy.' });
  });

  it('hostile server values are not copied', async () => {
    for (const bad of [{ retryAfterSeconds: 99_999_999, limit: 'weekly' }, { retryAfterSeconds: '7', limit: 7 }, { retryAfterSeconds: -1, limit: null }, { retryAfterSeconds: 1.5, limit: {} }, { retryAfterSeconds: [7], limit: ['day'] }]) {
      const e = await caught(serverSays(429, JSON.stringify({ error: { code: 'rate_limited', message: 'Busy.', ...bad } })));
      expect(e.toApiError(), JSON.stringify(bad)).toEqual({ code: 'rate_limited', message: 'Busy.' });
    }
  });

  it('a Retry-After 7 from the provider reaches the browser error through the real handler', async () => {
    const f = fakeFetch(() => ({ headers: { 'retry-after': '7' } }));
    const route = (async (input: RequestInfo | URL, init?: RequestInit) =>
      handleAssistantRequest(new Request(new URL(String(input), 'http://localhost'), init), LIVE, { fetchImpl: f.fetchImpl, clock: fixedClock })) as typeof fetch;
    const e = await caught(route);
    expect(e.code).toBe('rate_limited');
    expect(e.retryAfterSeconds).toBe(7);
    expect(e.limit).toBe('unknown');
    expect(e.message).toBe(ALL_BUSY);
  });
});

describe('the failed AI state keeps a number and a word, and nothing else', () => {
  const summary = { taskType: 'explain', selectedCount: 1, includesContent: false };
  it('aiFail keeps retryAfterSeconds and limit', () => {
    const pending = aiBegin(idleAI(), 'r1', summary);
    const failed = aiFail(pending, 'r1', { code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 7, limit: 'day' });
    expect(failed.status).toBe('failed');
    expect(failed.error).toEqual({ code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 7, limit: 'day' });
  });
  it('anything else on the error object, and any out-of-range value, is dropped', () => {
    const pending = aiBegin(idleAI(), 'r1', summary);
    const hostile = { code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 99_999_999, limit: 'weekly', providerText: 'PROVIDER_BODY_SENTINEL', headers: { a: 'b' } } as unknown as ApiError;
    const failed = aiFail(pending, 'r1', hostile);
    expect(failed.error).toEqual({ code: 'rate_limited', message: 'Busy.' });
    expect(JSON.stringify(failed)).not.toContain('PROVIDER_BODY_SENTINEL');
  });
  it('failAIRequest stores them, and the Log line stays the fixed sentence', () => {
    const s0 = beginAIRequest(initialState(), 'r1', summary, 1);
    const s1 = failAIRequest(s0, 'r1', new AssistantError('rate_limited', 'Busy.', undefined, { retryAfterSeconds: 12, limit: 'minute' }).toApiError(), 2);
    expect(s1.ai.status).toBe('failed');
    expect(s1.ai.error).toEqual({ code: 'rate_limited', message: 'Busy.', retryAfterSeconds: 12, limit: 'minute' });
    expect(s1.log[s1.log.length - 1]!.message).toBe('AI request failed: rate_limited.');
  });
});
