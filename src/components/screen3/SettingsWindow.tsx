// @node: F16.12 (General and Studio sections: repository name, Save, Save and Stop, Reset Session, Back to Start)
// @node: F16.13 (Sandbox section: Phone, Tablet and Laptop views, the moved Sandbox controls, Code and Code Files)
// The Settings pop-up of Screen 3, in three sections. Every button is a round custom icon with a short caption
// (this is the explanation surface). Questions (stop the automation? save or not?) open as small confirm boxes.
import { useState } from 'react';
import type { HarnessActions } from '../../hooks/useHarness';
import type { PreviewActions } from '../../hooks/usePreview';
import type { SavedRow } from '../../store/sessionRecord';
import { openPopup } from '../../store/screen3Ui';
import { useStudioStore } from '../../store/useStudioStore';
import type { PreviewWidth } from '../../store/previewSlice';
import { SavedDataPanel } from '../SavedDataPanel';
import { browserStorage } from '../../store/layoutStorage';
import { loadPermission, revokePermission } from '../../engine/permissions';
import { IconButton } from './IconButton';
import type { IconName } from './icons';
import { PopupWindow } from './PopupWindow';
import { SandboxMenus } from './SandboxMenus';

export interface SaveOutcome { ok: boolean; message: string }

export interface SettingsWindowProps {
  onClose(): void;
  onBackToStart(): void;
  onReset?(): void;
  savedRows?(): readonly SavedRow[];
  harness?: HarnessActions;
  preview?: PreviewActions;
  onSave?(): SaveOutcome;
  onZip?(): SaveOutcome;
  /** Starts with a question open (tests and keyboard shortcuts). */
  initialAsk?: Ask;
}

type Ask = null | 'stop' | 'reset';

export const DEVICES: ReadonlyArray<{ id: 'phone' | 'tablet' | 'laptop'; icon: IconName; label: string; width: PreviewWidth; hint: string }> = [
  { id: 'phone', icon: 'phone', label: 'Phone', width: 375, hint: 'Show it as on a phone (375 px)' },
  { id: 'tablet', icon: 'tablet', label: 'Tablet', width: 768, hint: 'Show it as on a tablet (768 px)' },
  { id: 'laptop', icon: 'laptop', label: 'Laptop', width: 0, hint: 'Show it as on a laptop (full width)' },
];

/** True while something automatic runs that Stop would stop. */
export function automationRunning(run: { status: string } | null, aiPending: boolean): boolean {
  return aiPending || (!!run && (run.status === 'running' || run.status === 'paused' || run.status === 'awaiting_decision'));
}

