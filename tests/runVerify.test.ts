// @node: F14.7
import { describe, expect, it } from 'vitest';
import { ONE_AT_A_TIME_SKILLS } from '../src/engine/checks/syntaxFix';
import { decideKeep, KEEP_TEXT, lineShift, visualKeysOf, visualTargetIn, type KeepInput, type KeepItem } from '../src/engine/runVerify';
import { problemKey } from '../src/preview/recipes';
import { SENTINELS } from './helpers/runFixtures';

const JS = 'scan.frontend.js-syntax';
const HTML = 'scan.frontend.html-structure';
const BLANK = 'scan.security.target-blank';
const ALT = 'scan.frontend.img-alt';
const TAP = 'scan.frontend.tap-target';
const OVERFLOW = 'scan.frontend.layout-overflow';

const f = (skillId: string, firstLine: number) => ({ skillId, firstLine });

/** A diff that replaces one line in place (no lines added or removed). */
const inPlace = (path: string, line: number) =>
  `--- a/${path}\n+++ b/${path}\n@@ -${line},1 +${line},1 @@\n-old\n+new\n`;
/** A diff that inserts `n` lines after line `after`. */
const insertAfter = (path: string, after: number, n: number) =>
  `--- a/${path}\n+++ b/${path}\n@@ -${after},1 +${after},${1 + n} @@\n ctx\n${'+added\n'.repeat(n)}`;
/** A diff that removes `n` lines starting at `from`. */
const removeFrom = (path: string, from: number, n: number) =>
  `--- a/${path}\n+++ b/${path}\n@@ -${from},${n} +${from},0 @@\n${'-gone\n'.repeat(n)}`;

const scanItem = (skillId: string, line: number, path = 'app.js'): KeepItem => ({ origin: 'scan', skillId, path, line });

function scan(over: { item?: KeepItem; diff?: string; before?: ReturnType<typeof f>[]; after?: ReturnType<typeof f>[]; bKeys?: string[] | null; aKeys?: string[] | null; timedOut?: boolean } = {}): KeepInput {
  const item = over.item ?? scanItem(BLANK, 10);
  return {
    item, kind: 'scan', diff: over.diff ?? inPlace(item.path, item.line),
    before: { findingsInFile: over.before ?? [f(item.skillId, item.line)], visualKeys: over.bKeys === undefined || over.bKeys === null ? null : new Set(over.bKeys) },
    after: { findingsInFile: over.after ?? [], visualKeys: over.aKeys === undefined || over.aKeys === null ? null : new Set(over.aKeys), timedOut: over.timedOut ?? false },
  };
}

const keyOf = (skillId: string, path: string, line: number, kind: string) => `${skillId}|${path}|${line}|${kind}`;
const TARGET_KEY = keyOf(TAP, 'index.html', 10, 'tap-target');
const visualItem = (over: Partial<KeepItem> = {}): KeepItem => ({ origin: 'measured', skillId: TAP, path: 'index.html', line: 10, problemKey: TARGET_KEY, ...over });
function visual(over: { item?: KeepItem; diff?: string; bKeys?: string[] | null; aKeys?: string[] | null; before?: ReturnType<typeof f>[]; after?: ReturnType<typeof f>[]; timedOut?: boolean } = {}): KeepInput {
  const item = over.item ?? visualItem();
  const widths = (k: string) => [`${k}@375`, `${k}@768`, `${k}@1024`];
  return {
    item, kind: 'visual', diff: over.diff ?? inPlace(item.path, item.line),
    before: { findingsInFile: over.before ?? [], visualKeys: new Set(over.bKeys === undefined ? widths(TARGET_KEY) : over.bKeys ?? []) as Set<string> | null },
    after: { findingsInFile: over.after ?? [], visualKeys: over.aKeys === null ? null : new Set(over.aKeys ?? []), timedOut: over.timedOut ?? false },
  };
}
const visualNullBefore = (over: Parameters<typeof visual>[0] = {}): KeepInput => ({ ...visual(over), before: { findingsInFile: [], visualKeys: null } });

