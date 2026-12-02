// @node: F16.1
// A very small menu that opens right next to the button that opened it, like the font or tool pop-up in
// MS Word or MS Paint. It scrolls inside itself when long, closes on a click outside, on Escape, and when the
// window is resized. One menu open at a time is the caller's rule (it keeps one `open` id).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { layerNode } from './PopupWindow';
import { placeNext, type Side } from './placement';

export interface AnchoredMenuProps {
  anchor: HTMLElement | null;
  title: string;
  onClose(): void;
  children?: ReactNode;
  prefer?: Side[];
  width?: number;
}

const useIso = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function AnchoredMenu({ anchor, title, onClose, children, prefer = ['right', 'left', 'below', 'above'], width = 240 }: AnchoredMenuProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useIso(() => {
    if (!anchor || !box.current || typeof window === 'undefined') return;
    const a = anchor.getBoundingClientRect();
    const m = box.current.getBoundingClientRect();
    const p = placeNext({ left: a.left, top: a.top, width: a.width, height: a.height }, { width: m.width || width, height: m.height || 200 }, { width: window.innerWidth, height: window.innerHeight }, prefer);
    setPos({ left: p.left, top: p.top });
  }, [anchor, width]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node | null;
      if (!t) return;
      if (box.current?.contains(t) || anchor?.contains(t)) return;
      close.current();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { close.current(); anchor?.focus?.(); } };
    const onResize = () => close.current();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [anchor]);

  const node = (
    <div
      ref={box}
      className="s3-menu"
      role="dialog"
      aria-label={title}
      style={{ width, left: pos?.left ?? -9999, top: pos?.top ?? -9999, visibility: pos ? 'visible' : 'hidden' }}
    >
      <p className="s3-menu-title">{title}</p>
      <div className="s3-menu-body">{children}</div>
    </div>
  );
  const target = layerNode();
  return target ? createPortal(node, target) : node;
}
