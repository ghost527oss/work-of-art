// patchbay-visual-gate: check_asset_budget (file size, SVG node count, raster decoded memory).
import fs from 'node:fs/promises';
import path from 'node:path';
import { ToolError, resolveInside, relTo, collectFiles, readTextCapped, numArg, worst } from './common.mjs';

const MAX_FILES = 5000;
const MiB = 1024 * 1024;
export const RASTER_KB = { warn: 500, fail: 2048 };
const RASTER_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif']);

/** Read width/height from the file header. Returns {width,height,animated?} or null. */
export function readImageSize(buf) {
  if (buf.length >= 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length >= 10 && buf.toString('latin1', 0, 4) === 'GIF8') {
    let frames = 0;
    for (let i = 13; i + 3 < buf.length; i++) if (buf[i] === 0x21 && buf[i + 1] === 0xf9 && buf[i + 2] === 0x04) frames++;
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8), animated: frames > 1 };
  }
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0x01 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd9)) { i += 2; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      }
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return null;
  }
  if (buf.length >= 30 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    const type = buf.toString('latin1', 12, 16);
    if (type === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    if (type === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { width: (b & 0x3fff) + 1, height: ((b >> 14) & 0x3fff) + 1 };
    }
    if (type === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1, animated: (buf[20] & 0x02) !== 0 };
  }
  return null;
}

