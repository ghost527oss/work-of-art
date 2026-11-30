// patchbay-visual-gate: verify_wcag_palette (WCAG 2.1 contrast, opaque colors only).
import { ToolError, resolveInside, relTo, readTextCapped, blankComments, worst } from './common.mjs';

export const REQUIRED = { text: 4.5, large: 3, ui: 3 };
const MAX_PAIRS = 500;

const clamp255 = (n) => Math.min(255, Math.max(0, n));

/** Parse an opaque color. Returns {ok:true,r,g,b} or {ok:false,reason:'translucent'|'unsupported',detail}. */
export function parseColor(input) {
  const s = String(input ?? '').trim().toLowerCase();
  const bad = (reason, detail) => ({ ok: false, reason, detail });
  if (s === 'transparent') return bad('translucent', '"transparent" has alpha 0.');
  if (s === 'white') return { ok: true, r: 255, g: 255, b: 255 };
  if (s === 'black') return { ok: true, r: 0, g: 0, b: 0 };

  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(s);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    if (h.length === 8) {
      if (h.slice(6) !== 'ff') return bad('translucent', `Hex alpha "${h.slice(6)}" is below ff.`);
      h = h.slice(0, 6);
    }
    return { ok: true, r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
  }

  const fn = /^(rgba?|hsla?)\(\s*([^)]+?)\s*\)$/.exec(s);
  if (fn) {
    const parts = fn[2].split(/[\s,/]+/).filter(Boolean);
    if (parts.length !== 3 && parts.length !== 4) return bad('unsupported', `Cannot parse "${input}".`);
    if (parts.length === 4) {
      const a = parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
      if (!Number.isFinite(a)) return bad('unsupported', `Cannot parse alpha in "${input}".`);
      if (a < 1) return bad('translucent', `Alpha ${a} is below 1.`);
    }
    if (fn[1].startsWith('rgb')) {
      const ch = parts.slice(0, 3).map((p) => (p.endsWith('%') ? (parseFloat(p) / 100) * 255 : parseFloat(p)));
      if (ch.some((n) => !Number.isFinite(n))) return bad('unsupported', `Cannot parse "${input}".`);
      return { ok: true, r: Math.round(clamp255(ch[0])), g: Math.round(clamp255(ch[1])), b: Math.round(clamp255(ch[2])) };
    }
    const h = (((parseFloat(parts[0]) % 360) + 360) % 360) / 360;
    const sat = parseFloat(parts[1]) / 100;
    const lig = parseFloat(parts[2]) / 100;
    if (![h, sat, lig].every(Number.isFinite)) return bad('unsupported', `Cannot parse "${input}".`);
    const q = lig < 0.5 ? lig * (1 + sat) : lig + sat - lig * sat;
    const p = 2 * lig - q;
    const f = (t) => {
      t = (t + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return { ok: true, r: Math.round(f(h + 1 / 3) * 255), g: Math.round(f(h) * 255), b: Math.round(f(h - 1 / 3) * 255) };
  }
  return bad('unsupported', `Unsupported color "${input}". Use hex, rgb(), hsl(), white, or black.`);
}

export function luminance({ r, g, b }) {
  const lin = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Truncate (never round up) so 4.499 does not display as 4.50. */
const trunc2 = (n) => Math.floor(n * 100 + 1e-9) / 100;

export function evaluatePair({ fg, bg, kind = 'text', label }) {
  const base = { ...(label ? { label } : {}), fg, bg, kind, required: REQUIRED[kind] };
  const f = parseColor(fg);
  const b = parseColor(bg);
  for (const [who, c] of [['fg', f], ['bg', b]]) {
    if (!c.ok) {
      return c.reason === 'translucent'
        ? { ...base, status: 'fail', verdict: 'rejected-translucent', message: `${who}: ${c.detail} Flatten it against the real background first; a ratio on a translucent color would be inaccurate.` }
        : { ...base, status: 'warn', verdict: 'unsupported', message: `${who}: ${c.detail}` };
    }
  }
  const ratio = contrastRatio(f, b);
  const pass = ratio >= REQUIRED[kind];
  return { ...base, ratio: trunc2(ratio), status: pass ? 'pass' : 'fail', verdict: pass ? 'ok' : 'low-contrast' };
}

// ---- theme files ----
const BG_RE = /^--(bg|background|surface)(-|$)/;
const UI_RE = /^--(ui|focus|ring|outline|border|stroke|control)(-|$)/;
const FG_RE = /^--(fg|text|foreground|color-text)(-|$)/;
const LARGE_RE = /(large|heading|display|title)/;

function parseTheme(css) {
  const text = blankComments(css, '.css');
  const scopes = new Map();
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    if (selector.startsWith('@')) continue;
    for (const d of m[2].matchAll(/(--[\w-]+)\s*:\s*([^;}]+)/g)) {
      if (!scopes.has(selector)) scopes.set(selector, new Map());
      scopes.get(selector).set(d[1], d[2].trim());
    }
  }
  return scopes;
}

