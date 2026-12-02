// @node: F16.10
// The one Project section of Screen 3 (it replaces the separate Inventory, Coverage and Project understanding
// blocks). Three linked views of the same files: Files (every collected file with full details), Missed (which
// files were missed, in which folder, why and where), and Understanding (facts about this repository, each linked
// to the files it came from: picking a fact shows those files). Loaded on demand (lazy part).
import { useMemo, useState } from 'react';
import { applyCorrections } from '../../engine/understandingView';
import type { UnderstandingActions } from '../../hooks/useUnderstanding';
import { buildProjectView, type FactKind, type ProjectFact, type ProjectFile, type ProjectView } from '../../project/projectModel';
import { describeTarget, useStudioStore } from '../../store/useStudioStore';
import { CoveragePanel } from '../CoveragePanel';
import { formatResetTime } from '../LoadingScene';
import { UnderstandingSection } from '../UnderstandingSection';
import { IconButton } from './IconButton';
import { PopupWindow } from './PopupWindow';

export type ProjectTab = 'files' | 'missed' | 'understanding';
const PAGE = 150;

export const FACT_TITLES: Record<FactKind, string> = {
  summary: 'In short', language: 'Languages', entry: 'Where it starts', framework: 'Built with', script: 'Commands', dependency: 'Packages',
  route: 'Server routes', api: 'Calls between parts', outside: 'Outside services', component: 'Screens and components', config: 'Set-up files',
  hub: 'Most-used files', broken: 'Broken links', folder: 'Folders',
};

