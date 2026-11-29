// @node: F13.4
// The Repo Map name reader: a small pattern scan, NOT a parser. Pure, linear, no network.
// It reads names only (functions, classes, components, ids, class names) and a few counts. It never returns a line of code or a value.
//   JavaScript family: `maskJs` blanks comments and string contents first, then three anchored patterns run once each.
//   Python: `maskPy` blanks comments and strings, then column-0 `def`, `async def`, and `class` lines are read (top level only).
//   HTML: comments and script/style bodies are blanked, then the title, a few ids, and tag counts are read.
//   CSS: comments are blanked, declaration bodies are skipped, and class names are read from selectors only.
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';
import { containsSecret } from '../redact';
import { maskJs } from '../sourceScan';
import { maskPy } from '../sourceScanPy';

const JS_EXT = new Set(['js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx']);

export interface NameFacts {
  kind: 'js' | 'py' | 'html' | 'css' | 'none';
  /** Function, class, and component names (JavaScript, Python). */
  names: string[];
  /** HTML only. */
  title?: string;
  ids?: string[];
  scripts?: number;
  styles?: number;
  /** CSS only. */
  rules?: number;
  classes?: string[];
}

export const NO_FACTS: NameFacts = { kind: 'none', names: [] };

function extOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** A name is kept only if it is a plain identifier-like word, short, and does not look like a secret. */
export function safeName(name: string): boolean {
  return name.length > 0 && name.length <= K.repoMap.maxNameChars && /^[A-Za-z0-9_$.-]+$/.test(name) && !containsSecret(name);
}

/** Replaces everything from each `open` to the next `close` (both inclusive) with spaces, keeping line breaks. Linear: indexOf only. */
function blankRanges(text: string, open: string, close: string, keepTags = false): string {
  const lower = text.toLowerCase();
  const parts: string[] = [];
  let i = 0;
  for (;;) {
    const a = lower.indexOf(open, i);
    if (a === -1) break;
    let b = lower.indexOf(close, a + open.length);
    b = b === -1 ? text.length : b + close.length;
    parts.push(text.slice(i, keepTags ? a + open.length : a));
    parts.push(text.slice(keepTags ? a + open.length : a, b).replace(/[^\n]/g, ' '));
    i = b;
  }
  parts.push(text.slice(i));
  return parts.join('');
}

function unique(values: Iterable<string>, max: number): string[] {
  const out: string[] = [];
  for (const v of values) {
    if (!out.includes(v)) out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

const JS_PATTERNS: readonly RegExp[] = [
  /\bfunction\s*\*?\s*([A-Za-z_$][\w$]*)/g,
  /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]{0,80})?=\s*(?:async\s*)?(?:function\b|\([^)]{0,200}\)\s*(?::[^=]{0,60})?=>|[A-Za-z_$][\w$]*\s*=>)/g,
  /\bclass\s+([A-Za-z_$][\w$]*)/g,
];

function readJs(path: string, text: string): NameFacts {
  const { skeleton } = maskJs(text);
  const found: Array<{ name: string; at: number }> = [];
  for (const re of JS_PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(skeleton); m !== null; m = re.exec(skeleton)) {
      if (m[1] && safeName(m[1])) found.push({ name: m[1], at: m.index });
      if (found.length > 400) break;
    }
  }
  found.sort((a, b) => a.at - b.at);
  let names = unique(found.map((f) => f.name), 400);
  // Components (a capital first letter) come first in JSX and TSX files; the order inside each group is the order of appearance.
  const ext = extOf(path);
  if (ext === 'jsx' || ext === 'tsx') names = [...names.filter((n) => /^[A-Z]/.test(n)), ...names.filter((n) => !/^[A-Z]/.test(n))];
  return { kind: 'js', names: names.slice(0, K.repoMap.maxNamesPerFile) };
}

const PY_PATTERNS: readonly RegExp[] = [
  /^(?:async[ \t]+)?def[ \t]+([A-Za-z_]\w*)/gm,
  /^class[ \t]+([A-Za-z_]\w*)/gm,
];

