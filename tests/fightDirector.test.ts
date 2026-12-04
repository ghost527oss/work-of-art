// @node: F17.12
// The Screen 5 fight director, stepped with a fixed dt in Node: the phase rules from the crew run, the seeded attack
// timings, the spider's blows landing 0.35 s later, a kept item killing one tiny spider, the victory timeline, the
// shrink, reduced motion, and the reused event list.
import { describe, expect, it } from 'vitest';
import type { CrewItem, ItemStatus } from '../src/engine/crewQueue';
import { CREW_NOTES, type CrewRunState, type CrewRunStatus } from '../src/store/crewRunState';
import type { AreaId } from '../src/store/shellView';
import {
  FIGHT_TIMES, fightPhase, keptIn, spiderScale, startFight, stepFight,
  type FightEvent, type FightInput, type FightPhase, type FightState,
} from '../src/three/fightDirector';

// ---- crew runs ----
const WINDOWS: Record<string, AreaId[]> = { a: ['frontend'], b: ['frontend', 'security'], c: ['backend'] };
const windowsOf = (id: string) => (WINDOWS[id] ? new Set(WINDOWS[id]) : null);
function item(id: string, status: ItemStatus, note = ''): CrewItem {
  return { id, status, note } as unknown as CrewItem;
}
function crew(status: CrewRunStatus, items: CrewItem[], index = 0): CrewRunState {
  return { status, items, index } as unknown as CrewRunState;
}
const phase = (c: CrewRunState | null, area: AreaId = 'frontend') => fightPhase({ crew: c, area, windowsOf });

describe('fightPhase (design 15.3)', () => {
  it('idle with no run', () => {
    expect(phase(null)).toBe('idle');
  });
  it('fighting while the run works on an item of this area; standoff while it works on another area', () => {
    const c = crew('running', [item('a', 'working'), item('c', 'queued')]);
    expect(phase(c)).toBe('fighting');
    expect(phase(crew('running', [item('a', 'kept'), item('c', 'working'), item('b', 'queued')], 1))).toBe('standoff');
    expect(phase(c, 'backend')).toBe('standoff');
  });
  it('an item counted in two windows fights in both', () => {
    const c = crew('auditing', [item('b', 'working')]);
    expect(phase(c, 'frontend')).toBe('fighting');
    expect(phase(c, 'security')).toBe('fighting');
  });
  it('standoff while the run waits for Approve or is paused by the quota', () => {
    expect(phase(crew('waiting', [item('a', 'working')]))).toBe('standoff');
    expect(phase(crew('paused_quota', [item('a', 'working')]))).toBe('standoff');
    expect(phase(crew('running', [item('a', 'queued')]))).toBe('standoff');
  });
  it('cleared once every item of this area is finished (kept, undone, rejected, skipped or failed), even after the run ended', () => {
    const items = [item('a', 'kept'), item('b', 'failed'), item('c', 'working')];
    expect(phase(crew('running', items, 2))).toBe('cleared');
    expect(phase(crew('finished', [item('a', 'undone'), item('b', 'skipped')]))).toBe('cleared');
    expect(phase(crew('running', [item('a', 'rejected'), item('b', 'working')], 1))).toBe('fighting');
  });
  it('idle when the run is over and this area had no items, some are left unfinished, or the run was stopped', () => {
    expect(phase(crew('finished', [item('c', 'kept')]))).toBe('idle');
    expect(phase(crew('stopped', [item('a', 'kept'), item('b', 'queued')]))).toBe('idle');
  });
  it('a Stop is never a win: a stopped run whose last item of this area was skipped by the Stop is idle, not cleared', () => {
    // finalize() marks the current item skipped (skippedStopped) and stops the run in the same update.
    const items = [item('a', 'kept'), item('b', 'skipped', CREW_NOTES.skippedStopped)];
    expect(phase(crew('stopped', items, 1))).toBe('idle');
    expect(phase(crew('stopped', [item('a', 'kept'), item('b', 'kept')], 1))).toBe('idle');
    // The same item skipped by the stop while a status update lags behind is not a win either.
    expect(phase(crew('running', items, 1))).toBe('standoff');
  });
  it('a window stopped on its own (its items skipped with skippedWindowStopped) is not cleared while the run goes on', () => {
    const items = [item('a', 'skipped', CREW_NOTES.skippedWindowStopped), item('c', 'working')];
    expect(phase(crew('running', items, 1))).toBe('standoff');
    // Other skips (a gate, a missing file) still count as finished.
    expect(phase(crew('running', [item('a', 'skipped', 'Skipped: something else.'), item('c', 'working')], 1))).toBe('cleared');
  });
  it('keptIn counts only the kept items of this area', () => {
    const c = crew('running', [item('a', 'kept'), item('b', 'kept'), item('c', 'kept')]);
    expect(keptIn({ crew: c, area: 'frontend', windowsOf })).toBe(2);
    expect(keptIn({ crew: c, area: 'security', windowsOf })).toBe(1);
    expect(keptIn({ crew: null, area: 'frontend', windowsOf })).toBe(0);
  });
});