function mergedTokens(scopes, scope) {
  const merged = new Map();
  for (const root of [':root', 'html', '*']) for (const [k, v] of scopes.get(root) ?? []) merged.set(k, v);
  for (const [k, v] of scopes.get(scope) ?? []) merged.set(k, v);
  return merged;
}

function resolveVar(value, tokens, depth = 0) {
  const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*(.+))?\)$/.exec(value.trim());
  if (!m) return value.trim();
  if (depth >= 5) return null;
  const next = tokens.get(m[1]) ?? m[2];
  return next === undefined ? null : resolveVar(next, tokens, depth + 1);
}

export async function verifyWcagPalette(args, { root }) {
  const defaultKind = args.kind ?? 'text';
  if (!(defaultKind in REQUIRED)) throw new ToolError('kind must be "text", "large", or "ui".');
  if (args.pairs === undefined && args.themePath === undefined) throw new ToolError('Provide "pairs" and/or "themePath".');
  const results = [];
  const notes = [];

  if (args.pairs !== undefined) {
    if (!Array.isArray(args.pairs)) throw new ToolError('"pairs" must be an array.');
    for (const p of args.pairs) {
      if (!p || typeof p.fg !== 'string' || typeof p.bg !== 'string') throw new ToolError('Each pair needs string "fg" and "bg".');
      const kind = p.kind ?? defaultKind;
      if (!(kind in REQUIRED)) throw new ToolError(`Invalid kind "${kind}".`);
      results.push({ source: 'pairs', ...evaluatePair({ fg: p.fg, bg: p.bg, kind, label: p.label }) });
    }
  }

  if (args.themePath !== undefined) {
    const { abs, rootReal } = await resolveInside(root, args.themePath);
    const css = await readTextCapped(abs);
    if (css === null) throw new ToolError('Theme file is larger than 1.5 MB.');
    const scopes = parseTheme(css);
    const file = relTo(rootReal, abs);
    const tasks = [];

    if (args.themePairs !== undefined) {
      if (!Array.isArray(args.themePairs)) throw new ToolError('"themePairs" must be an array.');
      for (const p of args.themePairs) {
        if (!p || typeof p.fg !== 'string' || typeof p.bg !== 'string') throw new ToolError('Each themePair needs string "fg" and "bg".');
        const kind = p.kind ?? (UI_RE.test(p.fg) ? 'ui' : LARGE_RE.test(p.fg) ? 'large' : defaultKind);
        if (!(kind in REQUIRED)) throw new ToolError(`Invalid kind "${kind}".`);
        tasks.push({ scope: p.scope ?? ':root', fgName: p.fg, bgName: p.bg, kind });
      }
    } else {
      for (const scope of scopes.keys()) {
        const tokens = mergedTokens(scopes, scope);
        const names = [...tokens.keys()];
        const bgs = names.filter((n) => BG_RE.test(n));
        for (const fgName of names.filter((n) => FG_RE.test(n) || UI_RE.test(n))) {
          if (BG_RE.test(fgName)) continue;
          const kind = UI_RE.test(fgName) ? 'ui' : LARGE_RE.test(fgName) ? 'large' : 'text';
          for (const bgName of bgs) tasks.push({ scope, fgName, bgName, kind });
        }
      }
      if (tasks.length === 0) notes.push(`No --fg-*/--text-*/--ui-*/--focus-* tokens with --bg-*/--background-*/--surface-* tokens found in ${file}. Pass "themePairs" to name pairs explicitly.`);
      else notes.push('Pairs were inferred by crossing every foreground/UI token with every background token in the same selector block. Some combinations may not occur in the design; use "themePairs" to restrict.');
    }
    if (tasks.length + results.length > MAX_PAIRS) throw new ToolError(`More than ${MAX_PAIRS} pairs. Use "themePairs" to name the ones you need.`);

    for (const t of tasks) {
      const tokens = mergedTokens(scopes, t.scope);
      const fgRaw = t.fgName.startsWith('--') ? tokens.get(t.fgName) : t.fgName;
      const bgRaw = t.bgName.startsWith('--') ? tokens.get(t.bgName) : t.bgName;
      const fg = fgRaw === undefined ? null : resolveVar(fgRaw, tokens);
      const bg = bgRaw === undefined ? null : resolveVar(bgRaw, tokens);
      const label = `${t.fgName} on ${t.bgName} (${t.scope})`;
      if (fg === null || bg === null) {
        results.push({ source: file, label, fg: fg ?? t.fgName, bg: bg ?? t.bgName, kind: t.kind, required: REQUIRED[t.kind], status: 'warn', verdict: 'unresolved', message: 'Token is missing or its var() chain could not be resolved.' });
      } else {
        results.push({ source: file, ...evaluatePair({ fg, bg, kind: t.kind, label }) });
      }
    }
  }

  notes.push('Checks solid colors only. Text over gradients, images, or translucent layers needs a manual check or Chrome DevTools MCP.');
  const status = results.reduce((s, r) => worst(s, r.status), 'pass');
  const count = (st) => results.filter((r) => r.status === st).length;
  return { status, summary: { total: results.length, pass: count('pass'), warn: count('warn'), fail: count('fail') }, results, notes };
}
