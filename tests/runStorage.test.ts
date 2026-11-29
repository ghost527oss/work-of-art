// @node: F14.11
import { describe, expect, it } from 'vitest';
import { CREW_RUN_LIMITS } from '../src/config/crewRunLimits';
import { buildCrewQueue } from '../src/engine/crewQueue';
import { setAudit, setQueue, setWait, startCrewRunState, pauseForQuota, markItem, advance } from '../src/store/crewRunState';
import {
  RUN_KEY, RUN_REASONS, RunBookmarkSchema, buildBookmark, clearRun, createRunBookmarkPort, loadRun, saveRun, validateBookmark, type RunBookmark,
} from '../src/store/runStorage';
import { RUN_KEY_NAME } from '../src/store/sessionRecord';
import { SENTINELS, SENTINEL_AI_NOTE, SENTINEL_AI_TITLE, aiFound, autoFix, makeCtx, manyAuto, staticAi } from './helpers/runFixtures';
import { recordingStorage, throwingStorage } from './helpers/sessionFakes';

const HASH = 'a1b2c3d4';
const GOOD: RunBookmark = {
  version: 1, runId: 'r-abc123', repoKey: 'github:octo/shop@main', savedAt: 1_700_000_000_000, index: 2,
  remaining: ['scan.html.target-blank|index.html|12345678|1', 'scan.backend.sql-concat|server/db.js|87654321|1'],
  resumeAt: null, status: 'running', tail: { applied: 2, afterHash: HASH }, deepAudit: false, codeConsent: true,
};
const NOW = GOOD.savedAt + 1000;
const work = (n: number, hash = HASH) => ({ applied: Array.from({ length: n }, (_, i) => ({ afterHash: i === n - 1 ? hash : '00000000' })) });

describe('RunBookmarkSchema is strict', () => {
  it('accepts the good record and the key is the one the saved-data list knows', () => {
    expect(RunBookmarkSchema.safeParse(GOOD).success).toBe(true);
    expect(RUN_KEY).toBe('patchbay.run.v1');
    expect(RUN_KEY_NAME).toBe(RUN_KEY);
  });
  it('rejects extra keys (top level and inside tail), including mode and autopilot', () => {
    for (const extra of [{ extra: 1 }, { mode: 'autopilot' }, { autopilot: true }, { notes: ['x'] }, { text: 'x' }]) {
      expect(RunBookmarkSchema.safeParse({ ...GOOD, ...extra }).success).toBe(false);
    }
    expect(RunBookmarkSchema.safeParse({ ...GOOD, tail: { ...GOOD.tail, extra: 1 } }).success).toBe(false);
  });
  it('rejects a bad run id, repo key, hash, status, version, and counters', () => {
    const bad: Array<Partial<Record<keyof RunBookmark, unknown>>> = [
      { runId: 'R_ABC' }, { runId: '' }, { runId: 'a'.repeat(41) }, { repoKey: '' }, { repoKey: 'x'.repeat(501) },
      { status: 'finished' }, { status: 'measuring' }, { version: 2 }, { savedAt: -1 }, { savedAt: 1.5 }, { index: -1 }, { index: 61 }, { resumeAt: -5 },
      { resumeAt: 'soon' }, { deepAudit: 'no' }, { codeConsent: 1 },
      { tail: { applied: 2, afterHash: 'ABCDEF12' } }, { tail: { applied: 2, afterHash: 'abc' } }, { tail: { applied: -1, afterHash: null } },
      { tail: { applied: 2, afterHash: null } }, { tail: { applied: 0, afterHash: HASH } },
    ];
    for (const b of bad) expect(RunBookmarkSchema.safeParse({ ...GOOD, ...b }).success, JSON.stringify(b)).toBe(false);
  });
  it('rejects more than 60 ids, an empty id, a long id, and control characters', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `scan.x|f${i}.js|1234567${i % 10}|1`);
    expect(RunBookmarkSchema.safeParse({ ...GOOD, remaining: ids(CREW_RUN_LIMITS.maxItems) }).success).toBe(true);
    expect(RunBookmarkSchema.safeParse({ ...GOOD, remaining: ids(CREW_RUN_LIMITS.maxItems + 1) }).success).toBe(false);
    for (const id of ['', 'a'.repeat(401), 'a\nb', 'a\u0000b', 'a\tb', 'a\u007fb', 'a\u0085b']) {
      expect(RunBookmarkSchema.safeParse({ ...GOOD, remaining: [id] }).success, JSON.stringify(id)).toBe(false);
    }
  });
});

