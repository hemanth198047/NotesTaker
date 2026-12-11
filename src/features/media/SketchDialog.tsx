import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { ai, closeDialog, downloadFile, fileBlob, removeFile, replaceFileBlob, toast, tools, updateFile } from '../../state/actions';
import { recognize } from '../../media/ocr';
import type { Stroke } from '../../domain/files';
import { InkSurface } from './InkSurface';

/** A handwritten page. Strokes are saved as you write; the page picture shown in the note is redrawn from them. */
export function SketchDialog({ fileId }: { fileId: string }) {
  const meta = useStore((s) => s.files[fileId]);
  const latest = useRef<Stroke[] | null>(null);
  const timer = useRef<number | null>(null);
  const [saving, setSaving] = useState<'saved' | 'saving'>('saved');
  const [reading, setReading] = useState<number | null>(null); const [text, setText] = useState<string | null>(null); const [err, setErr] = useState('');
  const w = meta?.w ?? 1600; const h = meta?.h ?? 1000;

  const flush = async () => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    const strokes = latest.current; if (!strokes) return;
    latest.current = null; setSaving('saving');
    const { renderSketch } = await import('../../media/sketch');
    await replaceFileBlob(fileId, await renderSketch(strokes, w, h), { ink: strokes });
    setSaving('saved');
  };
  const read = async () => {
    setErr(''); setText(null); setReading(0);
    try {
      await flush(); const blob = await fileBlob(fileId); if (!blob) throw new Error('the page picture is missing');
      const t = await recognize(blob, (f) => setReading(f)); setText(t);
      if (!t.trim()) setErr('No text was recognised. Neat, separate, printed-style letters work best; joined-up writing usually does not.');
    } catch (e) { setErr(`Could not read the writing: ${e instanceof Error ? e.message : 'unknown error'}. The reading engine is downloaded the first time, so connect once and try again.`); }
    finally { setReading(null); }
  };
  const account = useStore((s) => s.sync.account); const [aiOn, setAiOn] = useState(false);
  useEffect(() => { if (account) ai.status().then((s) => setAiOn(!!s.on), () => setAiOn(false)); else setAiOn(false); }, [account]);
  const readAi = async () => {
    setErr(''); setText(null);
    if (!window.confirm('Send a picture of this page to the AI service your server uses, to read the writing? Only this page is sent, once.')) return;
    setReading(0);
    try {
      await flush(); const blob = await fileBlob(fileId); if (!blob) throw new Error('the page picture is missing');
      if (blob.size > 1_300_000) throw new Error('this page is too large to send');
      const image = await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('could not read the picture')); r.readAsDataURL(blob); });
      if (!(await ai.consented())) await ai.consent();
      const out = (await ai.run({ task: 'handwriting', image })).text?.trim() ?? '';
      if (!out || out === 'NONE') setErr('The AI service could not find any writing on this page.'); else setText(out);
    } catch (e) { setErr(`Could not read the writing: ${e instanceof Error ? e.message : 'unknown error'}.`); }
    finally { setReading(null); }
  };
  useEffect(() => () => { void flush(); /* leaving by any route keeps what was written */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!meta) return <Dialog title="Handwritten page" onClose={closeDialog}><p>This page is no longer stored on this device.</p></Dialog>;

  return (
    <Dialog title={meta.name} size="lg" onClose={() => { void flush().then(closeDialog); }}>
      <div className="media-dialog">
        <InkSurface key={fileId} initial={meta.ink ?? []} aspect={w / h} label="Handwriting page"
          onChange={(next) => { latest.current = next; setSaving('saving'); if (timer.current) clearTimeout(timer.current); timer.current = window.setTimeout(() => void flush(), 700); }} />
        {err && <p className="error" role="alert">{err}</p>}
        {text?.trim() && (
          <div role="group" aria-label="Recognised handwriting">
            <label className="label" htmlFor="sk-text">Recognised text (fix it if needed)</label>
            <textarea id="sk-text" className="field" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
            <div className="media-actions">
              <button type="button" className="btn btn-secondary" onClick={() => { void updateFile(fileId, { text: text.trim() }); toast('Saved. Searching now finds this page by what you wrote.', 'success'); }}>Keep for search</button>
              <button type="button" className="btn btn-secondary" onClick={() => { tools.insert(meta.noteId, text.trim().split(/\n{2,}/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)); toast('Text added to the end of the note', 'success'); }}>{t('Add to the note')}</button>
            </div>
          </div>)}
        <p className="muted">“Read handwriting” works on this device and does best on neat printed letters. For joined-up writing or maths, “Read with the AI assistant” (shown when your server has one) sends a picture of this page to an AI service, after you agree.</p>
        <p className="muted" role="status">{saving === 'saving' ? 'Saving…' : 'Saved on this device.'}</p>
        <div className="media-actions">
          <button type="button" className="btn" disabled={reading !== null || !(meta.ink?.length || latest.current?.length)} onClick={() => void read()}>{reading !== null ? `Reading… ${Math.round(reading * 100)}%` : 'Read handwriting'}</button>
          {aiOn && <button type="button" className="btn" disabled={reading !== null || !(meta.ink?.length || latest.current?.length)} onClick={() => void readAi()}>Read with the AI assistant</button>}
          <button type="button" className="btn btn-primary" onClick={() => { void flush().then(closeDialog); }}>{t('Done')}</button>
          <button type="button" className="btn" onClick={() => { void flush().then(() => downloadFile(fileId)); }}>Download as picture</button>
          <button type="button" className="btn btn-danger" onClick={() => { latest.current = null; void removeFile(fileId); closeDialog(); }}>Delete page</button>
        </div>
      </div>
    </Dialog>
  );
}
