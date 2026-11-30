import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAssetBudget, analyzeSvg, readImageSize } from '../lib/budget.mjs';
import { makeRoot, rm, pngHeader } from './helpers.mjs';

const run = (root, args) => checkAssetBudget(args, { root });
const svgWith = (n) => `<svg xmlns="http://www.w3.org/2000/svg"><!-- <g/> -->${'<path d="M0 0L1 1z"/>'.repeat(n)}</svg>`;

test('analyzeSvg counts elements, paths, and ignores comments/style/script', () => {
  const r = analyzeSvg(`<svg><style>.a{} <b></style><!-- <x/> --><g><path d="M0 0 L5 5 Z"/><circle/></g><script>if(a<b){}</script></svg>`);
  assert.equal(r.elements, 4); // svg, g, path, circle
  assert.equal(r.paths, 1);
  assert.equal(r.pathCommands, 3);
});

test('readImageSize reads PNG, GIF and WebP headers', () => {
  assert.deepEqual(readImageSize(pngHeader(300, 200)), { width: 300, height: 200 });
  const gif = Buffer.alloc(32);
  gif.write('GIF89a', 0, 'latin1');
  gif.writeUInt16LE(40, 6);
  gif.writeUInt16LE(30, 8);
  assert.deepEqual(readImageSize(gif), { width: 40, height: 30, animated: false });
  const webp = Buffer.alloc(40);
  webp.write('RIFF', 0, 'latin1');
  webp.write('WEBP', 8, 'latin1');
  webp.write('VP8X', 12, 'latin1');
  webp.writeUIntLE(99, 24, 3);
  webp.writeUIntLE(49, 27, 3);
  assert.deepEqual(readImageSize(webp), { width: 100, height: 50, animated: false });
  assert.equal(readImageSize(Buffer.from('not an image at all, just text')), null);
});

test('SVG node count is checked separately from bytes', async () => {
  const root = await makeRoot({ 'small-many.svg': svgWith(1600), 'few.svg': svgWith(5) });
  try {
    const r = await run(root, { dirPath: '.', maxSvgKb: 500 });
    const many = r.assets.find((a) => a.file === 'small-many.svg');
    assert.equal(many.status, 'fail');
    assert.ok(many.kb < 500, 'passes the byte limit but fails the node limit');
    assert.equal(many.elements, 1601);
    assert.equal(r.assets.find((a) => a.file === 'few.svg').status, 'pass');
    assert.equal(r.status, 'fail');
  } finally { await rm(root); }
});

test('SVG file size over maxSvgKb fails', async () => {
  const root = await makeRoot({ 'big.svg': `<svg>${'<g/>'.repeat(5)}<desc>${'x'.repeat(60 * 1024)}</desc></svg>` });
  try {
    const r = await run(root, { dirPath: '.' });
    assert.equal(r.assets[0].status, 'fail');
    assert.match(r.assets[0].issues.join(' '), /KB exceeds 50/);
  } finally { await rm(root); }
});

test('raster decoded memory: tiny file, huge pixels fails; modest image passes', async () => {
  const root = await makeRoot({
    'huge.png': pngHeader(4000, 3000), // 48 MB decoded in a 64-byte file
    'icon.png': pngHeader(64, 64),
    'half.png': pngHeader(1200, 1000), // 4.58 MiB decoded: over 50% of 8, under limit
    'mystery.avif': Buffer.alloc(64),
  });
  try {
    const r = await run(root, { dirPath: '.', maxDecodedMb: 8 });
    const by = Object.fromEntries(r.assets.map((a) => [a.file, a]));
    assert.equal(by['huge.png'].status, 'fail');
    assert.equal(by['huge.png'].decodedMb, 45.78);
    assert.equal(by['icon.png'].status, 'pass');
    assert.equal(by['half.png'].status, 'warn');
    assert.equal(by['mystery.avif'].status, 'warn');
    assert.match(by['mystery.avif'].issues[0], /Dimensions/);
    assert.equal(r.totals.rasterFiles, 4);
  } finally { await rm(root); }
});

test('total budget and input validation', async () => {
  const root = await makeRoot({ 'a.bin': Buffer.alloc(2000 * 1024), 'b.bin': Buffer.alloc(100 * 1024), 'sub/x.txt': 'x' });
  try {
    const r = await run(root, { dirPath: '.', maxTotalKb: 2048 });
    assert.equal(r.status, 'fail');
    assert.equal(r.findings[0].scope, 'total');
    assert.equal(r.largestFiles[0].file, 'a.bin');
    await assert.rejects(run(root, { dirPath: '.', maxSvgKb: -1 }), /positive number/);
    await assert.rejects(run(root, { dirPath: 'a.bin' }), /directory/);
    await assert.rejects(run(root, { dirPath: '../..' }), /outside/i);
    await assert.rejects(run(root, {}), /non-empty string/);
  } finally { await rm(root); }
});