describe('decideKeep: scan findings', () => {
  it('keeps a change whose target is gone and whose counts did not go up', () => {
    expect(decideKeep(scan())).toEqual({ keep: true, reason: 'no_longer_found', text: 'no longer found' });
  });

  it('undoes a change whose target is still found at the same line', () => {
    expect(decideKeep(scan({ after: [f(BLANK, 10)] }))).toEqual({ keep: false, reason: 'still_found', text: 'still found' });
  });

  it('follows the target when lines were added above it (the net shift of the hunks before it)', () => {
    const diff = insertAfter('app.js', 3, 2);
    expect(lineShift(diff, 10)).toBe(2);
    // The same finding now sits two lines lower: still found.
    expect(decideKeep(scan({ diff, after: [f(BLANK, 12)] })).reason).toBe('still_found');
    // A different finding of the same skill at the OLD line is not the target any more (target moved to 12), and the count did not rise.
    expect(decideKeep(scan({ diff, before: [f(BLANK, 10), f(BLANK, 40)], after: [f(BLANK, 42)] }))).toMatchObject({ keep: true });
  });

  it('follows the target when lines were removed above it', () => {
    const diff = removeFrom('app.js', 2, 3);
    expect(lineShift(diff, 10)).toBe(-3);
    expect(decideKeep(scan({ diff, after: [f(BLANK, 7)] })).reason).toBe('still_found');
    // The old line is no longer where the target is (it moved to 7), and the count did not rise.
    expect(decideKeep(scan({ diff, before: [f(BLANK, 10), f(BLANK, 30)], after: [f(BLANK, 27)] })).keep).toBe(true);
  });

  it('an ordinary skill whose count did not fall is still found, whichever line the finding is on', () => {
    for (const line of [9, 10, 11]) expect(decideKeep(scan({ after: [f(BLANK, line)] })).reason, `line ${line}`).toBe('still_found');
    for (const line of [8, 12]) expect(decideKeep(scan({ before: [f(BLANK, 10), f(BLANK, 30)], after: [f(BLANK, line)] })).keep, `line ${line}`).toBe(true);
  });

  describe('one-at-a-time skills (js-syntax, html-structure)', () => {
    it('uses the same constant scanFix uses', () => {
      expect(ONE_AT_A_TIME_SKILLS).toEqual([JS, HTML]);
    });
    for (const skill of ONE_AT_A_TIME_SKILLS) {
      it(`${skill}: a LATER finding of the same skill does not count against the change`, () => {
        const item = scanItem(skill, 2);
        // The first mistake moved later (line 3 is next to it, line 9 is further): equal count, kept.
        expect(decideKeep(scan({ item, after: [f(skill, 3)] }))).toMatchObject({ keep: true, reason: 'no_longer_found' });
        expect(decideKeep(scan({ item, after: [f(skill, 9)] })).keep).toBe(true);
        // At the same line it is still found. A14 review fix 3: the line is compared exactly, so a finding one line EARLIER is another
        // mistake (it was a "still found" while the window was one line wide).
        expect(decideKeep(scan({ item, after: [f(skill, 2)] })).reason).toBe('still_found');
        expect(decideKeep(scan({ item, after: [f(skill, 1)] }))).toMatchObject({ keep: true, reason: 'no_longer_found' });
      });
      it(`${skill}: the count still may not go up`, () => {
        const item = scanItem(skill, 2);
        expect(decideKeep(scan({ item, after: [f(skill, 5), f(skill, 8)] }))).toMatchObject({ keep: false, reason: 'new_problem' });
      });
    }
    it('an ordinary skill does count the next line against the change', () => {
      expect(decideKeep(scan({ item: scanItem(BLANK, 2), after: [f(BLANK, 3)] })).reason).toBe('still_found');
    });
  });

  // A14 review fix 3: exact line, and the count of an ordinary skill must fall.
  describe('three links in a row (the next line is not the target)', () => {
    const three = [f(BLANK, 5), f(BLANK, 6), f(BLANK, 7)];
    it('fixing the middle link is kept: the finding on the next line is not the target', () => {
      const item = scanItem(BLANK, 6);
      expect(decideKeep(scan({ item, before: three, after: [f(BLANK, 5), f(BLANK, 7)] }))).toEqual({ keep: true, reason: 'no_longer_found', text: 'no longer found' });
    });
    it('fixing the first and the last link is kept too', () => {
      expect(decideKeep(scan({ item: scanItem(BLANK, 5), before: three, after: [f(BLANK, 6), f(BLANK, 7)] })).keep).toBe(true);
      expect(decideKeep(scan({ item: scanItem(BLANK, 7), before: three, after: [f(BLANK, 5), f(BLANK, 6)] })).keep).toBe(true);
    });
    it('fixing the middle one while another target-blank is introduced is not kept', () => {
      const item = scanItem(BLANK, 6);
      // The count did not fall (one gone, one new, further away), so nothing was fixed. One more than before is a new problem.
      expect(decideKeep(scan({ item, before: three, after: [f(BLANK, 5), f(BLANK, 7), f(BLANK, 20)] }))).toMatchObject({ keep: false, reason: 'still_found' });
      expect(decideKeep(scan({ item, before: three, after: [f(BLANK, 5), f(BLANK, 7), f(BLANK, 20), f(BLANK, 21)] }))).toMatchObject({ keep: false, reason: 'new_problem' });
      // A new one at the target line itself: the target is still there.
      expect(decideKeep(scan({ item, before: three, after: [f(BLANK, 5), f(BLANK, 6), f(BLANK, 7)] }))).toMatchObject({ keep: false, reason: 'still_found' });
    });
    it('a change that replaced the target with a finding elsewhere (count the same) is not kept', () => {
      expect(decideKeep(scan({ item: scanItem(BLANK, 6), before: three, after: [f(BLANK, 5), f(BLANK, 7), f(BLANK, 30)] })).keep).toBe(false);
      expect(decideKeep(scan({ item: scanItem(BLANK, 6), before: three, after: [f(BLANK, 5), f(BLANK, 7), f(BLANK, 9)] })).keep).toBe(false);
    });
    it('the target is followed by the diff: lines added above move it, and only the exact shifted line counts', () => {
      const diff = insertAfter('app.js', 2, 2); // two lines added above line 6: the target is now line 8
      const item = scanItem(BLANK, 6);
      expect(decideKeep(scan({ item, diff, before: three, after: [f(BLANK, 7), f(BLANK, 9)] })).keep).toBe(true);
      expect(decideKeep(scan({ item, diff, before: three, after: [f(BLANK, 7), f(BLANK, 8)] })).reason).toBe('still_found');
    });
  });

  it('undoes a change that adds a finding of a different skill, naming the skill by its book title', () => {
    const d = decideKeep(scan({ after: [f(ALT, 4)] }));
    expect(d).toEqual({ keep: false, reason: 'new_problem', text: 'a new problem appeared (Image without a text description)' });
  });

  it('undoes a change that raises the count of the same skill elsewhere', () => {
    expect(decideKeep(scan({ before: [f(BLANK, 10), f(BLANK, 30)], after: [f(BLANK, 30), f(BLANK, 31), f(BLANK, 50)] })).reason).toBe('new_problem');
  });

  it('a count that stays the same or goes down is fine for every skill', () => {
    expect(decideKeep(scan({ before: [f(BLANK, 10), f(ALT, 3), f(ALT, 6)], after: [f(ALT, 3), f(ALT, 6)] })).keep).toBe(true);
    expect(decideKeep(scan({ before: [f(BLANK, 10), f(ALT, 3)], after: [f(ALT, 3)] })).keep).toBe(true);
  });

  it('with measured keys on both sides, a new layout problem undoes a static change', () => {
    const base = keyOf(TAP, 'index.html', 4, 'tap-target');
    const d = decideKeep(scan({ bKeys: [`${base}@375`], aKeys: [`${base}@375`, `${keyOf(OVERFLOW, 'index.html', 7, 'overflow-text-wider')}@768`] }));
    expect(d).toEqual({ keep: false, reason: 'new_layout', text: 'a new layout problem appeared at 768 px' });
    // The same problem on one more width is a worse width, with the same words.
    const worse = decideKeep(scan({ bKeys: [`${base}@375`], aKeys: [`${base}@375`, `${base}@1024`] }));
    expect(worse).toEqual({ keep: false, reason: 'worse_width', text: 'a new layout problem appeared at 1024 px' });
  });

  it('measured keys that are not on both sides are not compared for a static change', () => {
    const base = keyOf(TAP, 'index.html', 4, 'tap-target');
    expect(decideKeep(scan({ bKeys: null, aKeys: [`${base}@375`] })).keep).toBe(true);
    expect(decideKeep(scan({ bKeys: [`${base}@375`], aKeys: null })).keep).toBe(true);
    expect(decideKeep(scan({ bKeys: [`${base}@375`], aKeys: [`${base}@375`] })).keep).toBe(true);
  });

  it('a re-check that timed out is never kept', () => {
    expect(decideKeep(scan({ timedOut: true }))).toEqual({ keep: false, reason: 'timeout', text: 'could not be re-checked in time' });
  });

  it('a diff for another file does not shift the target', () => {
    const other = insertAfter('other.js', 3, 2);
    expect(decideKeep(scan({ diff: other, after: [f(BLANK, 10)] })).reason).toBe('still_found');
  });
});

