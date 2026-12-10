import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, downloadFile, fileBlob, fileUrl, toast, updateFile, removeFile } from '../../state/actions';
import { INK_COLORS, rectFromPoints, type Occlusion, type Stroke } from '../../domain/files';
import { recognize } from '../../media/ocr';

type Mode = 'view' | 'ink' | 'occlusion' | 'text';
const MODES: { id: Mode; label: string }[] = [
  { id: 'view', label: 'Picture' }, { id: 'ink', label: 'Draw' }, { id: 'occlusion', label: 'Hide labels' }, { id: 'text', label: 'Read text' },
];
const uid = () => Math.random().toString(36).slice(2, 10);

/** Looks at one picture: annotate it with a pen, mark labels to hide for flashcards, or read the text inside it. */
export function ImageDialog({ fileId }: { fileId: string }) {
  const meta = useStore((s) => s.files[fileId]);
  const [url, setUrl] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [color, setColor] = useState(INK_COLORS[0]);
  const [draft, setDraft] = useState<Stroke | null>(null);
  const [box, setBox] = useState<{ a: [number, number]; b: [number, number] } | null>(null);
  const [alt, setAlt] = useState('');
  const [ocrText, setOcrText] = useState(meta?.text ?? '');
  const [progress, setProgress] = useState<number | null>(null);
  const [ocrError, setOcrError] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => { let live = true; void fileUrl(fileId).then((u) => { if (live) setUrl(u); }); return () => { live = false; }; }, [fileId]);

  const ink = meta?.ink ?? [];
  const occ = meta?.occlusions ?? [];
  const pt = (e: React.PointerEvent): [number, number] => {
    const r = stage.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  };
  // Pointer events can arrive faster than React re-renders, so the live gesture is kept in refs and mirrored to state for drawing.
  const draftRef = useRef<Stroke | null>(null);
  const boxRef = useRef<{ a: [number, number]; b: [number, number] } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (mode !== 'ink' && mode !== 'occlusion') return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const p = pt(e);
    if (mode === 'ink') { draftRef.current = { color, width: 0.006, points: [p] }; setDraft(draftRef.current); }
    else { boxRef.current = { a: p, b: p }; setBox(boxRef.current); }
  };
  const move = (e: React.PointerEvent) => {
    const p = pt(e);
    if (draftRef.current) { draftRef.current = { ...draftRef.current, points: [...draftRef.current.points, p] }; setDraft(draftRef.current); }
    else if (boxRef.current) { boxRef.current = { ...boxRef.current, b: p }; setBox(boxRef.current); }
  };
  const up = () => {
    const d = draftRef.current; const bx = boxRef.current;
    draftRef.current = null; boxRef.current = null; setDraft(null); setBox(null);
    if (d && d.points.length > 1) void updateFile(fileId, { ink: [...ink, d].slice(-500) });
    if (bx) {
      const rect = rectFromPoints(bx.a, bx.b);
      if (rect.w > 0.02 && rect.h > 0.02) void updateFile(fileId, { occlusions: [...occ, { id: uid(), rect } as Occlusion].slice(0, 60) });
    }
  };
  const addAtKey = (e: React.KeyboardEvent) => {
    // Keyboard route for the hide-label tool: Enter adds a centred box that can then be removed from the list.
    if (mode === 'occlusion' && e.key === 'Enter') { e.preventDefault(); void updateFile(fileId, { occlusions: [...occ, { id: uid(), rect: { x: 0.35, y: 0.4, w: 0.3, h: 0.15 } }].slice(0, 60) }); }
  };

  const runOcr = async () => {
    if (!meta) return;
    setProgress(0); setOcrError('');
    try {
      const blob = await fileBlob(fileId);
      if (!blob) throw new Error('the picture is missing');
      const text = await recognize(blob, (f) => { if (alive.current) setProgress(f); });
      if (!alive.current) return;
      setOcrText(text);
      if (!text.trim()) setOcrError('No readable text was found in this picture.');
    } catch (err) {
      if (alive.current) setOcrError(`Could not read the text: ${err instanceof Error ? err.message : 'unknown error'}. The reading engine is downloaded the first time, so connect once and try again.`);
    } finally { if (alive.current) setProgress(null); }
  };
  const lines = useMemo(() => ocrText.split(/\n{2,}/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean), [ocrText]);

  if (!meta) return <Dialog title="Picture" onClose={closeDialog}><p>This picture is no longer stored on this device.</p></Dialog>;
  const stroke = (s: Stroke, i: number | string) => <polyline key={i} points={s.points.map((p) => `${p[0] * 1000},${p[1] * 1000}`).join(' ')} fill="none" stroke={s.color} strokeWidth={s.width * 1000} strokeLinecap="round" strokeLinejoin="round" vectorEffect="none" />;
  const ar = meta.w && meta.h ? `${meta.w} / ${meta.h}` : undefined;

  return (
    <Dialog title={meta.name} size="lg" onClose={closeDialog}>
      <div className="media-dialog">
        <div className="seg" role="tablist" aria-label="What to do with this picture">
          {MODES.map((m) => <button key={m.id} type="button" role="tab" aria-selected={mode === m.id} className={`seg-btn${mode === m.id ? ' on' : ''}`} onClick={() => setMode(m.id)}>{m.label}</button>)}
        </div>
        <div role="group" className={`img-stage mode-${mode}`} ref={stage} style={{ aspectRatio: ar }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={addAtKey} tabIndex={mode === 'occlusion' ? 0 : -1} aria-label={mode === 'occlusion' ? 'Picture. Press Enter to add a hidden box, or drag to draw one.' : 'Picture'}>
          {url ? <img src={url} alt={alt || meta.name} draggable={false} /> : <div className="occ-loading">Loading picture…</div>}
          <svg className="img-ink-layer" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
            {ink.map(stroke)}{draft && stroke(draft, 'draft')}
          </svg>
          {(mode === 'occlusion' || occ.length > 0) && occ.map((o, i) => (
            <span key={o.id} className="occ-box occ-edit" style={{ left: `${o.rect.x * 100}%`, top: `${o.rect.y * 100}%`, width: `${o.rect.w * 100}%`, height: `${o.rect.h * 100}%` }}>{i + 1}</span>
          ))}
          {box && <span className="occ-box occ-edit" style={{ left: `${rectFromPoints(box.a, box.b).x * 100}%`, top: `${rectFromPoints(box.a, box.b).y * 100}%`, width: `${rectFromPoints(box.a, box.b).w * 100}%`, height: `${rectFromPoints(box.a, box.b).h * 100}%` }} />}
        </div>

        {mode === 'view' && (
          <div className="media-panel">
            <label className="field"><span>Description for screen readers</span>
              <input className="input" value={alt} maxLength={500} onChange={(e) => setAlt(e.target.value)} placeholder="Describe what the picture shows" />
            </label>
            <div className="media-actions">
              <button type="button" className="btn btn-primary" onClick={() => { window.dispatchEvent(new CustomEvent('marginalia:set-alt', { detail: { noteId: meta.noteId, fileId, alt } })); toast('Description saved with the picture.', 'success'); }}>Save description</button>
              <button type="button" className="btn" onClick={() => void downloadFile(fileId)}>Download</button>
              <button type="button" className="btn btn-danger" onClick={() => { void removeFile(fileId); closeDialog(); }}>Delete picture</button>
            </div>
          </div>
        )}
        {mode === 'ink' && (
          <div className="media-panel">
            <div className="ink-colors" role="group" aria-label="Pen colour">
              {INK_COLORS.map((c) => <button key={c} type="button" className={`swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={`Pen ${c}`} aria-pressed={c === color} onClick={() => setColor(c)} />)}
            </div>
            <p className="muted">Draw on the picture with a mouse, finger or stylus. The original picture is not changed; drawings are stored beside it.</p>
            <div className="media-actions">
              <button type="button" className="btn" disabled={!ink.length} onClick={() => { void updateFile(fileId, { ink: ink.slice(0, -1) }); if (ink.length <= 1) stage.current?.focus(); }}>Undo stroke</button>
              <button type="button" className="btn" disabled={!ink.length} onClick={() => { void updateFile(fileId, { ink: [] }); stage.current?.focus(); }}>Clear drawing</button>
            </div>
          </div>
        )}
        {mode === 'occlusion' && (
          <div className="media-panel">
            <p className="muted">Drag boxes over labels you want to learn. Each box becomes a flashcard: one box is hidden while the others stay visible. {occ.length} box{occ.length === 1 ? '' : 'es'} marked.</p>
            <ul className="occ-list">
              {occ.map((o, i) => <li key={o.id}>Box {i + 1} <button type="button" className="link-btn" onClick={() => { void updateFile(fileId, { occlusions: occ.filter((x) => x.id !== o.id) }); stage.current?.focus(); }}>Remove box {i + 1}</button></li>)}
            </ul>
          </div>
        )}
        {mode === 'text' && (
          <div className="media-panel">
            <p className="muted">Reads printed or typed text in the picture, on this device. English only. The first time, the reading engine (about 15 MB) is downloaded and kept for offline use.</p>
            <div className="media-actions">
              <button type="button" className="btn btn-primary" disabled={progress !== null || !url} onClick={() => void runOcr()}><Icon name="textScan" size={16} /> {progress !== null ? 'Reading…' : ocrText ? 'Read again' : 'Read text'}</button>
              {progress !== null && <progress value={progress} max={1} aria-label="Reading progress" />}
            </div>
            {ocrError && <p className="field-error" role="alert">{ocrError}</p>}
            {ocrText && (
              <>
                <label className="field"><span>Text found (you can fix mistakes)</span>
                  <textarea className="input ocr-text" rows={6} value={ocrText} onChange={(e) => setOcrText(e.target.value)} />
                </label>
                <div className="media-actions">
                  <button type="button" className="btn" onClick={() => { void updateFile(fileId, { text: ocrText }); toast('Text saved. It is now searchable.', 'success'); }}>Save for search</button>
                  <button type="button" className="btn btn-primary" onClick={() => { void updateFile(fileId, { text: ocrText }); window.dispatchEvent(new CustomEvent('marginalia:insert-text', { detail: { noteId: meta.noteId, afterFile: fileId, paragraphs: lines } })); closeDialog(); }}>Insert into note</button>
                  <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(ocrText).then(() => toast('Copied.', 'success'))}>Copy</button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
