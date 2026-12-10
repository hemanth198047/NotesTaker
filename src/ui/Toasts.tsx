import { useEffect } from 'react';
import { useStore } from '../state/store';
import { dismissToast } from '../state/actions';
import { Icon } from './Icon';

function ToastItem({ id, kind, message, action }: { id: number; kind: string; message: string; action?: { label: string; run: () => void } }) {
  useEffect(() => {
    const t = setTimeout(() => dismissToast(id), kind === 'error' ? 9000 : action ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [id, kind, action]);
  return (
    <div className={`toast toast-${kind}`}>
      <Icon name={kind === 'error' ? 'alert' : kind === 'success' ? 'check' : 'info'} size={18} />
      <span className="toast-msg">{message}</span>
      {action && <button type="button" className="toast-action" onClick={() => { action.run(); dismissToast(id); }}>{action.label}</button>}
      <button type="button" className="toast-x" aria-label="Dismiss message" onClick={() => dismissToast(id)}><Icon name="x" size={16} /></button>
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status" aria-live="polite" aria-relevant="additions">
      {toasts.map((t) => <ToastItem key={t.id} {...t} />)}
    </div>
  );
}
