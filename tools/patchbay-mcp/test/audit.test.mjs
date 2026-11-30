import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { auditAnimationPerformance } from '../lib/audit.mjs';
import { makeRoot, rm } from './helpers.mjs';

const RM = '@media (prefers-reduced-motion: reduce) { *, *::before { animation: none !important; transition: none !important; } }\n';
const run = (root, filePath) => auditAnimationPerformance({ filePath }, { root });
const has = (r, rule, severity) => r.findings.some((f) => f.rule === rule && (!severity || f.severity === severity));

test('clean transform/opacity animation with reduced-motion fallback passes', async () => {
  const root = await makeRoot({
    'ok.css': `@keyframes float { from { transform: translateY(0); opacity: .6 } to { transform: translateY(-8px); opacity: 1 } }\n.a { animation: float 3s ease-in-out infinite; will-change: transform; }\n${RM}`,
  });
  try {
    const r = await run(root, 'ok.css');
    assert.equal(r.status, 'pass', JSON.stringify(r.findings));
    assert.equal(r.findings.length, 0);
  } finally { await rm(root); }
});

test('keyframes animating layout properties fail with correct line numbers, nested braces matched', async () => {
  const root = await makeRoot({
    'bad.css': `${RM}/* @keyframes ghost { to { width: 1px } } */\n@keyframes grow {\n  0% { transform: none }\n  50% { width: 10px; margin-left: 4px }\n  100% { border-top: 1px solid; height: 20px }\n}\n.after { width: 5px }\n`,
  });
  try {
    const r = await run(root, 'bad.css');
    const layout = r.findings.filter((f) => f.rule === 'layout-animation');
    const props = layout.map((f) => f.message.match(/"([^"]+)"/)[1]).sort();
    assert.deepEqual(props, ['height', 'margin-left', 'width']);
    assert.equal(r.status, 'fail');
    assert.equal(layout.find((f) => f.message.includes('"width"')).line, 5);
    assert.equal(layout.find((f) => f.message.includes('"height"')).line, 6);
    assert.ok(layout.every((f) => f.confidence === 'high' && f.severity === 'fail'));
  } finally { await rm(root); }
});

test('transitions on layout properties warn', async () => {
  const root = await makeRoot({ 't.css': `${RM}.a { transition: width .3s, opacity .2s; }\n.b { transition: transform .2s; }\n` });
  try {
    const r = await run(root, 't.css');
    assert.equal(r.status, 'warn');
    assert.equal(r.findings.length, 1);
    assert.equal(r.findings[0].rule, 'layout-animation');
    assert.equal(r.findings[0].line, 2);
  } finally { await rm(root); }
});

test('animated blur and large box-shadow are flagged; small blur warns', async () => {
  const root = await makeRoot({
    'p.css': `${RM}@keyframes a { to { filter: blur(20px) } }\n@keyframes b { to { filter: blur(3px) } }\n@keyframes c { to { box-shadow: 0 0 40px #000 } }\n@keyframes d { to { box-shadow: 0 0 6px #000 } }\n@keyframes e { to { filter: url(#goo) } }\n`,
  });
  try {
    const r = await run(root, 'p.css');
    const paint = r.findings.filter((f) => f.rule === 'heavy-paint');
    assert.deepEqual(paint.map((f) => [f.line, f.severity]).sort(), [[2, 'fail'], [3, 'warn'], [4, 'fail'], [5, 'warn']]);
    assert.ok(has(r, 'svg-filter-animation', 'fail'));
  } finally { await rm(root); }
});

test('SVG animated feTurbulence/feGaussianBlur fail; static ones in a non-animated file pass', async () => {
  const root = await makeRoot({
    'bad.svg': `<svg><filter id="f"><feTurbulence baseFrequency="0.01"><animate attributeName="baseFrequency" dur="5s" repeatCount="indefinite"/></feTurbulence><feGaussianBlur stdDeviation="2"/></filter></svg>`,
    'static.svg': `<svg><filter id="f"><feGaussianBlur stdDeviation="2"/></filter><rect filter="url(#f)"/></svg>`,
  });
  try {
    const bad = await run(root, 'bad.svg');
    assert.ok(has(bad, 'svg-filter-animation', 'fail'));
    const ok = await run(root, 'static.svg');
    assert.equal(ok.status, 'pass', JSON.stringify(ok.findings));
  } finally { await rm(root); }
});

