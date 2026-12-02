// @node: F16.5
// The Sandbox controls that used to sit above the preview (page, scripts, reload, layout checks, notes, console),
// now inside the Settings pop-up so the stage shows only the live app. Reads the Sandbox's published controls.
import { useSyncExternalStore } from 'react';
import type { PreviewActions } from '../../hooks/usePreview';
import { MODE_NAMES } from '../../preview/previewMode';
import { sandboxControls } from '../../store/screen3Ui';
import { useStudioStore } from '../../store/useStudioStore';
import { BlockedList } from '../BlockedList';
import { LintSummary } from '../LintSummary';
import { ConsolePane, ScriptsSwitch, WorkbenchPicker } from '../PreviewParts';
import { IconButton } from './IconButton';

export function useSandboxControls() {
  return useSyncExternalStore(sandboxControls.subscribe, sandboxControls.getState, sandboxControls.getState);
}

export function SandboxMenus({ preview }: { preview?: PreviewActions }) {
  const ctl = useSandboxControls();
  const pv = useStudioStore((s) => s.preview);
  if (!ctl || !preview) return <p className="note">The Sandbox is not ready yet.</p>;
  const views = ctl.choices.filter((m) => m !== 'source');
  const width = pv.width === 0 ? 1024 : pv.width;
  return (
    <div className="s3-sandbox-menus">
      <div className="s3-settings-row">
        <IconButton icon="refresh" label="Reload" caption="Reload" hint="Reload the preview" onClick={ctl.reload} />
        <IconButton icon="checks" label="Check layout" caption="Check" hint={ctl.measureReason ?? 'Check the layout at this width'} disabled={!ctl.canMeasure} onClick={() => ctl.check([width])} />
        <IconButton icon="resize" label="Check at all widths" caption="All widths" hint={ctl.measureReason ?? 'Check at phone, tablet and laptop widths'} disabled={!ctl.canMeasure} onClick={() => ctl.check([375, 768, 1024])} />
      </div>
      {pv.layout.status === 'running' && <p role="status">Checking layout...</p>}
      {pv.layout.status === 'done' && <p>Layout check: {pv.layout.findings.length} findings at {pv.layout.widths.join(', ')} px.</p>}
      {pv.layout.status === 'stopped' && <p role="alert">{pv.layout.message}</p>}
      {views.length > 1 && (
        <label>View <select value={pv.mode === 'source' ? views[0] : pv.mode} onChange={(e) => preview.setMode(e.target.value as typeof pv.mode)}>
          {views.map((m) => <option key={m} value={m}>{MODE_NAMES[m]}</option>)}
        </select></label>
      )}
      {pv.mode === 'static' && ctl.pages.length > 1 && (
        <label>Page <select value={pv.entryPath ?? ''} onChange={(e) => preview.setEntry(e.target.value)}>
          {[ctl.entryPage ?? ctl.pages[0]!, ...ctl.pages.filter((x) => x !== (ctl.entryPage ?? ctl.pages[0]))].map((p) => <option key={p} value={p}>{p}</option>)}
        </select></label>
      )}
      {pv.mode === 'workbench' && ctl.components && <WorkbenchPicker components={ctl.components} chosen={ctl.chosenComponent} onPick={preview.setComponent} />}
      {pv.mode === 'static' && <ScriptsSwitch on={pv.scripts} available onTurnOn={() => preview.setScripts(true)} onStop={() => preview.setScripts(false)} />}
      {pv.mode === 'static' && !pv.scripts && <LintSummary layout={pv.layout} />}
      {pv.scripts && <ConsolePane lines={pv.console} />}
      <details>
        <summary>About this preview</summary>
        <p>{pv.reason}</p>
        {pv.notes.length > 0 && <ul>{pv.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
        {ctl.blocked && <BlockedList blocked={ctl.blocked.blocked} outsideStyles={ctl.blocked.outsideStyles} outsideScripts={ctl.blocked.outsideScripts} />}
      </details>
    </div>
  );
}
