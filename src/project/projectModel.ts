// @node: F16.9
// One connected view of the loaded repository for the Project section of Screen 3: every collected file with its
// details, every missed file with the folder it is in and why and where it was missed, the totals, and facts that
// are specific to this repository (each fact names the files it came from; a fact without a source is dropped).
// Pure code: it reads the snapshot and the (local, rule-based) analysis result. No AI, no page, no React.
import type { AnalysisResult, Edge, FileUnderstanding } from '../engine/understandTypes';
import { findComponents } from '../preview/jsxExtract';
import type { ReasonCode, RepoInventoryEntry, RepoSnapshot } from '../types/contracts';

export type FileStatus = 'read' | 'partly read' | 'not read' | 'skipped' | 'failed' | 'picture';

export interface ProjectFile {
  path: string;
  folder: string;
  name: string;
  sizeBytes?: number;
  language: string;
  status: FileStatus;
  reasonCode?: ReasonCode;
  reason?: string;
  labels: string[];
  confidence?: string;
  lines?: number;
  imports: string[];
  importedBy: string[];
  routes: string[];
  apiCalls: string[];
  outside: string[];
  broken: string[];
}

export interface MissedFile { path: string; folder: string; status: FileStatus; reasonCode?: ReasonCode; reason: string; where: string }

export type FactKind = 'summary' | 'language' | 'entry' | 'framework' | 'script' | 'dependency' | 'route' | 'api' | 'outside' | 'component' | 'config' | 'hub' | 'broken' | 'folder';
export interface ProjectFact { id: string; kind: FactKind; text: string; sources: string[] }

export interface ProjectTotals {
  found: number; read: number; partlyRead: number; notRead: number; skipped: number; failed: number; pictures: number; missed: number;
  folders: number; loadedBytes: number; treeComplete: boolean; analysisComplete: boolean;
}

export interface ProjectView { name: string; ref: string; files: ProjectFile[]; missed: MissedFile[]; totals: ProjectTotals; facts: ProjectFact[]; folders: Array<{ path: string; files: number; missed: number }> }

/** Plain words for every reason a file was not fully read. */
export const REASON_WORDS: Record<ReasonCode, string> = {
  excluded_dependency: 'Skipped: a dependency folder (such as node_modules or vendor)',
  excluded_generated: 'Skipped: generated build output',
  excluded_minified: 'Skipped: a minified file',
  excluded_lockfile: 'Skipped: a lock file',
  excluded_sourcemap: 'Skipped: a source map',
  excluded_media: 'Skipped: a picture or media file',
  unsupported_type: 'Not read: this file type is not supported',
  binary_content: 'Not read: the file is binary',
  symlink: 'Not read: a symbolic link',
  over_hard_ceiling: 'Not read: the file is too large',
  over_file_prefix: 'Partly read: only the first part of this large file was read',
  budget_reached: 'Not read: the content budget was used up before this file',
  outside_scope: 'Not read: outside the folders you chose to load',
  deadline_reached: 'Not read: loading ran out of time',
  rate_limited: 'Not read: GitHub rate limit reached',
  fetch_failed: 'Not read: the download failed',
  media_loaded: 'Picture loaded for the Sandbox only',
  media_too_large: 'Picture not loaded: too large (a placeholder is shown)',
  media_budget_reached: 'Picture not loaded: over the picture budget',
  media_failed: 'Picture not loaded: it could not be read',
};

/** Where in the loading steps the file was missed. */
export function whereMissed(code: ReasonCode | undefined, status: FileStatus): string {
  if (!code) return status === 'failed' ? 'while downloading' : status === 'not read' ? 'not downloaded' : 'while reading';
  if (code.startsWith('excluded_') || code === 'unsupported_type' || code === 'symlink' || code === 'outside_scope') return 'by the file rules, before download';
  if (code === 'over_hard_ceiling' || code === 'budget_reached') return 'by the size limits, before download';
  if (code === 'deadline_reached' || code === 'rate_limited' || code === 'fetch_failed') return 'while downloading';
  if (code === 'over_file_prefix' || code === 'binary_content') return 'while reading';
  return 'while loading pictures';
}

const folderOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '(top level)');
const nameOf = (p: string) => p.slice(p.lastIndexOf('/') + 1);