test('will-change on * fails; layout will-change warns', async () => {
  const root = await makeRoot({ 'w.css': `${RM}* { will-change: transform; }\n.x { will-change: width; }\n.y { will-change: transform, opacity; }\n` });
  try {
    const r = await run(root, 'w.css');
    const wc = r.findings.filter((f) => f.rule === 'will-change');
    assert.deepEqual(wc.map((f) => [f.line, f.severity]).sort(), [[2, 'fail'], [3, 'warn']]);
  } finally { await rm(root); }
});

test('many infinite animations warn then fail', async () => {
  const mk = (n) => `${RM}@keyframes k { to { opacity: 1 } }\n` + Array.from({ length: n }, (_, i) => `.s${i} { animation: k 2s infinite; }`).join('\n');
  const root = await makeRoot({ 'warn.css': mk(9), 'fail.css': mk(21) });
  try {
    assert.equal((await run(root, 'warn.css')).status, 'warn');
    const r = await run(root, 'fail.css');
    assert.equal(r.status, 'fail');
    assert.ok(has(r, 'infinite-animations', 'fail'));
  } finally { await rm(root); }
});

test('missing reduced-motion fallback fails; one global fallback covers other files in a directory scan', async () => {
  const anim = '@keyframes k { to { opacity: 1 } }\n.a { animation: k 1s; }\n';
  const root = await makeRoot({
    'solo/a.css': anim,
    'dir/a.css': anim,
    'dir/global.css': RM,
    'weak/a.css': anim + '@media (prefers-reduced-motion: reduce) { .x { color: red } }\n',
  });
  try {
    const solo = await run(root, 'solo');
    assert.ok(has(solo, 'reduced-motion', 'fail'));
    const dir = await run(root, 'dir');
    assert.equal(dir.status, 'pass', JSON.stringify(dir.findings));
    const weak = await run(root, 'weak');
    assert.ok(has(weak, 'reduced-motion', 'warn'));
  } finally { await rm(root); }
});

test('TSX styled template and inline transition strings are scanned; comments are ignored', async () => {
  const root = await makeRoot({
    'c.tsx': `// @keyframes no { to { width: 1px } }\nconst css = \`@keyframes \${'x'} { to { top: 0 } }\`;\nconst s = { transition: 'left .2s', color: 'red', width: 5 };\nwindow.matchMedia('(prefers-reduced-motion: reduce)');\n`,
  });
  try {
    const r = await run(root, 'c.tsx');
    const layout = r.findings.filter((f) => f.rule === 'layout-animation');
    assert.equal(layout.length, 2);
    assert.deepEqual(layout.map((f) => f.line).sort(), [2, 3]);
    assert.ok(layout.some((f) => f.message.includes('"top"')));
    assert.ok(layout.some((f) => f.message.includes('left') && !f.message.includes('width')));
  } finally { await rm(root); }
});

test('path safety: outside root, symlink escape, empty directory, unsupported file', async () => {
  const outside = await makeRoot({ 'secret.css': '@keyframes k{to{width:1px}}' });
  const root = await makeRoot({ 'a.css': 'a{}', 'notes.txt': 'x' });
  try {
    await fs.symlink(outside, path.join(root, 'link'));
    await assert.rejects(run(root, path.join(outside, 'secret.css')), /outside/i);
    await assert.rejects(run(root, 'link/secret.css'), /outside/i);
    await assert.rejects(run(root, 'notes.txt'), /Unsupported/);
    await assert.rejects(run(root, 123), /non-empty string/);
    const dirRoot = await makeRoot({ 'empty/readme.md': 'x' });
    try { await assert.rejects(run(dirRoot, 'empty'), /No CSS/); } finally { await rm(dirRoot); }
    const viaDir = await run(root, '.');
    assert.equal(viaDir.scanned.files, 1, 'symlinked dir must not be followed');
  } finally { await rm(root); await rm(outside); }
});
