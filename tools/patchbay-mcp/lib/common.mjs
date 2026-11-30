// patchbay-visual-gate: shared helpers. Dev tooling only, never bundled into PatchBay.
import fs from 'node:fs/promises';
import path from 'node:path';

export const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.vercel', '.next']);
export const MAX_TEXT_BYTES = 1_500_000;

/** An error whose message is safe to show to the MCP client (returned as isError: true). */
export class ToolError extends Error {}

/**
 * Resolve a client-supplied path and make sure it stays inside `root` (symlinks included).
 * Returns the real absolute path.
 */
export async function resolveInside(root, input) {
  if (typeof input !== 'string' || input.trim() === '') throw new ToolError('Path must be a non-empty string.');
  if (input.includes('\0')) throw new ToolError('Path contains a null byte.');
  const rootReal = await fs.realpath(root);
  const abs = path.resolve(rootReal, input);
  let real;
  try {
    real = await fs.realpath(abs);
  } catch {
    throw new ToolError(`Path not found: ${input}`);
  }
  const rel = path.relative(rootReal, real);
  if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
    throw new ToolError('Path is outside the allowed root.');
  }
  return { abs: real, rootReal };
}

export function relTo(rootReal, abs) {
  return path.relative(rootReal, abs).split(path.sep).join('/') || '.';
}

/**
 * Collect files under `start` (a file or a directory) whose extension is in `exts`
 * (a Set of lowercase extensions with a dot, or null for every file). Symlinks are skipped.
 */
export async function collectFiles(start, exts, maxFiles) {
  const stat = await fs.stat(start);
  if (stat.isFile()) {
    const ext = path.extname(start).toLowerCase();
    if (exts && !exts.has(ext)) throw new ToolError(`Unsupported file type "${ext}". Supported: ${[...exts].join(' ')}`);
    return { files: [start], truncated: false, isFile: true };
  }
  const files = [];
  let truncated = false;
  const walk = async (dir) => {
    const entries = (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const e of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (e.isSymbolicLink()) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(full);
      } else if (e.isFile()) {
        if (!exts || exts.has(path.extname(e.name).toLowerCase())) files.push(full);
      }
      if (truncated) return;
    }
  };
  await walk(start);
  return { files, truncated, isFile: false };
}

const blank = (s) => s.replace(/[^\n]/g, ' ');

/** Replace comments with spaces (newlines kept) so offsets and line numbers stay exact. */
export function blankComments(text, ext) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, blank);
  if (ext === '.html' || ext === '.svg') out = out.replace(/<!--[\s\S]*?-->/g, blank);
  if (ext === '.tsx' || ext === '.jsx') out = out.replace(/(^|[^:\w"'`\\])(\/\/[^\n]*)/g, (_m, pre, c) => pre + blank(c));
  return out;
}

/** Returns offset -> 1-based line number. */
export function makeLineLocator(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** Index of the `}` matching the `{` at `openIdx`, skipping quoted strings; -1 if unterminated. */
export function matchBrace(text, openIdx) {
  let depth = 0;
  let quote = null;
  for (let i = openIdx; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote || c === '\n') quote = null;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

export async function readTextCapped(file) {
  const stat = await fs.stat(file);
  if (stat.size > MAX_TEXT_BYTES) return null;
  return fs.readFile(file, 'utf8');
}

/** Optional positive-number argument with a default. */
export function numArg(args, name, def) {
  const v = args?.[name];
  if (v === undefined || v === null) return def;
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new ToolError(`"${name}" must be a positive number.`);
  return v;
}

const RANK = { pass: 0, warn: 1, fail: 2 };
export const worst = (a, b) => (RANK[b] > RANK[a] ? b : a);
