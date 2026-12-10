import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

const openDialogs: symbol[] = []; // topmost last, so Esc closes only the front one
const FOCUSABLE = 'a[href],button:not([disabled]),textarea,input:not([disabled]),select,[tabindex]:not([tabindex="-1"])';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  hideTitle?: boolean;
  className?: string;
}

/** Modal dialog on desktop, bottom sheet on phones. Traps focus, closes on Esc and scrim click, restores focus. */
export function Dialog({ title, onClose, children, footer, size = 'md', hideTitle, className = '' }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();

  const token = useRef(Symbol('dialog'));
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    // When the focused control disappears or is disabled, focus falls to the page and the dialog's own key handler never hears Esc.
    const id = token.current; openDialogs.push(id);
    const onDoc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || openDialogs[openDialogs.length - 1] !== id) return;
      if (ref.current?.contains(document.activeElement) && document.activeElement !== document.body) return; // the dialog's own handler takes it
      e.stopPropagation(); // the app-level Escape handler must not also act (on a phone it would close the note behind)
      closeRef.current();
    };
    document.addEventListener('keydown', onDoc);
    return () => { document.removeEventListener('keydown', onDoc); const i = openDialogs.indexOf(id); if (i >= 0) openDialogs.splice(i, 1); };
  }, []);

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current!;
    const auto = el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el;
    auto.focus();
    document.body.classList.add('scroll-lock');
    return () => {
      document.body.classList.remove('scroll-lock');
      prev?.focus?.();
    };
  }, []);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab') return;
    const f = [...ref.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
    if (!f.length) { e.preventDefault(); return; }
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return createPortal(
    <div className="scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={`dialog dialog-${size} ${className}`} onKeyDown={onKey}>
        <header className={`dialog-head${hideTitle ? ' sr-only-head' : ''}`}>
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </header>
        <div className="dialog-body" tabIndex={0}>{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>, document.body);
}