// ---- stepping ----
const DT = 1 / 30;
function run(s: FightState, seconds: number, over: Partial<FightInput> = {}): Array<[number, FightEvent]> {
  const out: FightEvent[] = [];
  const all: Array<[number, FightEvent]> = [];
  const frames = Math.round(seconds / DT);
  for (let k = 0; k < frames; k++) {
    out.length = 0;
    stepFight(s, { dt: DT, phase: 'fighting', kept: s.kept, skeletons: 4, reduced: false, victory: false, ...over }, out);
    for (const e of out) all.push([s.t, e]);
  }
  return all;
}
const fresh = (o: Partial<{ seed: number; kept: number; tinies: number; phase: FightPhase }> = {}) =>
  startFight({ seed: 7, kept: 0, tinies: 8, phase: 'fighting', ...o });

describe('the fight', () => {
  it('the skeletons take turns to attack (Throw or Interact) every 1.6 to 2.4 s, starting at 0.6 s', () => {
    const ev = run(fresh(), 30).filter(([, e]) => e.who === 'skeleton' && (e.move === 'Throw' || e.move === 'Interact'));
    expect(ev.length).toBeGreaterThan(10);
    expect(ev[0]![0]).toBeCloseTo(FIGHT_TIMES.openingS, 1);
    for (let k = 1; k < ev.length; k++) {
      const gap = ev[k]![0] - ev[k - 1]![0];
      expect(gap).toBeGreaterThanOrEqual(FIGHT_TIMES.skelMinS - DT);
      expect(gap).toBeLessThanOrEqual(FIGHT_TIMES.skelMaxS + DT);
    }
    expect(ev.map(([, e]) => (e as { index: number }).index).slice(0, 8)).toEqual([0, 1, 2, 3, 0, 1, 2, 3]);
    expect(new Set(ev.map(([, e]) => (e as { move: string }).move))).toEqual(new Set(['Throw', 'Interact']));
  });
  it('the spider answers every 2.5 s; each attack lands on a skeleton 0.35 s later (Hit_A or Hit_B), a dodge never does', () => {
    const ev = run(fresh(), 40);
    const spider = ev.filter(([, e]) => e.who === 'spider');
    expect(spider.length).toBeGreaterThan(12);
    for (let k = 1; k < spider.length; k++) expect(spider[k]![0] - spider[k - 1]![0]).toBeCloseTo(FIGHT_TIMES.spiderEveryS, 1);
    const hits = ev.filter(([, e]) => e.who === 'skeleton' && (e.move === 'Hit_A' || e.move === 'Hit_B'));
    const attacks = spider.filter(([, e]) => (e as { move: string }).move !== 'dodge');
    expect(hits.length).toBe(attacks.length);
    attacks.forEach(([at], k) => expect(hits[k]![0] - at).toBeCloseTo(FIGHT_TIMES.hitDelayS, 1));
    for (const [, e] of hits) expect((e as { index: number }).index).toBeLessThan(4);
  });
  it('the same seed gives the same moves; another seed gives others', () => {
    const a = run(fresh(), 20).map(([t, e]) => `${t.toFixed(2)} ${JSON.stringify(e)}`);
    const b = run(fresh(), 20).map(([t, e]) => `${t.toFixed(2)} ${JSON.stringify(e)}`);
    const c = run(fresh({ seed: 99 }), 20).map(([t, e]) => `${t.toFixed(2)} ${JSON.stringify(e)}`);
    expect(a).toEqual(b);
    expect(c).not.toEqual(a);
  });
  it('no attacks in standoff, idle or cleared-before-the-fight; the next exchange starts 0.6 s after the fight begins again', () => {
    const s = fresh({ phase: 'standoff' });
    expect(run(s, 5, { phase: 'standoff' })).toEqual([]);
    const t0 = s.t;
    const ev = run(s, 3).filter(([, e]) => e.who === 'skeleton');
    expect(ev[0]![0] - t0).toBeCloseTo(FIGHT_TIMES.openingS, 1);
  });
  it('a blow on its way is dropped when the fight pauses, and a hit never names a skeleton that has left', () => {
    const s = fresh();
    const ev = run(s, 30, { skeletons: 1 }).filter(([, e]) => e.who === 'skeleton');
    for (const [, e] of ev) expect((e as { index: number }).index).toBe(0);
    const s2 = fresh();
    // Step until a spider attack has a blow on its way (0.35 s before it lands).
    for (let k = 0; k < 900 && !s2.pendingHit; k++) run(s2, DT);
    expect(s2.pendingHit).not.toBeNull();
    run(s2, 0.1, { phase: 'standoff' });
    expect(s2.pendingHit).toBeNull();
  });
  it('with no skeletons the spider still moves but nobody is hit', () => {
    const ev = run(fresh(), 10, { skeletons: 0 });
    expect(ev.some(([, e]) => e.who === 'spider')).toBe(true);
    expect(ev.some(([, e]) => e.who === 'skeleton')).toBe(false);
  });
});