function readPy(text: string): NameFacts {
  const { skeleton } = maskPy(text);
  const found: Array<{ name: string; at: number }> = [];
  for (const re of PY_PATTERNS) {
    re.lastIndex = 0;
    for (let m = re.exec(skeleton); m !== null; m = re.exec(skeleton)) {
      if (m[1] && safeName(m[1])) found.push({ name: m[1], at: m.index });
      if (found.length > 400) break;
    }
  }
  found.sort((a, b) => a.at - b.at);
  const all = unique(found.map((f) => f.name), 400);
  // Names that start with an underscore are private helpers: listed after the others.
  const names = [...all.filter((n) => !n.startsWith('_')), ...all.filter((n) => n.startsWith('_'))].slice(0, K.repoMap.maxNamesPerFile);
  return { kind: 'py', names };
}

const TITLE_CHARS = /[^A-Za-z0-9 .,:&'-]+/g;

function readHtml(text: string): NameFacts {
  const noComments = blankRanges(text, '<!--', '-->');
  const scripts = (noComments.match(/<script\b/gi) ?? []).length;
  const styles = (noComments.match(/<link\b[^>]{0,300}\brel\s*=\s*["']?stylesheet/gi) ?? []).length;
  // Script and style bodies are not page content: blank them so a string inside a script is never read as an id.
  const body = blankRanges(blankRanges(noComments, '<script', '</script>', false), '<style', '</style>', false);
  const tm = /<title\b[^>]{0,100}>([^<]{0,200})</i.exec(body);
  const title = tm ? tm[1]!.replace(TITLE_CHARS, ' ').replace(/\s+/g, ' ').trim().slice(0, K.repoMap.maxTitleChars) : '';
  const ids: string[] = [];
  const idRe = /(?<![\w-])id\s*=\s*["']([A-Za-z][\w-]{0,39})["']/gi;
  for (let m = idRe.exec(body); m !== null && ids.length < 200; m = idRe.exec(body)) if (m[1] && safeName(m[1]) && !ids.includes(m[1])) ids.push(m[1]);
  return { kind: 'html', names: [], ...(title ? { title } : {}), ids: ids.slice(0, K.repoMap.maxHtmlIds), scripts, styles };
}

function readCss(text: string): NameFacts {
  const src = blankRanges(text, '/*', '*/');
  // Walk once: collect selector text (outside declaration bodies, inside at-rule blocks) and count rules.
  const sel: string[] = [];
  const stack: boolean[] = []; // true = a block whose inside holds more selectors (an at-rule such as @media)
  let prelude = '';
  let rules = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (c === '{') {
      const isAt = prelude.trimStart().startsWith('@');
      if (!isAt) { rules++; sel.push(prelude, ' '); }
      stack.push(isAt);
      prelude = '';
    } else if (c === '}') {
      stack.pop();
      prelude = '';
    } else if (c === ';') {
      prelude = '';
    } else if (stack.length === 0 || stack[stack.length - 1] === true) {
      if (prelude.length < 400) prelude += c;
    }
    if (rules > 99999) break;
  }
  const classes: string[] = [];
  const re = /\.([A-Za-z_][\w-]{0,39})/g;
  const selText = sel.join('');
  for (let m = re.exec(selText); m !== null && classes.length < 200; m = re.exec(selText)) if (m[1] && safeName(m[1]) && !classes.includes(m[1])) classes.push(m[1]);
  return { kind: 'css', names: [], rules: Math.min(rules, 999), classes: classes.slice(0, K.repoMap.maxCssClasses) };
}

/** Reads the names and counts of one file. Only the first `maxReadBytesPerFile` characters are looked at. */
export function readNames(path: string, content: string): NameFacts {
  const text = content.length > K.repoMap.maxReadBytesPerFile ? content.slice(0, K.repoMap.maxReadBytesPerFile) : content;
  const ext = extOf(path);
  try {
    if (JS_EXT.has(ext)) return readJs(path, text);
    if (ext === 'py') return readPy(text);
    if (ext === 'html' || ext === 'htm') return readHtml(text);
    if (ext === 'css') return readCss(text);
  } catch {
    return NO_FACTS;
  }
  return NO_FACTS;
}
