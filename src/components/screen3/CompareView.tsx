// @node: F16.6
// Compare on the Sandbox stage: the earlier version (the repository as loaded, or before the last change) and the
// current one, side by side or switched with one click. This file holds the small icon menu, the version tags, and
// the scroll link between the two frames. The earlier frame exists only while Compare is on.
import { useRef, useState, useSyncExternalStore } from 'react';
import { screen3Ui, setCompare, type CompareBase, type CompareMode } from '../../store/screen3Ui';
import { AnchoredMenu } from './AnchoredMenu';
import { IconButton } from './IconButton';
import { Icon } from './icons';

export function useScreen3Ui() {
  return useSyncExternalStore(screen3Ui.subscribe, screen3Ui.getState, screen3Ui.getState);
}

/** Which history entries the earlier version keeps. Pure. */
export function earlierApplied<T>(applied: readonly T[], base: CompareBase): T[] {
  return base === 'original' ? [] : applied.slice(0, -1);
}

interface Scrollable {
  scrollY: number;
  scrollTo(x: number, y: number): void;
  addEventListener(type: 'scroll', fn: () => void): void;
  removeEventListener(type: 'scroll', fn: () => void): void;
  document: { documentElement: { scrollHeight: number; clientHeight: number } };
}

/** Keeps two frames at the same scroll share (0 to 1 of their height). Never loops. Returns the unlink function. */
export function linkScroll(a: Scrollable, b: Scrollable): () => void {
  let busy = false;
  const share = (w: Scrollable) => {
    const el = w.document.documentElement;
    const room = el.scrollHeight - el.clientHeight;
    return room > 0 ? w.scrollY / room : 0;
  };
  const follow = (from: Scrollable, to: Scrollable) => () => {
    if (busy) return;
    busy = true;
    try {
      const el = to.document.documentElement;
      to.scrollTo(0, Math.round(share(from) * Math.max(0, el.scrollHeight - el.clientHeight)));
    } finally {
      // The other frame's own scroll event arrives later; ignore it once.
      queueMicrotask(() => { busy = false; });
    }
  };
  const fa = follow(a, b);
  const fb = follow(b, a);
  a.addEventListener('scroll', fa);
  b.addEventListener('scroll', fb);
  return () => { a.removeEventListener('scroll', fa); b.removeEventListener('scroll', fb); };
}

export function VersionTag({ which }: { which: 'before' | 'after' }) {
  return (
    <span className={`s3-tag s3-tag-${which}`} aria-hidden="true">
      <Icon name={which === 'before' ? 'clock' : 'check'} size={14} />
      {which === 'before' ? 'Earlier' : 'Now'}
    </span>
  );
}

export function CompareControls({ changes }: { changes: number }) {
  const ui = useScreen3Ui();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement | null>(null);
  const pick = (m: CompareMode) => { setCompare(m); setOpen(false); };
  const base = (b: CompareBase) => screen3Ui.update((s) => (s.base === b ? s : { ...s, base: b }));
  return (
    <div className="s3-compare-controls">
      <IconButton ref={btn} icon="compare" size="sm" label="Compare" hint="Compare earlier and now" pressed={ui.compare !== 'off'} onClick={() => setOpen((o) => !o)} />
      {ui.compare === 'switch' && (
        <IconButton
          icon="swap" size="sm"
          label={ui.showing === 'before' ? 'Show now' : 'Show earlier'}
          hint={ui.showing === 'before' ? 'Showing earlier. Click for now' : 'Showing now. Click for earlier'}
          onClick={() => screen3Ui.update((s) => ({ ...s, showing: s.showing === 'before' ? 'after' : 'before' }))}
        />
      )}
      {open && (
        <AnchoredMenu anchor={btn.current} title="Compare" onClose={() => setOpen(false)} prefer={['below', 'right']} width={230}>
          {changes === 0 ? <p>Nothing changed yet.</p> : (
            <>
              <div className="s3-menu-choices" role="group" aria-label="How to compare">
                <button type="button" aria-pressed={ui.compare === 'side'} onClick={() => pick('side')}>Side by side</button>
                <button type="button" aria-pressed={ui.compare === 'switch'} onClick={() => pick('switch')}>Switch</button>
                <button type="button" aria-pressed={ui.compare === 'off'} onClick={() => pick('off')}>Off</button>
              </div>
              <div className="s3-menu-choices" role="group" aria-label="Earlier version">
                <button type="button" aria-pressed={ui.base === 'original'} onClick={() => base('original')}>As loaded</button>
                <button type="button" aria-pressed={ui.base === 'last'} onClick={() => base('last')}>Before last change</button>
              </div>
            </>
          )}
        </AnchoredMenu>
      )}
    </div>
  );
}
