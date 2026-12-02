// @node: F16.12
// The browser side of Save and of the updated-repository zip, wired to the app's stores. Never throws.
import { browserDownloader } from '../../export/download';
import { buildRepoZip, repoZipName } from '../../export/repoZip';
import { shellStore } from '../../hooks/useShell';
import { sessionStore } from '../../hooks/useSessionRestore';
import { browserStorage } from '../../store/layoutStorage';
import { saveAllNow, type SaveNowResult } from '../../store/saveNow';
import { studioStore } from '../../store/useStudioStore';

export function saveNowInBrowser(): SaveNowResult {
  return saveAllNow({ studio: studioStore, shell: shellStore, session: sessionStore, storage: browserStorage(), now: () => Date.now() });
}

export function downloadRepoZip(): SaveNowResult {
  try {
    const s = studioStore.getState();
    if (!s.snapshot) return { ok: false, message: 'Nothing is loaded.' };
    const z = buildRepoZip(s.snapshot, s.work.applied);
    if (!z.result.ok) return { ok: false, message: z.result.reason };
    const d = browserDownloader();
    const ok = d.downloadBytes(repoZipName(s.snapshot), z.result.bytes);
    if (!ok) return { ok: false, message: 'The download could not start.' };
    return { ok: true, message: `Downloaded ${repoZipName(s.snapshot)}: ${z.included} files, ${z.changed} changed${z.notIncluded.length ? `. ${z.notIncluded.length} files were not loaded, so they are listed in PATCHBAY_NOT_INCLUDED.txt inside the zip` : ''}.` };
  } catch {
    return { ok: false, message: 'The zip could not be made.' };
  }
}
