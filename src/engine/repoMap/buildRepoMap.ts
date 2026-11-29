// @node: F13.4
// The Repo Map ("Capsule"): a compact plain-text outline of the project. Pure and deterministic.
// The core idea of Aider's repo map in plain JavaScript: for each file, how it connects and what it is called inside, so a model
// can understand the shape of the project without reading the files. It holds paths, route addresses, setting NAMES, identifier
// names, and small counts that PatchBay computes. It never holds a source line, a string value, or a number from the code.
import { KNOWLEDGE_LIMITS as K } from '../../config/knowledgeLimits';
import { containsSecret, redact } from '../redact';
import type { Edge } from '../understandTypes';
import { NO_FACTS, readNames, safeName, type NameFacts } from './readNames';

export interface RepoMapFile {
  path: string;
  /** The file's labels from the understanding result (the first one is shown). */
  labels: readonly string[];
  /** The file's text was loaded completely (not partly, not skipped). Unread files are listed without names. */
  read: boolean;
}

export interface RepoMapInput {
  files: readonly RepoMapFile[];
  edges: readonly Edge[];
  /** The paths the question is about (they and their one-hop neighbours come first). */
  focus: readonly string[];
  /** The practice copy's text of a file. */
  contentOf(path: string): string | undefined;
}

export interface RepoMapResult {
  /** Empty when no map was made (see `note`). */
  text: string;
  /** Files listed. */
  files: number;
  /** Files left out. */
  omitted: number;
  chars: number;
  note?: string;
}