export default function SettingsWindow({ onClose, onBackToStart, onReset, savedRows, harness, preview, onSave, onZip, initialAsk = null }: SettingsWindowProps) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const run = useStudioStore((s) => s.work.run);
  const aiPending = useStudioStore((s) => s.ai.status === 'pending');
  const width = useStudioStore((s) => s.preview.width);
  const [ask, setAsk] = useState<Ask>(initialAsk);
  const [note, setNote] = useState('');
  // Phase 5 B4: the upfront server-preview and file-read permission, read fresh each render (no store of its
  // own: it is read directly from storage, the same way the dialog that sets it does).
  const [permission, setPermission] = useState(() => loadPermission(browserStorage()));
  const name = snapshot ? (snapshot.source === 'sample' ? snapshot.name : `${snapshot.owner}/${snapshot.name}`) : '';
  const busy = automationRunning(run, aiPending);

  const save = () => { const r = onSave?.(); if (r) setNote(r.message); return r; };
  const saveAndZip = () => { const a = onSave?.(); const b = onZip?.(); setNote([a?.message, b?.message].filter(Boolean).join(' ')); };
  const device = width === 375 ? 'phone' : width === 768 ? 'tablet' : width === 0 ? 'laptop' : null;

  return (
    <PopupWindow title="Settings" icon="settings" onClose={onClose}>
      <section className="s3-settings-section" aria-labelledby="s3-set-general">
        <h3 id="s3-set-general">General</h3>
        <p className="s3-repo-name">Repository: {name}</p>
        <div className="s3-settings-row">
          {onSave && <IconButton icon="save" label="Save" caption="Save" hint="Save all changes in this browser" onClick={() => save()} />}
          {onSave && onZip && <IconButton icon="saveStop" label="Save and Stop" caption="Save and Stop" hint="Save, stop, and download the updated repository as a .zip" onClick={() => (busy ? setAsk('stop') : saveAndZip())} />}
          {onReset && <IconButton icon="reset" label="Reset session" caption="Reset" hint="Clear everything and go back to the start" onClick={() => setAsk('reset')} />}
        </div>
        {ask === 'stop' && (
          <div className="s3-confirm" role="alertdialog" aria-label="Stop the automation?">
            <p>The automation is running. Stop it?</p>
            <p>
              <button type="button" onClick={() => { harness?.stop(); setAsk(null); saveAndZip(); }}>Stop it, then save</button>{' '}
              <button type="button" onClick={() => { setAsk(null); saveAndZip(); }}>Keep it running, save</button>{' '}
              <button type="button" onClick={() => setAsk(null)}>Cancel</button>
            </p>
          </div>
        )}
        {ask === 'reset' && onReset && (
          <div className="s3-confirm" role="alertdialog" aria-label="Do you want to save or not?">
            <p>Do you want to save or not?</p>
            <p className="note">Reset clears everything in this browser. Saving downloads your updated repository as a .zip first.</p>
            <p>
              <button type="button" disabled={!onZip} onClick={() => { onZip?.(); setAsk(null); onReset(); }}>Save, then reset</button>{' '}
              <button type="button" onClick={() => { setAsk(null); onReset(); }}>Do not save, reset</button>{' '}
              <button type="button" onClick={() => setAsk(null)}>Cancel</button>
            </p>
          </div>
        )}
        {note && <p className="note" role="status">{note}</p>}
        {savedRows && <SavedDataPanel rows={savedRows()} />}
      </section>

      <section className="s3-settings-section" aria-labelledby="s3-set-sandbox">
        <h3 id="s3-set-sandbox">Sandbox</h3>
        <div className="s3-settings-row" role="group" aria-label="Device view">
          {DEVICES.map((d) => (
            <IconButton key={d.id} icon={d.icon} label={d.label} caption={d.label} hint={d.hint} pressed={device === d.id} disabled={!preview} data-device={d.id} onClick={() => preview?.setWidth(d.width)} />
          ))}
          <IconButton icon="code" label="Code and Code Files" caption="Code files" hint="See every code file and the changes made" onClick={() => openPopup('code')} />
        </div>
        <SandboxMenus preview={preview} />
      </section>

      <section className="s3-settings-section" aria-labelledby="s3-set-studio">
        <h3 id="s3-set-studio">Studio</h3>
        <div className="s3-settings-row">
          <IconButton icon="home" label="Back to Start" caption="Back to Start" hint="Go back to the start. Your saved work stays" onClick={onBackToStart} />
        </div>
      </section>

      <section className="s3-settings-section" aria-labelledby="s3-set-permission">
        <h3 id="s3-set-permission">Server preview and file-read permission</h3>
        <p>{permission.kind === 'granted' ? 'Allowed: the Sandbox preview and the crew\'s file-read may run.' : permission.kind === 'refused' ? 'Not allowed right now.' : 'Not asked yet.'}</p>
        <div className="s3-settings-row">
          <IconButton
            icon="reset"
            label="Revoke"
            caption="Revoke"
            hint="Clear this choice; the next repository load asks again"
            disabled={permission.kind === 'unknown'}
            onClick={() => { revokePermission(browserStorage()); setPermission(loadPermission(browserStorage())); }}
          />
        </div>
      </section>
    </PopupWindow>
  );
}
