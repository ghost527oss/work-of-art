// @node: F17.3
// `task` parts: real work that is not a download (a code chunk, later computed data). Done, skipped with a reason,
// timed out, cancelled; never cached; never downloaded by prefetch.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { prefetchScreen, prepareScreen, type PrepPart } from '../src/three/scenePrep';

const g = globalThis as unknown as { window?: unknown; fetch: typeof fetch };
let hadWindow = false;
const realFetch = g.fetch;
beforeAll(() => { hadWindow = 'window' in g; if (!hadWindow) g.window = globalThis; });
afterAll(() => { if (!hadWindow) delete g.window; g.fetch = realFetch; });

const task = (id: string, run: PrepPart['run']): PrepPart => ({ id, screen: 4, kind: 'task', url: `task:${id}`, label: id, run });

describe('task parts', () => {
  it('a task that resolves is done; one that throws is skipped with its reason; the next part still runs', async () => {
    const order: string[] = [];
    const list = [
      task('a', async () => { order.push('a'); }),
      task('b', async () => { order.push('b'); throw new Error('the window data could not be made'); }),
      task('c', async () => { order.push('c'); }),
    ];
    const v = await prepareScreen(4, { list });
    expect(order).toEqual(['a', 'b', 'c']);
    expect(v.parts.map((p) => [p.id, p.status, p.reason])).toEqual([['a', 'done', undefined], ['b', 'skipped', 'the window data could not be made'], ['c', 'done', undefined]]);
    expect(v).toMatchObject({ status: 'done', done: 3, total: 3, skipped: 1 });
  });
  it('a task that takes too long is skipped, and its signal is aborted', async () => {
    let aborted = false;
    const list = [task('slow', (signal) => new Promise<void>(() => { signal.addEventListener('abort', () => { aborted = true; }); }))];
    const v = await prepareScreen(4, { list, timeoutMs: 20 });
    expect(v.parts[0]).toMatchObject({ status: 'skipped' });
    expect(v.parts[0]!.reason).toMatch(/^took longer than/);
    expect(aborted).toBe(true);
  });
  it('a task without work is skipped with a plain reason', async () => {
    const v = await prepareScreen(4, { list: [{ id: 'x', screen: 4, kind: 'task', url: 'task:x', label: 'x' }] });
    expect(v.parts[0]).toMatchObject({ status: 'skipped', reason: 'it has nothing to do' });
  });
  it('is never cached: a second preparation runs the task again', async () => {
    let n = 0;
    const list = [task('again', async () => { n++; })];
    await prepareScreen(4, { list });
    await prepareScreen(4, { list });
    expect(n).toBe(2);
  });
  it('cancelling stops before the next part', async () => {
    const ctl = new AbortController();
    const ran: string[] = [];
    const list = [task('one', async () => { ran.push('one'); ctl.abort(); }), task('two', async () => { ran.push('two'); })];
    await prepareScreen(4, { list, signal: ctl.signal });
    expect(ran).toEqual(['one']);
  });
  it('progress is reported as each part starts and ends', async () => {
    const seen: string[] = [];
    await prepareScreen(4, { list: [task('p', async () => undefined)], onUpdate: (v) => seen.push(`${v.done}/${v.total}:${v.parts[0]?.status}`) });
    expect(seen).toEqual(['0/1:pending', '0/1:active', '1/1:done']);
  });
  it('prefetch never downloads a task part', async () => {
    const f = vi.fn(async () => new Response(''));
    g.fetch = f as unknown as typeof fetch;
    await prefetchScreen(4, undefined, [task('t', async () => undefined)]);
    expect(f).not.toHaveBeenCalled();
  });
});

// @node: F17.7 Screen 4's 3D kit parts and the screen releasers.
describe('the Screen 4 3D kit parts (F17.7)', () => {
  it('Loading A lists six real 3D steps after the pictures, the code, the window data and the card', async () => {
    const { partsFor } = await import('../src/three/scenePrep');
    const four = partsFor(4);
    expect(four).toHaveLength(11);
    expect(four.slice(5).map((p) => [p.id, p.kind, p.label])).toEqual([
      ['s4-portal', 'task', 'Portal'],
      ['s4-skeleton', 'task', 'Skeleton model'],
      ['s4-moves', 'task', 'Skeleton moves'],
      ['s4-walk', 'task', 'Walk and jump moves'],
      ['s4-spider', 'task', 'Spider and fur'],
      ['s4-shaders', 'task', '3D shaders'],
    ]);
    for (const p of four.slice(5)) expect(typeof p.run).toBe('function');
  });
  it('releaseScreen runs what a screen registered (once per call) and stops after unregistering', async () => {
    const { onReleaseScreen, releaseScreen } = await import('../src/three/scenePrep');
    let four = 0, five = 0;
    const off = onReleaseScreen(4, () => { four++; });
    const off5 = onReleaseScreen(5, () => { five++; });
    releaseScreen(4, []);
    expect([four, five]).toEqual([1, 0]);
    off();
    releaseScreen(4, []);
    expect(four).toBe(1);
    off5();
  });
});
