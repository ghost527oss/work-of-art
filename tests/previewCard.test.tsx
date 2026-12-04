// @node: F17.5
// The static preview card: a still look-only page with a stricter no-network policy put first, inside an iframe with
// an empty sandbox; the fact card when there is no still page; built once per snapshot and changes; never the live
// Sandbox; and the four silk strands from the box to the windows.
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { CARD_PAGE_H, CARD_PAGE_W, PreviewCard } from '../src/components/screen4/PreviewCard';
import Screen4 from '../src/components/screen4/Screen4';
import { STRAND_ANCHORS, strandPath, strandsFor, WebStrands } from '../src/components/screen4/WebStrands';
import { SCREEN4_FRAMES } from '../src/config/screen4Limits';
import { buildSampleSnapshot } from '../src/data/sampleRepos';
import { buildPreviewCard, CARD_POLICY, clearPreviewCard, pageTitle, PREVIEW_CARD_MAX_CHARS, previewCardFor, withCardPolicy } from '../src/preview/previewCard';
import { initialState, studioStore, type StudioState } from '../src/store/useStudioStore';
import { partsFor } from '../src/three/scenePrep';
import { snapshotOf } from './helpers/analyzeFixture';

const loaded = (snapshot: StudioState['snapshot']): StudioState => ({ ...initialState(), experience: 'studio', snapshot });
afterEach(() => { studioStore.setState(initialState()); clearPreviewCard(); });

