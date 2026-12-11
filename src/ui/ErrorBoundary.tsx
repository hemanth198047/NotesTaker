import { Component, type ReactNode } from 'react';
import { t } from '../i18n';

interface Props { children: ReactNode; /** 'page' fills the screen; 'pane' sits inside the layout. */ kind?: 'page' | 'pane'; resetKey?: string }
interface State { failed: boolean; key?: string }

/** L09: a failure in one part of the screen shows a plain message and a way out instead of a blank page. Notes live in IndexedDB and are not touched. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): Partial<State> { return { failed: true }; }
  static getDerivedStateFromProps(p: Props, s: State): Partial<State> | null { return p.resetKey !== s.key ? { failed: false, key: p.resetKey } : null; }
  componentDidCatch(error: unknown) { try { console.error('Marginalia screen error', error); } catch { /* ignore */ } }
  render() {
    if (!this.state.failed) return this.props.children;
    const page = this.props.kind !== 'pane';
    return (
      <div className={page ? 'crash crash-page' : 'crash'} role="alert">
        <h2>{t('This part of the screen stopped working.')}</h2>
        <p>{t('Your notes are safe on this device. Reloading usually fixes it.')}</p>
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>{t('Reload')}</button>
        {!page && <button type="button" className="btn btn-secondary" onClick={() => this.setState({ failed: false })}>{t('Try again')}</button>}
      </div>
    );
  }
}
