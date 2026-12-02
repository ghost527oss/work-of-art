// @node: F16.1
// Screen 3 foundations: hover-help timing, placement, icon buttons, icons, pop-ups, lazy parts, and static checks.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AnchoredMenu } from '../src/components/screen3/AnchoredMenu';
import { createHintController, HINT_DELAY_MS, LONG_PRESS_MS } from '../src/components/screen3/hintController';
import { estimateHintSize, hintSides } from '../src/components/screen3/HoverHint';
import { IconButton } from '../src/components/screen3/IconButton';
import { Icon, ICON_NAMES } from '../src/components/screen3/icons';
import { LazyPart, PartBoundary, PartError } from '../src/components/screen3/LazyPart';
import { placeNext } from '../src/components/screen3/placement';
import { PopupWindow, trapIndex } from '../src/components/screen3/PopupWindow';

const read = (rel: string) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let id = 0;
  return {
    pending,
    set: (fn: () => void, ms: number) => { id += 1; pending.set(id, { fn, ms }); return id; },
    clear: (h: unknown) => { pending.delete(h as number); },
    fire() { const all = [...pending.entries()]; pending.clear(); for (const [, t] of all) t.fn(); },
  };
}

describe('hover help timing', () => {
  it('waits 2 seconds (within the 2 to 3 second rule) before showing, and shows the given words', () => {
    expect(HINT_DELAY_MS).toBeGreaterThanOrEqual(2000);
    expect(HINT_DELAY_MS).toBeLessThanOrEqual(3000);
    const t = fakeTimers();
    const shown: Array<string | null> = [];
    const c = createHintController<string>(t, (s) => shown.push(s ? s.text : null));
    c.arm('edit-button', 'Edit');
    expect(shown).toEqual([]);
    expect([...t.pending.values()][0]!.ms).toBe(HINT_DELAY_MS);
    t.fire();
    expect(shown).toEqual(['Edit']);
    expect(c.isShown()).toBe(true);
  });

  it('keeps one timer: resting on the same button does not restart it, a new button replaces it', () => {
    const t = fakeTimers();
    const c = createHintController<string>(t, () => undefined);
    c.arm('a', 'A');
    c.arm('a', 'A');
    expect(t.pending.size).toBe(1);
    c.arm('b', 'B');
    expect(t.pending.size).toBe(1);
    expect(c.current()).toBe('b');
  });

  it('hides on cancel (leave, click, Escape, scroll, blur) and never shows a cancelled wait', () => {
    const t = fakeTimers();
    const shown: Array<string | null> = [];
    const c = createHintController<string>(t, (s) => shown.push(s ? s.text : null));
    c.arm('a', 'Save');
    c.cancel();
    expect(t.pending.size).toBe(0);
    c.arm('a', 'Save');
    t.fire();
    c.cancel();
    expect(shown).toEqual(['Save', null]);
  });

  it('ignores empty text, supports the touch long-press delay, and clears its timer on dispose', () => {
    const t = fakeTimers();
    const c = createHintController<string>(t, () => undefined);
    c.arm('a', '   ');
    expect(t.pending.size).toBe(0);
    c.arm('a', 'Start', LONG_PRESS_MS);
    expect([...t.pending.values()][0]!.ms).toBe(LONG_PRESS_MS);
    c.dispose();
    expect(t.pending.size).toBe(0);
    c.arm('b', 'Stop');
    expect(t.pending.size).toBe(0);
  });

  it('places the bubble away from the edge its button sits on', () => {
    expect(hintSides({ left: 1240, top: 300, width: 42, height: 42 }, 1280, 800)[0]).toBe('left');
    expect(hintSides({ left: 20, top: 10, width: 42, height: 42 }, 1280, 800)[0]).toBe('below');
    expect(estimateHintSize('Edit').width).toBeLessThan(estimateHintSize('Stop. Running, 3 of 8').width);
    expect(estimateHintSize('x'.repeat(400)).width).toBe(240);
  });
});

describe('placement next to a button', () => {
  const vp = { width: 1000, height: 700 };
  it('uses the first preferred side that fits', () => {
    const p = placeNext({ left: 100, top: 100, width: 40, height: 40 }, { width: 200, height: 100 }, vp, ['right', 'left']);
    expect(p.side).toBe('right');
    expect(p.left).toBe(148);
  });
  it('flips when the preferred side has no room, and stays inside the viewport', () => {
    const p = placeNext({ left: 950, top: 100, width: 40, height: 40 }, { width: 200, height: 100 }, vp, ['right', 'left']);
    expect(p.side).toBe('left');
    const q = placeNext({ left: 0, top: 690, width: 40, height: 10 }, { width: 2000, height: 900 }, vp);
    expect(q.left).toBeGreaterThanOrEqual(0);
    expect(q.top).toBeGreaterThanOrEqual(0);
  });
});