describe('kept items', () => {
  it('each kept item: the spider recoils and one tiny spider dies, from the last index down; none below zero', () => {
    const s = fresh({ tinies: 2, phase: 'standoff' });
    const out: FightEvent[] = [];
    stepFight(s, { dt: DT, phase: 'standoff', kept: 1, skeletons: 2, reduced: false, victory: false }, out);
    expect(out).toEqual([{ who: 'spider', move: 'hit' }, { who: 'tiny', index: 1, move: 'die' }]);
    out.length = 0;
    stepFight(s, { dt: DT, phase: 'standoff', kept: 3, skeletons: 2, reduced: false, victory: false }, out);
    expect(out).toEqual([{ who: 'spider', move: 'hit' }, { who: 'tiny', index: 0, move: 'die' }, { who: 'spider', move: 'hit' }]);
    expect(s.tinies).toBe(0);
    out.length = 0;
    stepFight(s, { dt: DT, phase: 'standoff', kept: 3, skeletons: 2, reduced: false, victory: false }, out);
    expect(out).toEqual([]);
  });
  it('items kept before the screen opened do not replay; the tiny count is clamped to 0..8', () => {
    const s = fresh({ kept: 3 });
    const out: FightEvent[] = [];
    stepFight(s, { dt: DT, phase: 'standoff', kept: 3, skeletons: 1, reduced: false, victory: false }, out);
    expect(out).toEqual([]);
    expect(fresh({ tinies: 20 }).tinies).toBe(8);
    expect(fresh({ tinies: -3 }).tinies).toBe(0);
  });
});

