// @node: F14.9
import { describe, expect, it } from 'vitest';
import { AI_LIVE } from '../src/config/aiLive';
import { WORK_LIMITS } from '../src/config/workLimits';
import { GUIDED_REASONS } from '../src/engine/crewQueue';
import { makeAiEligible } from '../src/engine/crewEligibility';
import type { StudioState } from '../src/store/useStudioStore';
import { aiCountAttempt } from '../src/store/aiSlice';
import { aiFound, mk, recipeVisual, staticAi } from './helpers/runFixtures';
import { LINK_HTML, PKG, SQL_JS, scannedState } from './helpers/crewWorld';

const FILES = { 'server/db.js': SQL_JS, 'index.html': LINK_HTML, 'package.json': PKG, 'style.css': 'body { color: red; }\n' };
const base = async (): Promise<StudioState> => scannedState(FILES);

const withFile = (s: StudioState, path: string, over: Record<string, unknown>): StudioState => ({
  ...s, snapshot: { ...s.snapshot!, files: s.snapshot!.files.map((f) => (f.path === path ? { ...f, ...over } : f)) },
});
const fnd = (path: string, over = {}) => staticAi('e-1', { path, firstLine: 2, lastLine: 2, ...over });

describe('makeAiEligible: a static finding', () => {
  it('is eligible when the file is loaded, safe, small, free of secrets, and has tries left', async () => {
    const s = await base();
    expect(makeAiEligible(() => s)(fnd('server/db.js'))).toEqual({ ok: true });
  });
  it('an AI-found bug and a measured-origin-less finding of any skill are judged the same way (origin does not matter for a static check)', async () => {
    const s = await base();
    expect(makeAiEligible(() => s)(aiFound('a1', { path: 'server/db.js', firstLine: 2, lastLine: 2 }))).toEqual({ ok: true });
  });
  it('a finding with an automatic fix is not for the AI', async () => {
    const s = await base();
    expect(makeAiEligible(() => s)(fnd('server/db.js', { fix: 'auto' }))).toEqual({ ok: false, reason: GUIDED_REASONS.noOneFileFix });
  });
  it('an unsafe path is refused with its fixed reason', async () => {
    const s = await base();
    for (const path of ['../x.js', '/etc/passwd', 'a//b.js', 'a\\b.js', '']) {
      expect(makeAiEligible(() => s)(fnd(path)), path).toEqual({ ok: false, reason: GUIDED_REASONS.unsafePath });
    }
  });
  it('a path that looks like a secret is refused', async () => {
    const s = await base();
    const path = 'AKIAABCDEFGHIJKLMNOP.js';
    expect(makeAiEligible(() => s)(fnd(path))).toEqual({ ok: false, reason: GUIDED_REASONS.secret });
  });
  it('a file that is missing, not loaded, truncated, or has no text is "not fully loaded"', async () => {
    const s = await base();
    const e = (st: StudioState) => makeAiEligible(() => st)(fnd('server/db.js'));
    expect(makeAiEligible(() => s)(fnd('nope.js'))).toEqual({ ok: false, reason: GUIDED_REASONS.notLoaded });
    expect(e(withFile(s, 'server/db.js', { loadStatus: 'indexed_not_loaded' }))).toEqual({ ok: false, reason: GUIDED_REASONS.notLoaded });
    expect(e(withFile(s, 'server/db.js', { truncated: true }))).toEqual({ ok: false, reason: GUIDED_REASONS.notLoaded });
    expect(e(withFile(s, 'server/db.js', { content: undefined }))).toEqual({ ok: false, reason: GUIDED_REASONS.notLoaded });
    expect(makeAiEligible(() => ({ ...s, snapshot: undefined }))(fnd('server/db.js'))).toEqual({ ok: false, reason: GUIDED_REASONS.notLoaded });
  });
  it('the size limit is on the practice copy: at the limit passes, one byte over is refused', async () => {
    const s = await base();
    const at = 'x'.repeat(WORK_LIMITS.maxPracticeFileBytes - 1) + '\n';
    expect(Buffer.byteLength(at)).toBe(WORK_LIMITS.maxPracticeFileBytes);
    expect(makeAiEligible(() => withFile(s, 'server/db.js', { content: at }))(fnd('server/db.js'))).toEqual({ ok: true });
    expect(makeAiEligible(() => withFile(s, 'server/db.js', { content: at + 'y' }))(fnd('server/db.js'))).toEqual({ ok: false, reason: GUIDED_REASONS.tooLarge });
  });
  it('a secret in the practice copy of the file is refused', async () => {
    const s = await base();
    const text = `const k = 'AKIAABCDEFGHIJKLMNOP';\n${SQL_JS}`;
    expect(makeAiEligible(() => withFile(s, 'server/db.js', { content: text }))(fnd('server/db.js'))).toEqual({ ok: false, reason: GUIDED_REASONS.secret });
  });
  it('the attempts for the finding id count: 2 pass, 3 are refused, another finding is not affected', async () => {
    let s = await base();
    for (let i = 0; i < AI_LIVE.maxAttemptsPerFinding - 1; i++) s = { ...s, ai: aiCountAttempt(s.ai, 'e-1') };
    expect(makeAiEligible(() => s)(fnd('server/db.js'))).toEqual({ ok: true });
    s = { ...s, ai: aiCountAttempt(s.ai, 'e-1') };
    expect(makeAiEligible(() => s)(fnd('server/db.js'))).toEqual({ ok: false, reason: GUIDED_REASONS.attemptsUsed });
    expect(makeAiEligible(() => s)(staticAi('other', { path: 'server/db.js' }))).toEqual({ ok: true });
  });
  it('reads the state when asked, not when built', async () => {
    let s = await base();
    const eligible = makeAiEligible(() => s);
    expect(eligible(fnd('server/db.js')).ok).toBe(true);
    s = withFile(s, 'server/db.js', { truncated: true });
    expect(eligible(fnd('server/db.js')).ok).toBe(false);
  });
  it('never changes the state it reads', async () => {
    const s = await base();
    const copy = JSON.stringify(s.ai) + JSON.stringify(s.work);
    makeAiEligible(() => s)(fnd('server/db.js'));
    expect(JSON.stringify(s.ai) + JSON.stringify(s.work)).toBe(copy);
  });
});

