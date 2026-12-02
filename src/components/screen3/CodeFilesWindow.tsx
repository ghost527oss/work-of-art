// @node: F16.13
// Code and Code Files (replaces the old Source Inspection mode): a folder tree of every file and the code in the
// chosen one. A file changed in this session shows a branch: the original, a dotted line, and a "not committed"
// node with its changes. The dotted line says the changes are not committed yet (the browser never commits).
import { useMemo, useState, useSyncExternalStore } from 'react';
import { previewInfoStore } from '../../edit/previewHandle';
import { practiceContent } from '../../engine/practiceScript';
import { buildUnifiedDiff } from '../../export/unifiedDiff';
import { PREVIEW_LIMITS } from '../../config/previewLimits';
import { viewerLines } from '../../preview/sourceView';

const PAGE_LINES = PREVIEW_LIMITS.viewerLines;
import type { HistoryEntry } from '../../store/workSlice';
import { useStudioStore } from '../../store/useStudioStore';
import type { RepoSnapshot } from '../../types/contracts';
import { Icon } from './icons';
import { IconButton } from './IconButton';
import { PopupWindow } from './PopupWindow';

export interface TreeNode { name: string; path: string; children: TreeNode[]; file?: { read: boolean; changed: number } }

/** The folder tree of every file in the inventory (folders first, then files, by name). Pure. */
export function buildTree(snapshot: RepoSnapshot, applied: readonly Pick<HistoryEntry, 'path'>[]): TreeNode {
  const root: TreeNode = { name: '', path: '', children: [] };
  const loaded = new Set(snapshot.files.filter((f) => typeof f.content === 'string').map((f) => f.path));
  const changes = new Map<string, number>();
  for (const a of applied) changes.set(a.path, (changes.get(a.path) ?? 0) + 1);
  const paths = new Set(snapshot.inventory.entries.filter((e) => e.entryType === 'file').map((e) => e.path));
  for (const f of snapshot.files) paths.add(f.path);
  for (const p of [...paths].sort()) {
    const parts = p.split('/');
    let node = root;
    parts.forEach((part, i) => {
      const at = parts.slice(0, i + 1).join('/');
      let next = node.children.find((c) => c.name === part && (i === parts.length - 1 ? !!c.file : !c.file));
      if (!next) {
        next = { name: part, path: at, children: [], ...(i === parts.length - 1 ? { file: { read: loaded.has(p), changed: changes.get(p) ?? 0 } } : {}) };
        node.children.push(next);
      }
      node = next;
    });
  }
  const sort = (n: TreeNode) => { n.children.sort((a, b) => (a.file ? 1 : 0) - (b.file ? 1 : 0) || a.name.localeCompare(b.name)); n.children.forEach(sort); };
  sort(root);
  return root;
}

/** How many files under a folder were changed. Pure. */
export function changedUnder(n: TreeNode): number {
  return n.file ? (n.file.changed > 0 ? 1 : 0) : n.children.reduce((s, c) => s + changedUnder(c), 0);
}

function Tree({ node, selected, onPick, depth }: { node: TreeNode; selected?: string; onPick(p: string): void; depth: number }) {
  return (
    <ul className="s3-tree" role={depth === 0 ? 'tree' : 'group'}>
      {node.children.map((c) => c.file ? (
        <li key={c.path} role="treeitem" aria-selected={selected === c.path}>
          <button type="button" className={['s3-tree-file', selected === c.path ? 'is-on' : '', c.file.read ? '' : 's3-tree-unread', c.file.changed ? 's3-tree-changed' : ''].filter(Boolean).join(' ')} onClick={() => onPick(c.path)}>
            <Icon name={c.file.changed ? 'branch' : 'file'} size={15} />
            <span>{c.name}</span>
          </button>
        </li>
      ) : (
        <li key={c.path} role="treeitem" aria-expanded="true">
          <details open={depth < 1 || changedUnder(c) > 0}>
            <summary><Icon name="folder" size={15} /> {c.name}{changedUnder(c) > 0 ? <span className="s3-tree-count"> {changedUnder(c)} changed</span> : null}</summary>
            <Tree node={c} selected={selected} onPick={onPick} depth={depth + 1} />
          </details>
        </li>
      ))}
    </ul>
  );
}

