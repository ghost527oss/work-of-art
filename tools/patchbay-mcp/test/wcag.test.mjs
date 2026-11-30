import test from 'node:test';
import assert from 'node:assert/strict';
import { verifyWcagPalette, parseColor, contrastRatio, evaluatePair } from '../lib/wcag.mjs';
import { makeRoot, rm } from './helpers.mjs';

const run = (root, args) => verifyWcagPalette(args, { root });

test('known ratios: black/white 21, #767676 on white 4.54, #777777 on white 4.48', () => {
  const c = (h) => parseColor(h);
  assert.equal(Math.round(contrastRatio(c('#000'), c('#fff'))), 21);
  assert.equal(evaluatePair({ fg: '#767676', bg: '#ffffff' }).status, 'pass');
  const near = evaluatePair({ fg: '#777777', bg: '#ffffff' });
  assert.equal(near.status, 'fail');
  assert.equal(near.ratio, 4.47);
});

test('thresholds by kind: text 4.5, large 3, ui 3', () => {
  const pair = { fg: '#949494', bg: '#ffffff' }; // ~3.03
  assert.equal(evaluatePair({ ...pair, kind: 'text' }).status, 'fail');
  assert.equal(evaluatePair({ ...pair, kind: 'large' }).status, 'pass');
  assert.equal(evaluatePair({ ...pair, kind: 'ui' }).status, 'pass');
  assert.equal(evaluatePair({ ...pair, kind: 'ui' }).required, 3);
});

test('translucent colors are rejected, not computed', () => {
  for (const fg of ['rgba(255,255,255,0.7)', '#ffffff80', '#fff8', 'transparent', 'rgb(255 255 255 / 50%)', 'hsla(0,0%,100%,.5)']) {
    const r = evaluatePair({ fg, bg: '#000' });
    assert.equal(r.status, 'fail', fg);
    assert.equal(r.verdict, 'rejected-translucent', fg);
    assert.equal(r.ratio, undefined, fg);
  }
  assert.equal(evaluatePair({ fg: 'rgba(255,255,255,1)', bg: '#000' }).status, 'pass');
  assert.equal(evaluatePair({ fg: '#ffffffff', bg: '#000' }).status, 'pass');
});

test('rgb, hsl and unsupported formats', () => {
  assert.deepEqual(parseColor('rgb(10, 20, 30)'), { ok: true, r: 10, g: 20, b: 30 });
  assert.deepEqual(parseColor('hsl(0 0% 100%)'), { ok: true, r: 255, g: 255, b: 255 });
  assert.equal(evaluatePair({ fg: 'currentColor', bg: '#000' }).verdict, 'unsupported');
  assert.equal(evaluatePair({ fg: 'currentColor', bg: '#000' }).status, 'warn');
});

test('hand-typed pairs result and overall status', async () => {
  const r = await run('.', { pairs: [{ fg: '#fff', bg: '#000', label: 'ok' }, { fg: '#555', bg: '#444', label: 'bad' }] });
  assert.equal(r.status, 'fail');
  assert.deepEqual(r.summary, { total: 2, pass: 1, warn: 0, fail: 1 });
});

test('theme file: inferred pairs, var() resolution, scope inheritance, kinds', async () => {
  const root = await makeRoot({
    'theme.css': `
:root {
  --bg-page: #0b0d10;
  --bg-panel: #14181d;
  --fg-text: #e6e9ee;
  --fg-muted: #6b7078;
  --fg-heading-large: #9aa0a8;
  --focus-ring: var(--ring-base);
  --ring-base: #2a2f36;
}
[data-theme="hc"] { --fg-text: #ffffff; }
/* --fg-text: #000; */
`,
  });
  try {
    const r = await run(root, { themePath: 'theme.css' });
    const get = (label) => r.results.find((x) => x.label === label);
    assert.equal(get('--fg-text on --bg-panel (:root)').status, 'pass');
    assert.equal(get('--fg-muted on --bg-panel (:root)').status, 'fail');
    assert.equal(get('--fg-heading-large on --bg-page (:root)').kind, 'large');
    const ring = get('--focus-ring on --bg-panel (:root)');
    assert.equal(ring.kind, 'ui');
    assert.equal(ring.fg, '#2a2f36');
    assert.equal(ring.status, 'fail');
    assert.ok(get('--fg-text on --bg-panel ([data-theme="hc"])'), 'inherits bg tokens from :root');
    assert.equal(r.status, 'fail');
  } finally { await rm(root); }
});

test('explicit themePairs, unresolved tokens, translucent theme values, input errors', async () => {
  const root = await makeRoot({ 'theme.css': ':root { --fg-text: #fff; --bg-panel: rgba(0,0,0,.5); --bg-solid: #000; --fg-x: var(--missing); }' });
  try {
    const r = await run(root, { themePath: 'theme.css', themePairs: [
      { fg: '--fg-text', bg: '--bg-panel' },
      { fg: '--fg-text', bg: '--bg-solid' },
      { fg: '--fg-x', bg: '--bg-solid' },
      { fg: '--nope', bg: '--bg-solid' },
    ] });
    assert.deepEqual(r.results.map((x) => x.verdict), ['rejected-translucent', 'ok', 'unresolved', 'unresolved']);
    await assert.rejects(run(root, {}), /pairs/);
    await assert.rejects(run(root, { pairs: [{ fg: '#fff' }] }), /fg.*bg/);
    await assert.rejects(run(root, { pairs: [{ fg: '#fff', bg: '#000', kind: 'huge' }] }), /kind/);
    await assert.rejects(run(root, { themePath: '../etc/passwd' }), /outside|not found/i);
  } finally { await rm(root); }
});
