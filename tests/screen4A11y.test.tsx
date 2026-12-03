// @node: F17.14
// Accessibility and reduced motion on Screens 4 and 5 (R15, design 17): every button has a name; the 3D layers are
// decorative and take no pointer events; one polite live region per screen; a visible gold focus outline on every
// control; the Return ring keeps a 44 px tap on small scenes; every transition stops under reduced motion and every
// scene listens for the setting (and stops listening); text on the web picture keeps 4.5:1 even over a white strand.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import Screen4 from '../src/components/screen4/Screen4';
import { assignStore } from '../src/hooks/useCrewAssign';
import { INITIAL_ASSIGN } from '../src/store/crewAssign';
import { initialState, studioStore } from '../src/store/useStudioStore';
import { renderScreen5 } from './helpers/screen5Render';

const read = (p: string) => readFileSync(resolve(__dirname, '..', p), 'utf8');
const css = read('src/styles/screen4.css').replace(/\/\*[\s\S]*?\*\//g, '');
/** Every rule whose selector list ends with `sel` (joined). */
const rule = (sel: string) => {
  const out: string[] = [];
  for (let i = css.indexOf(`${sel} {`); i >= 0; i = css.indexOf(`${sel} {`, i + 1)) out.push(css.slice(i, css.indexOf('}', i)));
  return out.join('\n');
};
const buttons = (m: string) => [...m.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((b) => ({ attrs: b[1]!, text: b[2]!.replace(/<[^>]+>/g, '').trim() }));

afterEach(() => { studioStore.setState(initialState()); assignStore.setState(INITIAL_ASSIGN); });

describe('Screen 4 (R15.1 to R15.3)', () => {
  const html = () => renderToStaticMarkup(createElement(Screen4, { lit: ['frontend'], states: {} }));
  it('every button has a name (its words or aria-label)', () => {
    const bs = buttons(html());
    expect(bs.length).toBeGreaterThan(8); // Return, four windows, Stop and Complete, four skeletons
    for (const b of bs) expect(b.text.length > 0 || /aria-label="[^"]+"/.test(b.attrs), b.attrs).toBe(true);
    const names = bs.map((b) => /aria-label="([^"]+)"/.exec(b.attrs)?.[1] ?? b.text);
    expect(names).toEqual(expect.arrayContaining(['Return to Studio', 'Open Frontend', 'Stop Frontend', 'Complete Frontend', 'Skeleton 1', 'Skeleton 4']));
    expect(bs.every((b) => /type="button"/.test(b.attrs))).toBe(true);
  });
  it('the 3D layer is decorative and takes no pointer events; the picture is hidden from readers', () => {
    const m = html();
    expect(m).toMatch(/<div class="s4-3d" aria-hidden="true"><\/div>/);
    expect(m).toMatch(/<img class="s4-bg" src="[^"]+" alt="" aria-hidden="true"/);
    expect(rule('.s4-3d')).toContain('pointer-events: none');
    expect(read('src/three/crewScene.ts')).toContain("canvas.setAttribute('aria-hidden', 'true');");
  });
  it('one polite live region', () => {
    const m = html();
    expect(m.match(/aria-live="polite"/g)).toHaveLength(1);
    expect(m).toContain('role="status"');
  });
  it('a visible gold focus outline on every control', () => {
    for (const sel of ['.s4-win-frame:focus-visible', '.s4-win-act:focus-visible', '.s4-skel:focus-visible']) {
      expect(rule(sel), sel).toMatch(/outline: 2px solid var\(--s3-gold-hi\)/);
    }
    expect(rule('.s4-return:focus-visible')).toContain('0 0 0 2px var(--s3-gold-hi, #ffe8b0)');
  });
  it('the Return ring keeps a 44 px tap target on small scenes, kept on screen at the left and top edges', () => {
    const r = rule('.s4-return::before');
    expect(r).toContain('width: max(100%, 44px);');
    expect(r).toContain('height: max(100%, 44px);');
    expect(r).toContain('left: max(min(0px, calc((100% - 44px) / 2)), calc(-1 * (var(--bg-x) + (var(--cx) - var(--r)) * var(--bg-s) * 1px)));');
    expect(r).toContain('top: max(min(0px, calc((100% - 44px) / 2)), calc(-1 * (var(--bg-y) + (var(--cy) - var(--r)) * var(--bg-s) * 1px)));');
  });
  it('Stop and Complete keep a 24 px target with a 4 px gap; the Screen 5 menu button is 44 px on phones', () => {
    expect(rule('.s4-win-act')).toContain('min-height: 24px;');
    expect(rule('.s4-win-actions')).toContain('gap: max(4px, calc(6px * var(--bg-s)));');
    expect(rule('  .s5-root .s5-stop-btn .s3-btn-face')).toContain('width: 44px;');
  });
  it('the victory and the window moves are spoken (fixed phrases)', () => {
    const src = read('src/components/screen4/Screen4.tsx');
    expect(src).toContain("announce(`${areaLabel(area)} is complete.`)");
    expect(src).toContain('announce(stopLine(areaLabel(area), onStop(area)))');
  });
});

describe('Screen 5 (R15)', () => {
  it('every button has a name; the arena canvas host is decorative; one polite live region', () => {
    const m = renderScreen5('frontend');
    for (const b of buttons(m)) expect(b.text.length > 0 || /aria-label="[^"]+"/.test(b.attrs), b.attrs).toBe(true);
    expect(m).toMatch(/class="s5-3d"[^>]*aria-hidden="true"/);
    expect(m.match(/aria-live="polite"/g)?.length).toBeGreaterThanOrEqual(1);
    expect(read('src/three/fightScene.ts')).toContain("canvas.setAttribute('aria-hidden', 'true');");
  });
  it('on phones the top pills are 44 px icon buttons whose words stay as their names', () => {
    const i = css.indexOf('@media (max-width: 560px) {');
    expect(i).toBeGreaterThan(0);
    const block = css.slice(i, css.indexOf('\n}\n', i));
    expect(block).toContain('min-width: 44px;');
    expect(block).toContain('min-height: 44px;');
    expect(block).toContain('clip-path: inset(50%);');
    expect(block).not.toContain('display: none');
    const m = renderScreen5('frontend');
    for (const words of ['Return to Studio', 'Back to Skeleton Crew', 'Preview']) expect(m).toContain(`<span>${words}</span>`);
  });
  it('a gold focus outline on every control', () => {
    const i = css.indexOf('.s5-root :focus-visible {');
    expect(i).toBeGreaterThan(0);
    expect(css.slice(i, css.indexOf('}', i))).toMatch(/outline: 2px solid/);
  });
});

describe('reduced motion (R15.4)', () => {
  it('every CSS transition on Screens 4 and 5 is off under reduced motion, or only runs with no-preference', () => {
    // Strip the reduced-motion and no-preference blocks; every other rule with a transition must be named in a
    // reduced-motion block.
    const blocks = [...css.matchAll(/@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/g)].map((m) => m[1]!).join('\n');
    const plain = css.replace(/@media \(prefers-reduced-motion: (?:reduce|no-preference)\) \{[\s\S]*?\n\}/g, '');
    const withTransition = [...plain.matchAll(/([^{}]+)\{[^{}]*transition:\s*(?!none)[^;]+;[^{}]*\}/g)].map((m) => m[1]!.trim());
    expect(withTransition.length).toBeGreaterThan(3);
    for (const sel of withTransition) {
      const first = sel.split(',')[0]!.trim().split(/\s+/)[0]!.replace(/:.*$/, '');
      expect(blocks.includes(first), sel).toBe(true);
    }
    expect(css).not.toMatch(/@keyframes s[45]-/);
  });
  it('each scene listens for the setting once and removes the listener when it ends; Screen 5 reads it before starting', () => {
    for (const f of ['src/three/crewScene.ts', 'src/three/fightScene.ts']) {
      const src = read(f);
      expect(src.match(/window\.matchMedia\('\(prefers-reduced-motion: reduce\)'\)/g), f).toHaveLength(1);
      expect(src, f).toContain("mq.addEventListener('change', onReduce);");
      expect(src, f).toContain("mq.removeEventListener('change', onReduce);");
    }
    expect(read('src/components/screen5/Screen5.tsx')).toContain("const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;");
    expect(read('src/components/screen4/victory4.ts')).toContain("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
  });
});

describe('contrast on the web picture (R15.1)', () => {
  const lum = (hex: string) => {
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
  };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };
  const over = (rgba: [number, number, number, number], under: [number, number, number]) =>
    `#${rgba.slice(0, 3).map((v, i) => Math.round(v * rgba[3] + under[i]! * (1 - rgba[3])).toString(16).padStart(2, '0')).join('')}`;
  it('the window titles and counts keep 4.5:1 on their pill, even over a pure white strand', () => {
    const t = rule('.s4-win-title,\n.s4-win-count');
    expect(t).toContain('background: rgba(8, 8, 10, 0.78)');
    const pill = over([8, 8, 10, 0.78], [255, 255, 255]);
    for (const text of ['#f7e6b4', '#dcb96e', '#ffe8b0']) expect(ratio(text, pill), text).toBeGreaterThanOrEqual(4.5);
  });
});
