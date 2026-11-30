// patchbay-visual-gate: audit_animation_performance.
// Static, heuristic scan. Findings carry a confidence level; live checks belong to Chrome DevTools MCP.
import path from 'node:path';
import {
  ToolError, resolveInside, relTo, collectFiles, readTextCapped,
  blankComments, makeLineLocator, matchBrace, worst,
} from './common.mjs';

const EXTS = new Set(['.css', '.scss', '.tsx', '.jsx', '.html', '.svg']);
const MAX_FILES = 2000;
const MAX_FINDINGS = 200;

export const LIMITS = {
  infiniteFile: { warn: 8, fail: 20 },
  infiniteScan: { warn: 15, fail: 40 },
  willChangeFile: { warn: 7, fail: 16 },
  willChangeScan: { warn: 13, fail: 31 },
  blurFailPx: 10,
  shadowFailPx: 24,
};

export const RULES = ['layout-animation', 'heavy-paint', 'svg-filter-animation', 'will-change', 'infinite-animations', 'reduced-motion'];

const LAYOUT = '(?:min-|max-)?(?:width|height)|top|left|right|bottom|inset(?:-[a-z]+)*|margin(?:-[a-z]+)*|padding(?:-[a-z]+)*';
const LAYOUT_DECL = new RegExp(`(?:^|[;{\\s])(${LAYOUT})\\s*:`, 'gi');
const LAYOUT_TOKEN = new RegExp(`(?<![\\w-])(${LAYOUT})(?![\\w-])`, 'gi');
const SVG_ANIM_ATTR = /attributeName\s*=\s*\{?\s*["'](stdDeviation|baseFrequency|seed|numOctaves)["']/i;

const toPx = (n, unit) => (unit === 'rem' || unit === 'em' ? n * 16 : n);

function maxLengthPx(value) {
  let max = 0;
  for (const m of value.matchAll(/(-?\d*\.?\d+)(px|rem|em)\b/gi)) max = Math.max(max, Math.abs(toPx(parseFloat(m[1]), m[2].toLowerCase())));
  return max;
}

/** Per-file analysis. Returns findings plus facts the scan-level pass needs. */
export function analyzeFile(rel, raw, ext) {
  const text = blankComments(raw, ext);
  const lineOf = makeLineLocator(text);
  const findings = [];
  const add = (rule, severity, offset, message, confidence, note) =>
    findings.push({ file: rel, line: lineOf(offset), rule, severity, confidence, message, ...(note ? { note } : {}) });

  // --- @keyframes (brace-matched) ---
  let keyframeCount = 0;
  for (const km of text.matchAll(/@(?:-(?:webkit|moz)-)?keyframes\s+(\$\{[^}]*\}|[^\s{]+)\s*\{/gi)) {
    keyframeCount++;
    const name = km[1];
    const open = km.index + km[0].length - 1;
    let close = matchBrace(text, open);
    if (close < 0) {
      add('layout-animation', 'warn', open, `@keyframes ${name} is not closed; scanned to end of file.`, 'low');
      close = text.length;
    }
    const bodyStart = open + 1;
    const body = text.slice(bodyStart, close);

    const seen = new Set();
    for (const m of body.matchAll(LAYOUT_DECL)) {
      const prop = m[1].toLowerCase();
      if (seen.has(prop)) continue;
      seen.add(prop);
      add('layout-animation', 'fail', bodyStart + m.index, `@keyframes ${name} animates layout property "${prop}". Use transform and opacity instead.`, 'high');
    }

    for (const m of body.matchAll(/(?<![\w-])(backdrop-?filter|filter)\s*:\s*([^;}]*)/gi)) {
      const at = bodyStart + m.index;
      const backdrop = m[1].toLowerCase().startsWith('backdrop');
      const value = m[2];
      if (/url\(\s*['"]?#/i.test(value)) {
        add('svg-filter-animation', 'fail', at, `@keyframes ${name} animates an SVG filter reference (${value.trim()}); it is re-rasterized every frame.`, 'high');
      }
      const blur = /blur\(\s*(-?\d*\.?\d+)\s*(px|rem|em)?/i.exec(value);
      if (blur) {
        const px = toPx(parseFloat(blur[1]), (blur[2] ?? 'px').toLowerCase());
        const fail = backdrop || px >= LIMITS.blurFailPx;
        add('heavy-paint', fail ? 'fail' : 'warn', at, `@keyframes ${name} animates ${backdrop ? 'backdrop-filter' : 'filter'}: blur(${px}px). ${fail ? 'Too costly per frame.' : 'Keep radius small, or fade a pre-blurred layer with opacity.'}`, 'high');
      } else if (/drop-shadow\(/i.test(value)) {
        add('heavy-paint', 'warn', at, `@keyframes ${name} animates a drop-shadow filter; it repaints every frame.`, 'medium');
      }
    }

    for (const m of body.matchAll(/(?<![\w-])box-?shadow\s*:\s*([^;}]*)/gi)) {
      const px = maxLengthPx(m[1]);
      const fail = px >= LIMITS.shadowFailPx;
      add('heavy-paint', fail ? 'fail' : 'warn', bodyStart + m.index, `@keyframes ${name} animates box-shadow (largest length ${px}px). ${fail ? 'Large animated shadows repaint a big area every frame.' : 'Fade a static shadow layer with opacity instead.'}`, 'high');
    }
  }

  // --- transitions ---
  for (const m of text.matchAll(/(?<![\w-])transition(?:-?property)?\s*:\s*([^;}]*)/gi)) {
    let value = m[1];
    const q = /^\s*(['"`])((?:(?!\1)[\s\S])*)\1/.exec(value);
    if (q) value = q[2];
    if (/^\s*none\b/i.test(value)) continue;
    const props = new Set([...value.matchAll(LAYOUT_TOKEN)].map((x) => x[1].toLowerCase()));
    if (props.size) {
      add('layout-animation', 'warn', m.index, `Transition on layout propert${props.size > 1 ? 'ies' : 'y'}: ${[...props].join(', ')}. Prefer transform and opacity.`, 'medium', 'A transition only costs when the property changes.');
    }
    if (/(?<![\w-])(box-?shadow|backdrop-?filter|filter)(?![\w-])/i.test(value)) {
      add('heavy-paint', 'warn', m.index, 'Transition on filter or box-shadow repaints each frame while it runs.', 'medium');
    }
    if (/(?<![\w-])all(?![\w-])/i.test(value)) {
      add('layout-animation', 'warn', m.index, '"transition: all" also animates layout properties if they change. List properties explicitly.', 'low');
    }
  }

  // --- animation presence ---
  const smilAnimTags = [...text.matchAll(/<animate(?:Transform|Motion)?\b[^>]*>/gi)];
  const cssAnimation = /(?<![\w-])animation(?:-name)?\s*:\s*(?!\s*['"`]?none\b)[^;}\s]/i.test(text);
  const hasAnimation = keyframeCount > 0 || cssAnimation || smilAnimTags.length > 0;

  // --- SVG filters ---
  let animatedFilterAttr = false;
  for (const t of text.matchAll(/<animate\b[^>]*>/gi)) {
    const a = SVG_ANIM_ATTR.exec(t[0]);
    if (a) {
      animatedFilterAttr = true;
      add('svg-filter-animation', 'fail', t.index, `SMIL animates "${a[1]}" on an SVG filter primitive; the filter is re-rendered every frame.`, 'high');
    }
  }
  for (const m of text.matchAll(/setAttribute\(\s*['"](stdDeviation|baseFrequency)['"]/g)) {
    animatedFilterAttr = true;
    add('svg-filter-animation', 'fail', m.index, `Script sets "${m[1]}" on an SVG filter primitive; if this runs per frame it re-renders the filter each time.`, 'medium');
  }
  const seenPrimitive = new Set();
  for (const m of text.matchAll(/<(feGaussianBlur|feTurbulence)\b/g)) {
    if (seenPrimitive.has(m[1])) continue;
    seenPrimitive.add(m[1]);
    if (hasAnimation && !animatedFilterAttr) {
      add('svg-filter-animation', 'warn', m.index, `<${m[1]}> exists in a file that also animates. If the filter is applied to an animated element it is re-rasterized every frame.`, 'low', 'Cannot see which element uses the filter; confirm in the browser.');
    }
  }

  // --- will-change ---
  let willChangeCount = 0;
  const isCssLike = ext === '.css' || ext === '.scss' || ext === '.html' || ext === '.svg';
  for (const m of text.matchAll(/(?<![\w-])will-?change\s*:\s*([^;}\n]*)/gi)) {
    willChangeCount++;
    const props = m[1].replace(/['"`;]/g, '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (isCssLike) {
      const open = text.lastIndexOf('{', m.index);
      const prev = Math.max(text.lastIndexOf('}', open - 1), text.lastIndexOf(';', open - 1), text.lastIndexOf('{', open - 1));
      const selector = open > 0 ? text.slice(prev + 1, open).trim() : '';
      if (selector.split(',').some((s) => /(^|[\s>+~])\*(?![\w-])/.test(s.trim()) || /^(html|body|:root)$/i.test(s.trim()))) {
        add('will-change', 'fail', m.index, `will-change on "${selector}" promotes a layer for every element. Apply it to the few elements that animate.`, 'high');
        continue;
      }
    }
    if (props.some((p) => new RegExp(`^(${LAYOUT})$`, 'i').test(p))) {
      add('will-change', 'warn', m.index, `will-change names a layout property (${props.join(', ')}); it gives no GPU benefit.`, 'medium');
    } else if (props.length > 3) {
      add('will-change', 'warn', m.index, `will-change lists ${props.length} properties. Each one reserves memory; list only what animates.`, 'medium');
    }
  }
  if (willChangeCount >= LIMITS.willChangeFile.warn) {
    const fail = willChangeCount >= LIMITS.willChangeFile.fail;
    add('will-change', fail ? 'fail' : 'warn', 0, `${willChangeCount} will-change declarations in one file. Layers cost memory; keep it to elements that are animating now.`, 'medium');
  }

  // --- infinite animations ---
  let infiniteCount = 0;
  for (const m of text.matchAll(/(?<![\w-])animation(?:-iteration-count|IterationCount)?\s*:[^;}\n]*\binfinite\b/gi)) infiniteCount++;
  for (const m of text.matchAll(/repeatCount\s*=\s*\{?\s*["']indefinite["']/gi)) infiniteCount++;
  if (infiniteCount >= LIMITS.infiniteFile.warn) {
    const fail = infiniteCount >= LIMITS.infiniteFile.fail;
    add('infinite-animations', fail ? 'fail' : 'warn', 0, `${infiniteCount} infinite animation declarations in one file.`, 'medium', 'Counts declarations, not DOM elements; one class can cover many elements.');
  }

  // --- reduced motion ---
  let fallback = 'none';
  for (const m of text.matchAll(/prefers-reduced-motion\s*:\s*(reduce|no-preference)/gi)) {
    if (m[1].toLowerCase() === 'no-preference') {
      fallback = 'effective';
      break;
    }
    const open = text.indexOf('{', m.index);
    const close = open < 0 ? -1 : matchBrace(text, open);
    const body = open < 0 ? '' : text.slice(open, close < 0 ? text.length : close);
    if (/animation|transition|animate/i.test(body)) {
      fallback = 'effective';
      break;
    }
    fallback = 'ineffective';
    add('reduced-motion', 'warn', m.index, 'prefers-reduced-motion: reduce block does not touch animation or transition.', 'medium');
  }
  if (fallback !== 'effective' && /matchMedia\([^)]*prefers-reduced-motion/.test(text)) fallback = 'effective';

  return { findings, hasAnimation, fallback, infiniteCount, willChangeCount };
}

export async function auditAnimationPerformance(args, { root }) {
  const target = args.filePath ?? args.dirPath ?? args.path;
  const { abs, rootReal } = await resolveInside(root, target);
  const { files, truncated, isFile } = await collectFiles(abs, EXTS, MAX_FILES);

  const perFile = [];
  const findings = [];
  const notes = [
    'Heuristic static scan (regex plus brace matching). It cannot see computed styles, JS-driven animation, or which element uses a filter. Confirm costly findings in Chrome DevTools MCP (Performance panel).',
  ];
  if (truncated) notes.push(`Scan stopped at ${MAX_FILES} files.`);

  for (const file of files) {
    const rel = relTo(rootReal, file);
    const raw = await readTextCapped(file);
    if (raw === null) {
      findings.push({ file: rel, line: null, rule: 'reduced-motion', severity: 'warn', confidence: 'low', message: 'File skipped: larger than 1.5 MB.' });
      continue;
    }
    const r = analyzeFile(rel, raw, path.extname(file).toLowerCase());
    perFile.push({ rel, ...r });
    findings.push(...r.findings);
  }

  // Scan-level rules.
  const animating = perFile.filter((f) => f.hasAnimation);
  const providers = perFile.filter((f) => f.fallback === 'effective').map((f) => f.rel);
  if (animating.length && providers.length === 0) {
    for (const f of animating) {
      if (f.fallback === 'ineffective') continue;
      findings.push({
        file: f.rel, line: null, rule: 'reduced-motion', severity: 'fail', confidence: isFile ? 'medium' : 'high',
        message: 'Animations exist but no effective @media (prefers-reduced-motion: reduce) fallback was found in the scanned files.',
        ...(isFile ? { note: 'If the fallback lives in a global stylesheet, scan the directory instead.' } : {}),
      });
    }
  } else if (animating.length) {
    notes.push(`prefers-reduced-motion fallback found in: ${providers.join(', ')}. Per-file fallbacks are not required when one global stylesheet covers all animations; confirm it uses selectors broad enough.`);
  }

  const totalInfinite = perFile.reduce((n, f) => n + f.infiniteCount, 0);
  if (totalInfinite >= LIMITS.infiniteScan.warn) {
    findings.push({
      file: '(scan)', line: null, rule: 'infinite-animations', confidence: 'medium',
      severity: totalInfinite >= LIMITS.infiniteScan.fail ? 'fail' : 'warn',
      message: `${totalInfinite} infinite animation declarations across ${perFile.length} files.`,
      note: 'Counts declarations, not DOM elements.',
    });
  }
  const totalWc = perFile.reduce((n, f) => n + f.willChangeCount, 0);
  if (totalWc >= LIMITS.willChangeScan.warn) {
    findings.push({
      file: '(scan)', line: null, rule: 'will-change', confidence: 'medium',
      severity: totalWc >= LIMITS.willChangeScan.fail ? 'fail' : 'warn',
      message: `${totalWc} will-change declarations across ${perFile.length} files.`,
    });
  }

  const order = { fail: 0, warn: 1 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0));

  const fileReports = perFile.map((f) => {
    const checks = Object.fromEntries(RULES.map((r) => [r, 'pass']));
    for (const x of findings) if (x.file === f.rel) checks[x.rule] = worst(checks[x.rule], x.severity);
    return { file: f.rel, status: Object.values(checks).reduce(worst, 'pass'), checks };
  });
  const status = findings.reduce((s, x) => worst(s, x.severity), 'pass');
  const fails = findings.filter((x) => x.severity === 'fail').length;

  if (files.length === 0) throw new ToolError('No CSS/SCSS/TSX/JSX/HTML/SVG files found at that path.');
  return {
    status,
    target: relTo(rootReal, abs),
    scanned: { files: perFile.length, truncated },
    summary: { fail: fails, warn: findings.length - fails, passedFiles: fileReports.filter((f) => f.status === 'pass').length },
    findings: findings.slice(0, MAX_FINDINGS),
    findingsTruncated: findings.length > MAX_FINDINGS,
    files: fileReports.slice(0, MAX_FINDINGS),
    notes,
  };
}
