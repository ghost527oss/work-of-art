// @node: F17.3
// Escape returns to the Studio from Screen 4, unless something else should take the key first: an open pop-up or
// menu (it closes itself), a text field (the key belongs to the typing), or a picked skeleton (Escape cancels the pick).
import { useEffect, useRef } from 'react';

export interface EscapeInput {
  key: string;
  defaultPrevented: boolean;
  /** The event target's tag name, upper case. */
  targetTag: string;
  /** The target is contenteditable. */
  editable: boolean;
  dialogOpen: boolean;
  menuOpen: boolean;
  picked: boolean;
}

const TEXT_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

/** Pure: should this key press leave the screen? */
export function escapeLeaves(i: EscapeInput): boolean {
  if (i.key !== 'Escape' || i.defaultPrevented) return false;
  if (TEXT_TAGS.has(i.targetTag) || i.editable) return false;
  if (i.dialogOpen || i.menuOpen || i.picked) return false;
  return true;
}

/** One keydown listener on window while mounted. `isPicked` is read on each key press. */
export function useEscapeToStudio(onLeave: () => void, isPicked: () => boolean = () => false): void {
  const latest = useRef({ onLeave, isPicked });
  latest.current = { onLeave, isPicked };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target instanceof HTMLElement ? e.target : null;
      const leaves = escapeLeaves({
        key: e.key,
        defaultPrevented: e.defaultPrevented,
        targetTag: t?.tagName ?? '',
        editable: t?.isContentEditable === true,
        dialogOpen: document.querySelector('dialog[open]') !== null,
        menuOpen: document.querySelector('[role="menu"]') !== null,
        picked: latest.current.isPicked(),
      });
      if (leaves) latest.current.onLeave();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
