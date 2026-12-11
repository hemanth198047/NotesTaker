import { useEffect, useMemo, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, loadVersions, restoreVersion } from '../../state/actions';
import { diffLines, type Version } from '../../domain/versions';
import { formatFull } from '../../ui/format';
import { wordCount } from '../../domain/notes';

/** Lists earlier versions of a note, shows what restoring would change, and restores one. */
export function HistoryDialog({ id }: { id: string }) {
  const note = useStore((s) => s.notes[id]);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { loadVersions(id).then((v) => { setVersions(v); setSel(v[0]?.id ?? null); }).catch(() => setFailed(true)); }, [id]);
  const chosen = versions?.find((v) => v.id === sel);
  const diff = useMemo(() => (chosen && note ? diffLines(`${note.title}\n${note.text}`, `${chosen.title}\n${chosen.text}`) : []), [chosen, note]);
  const changes = diff.filter((d) => d.kind !== 'same').length;
  if (!note) return null;
  return (
    <Dialog title="Version history" size="lg" onClose={closeDialog}
      footer={<>
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={closeDialog}>{t('Close')}</button>
        <button type="button" className="btn btn-primary" disabled={!chosen || changes === 0} onClick={() => { if (chosen) { void restoreVersion(id, chosen); closeDialog(); } }}>Restore this version</button>
      </>}>
      {failed ? (
        <p className="field-error">Couldn't read the history from this device's storage.</p>
      ) : versions === null ? (
        <p className="muted" aria-busy="true">Loading history…</p>
      ) : versions.length === 0 ? (
        <div className="empty">
          <div className="empty-art" aria-hidden="true"><Icon name="restore" size={28} /></div>
          <h2>No earlier versions yet</h2>
          <p>Marginalia keeps a snapshot of a note as it was before each stretch of editing, at most one every five minutes. Edit this note and come back.</p>
        </div>
      ) : (
        <div className="history">
          <ul className="history-list" aria-label="Earlier versions">
            {versions.map((v) => (
              <li key={v.id}>
                <button type="button" className={`history-item${v.id === sel ? ' active' : ''}`} aria-pressed={v.id === sel} onClick={() => setSel(v.id)}>
                  <strong>{formatFull(v.savedAt)}</strong>
                  <span>{wordCount(v.text)} words</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="history-pane">
            <p className="field-hint" id="history-legend">Compared with the note now. <span className="diff-key add">+ comes back</span> <span className="diff-key del">− is removed</span> when you restore.</p>
            {changes === 0 ? <p className="muted">This version is the same as the note now.</p> : (
              <pre className="diff" tabIndex={0} aria-labelledby="history-legend" aria-label="Changes if restored">
                {diff.map((d, i) => d.kind === 'same' && d.text === '' ? null : (
                  <div key={i} className={`diff-line ${d.kind}`}>
                    <span className="diff-mark" aria-hidden="true">{d.kind === 'add' ? '+' : d.kind === 'del' ? '−' : ' '}</span>
                    {d.kind !== 'same' && <span className="sr-only">{d.kind === 'add' ? 'Comes back: ' : 'Removed: '}</span>}
                    <span>{d.text || ' '}</span>
                  </div>
                ))}
              </pre>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