describe('decideKeep: visual findings (the 3B-1 rule)', () => {
  const widths = (k: string) => [`${k}@375`, `${k}@768`, `${k}@1024`];
  const OTHER = keyOf(OVERFLOW, 'index.html', 30, 'overflow-text-wider');

  it('keeps a change when the problem key is gone at every width and no new key appears', () => {
    expect(decideKeep(visual({ aKeys: [] }))).toEqual({ keep: true, reason: 'no_longer_found', text: 'no longer found' });
    // Other problems that were already there stay.
    expect(decideKeep(visual({ bKeys: [...widths(TARGET_KEY), `${OTHER}@375`], aKeys: [`${OTHER}@375`] })).keep).toBe(true);
    // A problem that got better at some widths is fine.
    expect(decideKeep(visual({ bKeys: [...widths(TARGET_KEY), ...widths(OTHER)], aKeys: [`${OTHER}@375`] })).keep).toBe(true);
  });

  it('undoes a change when the problem key is still there at any width', () => {
    expect(decideKeep(visual({ aKeys: [`${TARGET_KEY}@1024`] }))).toEqual({ keep: false, reason: 'still_found', text: 'still found' });
  });

  it('undoes a change when a new problem key appears at another width', () => {
    const d = decideKeep(visual({ aKeys: [`${OTHER}@768`] }));
    expect(d).toEqual({ keep: false, reason: 'new_layout', text: 'a new layout problem appeared at 768 px' });
  });

  it('undoes a change when an old problem gets worse at one more width', () => {
    const d = decideKeep(visual({ bKeys: [...widths(TARGET_KEY), `${OTHER}@375`], aKeys: [`${OTHER}@375`, `${OTHER}@1024`] }));
    expect(d).toEqual({ keep: false, reason: 'worse_width', text: 'a new layout problem appeared at 1024 px' });
  });

  it('names the smallest width when several new keys appear', () => {
    expect(decideKeep(visual({ aKeys: [`${OTHER}@1024`, `${OTHER}@375`] })).text).toBe('a new layout problem appeared at 375 px');
  });

  it('a key with no width gets the plain words', () => {
    expect(decideKeep(visual({ aKeys: [keyOf(OVERFLOW, 'index.html', 31, 'nolimit')] })).text).toBe(KEEP_TEXT.newLayoutUnknown);
  });

  it('is not keepable when the keys are unavailable on either side', () => {
    const timeout = { keep: false, reason: 'timeout', text: 'could not be re-checked in time' };
    expect(decideKeep(visual({ aKeys: null }))).toEqual(timeout);
    expect(decideKeep(visualNullBefore({ aKeys: [] }))).toEqual(timeout);
    expect(decideKeep(visualNullBefore({ aKeys: null }))).toEqual(timeout);
  });

  it('a timeout is never kept, even when the keys look good', () => {
    expect(decideKeep(visual({ aKeys: [], timedOut: true })).reason).toBe('timeout');
  });

  it('follows keys after lines were added above them, so an old problem is not "new"', () => {
    const diff = insertAfter('index.html', 3, 2);
    const moved = keyOf(OVERFLOW, 'index.html', 32, 'overflow-text-wider');
    expect(decideKeep(visual({ diff, bKeys: [...widths(TARGET_KEY), `${OTHER}@375`], aKeys: [`${moved}@375`] })).keep).toBe(true);
    // The target itself moved from line 10 to 12 and is still found there.
    expect(decideKeep(visual({ diff, aKeys: [`${keyOf(TAP, 'index.html', 12, 'tap-target')}@375`] })).reason).toBe('still_found');
    // A key of a different file is never shifted.
    const other = keyOf(OVERFLOW, 'other.html', 30, 'overflow-text-wider');
    expect(decideKeep(visual({ diff, bKeys: [...widths(TARGET_KEY), `${other}@375`], aKeys: [`${other}@375`] })).keep).toBe(true);
  });

  it('without the target key it matches by skill, path, and line', () => {
    const item = visualItem({ problemKey: undefined });
    expect(decideKeep(visual({ item, aKeys: [`${keyOf(TAP, 'index.html', 10, 'tap-target')}@375`] })).reason).toBe('still_found');
    expect(decideKeep(visual({ item, aKeys: [] })).keep).toBe(true);
  });

  it('a change to a visual item that adds an offline finding is undone', () => {
    const d = decideKeep(visual({ aKeys: [], after: [f(ALT, 3)] }));
    expect(d).toMatchObject({ keep: false, reason: 'new_problem' });
  });

  it('visualTargetIn tells whether the problem is in a measured set', () => {
    expect(visualTargetIn(new Set(widths(TARGET_KEY)), visualItem())).toBe(true);
    expect(visualTargetIn(new Set(widths(OTHER)), visualItem())).toBe(false);
    expect(visualTargetIn(new Set([`${keyOf(TAP, 'index.html', 10, 'tap-target')}@768`]), visualItem({ problemKey: undefined }))).toBe(true);
  });
});

