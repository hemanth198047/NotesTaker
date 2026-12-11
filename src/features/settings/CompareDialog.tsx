import { useMemo } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, resolveConflict } from '../../state/actions';
import { diffLines } from '../../domain/versions';
import { displayTitle } from '../../domain/notes';

/** Two versions of a note edited on two devices, side by side (F06). Nothing is lost whichever you choose: the copy goes to Trash. */
export function CompareDialog({ origId, copyId }: { origId: string; copyId: string }) {
  const a = useStore((s) => s.notes[origId]); const b = useStore((s) => s.notes[copyId]);
  const rows = useMemo(() => (a && b ? diffLines(a.text, b.text) : []), [a, b]);
  if (!a || !b || b.state === 'trashed') return <Dialog title="Compare versions" onClose={closeDialog}><p>These two versions are no longer both here, so there is nothing to compare.</p></Dialog>;
  const locked = !!a.lock || !!b.lock; const same = rows.every((r) => r.kind === 'same');
  const done = (how: 'mine' | 'theirs' | 'add-lines') => { if (resolveConflict(origId, copyId, how)) closeDialog(); };
  return (
    <Dialog title={`Compare: ${displayTitle(a)}`} size="lg" onClose={closeDialog}>
      <p className="muted">Left is this device's version. Right is the one from the other device. Pick what to keep; the version you do not keep goes to Trash and can be restored.</p>
      {locked ? <p className="error" role="alert">One of these notes is locked, so it cannot be compared here. Unlock it first.</p> : same ? <p className="muted">The text is identical (only other details differ).</p> : (
        <div className="cmp" role="region" aria-label="The two versions side by side" tabIndex={0}>
          <table className="cmp-table">
            <thead><tr><th scope="col">This device</th><th scope="col">Other device</th></tr></thead>
            <tbody>
              {rows.filter((r) => !(r.kind === 'same' && r.text === '')).map((r, i) => (
                <tr key={i} className={r.kind}>
                  <td>{r.kind !== 'add' ? <>{r.kind === 'del' && <span className="sr-only">Only here: </span>}{r.text || ' '}</> : null}</td>
                  <td>{r.kind !== 'del' ? <>{r.kind === 'add' && <span className="sr-only">Only here: </span>}{r.text || ' '}</> : null}</td>
                </tr>))}
            </tbody>
          </table>
        </div>)}
      <div className="media-actions">
        <button type="button" className="btn btn-primary" disabled={locked} onClick={() => done('mine')}>Keep this device's version</button>
        <button type="button" className="btn" disabled={locked} onClick={() => done('theirs')}>Use the other device's version</button>
        <button type="button" className="btn" disabled={locked || same} onClick={() => done('add-lines')}>Keep mine and add the other's extra lines</button>
        <button type="button" className="btn btn-quiet" onClick={closeDialog}>Decide later</button>
      </div>
    </Dialog>
  );
}
