import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, downloadFile, removeFile, replaceFileBlob } from '../../state/actions';
import type { Stroke } from '../../domain/files';
import { InkSurface } from './InkSurface';

/** A handwritten page. Strokes are saved as you write; the page picture shown in the note is redrawn from them. */
export function SketchDialog({ fileId }: { fileId: string }) {
  const meta = useStore((s) => s.files[fileId]);
  const latest = useRef<Stroke[] | null>(null);
  const timer = useRef<number | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving'>('saved');
  const w = meta?.w ?? 1600; const h = meta?.h ?? 1000;

  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const strokes = latest.current; if (!strokes) return;
    latest.current = null; setSaving('saving');
    const { renderSketch } = await import('../../media/sketch');
    await replaceFileBlob(fileId, await renderSketch(strokes, w, h), { ink: strokes });
    setSaving('saved');
  };
  useEffect(() => () => { void flush(); /* leaving by any route keeps what was written */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!meta) return <Dialog title="Handwritten page" onClose={closeDialog}><p>This page is no longer stored on this device.</p></Dialog>;

  return (
    <Dialog title={meta.name} size="lg" onClose={() => { void flush().then(closeDialog); }}>
      <div className="media-dialog">
        <InkSurface key={fileId} initial={meta.ink ?? []} aspect={w / h} label="Handwriting page"
          onChange={(next) => { latest.current = next; setSaving('saving'); if (timer.current) clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 700); }} />
        <p className="muted" role="status">{saving === 'saving' ? 'Saving…' : 'Saved on this device.'}</p>
        <div className="media-actions">
          <button type="button" className="btn btn-primary" onClick={() => { void flush().then(closeDialog); }}>Done</button>
          <button type="button" className="btn" onClick={() => { void flush().then(() => downloadFile(fileId)); }}>Download as picture</button>
          <button type="button" className="btn btn-danger" onClick={() => { latest.current = null; void removeFile(fileId); closeDialog(); }}>Delete page</button>
        </div>
      </div>
    </Dialog>
  );
}
