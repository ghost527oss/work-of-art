// @node: F16.1
// A pop-up window on Screen 3. It is one of the only places that may scroll (its body does). Escape and the
// close icon close it, a click on the dimmed backdrop closes it, Tab stays inside it, and focus goes back to the
// button that opened it. Rendered into the screen's layer node (so no transformed parent can move it).
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';
import type { IconName } from './icons';
import { Icon } from './icons';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';

/** Where pop-ups and menus are drawn: the Screen 3 layer node, else the body. Undefined on the server. */
export function layerNode(): HTMLElement | undefined {
  if (typeof document === 'undefined') return undefined;
  return document.querySelector<HTMLElement>('.s3-layer') ?? document.body;
}

/** Next focus index for Tab / Shift+Tab inside `count` items (wraps). */
export function trapIndex(current: number, count: number, back: boolean): number {
  if (count <= 0) return -1;
  if (current < 0) return back ? count - 1 : 0;
  return back ? (current - 1 + count) % count : (current + 1) % count;
}

export interface PopupWindowProps {
  title: string;
  icon?: IconName;
  onClose(): void;
  children?: ReactNode;
  size?: 'normal' | 'wide';
  className?: string;
}

export function PopupWindow({ title, icon, onClose, children, size = 'normal', className }: PopupWindowProps) {
  const id = useId();
  const box = useRef<HTMLElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const first = box.current?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? box.current)?.focus();
    return () => { try { before?.focus?.(); } catch { /* the opener is gone */ } };
  }, []);

  const body = (
    <div
      className="s3-popup-backdrop"
      onPointerDown={(e) => { if (e.target === e.currentTarget) close.current(); }}
    >
      <section
        ref={box}
        className={['s3-popup', size === 'wide' ? 's3-popup-wide' : '', className ?? ''].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
          if (e.key !== 'Tab' || !box.current) return;
          const items = [...box.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.offsetParent !== null || n === document.activeElement);
          if (items.length === 0) return;
          const at = items.indexOf(document.activeElement as HTMLElement);
          const next = trapIndex(at, items.length, e.shiftKey);
          if ((e.shiftKey && at === 0) || (!e.shiftKey && at === items.length - 1) || at < 0) {
            e.preventDefault();
            items[next]?.focus();
          }
        }}
      >
        <header className="s3-popup-head">
          {icon && <Icon name={icon} />}
          <h2 id={id}>{title}</h2>
          <IconButton icon="close" label="Close" size="sm" onClick={() => close.current()} />
        </header>
        <div className="s3-popup-body">{children}</div>
      </section>
    </div>
  );
  const target = layerNode();
  return target ? createPortal(body, target) : body;
}