describe('the still page', () => {
  it('puts the stricter policy first in <head> (both apply, the stricter wins), or at the start without a head', () => {
    expect(CARD_POLICY).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:");
    const out = withCardPolicy('<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="x"><title>t</title></head><body></body></html>');
    expect(out.indexOf(CARD_POLICY)).toBeGreaterThan(0);
    expect(out.indexOf(CARD_POLICY)).toBeLessThan(out.indexOf('content="x"'));
    expect(withCardPolicy('<p>x</p>').startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
  });
  it('the static sample becomes a still page with the policy and no scripts', () => {
    const card = buildPreviewCard(loaded(buildSampleSnapshot('static-site', 1)));
    expect(card?.kind).toBe('page');
    if (card?.kind !== 'page') return;
    expect(card.html).toContain(CARD_POLICY);
    expect(card.html).toContain('Sample Bakery');
    expect(card.html).not.toMatch(/<script(?![^>]*type="application\/json")/i);
    expect(card.repo).toBe('static-site');
  });
  it('a component app shows the fact card with its title and file count', () => {
    const card = buildPreviewCard(loaded(buildSampleSnapshot('react-frontend', 1)));
    expect(card).toMatchObject({ kind: 'facts', repo: 'react-frontend', title: 'Sample app', files: 9 });
  });
  it('a page over the size limit shows the fact card', () => {
    const big = `<html><head><title>Big</title></head><body>${'<p>xxxxxxxxxx</p>'.repeat(Math.ceil(PREVIEW_CARD_MAX_CHARS / 17) + 10)}</body></html>`;
    const small = snapshotOf({ 'index.html': '<p>x</p>\n' });
    const snap = { ...small, files: small.files.map((f) => (f.path === 'index.html' ? { ...f, content: big } : f)) };
    const card = buildPreviewCard(loaded(snap));
    expect(card).toMatchObject({ kind: 'facts', title: 'Big', why: 'The start page is too large for the card.' });
  });
  it('no web page: the fact card says so', () => {
    expect(buildPreviewCard(loaded(snapshotOf({ 'server.js': 'x\n' })))).toMatchObject({ kind: 'facts', title: 'No start page', why: 'No web page was found.' });
  });
  it('reads the title text only', () => {
    expect(pageTitle('<title> My <b>Shop</b>\n page </title>')).toBe('My Shop page');
    expect(pageTitle('<p>none</p>')).toBeNull();
  });
  it('is built once per snapshot and applied changes (Loading A does it), then reused', () => {
    const s = loaded(buildSampleSnapshot('static-site', 1));
    const a = previewCardFor(s);
    expect(previewCardFor(s)).toBe(a);
    expect(previewCardFor({ ...s, snapshot: buildSampleSnapshot('react-frontend', 1) })).not.toBe(a);
    expect(partsFor(4).find((p) => p.id === 's4-card')).toMatchObject({ kind: 'task', label: 'Preview card' });
  });
});

describe('the card on Screen 4', () => {
  it('a still page: an iframe with an empty sandbox, no focus, scaled into the painted box', () => {
    const card = buildPreviewCard(loaded(buildSampleSnapshot('static-site', 1)));
    const m = renderToStaticMarkup(createElement(PreviewCard, { card }));
    expect(m).toContain('role="img"');
    expect(m).toContain('aria-label="Preview of static-site"');
    expect(m).toContain('sandbox=""');
    expect(m).toContain('tabindex="-1"');
    expect(m).toContain(`width="${CARD_PAGE_W}"`);
    expect(m).toContain(`height="${CARD_PAGE_H}"`);
    const b = SCREEN4_FRAMES.preview;
    expect(m).toContain(`--x0:${b.x0 + 7};--y0:${b.y0 + 7}`);
  });
  it('the fact card', () => {
    const m = renderToStaticMarkup(createElement(PreviewCard, { card: { kind: 'facts', key: 'k', repo: 'shop/demo', title: 'Demo', files: 1, why: '' } }));
    expect(m).not.toContain('<iframe');
    expect(m).toContain('<strong>shop/demo</strong>');
    expect(m).toContain('1 file');
  });
  it('Screen 4 shows the card and never the live Sandbox or a Preview button', () => {
    studioStore.setState(loaded(buildSampleSnapshot('static-site', 1)));
    const m = renderToStaticMarkup(createElement(Screen4));
    expect(m).toContain('class="s4-card"');
    expect((m.match(/<iframe/g) ?? []).length).toBe(1);
    expect(m).not.toContain('class="sandbox');
    expect(m).not.toMatch(/>Preview</);
    const src = readFileSync('src/components/screen4/Screen4.tsx', 'utf8');
    expect(src).not.toContain('SandboxPanel');
    expect(src).toContain('useEffect(() => clearPreviewCard, [])');
  });
  it('the card takes no pointer events, and its page is scaled from the top-left corner', () => {
    const css = readFileSync('src/styles/screen4.css', 'utf8');
    const card = css.slice(css.indexOf('.s4-card {'), css.indexOf('}', css.indexOf('.s4-card {')));
    expect(card).toContain('pointer-events: none');
    expect(card).toContain('overflow: hidden');
    expect(css).toMatch(/\.s4-card-page \{[^}]*transform: scale\(calc\(var\(--k\) \* var\(--bg-s\)\)\)/);
  });
});

describe('the silk strands', () => {
  it('a sagging curve with two cross threads', () => {
    const p = strandPath({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(p.d).toBe('M0 0Q50 6 100 0');
    expect(p.cross.match(/M/g)?.length).toBe(2);
  });
  it('one strand per window, from the box edge to the window sill', () => {
    const s = strandsFor({ s: 1, x: 0, y: 0 });
    expect(s.map((x) => x.area)).toEqual(['frontend', 'backend', 'api_data', 'security']);
    expect(s[0]!.d.startsWith(`M${SCREEN4_FRAMES.preview.x1} ${STRAND_ANCHORS[0]}`)).toBe(true);
  });
  it('lit strands get the lit class; the SVG is decorative', () => {
    const m = renderToStaticMarkup(createElement(WebStrands, { map: { s: 1, x: 0, y: 0 }, lit: ['security'] }));
    expect(m).toContain('aria-hidden="true"');
    expect((m.match(/s4-strand--lit/g) ?? []).length).toBe(1);
    expect(m).toContain('data-area="security"');
  });
});
