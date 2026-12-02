// @node: F16.12
// The Save panel (the download icon on the toolbar): save now, download the updated repository as a .zip,
// and download the changes as a patch or the Log.
import { useState } from 'react';
import type { ExportActions } from '../../hooks/useJournal';
import { IconButton } from './IconButton';
import { downloadRepoZip, saveNowInBrowser } from './saveActions';

export function SavePanel({ exports }: { exports?: ExportActions }) {
  const [note, setNote] = useState('');
  const patch = () => {
    const plan = exports?.patchPlan();
    if (!plan) { setNote('Nothing to export yet.'); return; }
    const chosen = new Set(plan.files.filter((f) => f.defaultSelected && !f.excluded).map((f) => f.path));
    if (chosen.size === 0) { setNote('There are no changes to put in a patch.'); return; }
    const r = exports?.exportPatch(chosen);
    setNote(r ? `Downloaded ${r}.` : 'The patch could not be made.');
  };
  return (
    <section className="s3-save" aria-label="Save and download">
      <div className="s3-settings-row">
        <IconButton icon="save" label="Save" caption="Save" hint="Save all changes in this browser" onClick={() => setNote(saveNowInBrowser().message)} />
        <IconButton icon="archive" label="Download .zip" caption="Repository .zip" hint="Download the updated repository" onClick={() => setNote(downloadRepoZip().message)} />
        {exports && <IconButton icon="branch" label="Download patch" caption="Patch" hint="Download only the changes, as a patch" onClick={patch} />}
        {exports && <IconButton icon="notebook" label="Download Log" caption="Log" hint="Download the Log" onClick={() => { const r = exports.exportLog('md'); setNote(r ? `Downloaded ${r}.` : 'The Log could not be downloaded.'); }} />}
      </div>
      {note && <p className="note" role="status">{note}</p>}
      <p className="note">The browser cannot commit to Git. Commit the downloaded files from your own copy of the repository.</p>
    </section>
  );
}