const MAP_EXT = new Set(['html', 'htm', 'css', 'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'py']);
const lt = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function extOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

/** A path longer than the cap is cut from the left. */
export function shownPath(path: string): string {
  return path.length > K.repoMap.maxPathChars ? `...${path.slice(path.length - (K.repoMap.maxPathChars - 3))}` : path;
}

/** A path may be listed only if it holds no control character, quote, angle bracket, backtick, or backslash (it goes into a data block). */
const PATH_OK = /^[^\u0000-\u001f\u007f<>"`\\]+$/;
/** `METHOD /path` only: no spaces after the method, no query string, no user info, no outside address. */
const ADDRESS = /^(?:[A-Z]{3,7}) \/[A-Za-z0-9_\-./:{}[\]*%]{0,64}$/;
const HOST = /^external [a-z0-9][a-z0-9.-]{0,60}$/;
const SPEC = /^[@A-Za-z0-9_./-]{1,60}$/;
const clean = (s: string, re: RegExp): string | null => (re.test(s) && !containsSecret(s) ? s : null);

interface EdgeFacts { targets: string[]; routes: string[]; calls: string[]; env: string[] }

function groupEdges(edges: readonly Edge[]): Map<string, EdgeFacts> {
  const by = new Map<string, EdgeFacts>();
  const get = (p: string): EdgeFacts => {
    let f = by.get(p);
    if (!f) { f = { targets: [], routes: [], calls: [], env: [] }; by.set(p, f); }
    return f;
  };
  const push = (list: string[], v: string | null): void => { if (v !== null && !list.includes(v)) list.push(v); };
  for (const e of edges) {
    const f = get(e.from);
    if (e.kind === 'imports' || e.kind === 'loads') push(f.targets, e.targetPath !== undefined ? (PATH_OK.test(e.targetPath) && !containsSecret(e.targetPath) ? shownPath(e.targetPath) : null) : clean(e.target, SPEC));
    else if (e.kind === 'defines_route') push(f.routes, clean(e.target, ADDRESS));
    else if (e.kind === 'calls_api') push(f.calls, clean(e.target, ADDRESS));
    else if (e.kind === 'calls_external') push(f.calls, clean(`external ${e.target.toLowerCase()}`, HOST));
    else if (e.kind === 'reads_config') push(f.env, safeName(e.target) ? e.target : null);
  }
  // Local files first, then outside packages, each group in plain text order, so the same project always gives the same map
  // (the order the edges arrive in must not matter).
  for (const f of by.values()) {
    f.targets.sort((a, b) => Number(isPackage(a)) - Number(isPackage(b)) || lt(a, b));
    f.routes.sort(lt);
    f.calls.sort(lt);
    f.env.sort(lt);
  }
  return by;
}

const isPackage = (t: string): boolean => !t.includes('/') && !/\.[A-Za-z0-9]{1,5}$/.test(t) || t.startsWith('@');

function more(list: string[], max: number): string {
  return list.length > max ? `${list.slice(0, max).join(', ')}, +${list.length - max}` : list.join(', ');
}

function partsFor(facts: NameFacts, ef: EdgeFacts | undefined, read: boolean): string[] {
  const parts: string[] = [];
  if (ef && ef.targets.length > 0) parts.push(`-> ${more(ef.targets, K.repoMap.maxTargetsPerLine)}`);
  if (read) {
    if (facts.names.length > 0) parts.push(`names: ${facts.names.join(', ')}`);
    if (facts.kind === 'html') {
      if (facts.title) parts.push(`title: ${facts.title}`);
      if (facts.ids && facts.ids.length > 0) parts.push(`ids: ${facts.ids.join(', ')}`);
      parts.push(`scripts ${facts.scripts ?? 0}`);
      if ((facts.styles ?? 0) > 0) parts.push(`styles ${facts.styles}`);
    }
    if (facts.kind === 'css') {
      parts.push(`rules ${facts.rules ?? 0}`);
      if (facts.classes && facts.classes.length > 0) parts.push(`classes: ${facts.classes.join(', ')}`);
    }
  } else {
    parts.push('unread');
  }
  if (ef && ef.routes.length > 0) parts.push(`routes: ${more(ef.routes, 3)}`);
  if (ef && ef.calls.length > 0) parts.push(`calls: ${more(ef.calls, 2)}`);
  if (ef && ef.env.length > 0) parts.push(`reads: ${more(ef.env, 3)}`);
  return parts;
}

function lineFor(file: RepoMapFile, facts: NameFacts, ef: EdgeFacts | undefined): string {
  const label = file.labels[0] ?? 'unknown';
  const head = `${shownPath(file.path)} [${label}]`;
  const parts = partsFor(facts, ef, file.read);
  // Drop whole parts from the end until the line fits.
  while (parts.length > 0 && `${head} ${parts.join('; ')}`.length > K.repoMap.maxLineChars) parts.pop();
  const line = parts.length > 0 ? `${head} ${parts.join('; ')}` : head;
  return line.length > K.repoMap.maxLineChars ? line.slice(0, K.repoMap.maxLineChars) : line;
}

const FOOTER = (n: number): string => `... and ${n} more files`;

export function buildRepoMap(input: RepoMapInput): RepoMapResult {
  const edgeFacts = groupEdges(input.edges);
  const degree = new Map<string, number>();
  const bump = (p: string): void => { degree.set(p, (degree.get(p) ?? 0) + 1); };
  const neighbours = new Set<string>();
  const focus = new Set(input.focus);
  for (const e of input.edges) {
    bump(e.from);
    if (e.targetPath !== undefined) bump(e.targetPath);
    if (focus.has(e.from) && e.targetPath !== undefined) neighbours.add(e.targetPath);
    if (e.targetPath !== undefined && focus.has(e.targetPath)) neighbours.add(e.from);
  }
  const inEdges = new Set<string>();
  for (const e of input.edges) { inEdges.add(e.from); if (e.targetPath !== undefined) inEdges.add(e.targetPath); }

  // Candidates: code and markup files, plus any file that takes part in a connection. A path that looks like a secret is left out.
  const seen = new Set<string>();
  const candidates: RepoMapFile[] = [];
  for (const f of input.files) {
    if (seen.has(f.path)) continue;
    seen.add(f.path);
    if (!MAP_EXT.has(extOf(f.path)) && !inEdges.has(f.path)) continue;
    if (containsSecret(f.path) || !PATH_OK.test(f.path)) continue;
    candidates.push(f);
  }
  if (candidates.length === 0) return { text: '', files: 0, omitted: 0, chars: 0, note: 'No outline was made: no code files were found.' };

  const rank = (f: RepoMapFile): number => (focus.has(f.path) ? 0 : neighbours.has(f.path) ? 1 : /\.html?$/i.test(f.path) ? 2 : 3);
  candidates.sort((a, b) => rank(a) - rank(b) || (degree.get(b.path) ?? 0) - (degree.get(a.path) ?? 0) || lt(a.path, b.path));

  const header = `${K.repoMap.prefix} (${candidates.length} files)`;
  const lines: string[] = [header];
  let used = header.length;
  let read = 0;
  let listed = 0;
  for (const f of candidates) {
    if (listed >= K.repoMap.maxFiles) break;
    let facts: NameFacts = NO_FACTS;
    let gotText = false;
    if (f.read && read < K.repoMap.maxFilesRead) {
      const content = input.contentOf(f.path);
      if (typeof content === 'string') { facts = readNames(f.path, content); read++; gotText = true; }
    }
    const line = lineFor({ ...f, read: gotText }, facts, edgeFacts.get(f.path));
    const remaining = candidates.length - listed - 1;
    const reserve = remaining > 0 ? FOOTER(remaining).length + 1 : 0;
    if (used + 1 + line.length + reserve > K.repoMap.maxChars) break;
    lines.push(line);
    used += 1 + line.length;
    listed++;
  }
  const omitted = candidates.length - listed;
  if (omitted > 0) lines.push(FOOTER(omitted));
  const raw = lines.join('\n');
  const text = redact(raw).text;
  if (containsSecret(text)) return { text: '', files: 0, omitted: candidates.length, chars: 0, note: 'The outline was not made because it looked like it contained a secret.' };
  return { text, files: listed, omitted, chars: text.length };
}