describe('saveRun, loadRun, clearRun', () => {
  it('round trips and writes exactly the schema fields', () => {
    const s = recordingStorage();
    expect(saveRun(s, GOOD)).toEqual({ ok: true });
    expect(s.writes).toHaveLength(1);
    expect(s.writes[0]!.key).toBe(RUN_KEY);
    expect(Object.keys(JSON.parse(s.writes[0]!.value)).sort()).toEqual(['codeConsent', 'deepAudit', 'index', 'remaining', 'repoKey', 'resumeAt', 'runId', 'savedAt', 'status', 'tail', 'version']);
    expect(loadRun(s)).toEqual(GOOD);
  });
  it('refuses a secret in any string and keeps the OLD stored value', () => {
    const s = recordingStorage();
    saveRun(s, GOOD);
    const before = s.data.get(RUN_KEY);
    const GHP = 'ghp_' + 'Z1y2X3w4V5u6T7s8R9q0P1o2N3m4L5k6J7i8';
    expect(saveRun(s, { ...GOOD, remaining: [`scan.x|${GHP}.js|12345678|1`] })).toEqual({ ok: false, reason: 'secret' });
    expect(saveRun(s, { ...GOOD, repoKey: `github:${GHP}/x@main` })).toEqual({ ok: false, reason: 'secret' });
    expect(s.data.get(RUN_KEY)).toBe(before);
    expect(s.writes).toHaveLength(1);
  });
  it('refuses a record over 16 KiB and keeps the old value', () => {
    const s = recordingStorage();
    saveRun(s, GOOD);
    const before = s.data.get(RUN_KEY);
    const big = { ...GOOD, remaining: Array.from({ length: 60 }, (_, i) => `scan.x|${'d'.repeat(300)}${i}|12345678|1`) };
    expect(JSON.stringify(big).length).toBeGreaterThan(CREW_RUN_LIMITS.bookmarkBytes);
    expect(saveRun(s, big)).toEqual({ ok: false, reason: 'too_big' });
    expect(s.data.get(RUN_KEY)).toBe(before);
  });
  it('refuses an invalid record (bad id, extra key) and keeps the old value', () => {
    const s = recordingStorage();
    saveRun(s, GOOD);
    const before = s.data.get(RUN_KEY);
    expect(saveRun(s, { ...GOOD, runId: 'BAD ID' })).toEqual({ ok: false, reason: 'invalid' });
    expect(saveRun(s, { ...GOOD, mode: 'autopilot' } as never)).toEqual({ ok: false, reason: 'invalid' });
    expect(s.data.get(RUN_KEY)).toBe(before);
  });
  it('loadRun returns null for missing, empty, damaged, oversize, and wrong-shape text', () => {
    expect(loadRun(recordingStorage())).toBeNull();
    for (const text of ['', '{', 'null', '[]', '{"version":1}', JSON.stringify({ ...GOOD, extra: 1 }), JSON.stringify({ ...GOOD, remaining: ['x'], pad: 'p'.repeat(5000) })]) {
      expect(loadRun(recordingStorage({ [RUN_KEY]: text })), text.slice(0, 30)).toBeNull();
    }
    // a valid record padded over the cap with spaces is refused too
    expect(loadRun(recordingStorage({ [RUN_KEY]: JSON.stringify(GOOD) + ' '.repeat(CREW_RUN_LIMITS.bookmarkBytes) }))).toBeNull();
  });
  it('never throws on a throwing or missing storage', () => {
    expect(saveRun(throwingStorage, GOOD)).toEqual({ ok: false, reason: 'blocked' });
    expect(saveRun(undefined, GOOD)).toEqual({ ok: false, reason: 'unavailable' });
    expect(loadRun(throwingStorage)).toBeNull();
    expect(loadRun(undefined)).toBeNull();
    expect(() => { clearRun(throwingStorage); clearRun(undefined); }).not.toThrow();
    const port = createRunBookmarkPort(throwingStorage);
    expect(port.save(GOOD).ok).toBe(false);
    expect(port.load()).toBeNull();
    expect(() => port.clear()).not.toThrow();
  });
  it('clearRun removes the key (and blanks it on a storage with no removeItem)', () => {
    const s = recordingStorage();
    saveRun(s, GOOD);
    clearRun(s);
    expect(s.data.has(RUN_KEY)).toBe(false);
    const plain = { data: new Map<string, string>(), getItem(k: string) { return this.data.get(k) ?? null; }, setItem(k: string, v: string) { this.data.set(k, v); } };
    saveRun(plain, GOOD);
    clearRun(plain);
    expect(loadRun(plain)).toBeNull();
  });
});