function Code({ text, highlight, start }: { text: string; highlight?: { first: number; last: number }; start: number }) {
  const v = viewerLines(text, start);
  return (
    <pre className="s3-code" aria-label="Code">
      {v.lines.map((l) => (
        <span key={l.n} className={highlight && l.n >= highlight.first && l.n <= highlight.last ? 's3-code-line is-hot' : 's3-code-line'}>
          <span className="s3-code-n">{l.n}</span>{l.text}{'\n'}
        </span>
      ))}
    </pre>
  );
}

export default function CodeFilesWindow({ onClose }: { onClose(): void }) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const applied = useStudioStore((s) => s.work.applied);
  const target = useSyncExternalStore(previewInfoStore.subscribe, () => previewInfoStore.getState().viewerTarget, () => previewInfoStore.getState().viewerTarget);
  const tree = useMemo(() => (snapshot ? buildTree(snapshot, applied) : null), [snapshot, applied]);
  const firstFile = snapshot?.files.find((f) => typeof f.content === 'string')?.path;
  const [picked, setPicked] = useState<string | undefined>(target?.path ?? firstFile);
  const [start, setStart] = useState(target ? Math.max(0, target.first - 5) : 0);
  const [showDiff, setShowDiff] = useState(false);
  if (!snapshot || !tree) return null;
  const file = picked ? snapshot.files.find((f) => f.path === picked) : undefined;
  const original = file?.content;
  const current = picked ? practiceContent(snapshot, applied, picked) : undefined;
  const changes = applied.filter((a) => a.path === picked);
  const diff = showDiff && picked && original !== undefined && current !== undefined && changes.length ? buildUnifiedDiff(picked, original, current) : null;
  const total = current?.split('\n').length ?? 0;
  const pick = (p: string) => { setPicked(p); setStart(0); setShowDiff(false); };
  const inventory = picked ? snapshot.inventory.entries.find((e) => e.path === picked) : undefined;

  return (
    <PopupWindow title="Code and Code Files" icon="code" size="wide" onClose={onClose}>
      <div className="s3-code-window">
        <nav className="s3-code-tree" aria-label="Files">
          <Tree node={tree} selected={picked} onPick={pick} depth={0} />
        </nav>
        <div className="s3-code-view">
          {!picked ? <p>Choose a file.</p> : (
            <>
              <header className="s3-code-head">
                <p className="s3-repo-name">{picked}</p>
                {changes.length > 0 && (
                  <div className="s3-branch" aria-label="Changes not committed yet">
                    <span className="s3-branch-node">Original</span>
                    <span className="s3-branch-line" aria-hidden="true" />
                    <span className="s3-branch-node s3-branch-new"><Icon name="branch" size={14} /> {changes.length} change{changes.length === 1 ? '' : 's'}, not committed</span>
                    <ul className="s3-branch-list">{changes.map((c) => <li key={c.id}>{c.title}</li>)}</ul>
                    <button type="button" onClick={() => setShowDiff((d) => !d)}>{showDiff ? 'Show the code' : 'Show what changed'}</button>
                  </div>
                )}
              </header>
              {current === undefined ? (
                <p>This file was not read{inventory?.reason ? `: ${inventory.reason}` : '.'}</p>
              ) : diff ? (
                <pre className="s3-code s3-diff" aria-label="What changed">{diff}</pre>
              ) : (
                <>
                  <Code text={current} start={start} highlight={target && target.path === picked ? target : undefined} />
                  <p className="s3-code-pager">
                    <IconButton icon="expand" size="sm" label="Earlier lines" disabled={start === 0} onClick={() => setStart((s) => Math.max(0, s - PAGE_LINES))} />
                    <span className="note">Lines {start + 1} to {Math.min(total, start + PAGE_LINES)} of {total}</span>
                    <IconButton icon="collapse" size="sm" label="Later lines" disabled={start + PAGE_LINES >= total} onClick={() => setStart((s) => s + PAGE_LINES)} />
                  </p>
                </>
              )}
            </>
          )}
        </div>
      </div>
    </PopupWindow>
  );
}