function statusOf(e: RepoInventoryEntry, truncated: boolean): FileStatus {
  if (e.reasonCode === 'media_loaded') return 'picture';
  switch (e.loadStatus) {
    case 'loaded': case 'needs_review': return truncated || e.reasonCode === 'over_file_prefix' ? 'partly read' : 'read';
    case 'truncated': return 'partly read';
    case 'skipped': return 'skipped';
    case 'failed': return 'failed';
    default: return 'not read';
  }
}

const ENTRY = /^(index\.html?|src\/(main|index)\.(t|j)sx?|src\/App\.(t|j)sx?|app\.py|main\.py|manage\.py|server\.(t|j)s|server\/index\.(t|j)s|api\/index\.(t|j)s|app\.(t|j)s|main\.go|src\/main\.rs|pages\/index\.(t|j)sx?|app\/page\.(t|j)sx?)$/i;
const CONFIG = /(^|\/)(package\.json|tsconfig[^/]*\.json|vite\.config\.[mc]?[tj]s|next\.config\.[mc]?[tj]s|webpack\.config\.[tj]s|vercel\.json|netlify\.toml|Dockerfile|docker-compose\.ya?ml|\.env\.example|requirements\.txt|pyproject\.toml|Cargo\.toml|go\.mod|tailwind\.config\.[tj]s|eslint[^/]*)$/i;
const FRAMEWORKS: ReadonlyArray<[string, string]> = [
  ['react', 'React'], ['next', 'Next.js'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['@angular/core', 'Angular'], ['express', 'Express'], ['fastify', 'Fastify'],
  ['vite', 'Vite'], ['three', 'three.js'], ['tailwindcss', 'Tailwind CSS'], ['zod', 'zod'], ['vitest', 'Vitest'], ['jest', 'Jest'], ['typescript', 'TypeScript'],
];
const PY_FRAMEWORKS: ReadonlyArray<[RegExp, string]> = [[/^django\b/im, 'Django'], [/^flask\b/im, 'Flask'], [/^fastapi\b/im, 'FastAPI']];

const noDot = (t: string) => t.replace(/[.\s]+$/, '');
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
const list = (xs: readonly string[], max = 6) => (xs.length > max ? `${xs.slice(0, max).join(', ')} and ${xs.length - max} more` : xs.join(', '));

function readJson(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try { const v = JSON.parse(text); return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null; } catch { return null; }
}

/** Build the whole view. `analysis` is optional (the facts that need it are left out until it exists). */
export function buildProjectView(snapshot: RepoSnapshot, analysis?: AnalysisResult | null, understood?: readonly FileUnderstanding[]): ProjectView {
  const filesByPath = new Map(snapshot.files.map((f) => [f.path, f] as const));
  const under = new Map((understood ?? analysis?.files ?? []).map((f) => [f.path, f] as const));
  const edges: Edge[] = analysis?.edges ?? [];
  const by = <K extends string>(kind: K) => edges.filter((e) => e.kind === kind);
  const importsOf = new Map<string, string[]>();
  const importedBy = new Map<string, string[]>();
  for (const e of edges) {
    if ((e.kind === 'imports' || e.kind === 'loads') && e.targetPath) {
      importsOf.set(e.from, [...(importsOf.get(e.from) ?? []), e.targetPath]);
      importedBy.set(e.targetPath, [...(importedBy.get(e.targetPath) ?? []), e.from]);
    }
  }

  const files: ProjectFile[] = [];
  const missed: MissedFile[] = [];
  const seen = new Set<string>();
  for (const e of snapshot.inventory.entries) {
    if (e.entryType !== 'file' || seen.has(e.path)) continue;
    seen.add(e.path);
    const f = filesByPath.get(e.path);
    const u = under.get(e.path);
    const status = statusOf(e, !!f?.truncated);
    const reason = e.reasonCode ? REASON_WORDS[e.reasonCode] : e.reason;
    const mine = (kind: Edge['kind']) => edges.filter((x) => x.kind === kind && x.from === e.path);
    files.push({
      path: e.path, folder: folderOf(e.path), name: nameOf(e.path), sizeBytes: e.sizeBytes ?? f?.sizeBytes, language: f?.language ?? (e.extension ? e.extension.replace(/^\./, '') : 'unknown'),
      status, reasonCode: e.reasonCode, reason, labels: (u?.labels ?? e.classifications) as string[], confidence: u?.confidence ?? e.confidence,
      lines: typeof f?.content === 'string' ? f.content.split('\n').length : undefined,
      imports: [...new Set(importsOf.get(e.path) ?? [])], importedBy: [...new Set(importedBy.get(e.path) ?? [])],
      routes: mine('defines_route').map((x) => `${x.target} (line ${x.line})`), apiCalls: mine('calls_api').map((x) => `${x.target} (line ${x.line})`),
      outside: mine('calls_external').map((x) => x.target), broken: edges.filter((x) => x.from === e.path && x.certainty === 'broken').map((x) => `${x.target} (line ${x.line})`),
    });
    if (status !== 'read' && status !== 'picture') {
      missed.push({ path: e.path, folder: folderOf(e.path), status, reasonCode: e.reasonCode, reason: reason ?? (status === 'not read' ? 'Not read: listed in the tree but not downloaded' : 'Not fully read'), where: whereMissed(e.reasonCode, status) });
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  missed.sort((a, b) => a.folder.localeCompare(b.folder) || a.path.localeCompare(b.path));

  const folderMap = new Map<string, { files: number; missed: number }>();
  for (const f of files) {
    const top = f.path.includes('/') ? f.path.slice(0, f.path.indexOf('/')) : '(top level)';
    const cur = folderMap.get(top) ?? { files: 0, missed: 0 };
    cur.files += 1;
    if (f.status !== 'read' && f.status !== 'picture') cur.missed += 1;
    folderMap.set(top, cur);
  }
  const folders = [...folderMap.entries()].map(([path, v]) => ({ path, ...v })).sort((a, b) => b.files - a.files);
  const count = (s: FileStatus) => files.filter((f) => f.status === s).length;
  const totals: ProjectTotals = {
    found: files.length, read: count('read'), partlyRead: count('partly read'), notRead: count('not read'), skipped: count('skipped'), failed: count('failed'), pictures: count('picture'),
    missed: missed.length, folders: folders.length, loadedBytes: snapshot.coverage.totalLoadedBytes, treeComplete: snapshot.coverage.treeComplete, analysisComplete: snapshot.coverage.sourceAnalysisComplete,
  };

  // ---- Facts, each tied to the files it came from.
  const facts: ProjectFact[] = [];
  const add = (kind: FactKind, text: string, sources: readonly string[]) => {
    const src = [...new Set(sources.filter((p) => seen.has(p)))];
    if (src.length > 0) facts.push({ id: `${kind}-${facts.length}`, kind, text, sources: src.slice(0, 50) });
  };
  const read = files.filter((f) => f.status === 'read' || f.status === 'partly read');
  add('summary', `${snapshot.source === 'sample' ? snapshot.name : `${snapshot.owner}/${snapshot.name}`} at ${snapshot.ref}: ${plural(totals.found, 'file')} in ${plural(totals.folders, 'top-level folder')}, ${totals.read} read, ${totals.missed} missed.`, files.slice(0, 50).map((f) => f.path));

  const langs = new Map<string, string[]>();
  for (const f of read) if (f.language && f.language !== 'unknown') langs.set(f.language, [...(langs.get(f.language) ?? []), f.path]);
  const topLangs = [...langs.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5);
  if (topLangs.length) add('language', `Written mostly in ${topLangs.map(([l, ps]) => `${l} (${ps.length})`).join(', ')}.`, topLangs.flatMap(([, ps]) => ps.slice(0, 10)));

  for (const f of files) if (ENTRY.test(f.path)) add('entry', `Starts at ${f.path}${f.importedBy.length === 0 && f.imports.length ? `, which loads ${list(f.imports, 4)}` : ''}.`, [f.path, ...f.imports.slice(0, 4)]);

  const pkgPath = files.find((f) => f.path === 'package.json')?.path;
  const pkg = pkgPath ? readJson(filesByPath.get(pkgPath)?.content) : null;
  if (pkg && pkgPath) {
    const deps = { ...(pkg.dependencies as Record<string, string> | undefined), ...(pkg.devDependencies as Record<string, string> | undefined) };
    const found = FRAMEWORKS.filter(([k]) => typeof deps[k] === 'string').map(([k, n]) => `${n} ${deps[k]}`);
    if (found.length) add('framework', `Built with ${list(found, 8)} (from package.json).`, [pkgPath]);
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? Object.entries(pkg.scripts as Record<string, unknown>).filter(([, v]) => typeof v === 'string').slice(0, 10) : [];
    for (const [name, cmd] of scripts) add('script', `npm run ${name} runs "${String(cmd).slice(0, 80)}".`, [pkgPath]);
    const runtime = Object.entries((pkg.dependencies as Record<string, string> | undefined) ?? {}).filter(([, v]) => typeof v === 'string');
    if (runtime.length) add('dependency', `${plural(runtime.length, 'runtime package')}: ${list(runtime.map(([k, v]) => `${k} ${v}`), 10)}.`, [pkgPath]);
  }
  const req = files.find((f) => f.path === 'requirements.txt' || f.path.endsWith('/requirements.txt'));
  const reqText = req ? filesByPath.get(req.path)?.content : undefined;
  if (req && reqText) {
    const fw = PY_FRAMEWORKS.filter(([re]) => re.test(reqText)).map(([, n]) => n);
    const pkgs = reqText.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).slice(0, 40);
    add('dependency', `Python packages in ${req.path}: ${list(pkgs, 10)}${fw.length ? ` (${fw.join(', ')})` : ''}.`, [req.path]);
  }

  for (const e of by('defines_route').slice(0, 30)) add('route', `Route ${e.target} is defined in ${e.from}, line ${e.line}.`, [e.from]);
  for (const e of by('calls_api').slice(0, 30)) add('api', `${e.from} calls ${e.target} (line ${e.line})${e.targetPath ? `, served by ${e.targetPath}` : e.note ? `: ${noDot(e.note)}` : ''}.`, [e.from, ...(e.targetPath ? [e.targetPath] : [])]);
  const outside = new Map<string, string[]>();
  for (const e of by('calls_external')) outside.set(e.target, [...(outside.get(e.target) ?? []), e.from]);
  for (const [host, from] of [...outside.entries()].slice(0, 15)) add('outside', `Talks to ${host} from ${list([...new Set(from)], 4)}.`, from);

  let comps = 0;
  for (const f of read) {
    if (comps >= 40 || !/\.(jsx|tsx)$/.test(f.path)) continue;
    const text = filesByPath.get(f.path)?.content;
    if (!text) continue;
    let found: Array<{ name: string }> = [];
    try { found = findComponents(f.path, text).filter((c) => !('error' in c && c.error)); } catch { found = []; }
    if (found.length) { comps += 1; add('component', `${f.path} draws ${list(found.map((c) => c.name), 5)}.`, [f.path]); }
  }

  const configs = files.filter((f) => CONFIG.test(f.path));
  if (configs.length) add('config', `Set-up files: ${list(configs.map((f) => f.path), 8)}.`, configs.map((f) => f.path));

  const hubs = files.filter((f) => f.importedBy.length >= 3).sort((a, b) => b.importedBy.length - a.importedBy.length).slice(0, 6);
  for (const h of hubs) add('hub', `${h.path} is used by ${plural(h.importedBy.length, 'file')}.`, [h.path, ...h.importedBy.slice(0, 5)]);

  for (const e of edges.filter((x) => x.certainty === 'broken').slice(0, 20)) add('broken', `${e.from} points to ${e.target} (line ${e.line}), which was not found${e.note ? `: ${noDot(e.note)}` : ''}.`, [e.from]);

  for (const fo of folders.slice(0, 8)) {
    const inside = files.filter((f) => (fo.path === '(top level)' ? !f.path.includes('/') : f.path.startsWith(`${fo.path}/`)));
    add('folder', `${fo.path === '(top level)' ? 'The top level' : `${fo.path}/`} holds ${plural(fo.files, 'file')}${fo.missed ? `, ${fo.missed} missed` : ''}.`, inside.slice(0, 20).map((f) => f.path));
  }

  return { name: snapshot.source === 'sample' ? snapshot.name : `${snapshot.owner}/${snapshot.name}`, ref: snapshot.ref, files, missed, totals, facts, folders };
}