describe('validateBookmark', () => {
  const ok = { repoKey: GOOD.repoKey, work: work(2), scanReady: true, now: NOW };
  it('accepts a bookmark that fits', () => expect(validateBookmark(GOOD, ok)).toEqual({ ok: true }));
  it('a different repository', () => expect(validateBookmark(GOOD, { ...ok, repoKey: 'github:other/shop@main' })).toEqual({ ok: false, reason: 'The run was for a different project.' }));
  it('the History count differs, or the newest hash differs', () => {
    const changed = { ok: false, reason: 'Your saved changes are not the same as when the run was saved.' };
    expect(validateBookmark(GOOD, { ...ok, work: work(3) })).toEqual(changed);
    expect(validateBookmark(GOOD, { ...ok, work: work(1) })).toEqual(changed);
    expect(validateBookmark(GOOD, { ...ok, work: work(2, 'deadbeef') })).toEqual(changed);
    expect(validateBookmark(GOOD, { ...ok, work: work(0) })).toEqual(changed);
  });
  it('both empty: no applied entries and a null hash', () => {
    const none: RunBookmark = { ...GOOD, tail: { applied: 0, afterHash: null } };
    expect(validateBookmark(none, { ...ok, work: work(0) })).toEqual({ ok: true });
    expect(validateBookmark(none, { ...ok, work: work(1) }).ok).toBe(false);
  });
  it('no finished scan', () => expect(validateBookmark(GOOD, { ...ok, scanReady: false })).toEqual({ ok: false, reason: 'The project has not been scanned yet.' }));
  it('a damaged record (bad status, a far-future save time)', () => {
    const damaged = { ok: false, reason: 'The saved run record was damaged.' };
    expect(validateBookmark({ ...GOOD, status: 'done' } as never, ok)).toEqual(damaged);
    expect(validateBookmark({ ...GOOD, savedAt: NOW + 3 * 86_400_000 }, ok)).toEqual(damaged);
  });
  it('every reason is a fixed phrase', () => {
    expect(Object.values(RUN_REASONS)).toEqual([
      'The run was for a different project.',
      'Your saved changes are not the same as when the run was saved.',
      'The project has not been scanned yet.',
      'The saved run record was damaged.',
      'The saved run had nothing left to do.',
    ]);
  });
});

describe('buildBookmark', () => {
  const queueOf = (findings = [...manyAuto(3), staticAi('s-1')]) => buildCrewQueue({ findings, ctx: makeCtx() });
  it('remaining is the unfinished items in queue order; tail is the count and the newest hash', () => {
    let crew = setQueue(startCrewRunState({ runId: 'r-1', status: 'running' }), queueOf());
    const ids = crew.items.map((i) => i.id);
    crew = advance(markItem(markItem(crew, ids[0]!, 'working', 'working'), ids[0]!, 'kept', 'keptNoLonger'));
    const b = buildBookmark({ runId: 'r-1', repoKey: 'k', state: crew, work: work(1, 'abcdef12'), now: 5, flags: { deepAudit: true, codeConsent: false } });
    expect(b.remaining).toEqual(ids.slice(1));
    expect(b).toMatchObject({ index: 1, savedAt: 5, status: 'running', resumeAt: null, tail: { applied: 1, afterHash: 'abcdef12' }, deepAudit: true, codeConsent: false });
    expect(buildBookmark({ runId: 'r-1', repoKey: 'k', state: crew, work: { applied: [] }, now: 5, flags: { deepAudit: false, codeConsent: false } }).tail).toEqual({ applied: 0, afterHash: null });
    expect(RunBookmarkSchema.safeParse(b).success).toBe(true);
  });
  it('a waiting run keeps resumeAt; a paused run keeps its AI items; other statuses save as running', () => {
    let crew = setQueue(startCrewRunState({ runId: 'r-1', status: 'running' }), queueOf());
    const w = setWait(crew, 1_700_000_090_000, 90);
    expect(buildBookmark({ runId: 'r-1', repoKey: 'k', state: w, work: { applied: [] }, now: 1, flags: { deepAudit: false, codeConsent: true } })).toMatchObject({ status: 'waiting', resumeAt: 1_700_000_090_000 });
    const q = pauseForQuota(crew);
    const b = buildBookmark({ runId: 'r-1', repoKey: 'k', state: q, work: { applied: [] }, now: 1, flags: { deepAudit: false, codeConsent: true } });
    expect(b.status).toBe('paused_quota');
    expect(b.resumeAt).toBeNull();
    expect(b.remaining).toEqual(q.items.map((i) => i.id));
    crew = { ...crew, status: 'auditing' };
    expect(buildBookmark({ runId: 'r-1', repoKey: 'k', state: crew, work: { applied: [] }, now: 1, flags: { deepAudit: false, codeConsent: true } }).status).toBe('running');
  });
  // A14 review fix 8: R17.2, AI-found bugs are not saved. Their id holds a path and a hash of the quoted line.
  it('remaining never holds an AI-found id (path and quote hash stay out of the saved record), and the free items keep their order', () => {
    const found = aiFound('scan.ai.possible-bug|SENTINEL_AI_PATH/secret-place.js|c0ffee11|1', { path: 'SENTINEL_AI_PATH/secret-place.js', firstLine: 7, lastLine: 7 });
    const queue = buildCrewQueue({ findings: [...manyAuto(2), found, staticAi('s-1')], ctx: makeCtx() });
    const crew = setQueue(startCrewRunState({ runId: 'r-1', status: 'running' }), queue);
    expect(crew.items.some((i) => i.origin === 'ai' && i.id === found.id)).toBe(true); // the AI-found item is in the run
    const b = buildBookmark({ runId: 'r-1', repoKey: 'k', state: crew, work: { applied: [] }, now: 1, flags: { deepAudit: true, codeConsent: true } });
    expect(b.remaining).toEqual(crew.items.filter((i) => i.id !== found.id).map((i) => i.id));
    const text = JSON.stringify(b);
    expect(text).not.toContain('scan.ai.possible-bug');
    expect(text).not.toContain('SENTINEL_AI_PATH');
    expect(text).not.toContain('c0ffee11');
    expect(RunBookmarkSchema.safeParse(b).success).toBe(true);
  });
  it('caps the ids at 60', () => {
    const crew = setQueue(startCrewRunState({ runId: 'r-1', status: 'running' }), buildCrewQueue({ findings: manyAuto(60), ctx: makeCtx() }));
    expect(crew.items).toHaveLength(60);
    expect(buildBookmark({ runId: 'r-1', repoKey: 'k', state: crew, work: { applied: [] }, now: 1, flags: { deepAudit: false, codeConsent: false } }).remaining).toHaveLength(60);
  });
});