describe('makeAiEligible: a visual finding', () => {
  const visual = (path: string) => recipeVisual('v-1', { path, firstLine: 4, lastLine: 4 });
  it('needs a measurable Sandbox (the default is "not measurable")', async () => {
    const s = await base();
    expect(makeAiEligible(() => s)(visual('index.html'))).toEqual({ ok: false, reason: GUIDED_REASONS.visualNeedsMeasure });
    expect(makeAiEligible(() => s, () => false)(visual('index.html'))).toEqual({ ok: false, reason: GUIDED_REASONS.visualNeedsMeasure });
    expect(makeAiEligible(() => s, () => true)(visual('index.html'))).toEqual({ ok: true });
  });
  it('the page itself must be .html or .htm; a style file or script is "one file only"', async () => {
    const s = await base();
    const eligible = makeAiEligible(() => s, () => true);
    expect(eligible(visual('style.css'))).toEqual({ ok: false, reason: GUIDED_REASONS.oneFileOnly });
    expect(eligible(visual('server/db.js'))).toEqual({ ok: false, reason: GUIDED_REASONS.oneFileOnly });
    const htm = withFile(s, 'index.html', { path: 'page.HTM' });
    expect(makeAiEligible(() => htm, () => true)(visual('page.HTM'))).toEqual({ ok: true });
  });
  it('a visual finding still needs the file rules: loaded, small, no secret, tries left', async () => {
    const s = await base();
    const yes = () => true;
    expect(makeAiEligible(() => withFile(s, 'index.html', { truncated: true }), yes)(visual('index.html'))).toEqual({ ok: false, reason: GUIDED_REASONS.notLoaded });
    expect(makeAiEligible(() => withFile(s, 'index.html', { content: 'x'.repeat(WORK_LIMITS.maxPracticeFileBytes + 1) }), yes)(visual('index.html'))).toEqual({ ok: false, reason: GUIDED_REASONS.tooLarge });
    const used = { ...s, ai: aiCountAttempt(aiCountAttempt(aiCountAttempt(s.ai, 'v-1'), 'v-1'), 'v-1') };
    expect(makeAiEligible(() => used, yes)(visual('index.html'))).toEqual({ ok: false, reason: GUIDED_REASONS.attemptsUsed });
  });
  it('a scan finding in an .html file does not need the Sandbox', async () => {
    const s = await base();
    expect(makeAiEligible(() => s, () => false)(mk('h-1', { path: 'index.html', firstLine: 2, lastLine: 2 }))).toEqual({ ok: true });
  });
});

describe('makeAiEligible: reasons are always fixed phrases', () => {
  it('every refusal is one of GUIDED_REASONS', async () => {
    const s = await base();
    const reasons = new Set<string>(Object.values(GUIDED_REASONS));
    const cases = [fnd('../x'), fnd('nope.js'), fnd('server/db.js', { fix: 'auto' }), fnd('AKIAABCDEFGHIJKLMNOP.js'), recipeVisual('v', { path: 'style.css' })];
    for (const f of cases) {
      const r = makeAiEligible(() => s, () => true)(f);
      if (!r.ok) expect(reasons.has(r.reason)).toBe(true);
    }
  });
});
