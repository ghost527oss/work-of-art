// @node: F1.7
// Phase 5 B4: the one-time upfront permission dialog on the Start screen. Asked before the first repository
// load (a typed URL or a sample), it covers both server preview and file-read / Deep Audit together, so the
// crew's automatic Start/Stop icon (Phase 5 E4) never needs its own confirmation later. Reuses the same
// native `<dialog>` and aged-wood styling as the repo and menu pop-ups on this screen.
import { useEffect, useRef } from 'react';

export interface PermissionDialogProps {
  open: boolean;
  onAllow(): void;
  onRefuse(): void;
  /** Escape (or any close the browser makes itself): the gate must close too, or the next submit would find it "open". */
  onDismiss(): void;
}

export function PermissionDialog({ open, onAllow, onRefuse, onDismiss }: PermissionDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
    else if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="s1-pop s1-pop--permission"
      aria-labelledby="permission-pop-title"
      onCancel={(e) => { e.preventDefault(); onDismiss(); }}
      onClose={() => onDismiss()}
    >
      <div className="s1-pop__body">
        <h2 id="permission-pop-title" className="s1-pop__title">Before your first repository</h2>
        <p>Two things PatchBay does with your code, both only in this practice copy, never your real files:</p>
        <ul>
          <li><strong>Server preview.</strong> The Sandbox is sanitized and built by this app's own server, from the practice copy, so it can render the page. Nothing is sent anywhere else.</li>
          <li><strong>File-read for the crew and Deep Audit.</strong> When you start the crew (the Start/Stop icon) or run Deep Audit, short, redacted lines of code may be sent to the free AI to look for fixes or bugs.</li>
        </ul>
        <p className="note">You can change this later in Settings (Revoke), which asks again next time. PatchBay needs this to load a repository; Not now cancels loading it.</p>
        <p className="button-row">
          <button type="button" onClick={onAllow}>Allow and continue</button>{' '}
          <button type="button" onClick={onRefuse}>Not now</button>
        </p>
      </div>
    </dialog>
  );
}
