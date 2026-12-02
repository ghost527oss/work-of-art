// @node: F16.4 (the Settings pop-up: Back to Start and Reset session move here, off the main screen)
// The Settings pop-up of Screen 3, in three sections: Generalized, Sandbox, and Studio.
import type { SavedRow } from '../../store/sessionRecord';
import { useStudioStore } from '../../store/useStudioStore';
import { SavedDataPanel } from '../SavedDataPanel';
import { IconButton } from './IconButton';
import { PopupWindow } from './PopupWindow';

export interface SettingsWindowProps {
  onClose(): void;
  onBackToStart(): void;
  onReset?(): void;
  savedRows?(): readonly SavedRow[];
}

export default function SettingsWindow({ onClose, onBackToStart, onReset, savedRows }: SettingsWindowProps) {
  const snapshot = useStudioStore((s) => s.snapshot);
  const name = snapshot ? (snapshot.source === 'sample' ? snapshot.name : `${snapshot.owner}/${snapshot.name}`) : '';
  return (
    <PopupWindow title="Settings" icon="settings" onClose={onClose}>
      <section className="s3-settings-section" aria-labelledby="s3-set-general">
        <h3 id="s3-set-general">General</h3>
        <p className="s3-repo-name">{name}</p>
        <div className="s3-settings-row">
          {onReset && <IconButton icon="reset" label="Reset session" caption="Reset" onClick={onReset} />}
        </div>
        {savedRows && <SavedDataPanel rows={savedRows()} />}
      </section>
      <section className="s3-settings-section" aria-labelledby="s3-set-studio">
        <h3 id="s3-set-studio">Studio</h3>
        <div className="s3-settings-row">
          <IconButton icon="home" label="Back to Start" caption="Back to Start" onClick={onBackToStart} />
        </div>
      </section>
    </PopupWindow>
  );
}
