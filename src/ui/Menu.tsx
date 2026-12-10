import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';

export interface MenuItem {
  label: string;
  icon?: IconName;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  separator?: boolean;
  hint?: string;
}

interface Props {
  label: string;
  icon?: IconName;
  children?: ReactNode;
  items: MenuItem[] | (() => MenuItem[]);
  align?: 'start' | 'end';
  className?: string;
  buttonClassName?: string;
  title?: string;
}

export function MenuButton({ label, icon = 'dots', children, items, align = 'end', className = '', buttonClassName = 'icon-btn', title }: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; minWidth: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const list = open ? (typeof items === 'function' ? items() : items) : [];

  const close = useCallback((returnFocus = true) => {
    setOpen(false);
    if (returnFocus) btn.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = 240;
    const left = align === 'end' ? Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) : Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
    const top = Math.min(r.bottom + 6, Math.max(8, window.innerHeight - 340));
    setPos({ top, left, minWidth: Math.max(w, 0) });
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) close(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('resize', () => close(false), { once: true });
    return () => window.removeEventListener('pointerdown', onDown);
  }, [open, close]);

  const onKey = (e: React.KeyboardEvent) => {
    const els = [...(menu.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])];
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === 'Home') { e.preventDefault(); els[0]?.focus(); }
    else if (e.key === 'End') { e.preventDefault(); els[els.length - 1]?.focus(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'Tab') close(false);
    else if (e.key.length === 1) {
      const next = els.find((el, idx) => idx > i && el.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase())) ?? els.find((el) => el.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()));
      next?.focus();
    }
  };

  return (
    <span className={`menu-wrap ${className}`}>
      <button ref={btn} type="button" className={buttonClassName} aria-label={label} title={title ?? label}
        aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
        {children ?? <Icon name={icon} />}
      </button>
      {open && createPortal(
        <>
          <div className="menu-scrim" onClick={() => close(false)} />
          <div ref={menu} id={id} role="menu" aria-label={label} className="menu" onKeyDown={onKey}
            style={pos ? { top: pos.top, left: pos.left, minWidth: pos.minWidth } : { visibility: 'hidden' }}>
            {list.map((it, i) => it.separator ? <div key={i} role="separator" className="menu-sep" /> : (
              <button key={i} type="button" role={it.checked !== undefined ? 'menuitemradio' : 'menuitem'} aria-checked={it.checked}
                aria-disabled={it.disabled || undefined} tabIndex={-1} className={`menu-item${it.danger ? ' danger' : ''}`}
                onClick={() => { if (it.disabled) return; close(false); it.onSelect?.(); btn.current?.focus(); }}>
                <span className="menu-ico">{it.checked ? <Icon name="check" size={16} /> : it.icon ? <Icon name={it.icon} size={18} /> : null}</span>
                <span className="menu-label">{it.label}</span>
                {it.hint && <span className="menu-hint">{it.hint}</span>}
              </button>
            ))}
          </div>
        </>, document.body)}
    </span>
  );
}
