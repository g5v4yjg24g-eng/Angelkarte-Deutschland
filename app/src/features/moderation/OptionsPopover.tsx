// Kleines Menü direkt am „…“-Knopf (Wunsch Nutzer 2026-12-30, Entwurf E): wächst aus dem Knopf heraus,
// Zeilen blenden nacheinander ein, Hintergrund dunkelt leicht ab. Bei reduzierter Bewegung nur Ein-/Ausblenden.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './OptionsPopover.module.css';

export interface PopoverItem {
  label: string;
  icon: ReactNode;
  danger?: boolean;
  onSelect: () => void;
}

const EXIT_MS = 170;
const MENU_W = 236;
const MARGIN = 8;

/** Der angetippte Knopf samt seiner Lage im Moment des Antippens */
export interface PopoverAnchor {
  el: HTMLElement;
  rect: DOMRect;
}

export function OptionsPopover({
  open,
  anchor,
  label,
  items,
  onClose,
}: {
  open: boolean;
  anchor: PopoverAnchor | null;
  label: string;
  items: readonly PopoverItem[];
  onClose: () => void;
}) {
  const [prevOpen, setPrevOpen] = useState(open);
  const [exiting, setExiting] = useState(false);
  const [shown, setShown] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  // Beim Schließen noch kurz stehen lassen, damit die Austritts-Animation läuft
  if (open !== prevOpen) {
    setPrevOpen(open);
    setExiting(!open);
  }

  useEffect(() => {
    if (open) {
      const id = requestAnimationFrame(() => setShown(true));
      return () => cancelAnimationFrame(id);
    }
    return undefined;
  }, [open, anchor]);

  useEffect(() => {
    if (!exiting) return;
    const id = window.setTimeout(() => {
      setExiting(false);
      setShown(false);
    }, EXIT_MS);
    return () => window.clearTimeout(id);
  }, [exiting]);

  useEffect(() => {
    if (!open || !shown) return;
    menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, shown, onClose]);

  const pos = useMemo(() => {
    if (!anchor) return undefined;
    const r = anchor.rect;
    const left = Math.max(MARGIN, Math.min(window.innerWidth - MENU_W - MARGIN, r.right - MENU_W));
    const need = items.length * 50 + 16;
    const above = window.innerHeight - r.bottom < need + MARGIN && r.top > need;
    return {
      left,
      originX: r.left + r.width / 2 - left,
      above,
      top: above ? undefined : r.bottom + 6,
      bottom: above ? window.innerHeight - r.top + 6 : undefined,
    };
  }, [anchor, items.length]);

  if (!(open || exiting) || !anchor || !pos) return null;
  const host = anchor.el.closest('dialog') ?? document.body;
  return createPortal(
    <div className={styles.layer} data-shown={open && shown}>
      <div className={styles.dim} onClick={onClose} aria-hidden="true" />
      <div
        ref={menu}
        role="menu"
        aria-label={label}
        className={styles.menu}
        data-above={pos.above}
        style={{
          left: pos.left,
          ...(pos.top !== undefined ? { top: pos.top } : {}),
          ...(pos.bottom !== undefined ? { bottom: pos.bottom } : {}),
          width: MENU_W,
          transformOrigin: `${pos.originX}px ${pos.above ? '100%' : '0'}`,
        }}
      >
        {items.map((it) => (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            className={it.danger ? `${styles.item} ${styles.danger}` : styles.item}
            onClick={it.onSelect}
          >
            {it.icon}
            <span>{it.label}</span>
          </button>
        ))}
      </div>
    </div>,
    host,
  );
}
