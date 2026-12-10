import { Suspense, lazy, useMemo, useState } from 'react';
import { useStore } from '../../state/store';
import { toggleLecture, editorCommand, openDialog } from '../../state/actions';
import { pauseRecording, resumeRecording } from '../../state/recording';
import { formatClock } from '../../domain/audio';
import { Icon } from '../../ui/Icon';
import type { Note } from '../../domain/types';

const PdfReader = lazy(() => import('./PdfDialog').then((m) => ({ default: m.PdfReader })));

/** Lecture mode's side pane: the slides or reading (a PDF from the note), the recorder, and the note's recordings. */
export function LecturePane({ note }: { note: Note }) {
  const files = useStore((s) => s.files);
  const rec = useStore((s) => (s.recording?.noteId === note.id ? s.recording : null));
  const mine = useMemo(() => Object.values(files).filter((f) => f.noteId === note.id), [files, note.id]);
  const pdfs = mine.filter((f) => f.kind === 'pdf'); const audio = mine.filter((f) => f.kind === 'audio').sort((a, b) => a.createdAt - b.createdAt);
  const [pick, setPick] = useState<string | null>(null);
  const pdf = pdfs.find((p) => p.id === pick) ?? pdfs[0];
  return (
    <aside className="lecture-pane" aria-label="Lecture materials">
      <div className="lecture-head">
        <h2>Lecture mode</h2>
        <button type="button" className="btn btn-sm" onClick={() => toggleLecture(false)}>Close lecture mode</button>
      </div>
      <section aria-label="Recorder" className="lecture-rec">
        {rec ? (
          <>
            <span className="rec-dot live" aria-hidden="true" /><strong>{formatClock(rec.seconds)}</strong>
            <button type="button" className="btn btn-sm" onClick={() => (rec.state === 'recording' ? pauseRecording() : resumeRecording())}>{rec.state === 'recording' ? 'Pause' : 'Resume'}</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => editorCommand('record-stop')}>Stop and save</button>
          </>
        ) : <button type="button" className="btn btn-primary" onClick={() => editorCommand('record')}><Icon name="rec" size={16} /> Record this lecture</button>}
      </section>
      <section aria-label="Recordings">
        <h3 className="pdf-h">Recordings ({audio.length})</h3>
        {audio.length === 0 ? <p className="muted">Press record, then type as the lecture goes. Each line you type gets a play button that jumps back to that moment.</p> : (
          <ul className="lecture-audio">{audio.map((a) => (
            <li key={a.id}><span className="attach-name">{a.name}</span><span className="attach-size">{a.duration ? formatClock(a.duration) : ''}</span>
              <button type="button" className="link-btn" onClick={() => openDialog({ kind: 'audio', fileId: a.id })}>Open{a.segments?.length ? ' with transcript' : ''}</button></li>
          ))}</ul>
        )}
      </section>
      <section aria-label="Slides or reading" className="lecture-slides">
        <h3 className="pdf-h">Slides or reading</h3>
        {pdfs.length === 0 ? <p className="muted">Attach the lecture’s PDF to this note (Attach file) and it will show here beside your notes.</p> : (
          <>
            {pdfs.length > 1 && <label className="field"><span>Document</span><select className="input" value={pdf?.id} onChange={(e) => setPick(e.target.value)}>{pdfs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
            <Suspense fallback={<p className="muted" role="status">Opening PDF…</p>}>{pdf && <PdfReader key={pdf.id} fileId={pdf.id} embedded />}</Suspense>
          </>
        )}
      </section>
    </aside>
  );
}