/** Count SVG elements (opening tags) and path data size, ignoring comments, CDATA, <style>, <script>. */
export function analyzeSvg(text) {
  const clean = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!\[CDATA\[[\s\S]*?\]\]>/g, '')
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, '');
  let elements = 0;
  let paths = 0;
  let pathCommands = 0;
  for (const m of clean.matchAll(/<([a-zA-Z][\w:.-]*)\b([^>]*)>/g)) {
    elements++;
    const tag = m[1].toLowerCase();
    if (tag === 'path') {
      paths++;
      const d = /\sd\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(m[2]);
      if (d) pathCommands += ((d[1] ?? d[2]).match(/[a-df-z]/gi) ?? []).length;
    }
  }
  return { elements, paths, pathCommands, embeddedRaster: /<image\b[^>]*(?:href|xlink:href)\s*=\s*["']data:image/i.test(clean) };
}

const kb = (n) => Math.round((n / 1024) * 10) / 10;
const mb = (n) => Math.round((n / MiB) * 100) / 100;

function grade(value, limit, warnAt = 0.75) {
  if (value > limit) return 'fail';
  return value >= limit * warnAt ? 'warn' : 'pass';
}

export async function checkAssetBudget(args, { root }) {
  const limits = {
    maxSvgKb: numArg(args, 'maxSvgKb', 50),
    maxSvgNodes: numArg(args, 'maxSvgNodes', 1500),
    maxTotalKb: numArg(args, 'maxTotalKb', 2048),
    maxDecodedMb: numArg(args, 'maxDecodedMb', 8),
  };
  const { abs, rootReal } = await resolveInside(root, args.dirPath);
  if (!(await fs.stat(abs)).isDirectory()) throw new ToolError('dirPath must be a directory.');
  const { files, truncated } = await collectFiles(abs, null, MAX_FILES);

  const assets = [];
  let totalBytes = 0;
  let decodedTotal = 0;
  const sizes = [];

  for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    const size = (await fs.stat(file)).size;
    totalBytes += size;
    sizes.push({ file: relTo(rootReal, file), kb: kb(size) });
    const rel = relTo(rootReal, file);

    if (ext === '.svg') {
      const text = await readTextCapped(file);
      const issues = [];
      let status = grade(size / 1024, limits.maxSvgKb);
      let info = { elements: null };
      if (text === null) {
        issues.push('Too large to parse (over 1.5 MB); node count unknown.');
        status = 'fail';
      } else {
        info = analyzeSvg(text);
        status = worst(status, grade(info.elements, limits.maxSvgNodes));
        if (info.elements > limits.maxSvgNodes) issues.push(`${info.elements} elements exceeds ${limits.maxSvgNodes}.`);
        else if (status !== 'pass' && info.elements >= limits.maxSvgNodes * 0.75) issues.push(`${info.elements} elements is within 25% of ${limits.maxSvgNodes}.`);
        if (info.embeddedRaster) issues.push('Embeds a base64 raster <image>; its decoded memory is not counted here.');
      }
      if (size / 1024 > limits.maxSvgKb) issues.push(`${kb(size)} KB exceeds ${limits.maxSvgKb} KB.`);
      if (info.embeddedRaster) status = worst(status, 'warn');
      assets.push({ file: rel, type: 'svg', kb: kb(size), elements: info.elements, paths: info.paths ?? null, pathCommands: info.pathCommands ?? null, status, issues });
    } else if (RASTER_EXT.has(ext)) {
      const fd = await fs.open(file, 'r');
      let dims = null;
      try {
        const buf = Buffer.alloc(Math.min(size, MiB));
        await fd.read(buf, 0, buf.length, 0);
        dims = readImageSize(buf);
      } finally {
        await fd.close();
      }
      const issues = [];
      let status = size / 1024 > RASTER_KB.fail ? 'fail' : size / 1024 > RASTER_KB.warn ? 'warn' : 'pass';
      if (status !== 'pass') issues.push(`${kb(size)} KB file size (warn above ${RASTER_KB.warn} KB, fail above ${RASTER_KB.fail} KB).`);
      const entry = { file: rel, type: 'raster', kb: kb(size) };
      if (dims && dims.width > 0 && dims.height > 0) {
        const decoded = dims.width * dims.height * 4;
        decodedTotal += decoded;
        const g = grade(decoded / MiB, limits.maxDecodedMb, 0.5);
        status = worst(status, g);
        if (g !== 'pass') issues.push(`${dims.width}x${dims.height} decodes to ${mb(decoded)} MiB (limit ${limits.maxDecodedMb} MiB).`);
        if (dims.animated) {
          status = worst(status, 'warn');
          issues.push('Animated image: browsers may hold several decoded frames, so real memory can exceed this figure.');
        }
        Object.assign(entry, { width: dims.width, height: dims.height, decodedMb: mb(decoded) });
      } else {
        status = worst(status, 'warn');
        issues.push('Dimensions could not be read from the header; decoded memory unknown.');
      }
      assets.push({ ...entry, status, issues });
    }
  }

  const totalStatus = grade(totalBytes / 1024, limits.maxTotalKb);
  const decodedStatus = decodedTotal / MiB > limits.maxDecodedMb * 4 ? 'warn' : 'pass';
  const findings = [];
  if (totalStatus !== 'pass') findings.push({ scope: 'total', status: totalStatus, message: `Total ${kb(totalBytes)} KB against a ${limits.maxTotalKb} KB budget.` });
  if (decodedStatus !== 'pass') findings.push({ scope: 'decoded-total', status: 'warn', message: `All images together decode to ${mb(decodedTotal)} MiB (more than 4x the per-image limit).` });

  const order = { fail: 0, warn: 1, pass: 2 };
  assets.sort((a, b) => order[a.status] - order[b.status] || b.kb - a.kb);
  const status = [...assets.map((a) => a.status), totalStatus, decodedStatus].reduce(worst, 'pass');

  return {
    status,
    dir: relTo(rootReal, abs),
    limits,
    totals: {
      files: files.length,
      totalKb: kb(totalBytes),
      svgFiles: assets.filter((a) => a.type === 'svg').length,
      rasterFiles: assets.filter((a) => a.type === 'raster').length,
      decodedMbTotal: mb(decodedTotal),
      truncated,
    },
    findings,
    assets: assets.slice(0, 100),
    assetsTruncated: assets.length > 100,
    largestFiles: sizes.sort((a, b) => b.kb - a.kb).slice(0, 5),
    notes: ['Decoded memory = width x height x 4 bytes (RGBA), from file headers. Real browser memory also depends on tiling, caching, and device pixel ratio.'],
  };
}
