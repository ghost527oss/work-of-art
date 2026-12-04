// @node: F1.7
// @node: F10.7 (Resume banner, reset notice, Saved in this browser)
// Start screen. Phase 4 Screen 1: a clean landing scene (LandingScene) where the painted
// "enter repo" plank opens the repository popup and the top-left circle opens the menu popup
// (sample repositories, last session, Saved in this browser). The form, the sample picker,
// their IDs, labels, handlers, and the "Enter Repository" text are unchanged; both popups are
// native <dialog> elements that stay in the DOM when closed.
import { useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { SAMPLES } from '../data/sampleRepos';
import { parseRepoInput } from '../engine/repoUrl';
import { useStudioStore } from '../store/useStudioStore';
import type { SavedRow, SessionRecord } from '../store/sessionRecord';
import { ResumeBanner } from './ResumeBanner';
import { SavedDataPanel } from './SavedDataPanel';
import { LandingScene } from './screen1/LandingScene';
import { PermissionDialog } from './screen1/PermissionDialog';
import { usePermissionGate } from '../hooks/usePermissionGate';

export interface StartSessionProps {
  record?: SessionRecord;
  restoring: boolean;
  notice?: string;
  savedRows: readonly SavedRow[];
  onResume(): void;
  onReset(): void;
}

export interface StartScreenProps {
  /** Returns an error message, or null when a run started. */
  onSubmit(text: string): string | null;
  onSample(id: string): void;
  /** Sub-phase 2G. When absent the Start screen looks as before. */
  session?: StartSessionProps;
}

function openDialog(d: HTMLDialogElement | null, focusId?: string) {
  if (!d || d.open) return;
  if (typeof d.showModal === 'function') d.showModal();
  else d.setAttribute('open', '');
  if (focusId) document.getElementById(focusId)?.focus();
}

/** Clicks on the dialog element itself (not its body) land on the backdrop: close. */
function closeOnBackdrop(e: MouseEvent<HTMLDialogElement>) {
  if (e.target === e.currentTarget) e.currentTarget.close();
}

function CloseButton({ onClose }: { onClose(): void }) {
  return (
    <button type="button" className="s1-pop__close" aria-label="Close" onClick={onClose}>
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false">
        <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" />
      </svg>
    </button>
  );
}

export function StartScreen({ onSubmit, onSample, session }: StartScreenProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sampleId, setSampleId] = useState<string>(SAMPLES[0]?.id ?? '');
  const busy = useStudioStore((s) => s.ingestion.status === 'running');
  const lastEntry = useStudioStore((s) => s.log[s.log.length - 1]);
  const note = lastEntry?.action === 'ingest_cancelled' ? lastEntry.message : '';
  const repoDialog = useRef<HTMLDialogElement>(null);
  const menuDialog = useRef<HTMLDialogElement>(null);
  // Phase 5 B4: the upfront permission gate. It holds the submit/sample action until Allow, so the crew's
  // automatic Start/Stop icon (Phase 5 E4) never needs its own confirmation later in the session.
  const permission = usePermissionGate();

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // Check the address first: an empty or malformed one is answered right here, never behind the permission dialog.
    const parsed = parseRepoInput(text);
    if (!parsed.ok) { setError(parsed.message); return; }
    setError('');
    permission.actions.guard(() => setError(onSubmit(text) ?? ''));
  }

  return (
    <main className="screen start s1">
      <LandingScene onEnterRepo={() => openDialog(repoDialog.current, 'repo-input')} onOpenMenu={() => openDialog(menuDialog.current)} />

      {(session?.notice || note) && (
        <div className="s1-toasts">
          {session?.notice && <p role="status">{session.notice}</p>}
          {note && <p role="status">{note}</p>}
        </div>
      )}

      <dialog ref={repoDialog} className="s1-pop s1-pop--repo" aria-labelledby="repo-pop-title" onClick={closeOnBackdrop}>
        <div className="s1-pop__body">
          <h2 id="repo-pop-title" className="s1-pop__title">Open a repository</h2>
          <form onSubmit={handleSubmit} noValidate>
            <label htmlFor="repo-input">GitHub repository URL</label>
            <input
              id="repo-input"
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="https://github.com/owner/repo"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="repo-help repo-error"
              aria-invalid={error !== ''}
            />
            <button type="submit" disabled={busy}>
              Enter Repository
            </button>
            <p id="repo-help" className="note">
              Paste a public GitHub repository URL.
            </p>
            <p id="repo-error" className="error" role="alert">
              {error}
            </p>
          </form>
          <CloseButton onClose={() => repoDialog.current?.close()} />
        </div>
      </dialog>

      <dialog ref={menuDialog} className="s1-pop s1-pop--menu" aria-labelledby="menu-pop-title" onClick={closeOnBackdrop}>
        <div className="s1-pop__body">
          <h2 id="menu-pop-title" className="s1-pop__title">Menu</h2>
          {session && <ResumeBanner record={session.record} restoring={session.restoring} onResume={session.onResume} onReset={session.onReset} />}
          <section className="secondary" aria-label="Sample repositories">
            <label htmlFor="sample-select">Or use a sample repository</label>
            <select id="sample-select" value={sampleId} onChange={(e) => setSampleId(e.target.value)} disabled={busy}>
              {SAMPLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <button type="button" disabled={busy} onClick={() => permission.actions.guard(() => onSample(sampleId))}>
              Use sample
            </button>
          </section>
          {session && <SavedDataPanel rows={session.savedRows} onReset={session.savedRows.some((r) => r.bytes !== null) ? session.onReset : undefined} />}
          <CloseButton onClose={() => menuDialog.current?.close()} />
        </div>
      </dialog>

      <PermissionDialog open={permission.open} onAllow={permission.actions.allow} onRefuse={permission.actions.refuse} onDismiss={permission.actions.dismiss} />
    </main>
  );
}