const kb = (n?: number) => (n === undefined ? '' : n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** The files a fact came from, in the view's order. Pure. */
export function filesForFact(view: ProjectView, fact: ProjectFact | null): ProjectFile[] {
  if (!fact) return view.files;
  const want = new Set(fact.sources);
  return view.files.filter((f) => want.has(f.path));
}

export function FileDetail({ file, onClose }: { file: ProjectFile; onClose(): void }) {
  const row = (k: string, v: string | number | undefined) => (v === undefined || v === '' ? null : <tr><th scope="row">{k}</th><td>{v}</td></tr>);
  const listRow = (k: string, xs: readonly string[]) => (xs.length ? <tr><th scope="row">{k}</th><td><ul>{xs.slice(0, 40).map((x) => <li key={x}><code>{x}</code></li>)}</ul>{xs.length > 40 ? <span className="note">and {xs.length - 40} more</span> : null}</td></tr> : null);
  return (
    <PopupWindow title={file.name} icon="file" onClose={onClose}>
      <table className="s3-detail">
        <tbody>
          {row('Path', file.path)}
          {row('Folder', file.folder)}
          {row('Status', file.status)}
          {row('Why', file.reason)}
          {row('Size', kb(file.sizeBytes))}
          {row('Lines', file.lines)}
          {row('Language', file.language)}
          {row('Role', file.labels.join(', '))}
          {row('Confidence', file.confidence)}
          {listRow('Uses', file.imports)}
          {listRow('Used by', file.importedBy)}
          {listRow('Routes it defines', file.routes)}
          {listRow('Calls it makes', file.apiCalls)}
          {listRow('Outside services', file.outside)}
          {listRow('Broken links', file.broken)}
        </tbody>
      </table>
    </PopupWindow>
  );
}

export interface ProjectPanelProps {
  understanding?: UnderstandingActions;
  onLoadFolders(folders: string[]): void;
  onCancel(): void;
  onRetry(): void;
  onDismissError(): void;
  initialTab?: ProjectTab;
}

export default function ProjectPanel({ understanding, onLoadFolders, onCancel, onRetry, onDismissError, initialTab = 'understanding' }: ProjectPanelProps) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const u = useStudioStore((s) => s.understanding);
  const ingestion = useStudioStore((s) => s.ingestion);
  const scanResult = useStudioStore((s) => (s.scan.status === 'done' ? s.scan.result : undefined));
  const [tab, setTab] = useState<ProjectTab>(initialTab);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'all' | 'read' | 'missed'>('all');
  const [fact, setFact] = useState<ProjectFact | null>(null);
  const [detail, setDetail] = useState<ProjectFile | null>(null);
  const [shown, setShown] = useState(PAGE);
  const understood = useMemo(() => (u.result ? applyCorrections(u.result, u.corrections) : undefined), [u.result, u.corrections]);
  const view = useMemo(() => (snapshot ? buildProjectView(snapshot, u.result, understood) : null), [snapshot, u.result, understood]);
  if (!snapshot || !view) return null;

  const reloading = ingestion.status === 'running' && ingestion.background;
  const reloadFailed = ingestion.status === 'failed' && ingestion.background;
  const t = view.totals;
  const q = query.trim().toLowerCase();
  const files = filesForFact(view, fact).filter((f) => (!q || f.path.toLowerCase().includes(q)) && (status === 'all' || (status === 'read' ? f.status === 'read' || f.status === 'picture' : f.status !== 'read' && f.status !== 'picture')));
  const missedByFolder = new Map<string, typeof view.missed>();
  for (const m of view.missed) missedByFolder.set(m.folder, [...(missedByFolder.get(m.folder) ?? []), m]);
  const factGroups = new Map<FactKind, ProjectFact[]>();
  for (const f of view.facts) factGroups.set(f.kind, [...(factGroups.get(f.kind) ?? []), f]);
  const tabButton = (id: ProjectTab, icon: 'file' | 'warning' | 'info', label: string, count: number) => (
    <IconButton icon={icon} size="sm" label={label} hint={`${label} (${count})`} caption={`${label} ${count}`} pressed={tab === id} onClick={() => setTab(id)} />
  );

  return (
    <section className="s3-project" aria-label="Project">
      <header className="s3-project-head">
        <p className="s3-repo-name">{view.name} <span className="note">{view.ref}</span></p>
        <p className="note">{t.found} files: {t.read} read, {t.partlyRead} partly read, {t.missed} missed{t.pictures ? `, ${t.pictures} pictures` : ''}. {t.treeComplete ? 'The file list is complete.' : 'The file list from GitHub is incomplete.'}</p>
      </header>
      {reloading && <p role="status">Reloading selected folders from {ingestion.target ? describeTarget(ingestion.target) : 'the repository'}. <button type="button" onClick={onCancel}>Cancel</button></p>}
      {reloadFailed && ingestion.error && (
        <div className="error-panel" role="alert">
          <p><strong>{ingestion.error.code}</strong>: {ingestion.error.message}</p>
          {formatResetTime(ingestion.error.resetAt) && <p>The rate limit resets at {formatResetTime(ingestion.error.resetAt)}.</p>}
          <p><button type="button" onClick={onRetry}>Retry</button> <button type="button" onClick={onDismissError}>Keep current data</button></p>
        </div>
      )}
      <div className="s3-project-tabs" role="group" aria-label="Project views">
        {tabButton('understanding', 'info', 'Understanding', view.facts.length)}
        {tabButton('files', 'file', 'Files', t.found)}
        {tabButton('missed', 'warning', 'Missed', t.missed)}
      </div>

      {tab === 'understanding' && (
        <div className="s3-facts">
          {u.status === 'running' && <p role="status">Reading how the files connect{u.progress ? ` (${u.progress.done} of ${u.progress.total})` : ''}...</p>}
          {u.status === 'failed' && <p role="alert">{u.error ?? 'Reading the project failed.'} {understanding && <IconButton icon="refresh" size="sm" label="Try again" onClick={understanding.run} />}</p>}
          {!u.result && u.status !== 'running' && understanding && <p className="note">Links between files appear after the project is read. <IconButton icon="refresh" size="sm" label="Read the project" onClick={understanding.run} /></p>}
          {[...factGroups.entries()].map(([kind, list]) => (
            <section key={kind} aria-label={FACT_TITLES[kind]}>
              <h3>{FACT_TITLES[kind]}</h3>
              <ul>
                {list.map((f) => (
                  <li key={f.id}>
                    <button type="button" className="s3-fact" onClick={() => { setFact(f); setTab('files'); setShown(PAGE); }}>{f.text}</button>
                    <span className="note"> {f.sources.length === 1 ? f.sources[0] : `${f.sources.length} files`}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {understanding && u.result && (
            <details>
              <summary>Labels and corrections</summary>
              <UnderstandingSection state={u} onRun={understanding.run} onCancel={understanding.cancel} onSetLabels={(p, l) => understanding.setLabels(p, l)} onRemove={understanding.removeCorrection} onClear={understanding.clearCorrections} scan={scanResult} />
            </details>
          )}
        </div>
      )}

      {tab === 'files' && (
        <div className="s3-files">
          {fact && <p className="s3-fact-filter">Files behind: {fact.text} <IconButton icon="close" size="sm" label="Show all files" onClick={() => setFact(null)} /></p>}
          <div className="s3-files-tools">
            <input type="search" aria-label="Find a file" placeholder="Find a file" value={query} onChange={(e) => { setQuery(e.target.value); setShown(PAGE); }} />
            <select aria-label="Which files" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="all">All files</option><option value="read">Read</option><option value="missed">Missed</option>
            </select>
          </div>
          {files.length === 0 ? <p>No files match.</p> : (
            <table className="s3-file-table">
              <thead><tr><th scope="col">File</th><th scope="col">Status</th><th scope="col">Size</th><th scope="col">Role</th></tr></thead>
              <tbody>
                {files.slice(0, shown).map((f) => (
                  <tr key={f.path} className={f.status === 'read' || f.status === 'picture' ? '' : 's3-row-missed'}>
                    <td><button type="button" className="s3-file-link" onClick={() => setDetail(f)}>{f.path}</button></td>
                    <td>{f.status}</td>
                    <td>{kb(f.sizeBytes)}</td>
                    <td>{f.labels.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {files.length > shown && <p>Showing {shown} of {files.length}. <button type="button" onClick={() => setShown((n) => n + PAGE)}>Show more</button></p>}
        </div>
      )}

      {tab === 'missed' && (
        <div className="s3-missed">
          {view.missed.length === 0 ? <p>Nothing was missed. Every file was read.</p> : [...missedByFolder.entries()].map(([folder, list]) => (
            <section key={folder} aria-label={`Missed in ${folder}`}>
              <h3>{folder} <span className="note">({list.length})</span></h3>
              <ul>
                {list.slice(0, 200).map((m) => (
                  <li key={m.path}>
                    <code>{m.path}</code>: {m.reason}. <span className="note">Missed {m.where}.</span>
                  </li>
                ))}
              </ul>
              {list.length > 200 && <p className="note">And {list.length - 200} more in this folder.</p>}
            </section>
          ))}
          <details>
            <summary>Load more folders and limits</summary>
            <CoveragePanel snapshot={snapshot} busy={reloading} onLoadFolders={onLoadFolders} />
          </details>
        </div>
      )}

      {detail && <FileDetail file={detail} onClose={() => setDetail(null)} />}
    </section>
  );
}