describe('the victory', () => {
  function victoryRun(reduced = false) {
    const s = fresh({ tinies: 3 });
    run(s, 3);
    const out: FightEvent[] = [];
    stepFight(s, { dt: DT, phase: 'fighting', kept: 0, skeletons: 4, reduced, victory: true }, out);
    const start = [...out];
    const t0 = s.t;
    const later = run(s, 4, { reduced }).map(([t, e]) => [t - t0, e] as [number, FightEvent]);
    return { s, start, later, t0 };
  }
  it('Complete: the enemy and every tiny spider play die, the skeletons Interact', () => {
    const { start } = victoryRun();
    expect(start).toEqual([
      { who: 'spider', move: 'die' },
      { who: 'tiny', index: 0, move: 'die' }, { who: 'tiny', index: 1, move: 'die' }, { who: 'tiny', index: 2, move: 'die' },
      ...[0, 1, 2, 3].map((index) => ({ who: 'skeleton', index, move: 'Interact' })),
    ]);
  });
  it('then Idle_B at 1.1 s, victoryDone once at 2.4 s, and no attacks in between', () => {
    const { later, s } = victoryRun();
    const idle = later.filter(([, e]) => e.who === 'skeleton' && e.move === 'Idle_B');
    expect(idle).toHaveLength(4);
    expect(idle[0]![0]).toBeCloseTo(FIGHT_TIMES.winPoseS, 1);
    const done = later.filter(([, e]) => e.who === 'screen');
    expect(done).toHaveLength(1);
    expect(done[0]![0]).toBeCloseTo(FIGHT_TIMES.victoryS, 1);
    expect(later.filter(([, e]) => e.who === 'spider' || e.who === 'tiny' || (e.who === 'skeleton' && e.move !== 'Idle_B'))).toEqual([]);
    expect(s.done).toBe(true);
    expect(s.pendingHit).toBeNull();
  });
  it('the spiders stay full size while they play dead (1.33 s), then shrink to nothing over 0.4 s', () => {
    const s = fresh();
    expect(spiderScale(s)).toBe(1);
    const out: FightEvent[] = [];
    stepFight(s, { dt: DT, phase: 'fighting', kept: 0, skeletons: 1, reduced: false, victory: true }, out);
    const t0 = s.t;
    const at = (since: number) => spiderScale({ ...s, t: t0 + since });
    expect(at(1.0)).toBe(1);
    expect(at(FIGHT_TIMES.dieS)).toBe(1);
    expect(at(FIGHT_TIMES.dieS + FIGHT_TIMES.shrinkS / 2)).toBeCloseTo(0.5, 5);
    expect(at(FIGHT_TIMES.dieS + FIGHT_TIMES.shrinkS)).toBeCloseTo(0, 9);
    expect(at(FIGHT_TIMES.victoryS)).toBe(0);
    expect(FIGHT_TIMES.dieS + FIGHT_TIMES.shrinkS).toBeLessThan(FIGHT_TIMES.victoryS);
  });
  it('the area cleared while the fight was on starts the victory by itself; cleared from the start does not', () => {
    const s = fresh();
    run(s, 2);
    const out: FightEvent[] = [];
    stepFight(s, { dt: DT, phase: 'cleared', kept: 0, skeletons: 2, reduced: false, victory: false }, out);
    expect(out[0]).toEqual({ who: 'spider', move: 'die' });
    expect(s.victoryAt).not.toBeNull();
    const calm = fresh({ phase: 'cleared' });
    expect(run(calm, 5, { phase: 'cleared' })).toEqual([]);
    expect(calm.victoryAt).toBeNull();
  });
  it('a second Complete during the victory does not restart it; nothing happens after victoryDone', () => {
    const s = fresh();
    const out: FightEvent[] = [];
    stepFight(s, { dt: DT, phase: 'fighting', kept: 0, skeletons: 1, reduced: false, victory: true }, out);
    const t0 = s.victoryAt;
    run(s, 1, { victory: true, skeletons: 1 });
    expect(s.victoryAt).toBe(t0);
    run(s, 2, { skeletons: 1 });
    expect(s.done).toBe(true);
    expect(run(s, 3, { victory: true, kept: 5 })).toEqual([]);
  });
  it('reduced motion: no attacks at all, and the victory ends in the same frame', () => {
    const s = fresh();
    expect(run(s, 10, { reduced: true })).toEqual([]);
    const { start, later } = victoryRun(true);
    expect(start.at(-1)).toEqual({ who: 'screen', what: 'victoryDone' });
    expect(later).toEqual([]);
  });
});

describe('the event list', () => {
  it('the caller\'s list is only appended to (the scene clears and reuses one array every frame)', () => {
    const s = fresh();
    const out: FightEvent[] = [];
    const sentinel = { who: 'screen', what: 'victoryDone' } as const;
    out.push(sentinel);
    for (let k = 0; k < 40; k++) stepFight(s, { dt: DT, phase: 'fighting', kept: 0, skeletons: 4, reduced: false, victory: false }, out);
    expect(out[0]).toBe(sentinel);
    expect(out.length).toBeGreaterThan(1);
  });
  it('the director module has no three.js import', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/three/fightDirector.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/from 'three/);
    expect(readFileSync(new URL('../src/three/seeded.ts', import.meta.url), 'utf8')).not.toMatch(/from 'three/);
  });
});