describe('decideKeep: AI-found bugs and the rest', () => {
  it('never keeps an AI-found bug, whatever the re-check says', () => {
    const item: KeepItem = { origin: 'ai', skillId: 'scan.ai.possible-bug', path: 'app.js', line: 5 };
    for (const kind of ['scan', 'visual'] as const) {
      const d = decideKeep({ ...scan({ item }), kind, after: { findingsInFile: [], visualKeys: new Set(), timedOut: false } });
      expect(d).toEqual({ keep: false, reason: 'review_required', text: 'review required' });
    }
    expect(decideKeep(scan({ item, timedOut: true })).reason).toBe('review_required');
  });

  it('is deterministic and never changes its input', () => {
    const input = scan({ before: [f(BLANK, 10), f(ALT, 3)], after: [f(ALT, 3), f(ALT, 9)], bKeys: [`${TARGET_KEY}@375`], aKeys: [`${TARGET_KEY}@375`] });
    const snap = JSON.stringify({ i: input, b: [...input.before.visualKeys!], a: [...input.after.visualKeys!] });
    const first = decideKeep(input);
    const second = decideKeep(input);
    expect(second).toEqual(first);
    expect(JSON.stringify({ i: input, b: [...input.before.visualKeys!], a: [...input.after.visualKeys!] })).toBe(snap);
    const v = visual({ aKeys: [`${TARGET_KEY}@375`] });
    const vs = JSON.stringify({ i: v, a: [...v.after.visualKeys!] });
    expect(decideKeep(v)).toEqual(decideKeep(v));
    expect(JSON.stringify({ i: v, a: [...v.after.visualKeys!] })).toBe(vs);
  });

  it('every text comes from the fixed table: no file text, skill id, path, or sentinel can enter', () => {
    const inputs: KeepInput[] = [
      scan({ item: scanItem('SENTINEL_skill', 4, 'SENTINEL_path.js'), before: [f('SENTINEL_skill', 4)], after: [f('SENTINEL_skill', 4)] }),
      scan({ item: scanItem('SENTINEL_skill', 4, 'SENTINEL_path.js'), before: [f('SENTINEL_skill', 4)], after: [f('SENTINEL_other', 1)] }),
      scan({ item: scanItem('SENTINEL_skill', 4, 'SENTINEL_path.js'), before: [f('SENTINEL_skill', 4)], after: [] }),
      scan({ item: scanItem('SENTINEL_skill', 4, 'SENTINEL_path.js'), timedOut: true }),
      visual({ item: visualItem({ skillId: 'SENTINEL_skill', path: 'SENTINEL_path.html', problemKey: undefined }), aKeys: [keyOf('SENTINEL_skill', 'SENTINEL_path.html', 99, 'SENTINEL_kind') + '@375'] }),
      visual({ aKeys: [`${keyOf('SENTINEL_skill', 'index.html', 1, 'SENTINEL_kind')}@375`] }),
    ];
    const allowed = [
      /^no longer found$/, /^still found$/, /^a new problem appeared$/, /^a new problem appeared \([^)]+\)$/,
      /^a new layout problem appeared( at \d+ px)?$/, /^could not be re-checked in time$/, /^review required$/,
    ];
    for (const input of inputs) {
      const d = decideKeep(input);
      expect(allowed.some((re) => re.test(d.text)), d.text).toBe(true);
      for (const s of SENTINELS) expect(d.text).not.toContain(s);
      expect(d.text).not.toMatch(/\.js|\.html/);
      expect(d.text).not.toMatch(/\b(fixed|valid)\b/i);
    }
    expect(decideKeep(inputs[1]!).text).toBe('a new problem appeared');
  });
});