describe('SENTINEL: what a full crew run state could carry never reaches the bookmark', () => {
  it('no file line, quote, title, explanation, diff, note, or Autopilot mode in the stored text', () => {
    const QUOTE = 'SENTINEL_QUOTE_the_exact_line_text';
    const DIFF = 'SENTINEL_DIFF_text_removed_line';
    const NOTE = 'SENTINEL_NOTE_free_text';
    const findings = [
      autoFix('a-1'),
      staticAi('s-1', { snippet: [QUOTE] }),
      aiFound('ai-1', { snippet: [QUOTE], extra: QUOTE, aiTitle: SENTINEL_AI_TITLE, aiNote: SENTINEL_AI_NOTE }),
    ];
    const queue = buildCrewQueue({ findings, ctx: makeCtx() });
    let crew = startCrewRunState({ runId: 'r-sent', mode: 'autopilot', status: 'running' });
    crew = setQueue(crew, queue);
    crew = setAudit(crew, { enabled: true, chunksTotal: 3, chunksDone: 3, found: 1, dropped: 2, files: ['src/app.js'], note: NOTE });
    crew = { ...crew, queueNotes: [NOTE, QUOTE], measure: { done: true, widths: [375], note: NOTE }, autoApplied: 7 };
    const history = { applied: [{ afterHash: HASH, diff: DIFF, title: NOTE, path: 'index.html', beforeHash: '11111111' }] };
    const bookmark = buildBookmark({ runId: 'r-sent', repoKey: 'github:octo/shop@main', state: crew, work: history, now: 5, flags: { deepAudit: true, codeConsent: true } });
    const s = recordingStorage();
    expect(saveRun(s, bookmark).ok).toBe(true);
    const text = s.data.get(RUN_KEY)!;
    for (const bad of [...SENTINELS, QUOTE, DIFF, NOTE, SENTINEL_AI_TITLE, SENTINEL_AI_NOTE, 'autopilot', 'Autopilot', '"mode"', 'review', 'src/app.js', 'queueNotes', 'summary', 'diff', 'title']) {
      expect(text, bad).not.toContain(bad);
    }
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['codeConsent', 'deepAudit', 'index', 'remaining', 'repoKey', 'resumeAt', 'runId', 'savedAt', 'status', 'tail', 'version']);
    // only ids and numbers: the ids are the finding ids and nothing else. A14 review fix 8: the AI-found item ('ai-1') is not saved.
    expect(crew.items.map((i) => i.id)).toContain('ai-1');
    expect(JSON.parse(text).remaining).toEqual(crew.items.filter((i) => i.origin !== 'ai').map((i) => i.id));
    expect(JSON.parse(text).remaining).toEqual(['a-1', 's-1']);
    expect(text.length).toBeLessThanOrEqual(CREW_RUN_LIMITS.bookmarkBytes);
  });
});
