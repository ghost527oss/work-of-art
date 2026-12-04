// @node: F17.11
// The Screen 5 Stop / Complete menu (R11.4 to R11.6): a translucent round button in the top-right corner (the inline
// `stopMenu` icon) that opens a small menu with three choices, in this order: Stop and Save Automation, Normal Stop,
// Complete. Stop and Save needs an active crew run; Normal Stop also ends another run or a waiting AI request (as the
// old Stop bar did); each says "No run is active" when disabled. Complete needs a skeleton on this area. The menu closes on Escape, on a click outside, and after a choice, and gives focus back to
// its button. Arrow keys, Home and End move between the choices. Escape on the menu is claimed (marked handled) so it
// never also leaves the screen.
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { AnchoredMenu } from '../screen3/AnchoredMenu';
import { IconButton } from '../screen3/IconButton';
import { Icon, type IconName } from '../screen3/icons';

export const NO_RUN = 'No run is active';
export const NO_SKELETON = 'No skeleton is working here';
export const MENU_TITLE = 'Stop or Complete';

export type StopChoice = 'stopSave' | 'stop' | 'complete';

export interface StopMenuItem { id: StopChoice; label: string; icon: IconName; disabled: boolean; hint: string | null }

export interface StopMenuState {
  /** A crew run is active: only it has a bookmark to keep (Stop and Save). */
  crewActive: boolean;
  /** Anything Stop ends is active: a crew run, another run, or a waiting AI request (the old Stop bar's rule). */
  stoppable: boolean;
  hasSkeleton: boolean;
}

/** Pure: the three choices, in order, with their disabled state and hint. */
export function stopMenuItems({ crewActive, stoppable, hasSkeleton }: StopMenuState): StopMenuItem[] {
  return [
    { id: 'stopSave', label: 'Stop and Save Automation', icon: 'saveStop', disabled: !crewActive, hint: crewActive ? null : NO_RUN },
    { id: 'stop', label: 'Normal Stop', icon: 'stop', disabled: !stoppable, hint: stoppable ? null : NO_RUN },
    { id: 'complete', label: 'Complete', icon: 'check', disabled: !hasSkeleton, hint: hasSkeleton ? null : NO_SKELETON },
  ];
}

export interface StopMenuProps extends StopMenuState {
  onChoose(choice: StopChoice): void;
}

export function StopMenu({ crewActive, stoppable, hasSkeleton, onChoose }: StopMenuProps) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  const items = stopMenuItems({ crewActive, stoppable, hasSkeleton });
  const close = () => { setOpen(false); btn.current?.focus(); };

  // Opening puts focus on the first choice that can be used (or the first one). One frame later: the menu is hidden
  // until AnchoredMenu has placed it, and a hidden button cannot take focus.
  useEffect(() => {
    if (!open || typeof requestAnimationFrame === 'undefined') return undefined;
    const raf = requestAnimationFrame(() => {
      const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
      (all.find((b) => b.getAttribute('aria-disabled') !== 'true') ?? all[0])?.focus();
    });
    return () => cancelAnimationFrame(raf);
  }, [open]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      // Claimed here (marked handled), so the screen's own Escape (back to the Studio) leaves it alone.
      e.preventDefault();
      close();
      return;
    }
    const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [])];
    if (all.length === 0) return;
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowDown' ? (at + 1) % all.length
      : e.key === 'ArrowUp' ? (at - 1 + all.length) % all.length
      : e.key === 'Home' ? 0
      : e.key === 'End' ? all.length - 1
      : -1;
    if (to < 0) return;
    e.preventDefault();
    all[to]?.focus();
  };

  return (
    <>
      <IconButton
        ref={btn}
        icon="stopMenu"
        label={MENU_TITLE}
        className="s5-stop-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => { if (open && e.key === 'Escape') { e.preventDefault(); close(); } }}
      />
      {open && (
        <AnchoredMenu anchor={btn.current} title={MENU_TITLE} onClose={close} prefer={['below', 'left']} width={260}>
          <div ref={list} role="menu" aria-label={MENU_TITLE} className="s5-menu" onKeyDown={onKey}>
            {items.map((it) => (
              <button
                key={it.id}
                type="button"
                role="menuitem"
                className="s5-menu-item"
                data-choice={it.id}
                aria-disabled={it.disabled || undefined}
                aria-describedby={it.hint ? `s5-hint-${it.id}` : undefined}
                onClick={() => {
                  if (it.disabled) return;
                  setOpen(false);
                  btn.current?.focus();
                  onChoose(it.id);
                }}
              >
                <Icon name={it.icon} size={16} />
                <span className="s5-menu-label">{it.label}</span>
                {it.hint && <span id={`s5-hint-${it.id}`} className="s5-menu-hint">{it.hint}</span>}
              </button>
            ))}
          </div>
        </AnchoredMenu>
      )}
    </>
  );
}