describe('lineShift', () => {
  it('counts added lines placed before the target and removed lines before it', () => {
    expect(lineShift(insertAfter('a.js', 4, 3), 10)).toBe(3);
    expect(lineShift(removeFrom('a.js', 2, 2), 10)).toBe(-2);
  });
  it('does not move for a change at or after the target, or an in-place edit', () => {
    expect(lineShift(inPlace('a.js', 10), 10)).toBe(0);
    expect(lineShift(insertAfter('a.js', 10, 2), 10)).toBe(0);
    expect(lineShift(removeFrom('a.js', 11, 2), 10)).toBe(0);
    expect(lineShift(inPlace('a.js', 3), 10)).toBe(0);
  });
  it('reads a pure insertion hunk (old count 0) as inserting after the named line', () => {
    const d = '--- a/a.js\n+++ b/a.js\n@@ -4,0 +5,2 @@\n+x\n+y\n';
    expect(lineShift(d, 5)).toBe(2);
    expect(lineShift(d, 4)).toBe(0);
  });
  it('adds up several hunks and ignores text outside hunks', () => {
    const d = '--- a/a.js\n+++ b/a.js\n@@ -1,2 +1,3 @@\n a\n+b\n c\n@@ -20,2 +21,1 @@\n-x\n y\n';
    expect(lineShift(d, 10)).toBe(1);
    expect(lineShift(d, 40)).toBe(0);
    expect(lineShift('not a diff', 10)).toBe(0);
    expect(lineShift('', 10)).toBe(0);
  });
});

describe('visualKeysOf', () => {
  const tap = { skillId: TAP, path: 'index.html', firstLine: 5, measure: { kind: 'tap-target', value: 20, limit: 44 }, extra: 'Too small to tap, measured at 375, 768 px wide previews' };
  it('makes one key per measured width from the 3B-1 problem key', () => {
    expect([...visualKeysOf([tap])].sort()).toEqual([`${problemKey(tap)}@375`, `${problemKey(tap)}@768`]);
    expect(problemKey(tap)).toBe(keyOf(TAP, 'index.html', 5, 'tap-target'));
  });
  it('reads one width, and gives a bare key when no width is written', () => {
    expect([...visualKeysOf([{ ...tap, extra: 'x, measured at 1024 px wide preview' }])]).toEqual([`${problemKey(tap)}@1024`]);
    expect([...visualKeysOf([{ ...tap, extra: 'Picture has no size written down' }])]).toEqual([problemKey(tap)]);
    expect(visualKeysOf([]).size).toBe(0);
  });
});