describe('IconButton and icons', () => {
  it('shows no visible text: the words are in aria-label and data-hint', () => {
    const html = renderToStaticMarkup(createElement(IconButton, { icon: 'palette', label: 'Edit' }));
    expect(html).toContain('aria-label="Edit"');
    expect(html).toContain('data-hint="Edit"');
    expect(html).toContain('<svg');
    expect(html.replace(/<[^>]+>/g, '')).toBe('');
    expect(html).not.toContain('aria-pressed');
  });
  it('supports a separate hint, a pressed state, and a caption (pop-ups only)', () => {
    const html = renderToStaticMarkup(createElement(IconButton, { icon: 'play', label: 'Start', hint: 'Start the run', pressed: true, caption: 'Start' }));
    expect(html).toContain('data-hint="Start the run"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('s3-btn-caption');
  });
  it('every icon is an aria-hidden inline SVG that uses only currentColor', () => {
    expect(ICON_NAMES.length).toBeGreaterThan(40);
    for (const name of ICON_NAMES) {
      const svg = renderToStaticMarkup(createElement(Icon, { name }));
      expect(svg).toMatch(/^<svg[^>]*aria-hidden="true"/);
      const colours = svg.match(/(?:fill|stroke)="([^"]+)"/g) ?? [];
      for (const c of colours) expect(c).toMatch(/="(none|currentColor)"$/);
    }
  });
  it('has the icons the user asked for: skeleton crew, notebook log, smiley bot, clock history, gear settings', () => {
    for (const n of ['skull', 'notebook', 'bot', 'clock', 'settings', 'palette', 'layers', 'download', 'play', 'stop', 'phone', 'tablet', 'laptop', 'lasso', 'font', 'compare', 'code']) {
      expect(ICON_NAMES).toContain(n);
    }
  });
});

const never = () => new Promise<{ default: () => null }>(() => undefined);

describe('pop-up window, small menu, lazy part', () => {
  it('the pop-up is a labelled modal dialog with a close icon and a scrolling body', () => {
    const html = renderToStaticMarkup(createElement(PopupWindow, { title: 'Settings', icon: 'settings', onClose: () => undefined }, 'BODY'));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toMatch(/aria-labelledby="([^"]+)"[\s\S]*<h2 id="\1">Settings<\/h2>/);
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('class="s3-popup-body">BODY');
  });
  it('Tab wraps inside the pop-up', () => {
    expect(trapIndex(2, 3, false)).toBe(0);
    expect(trapIndex(0, 3, true)).toBe(2);
    expect(trapIndex(-1, 3, false)).toBe(0);
    expect(trapIndex(0, 0, false)).toBe(-1);
  });
  it('the small menu is a labelled dialog that stays hidden until it is placed next to its button', () => {
    const html = renderToStaticMarkup(createElement(AnchoredMenu, { anchor: null, title: 'Fonts', onClose: () => undefined }, 'LIST'));
    expect(html).toContain('aria-label="Fonts"');
    expect(html).toContain('visibility:hidden');
    expect(html).toContain('class="s3-menu-body">LIST');
  });
  it('a lazy part shows a small loading placeholder first, and a failure shows only a retry line', () => {
    const html = renderToStaticMarkup(createElement(LazyPart, { name: 'Settings', load: never, props: {} }));
    expect(html).toContain('aria-label="Loading Settings"');
    const quiet = renderToStaticMarkup(createElement(LazyPart, { name: 'Skeleton', quiet: true, load: never, props: {} }));
    expect(quiet).toBe('');
    expect(PartBoundary.getDerivedStateFromError()).toEqual({ failed: true });
    const err = renderToStaticMarkup(createElement(PartError, { name: 'Settings', onRetry: vi.fn() }));
    expect(err).toContain('Settings did not load.');
    expect(err).toContain('aria-label="Try again"');
  });
});

describe('static checks', () => {
  const dir = fileURLToPath(new URL('../src/components/screen3/', import.meta.url));
  const files = readdirSync(dir).filter((f) => /\.(tsx?|css)$/.test(f)).map((f) => `../src/components/screen3/${f}`);
  it('no emoji, no icon font, no <img> icon, no dangerouslySetInnerHTML in the Screen 3 parts and CSS', () => {
    for (const f of [...files, '../src/styles/screen3.css']) {
      const text = read(f);
      expect(text, f).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(text, f).not.toContain('dangerouslySetInnerHTML');
      expect(text, f).not.toMatch(/font-awesome|material-icons|@font-face/i);
    }
  });
  it('every Screen 3 file carries an F16 node tag', () => {
    for (const f of files) expect(read(f), f).toMatch(/@node: F16\.\d+/);
  });
  it('pop-up and menu bodies scroll inside themselves; motion stops under reduced motion', () => {
    const css = read('../src/styles/screen3.css');
    expect(css).toMatch(/\.s3-popup-body \{[^}]*overflow: auto/);
    expect(css).toMatch(/\.s3-menu-body \{[^}]*overflow: auto/);
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*animation: none/);
    expect(css).toMatch(/body\.s3-locked \{[^}]*overflow: hidden/);
  });
});
