import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { closeDialog, downloadFile, editorCommand, fileUrl, removeFile, setSpeechOk, toast } from '../../state/actions';
import { formatClock, segmentAt } from '../../domain/audio';
import { speechSupported } from '../../media/speech';

/** One recording: play it, jump to a moment, and read what was typed and said at each point. */
export function AudioDialog({ fileId }: { fileId: string }) {
  const meta = useStore((s) => s.files[fileId]);
  const [url, setUrl] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const el = useRef<HTMLAudioElement>(null);
  useEffect(() => { let live = true; void fileUrl(fileId).then((u) => { if (live) setUrl(u); }); return () => { live = false; }; }, [fileId]);
  if (!meta) return <Dialog title="Recording" onClose={closeDialog}><p>This recording is no longer stored on this device.</p></Dialog>;
  const segs = meta.segments ?? []; const marks = meta.marks ?? [];
  const jump = (t: number) => { if (el.current) { el.current.currentTime = t; void el.current.play().catch(() => undefined); } };
  const cur = segmentAt(segs, now);
  return (
    <Dialog title={meta.name} size="lg" onClose={closeDialog}>
      <div className="media-dialog">
        {url ? <audio ref={el} src={url} controls preload="metadata" aria-label={`Play ${meta.name}`} onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)} className="audio-big" /> : <p className="muted" role="status">{t('Loading…')}</p>}
        <p className="muted">{meta.duration ? `Length ${formatClock(meta.duration)}. ` : ''}Saved on this device only.</p>
        <section aria-label="Typed while recording">
          <h3 className="pdf-h">Typed while recording ({marks.length})</h3>
          {marks.length === 0 ? <p className="muted">Nothing was typed while this was recorded. Next time, type notes during a recording and each line will get a play button.</p> : (
            <ul className="pdf-hls">{marks.map((m, i) => <li key={i}><button type="button" className="link-btn" onClick={() => jump(m.t)}>Play from {formatClock(m.t)}</button><span className="pdf-quote">{m.quote}</span></li>)}</ul>
          )}
        </section>
        <section aria-label="Transcript">
          <h3 className="pdf-h">Transcript ({segs.length})</h3>
          {segs.length === 0 ? <p className="muted">{speechSupported() ? 'This recording has no transcript. Transcription runs live while recording, when speech recognition is allowed in Settings.' : 'This browser has no speech recognition, so recordings are not transcribed.'}</p> : (
            <ul className="pdf-hls transcript">{segs.map((s, i) => <li key={i} className={i === cur ? 'now' : ''}><button type="button" className="link-btn" onClick={() => jump(s.t)}>{formatClock(s.t)}</button><span className="pdf-quote">{s.text}</span></li>)}</ul>
          )}
        </section>
        <div className="media-actions">
          {segs.length > 0 && <button type="button" className="btn btn-primary" onClick={() => { window.dispatchEvent(new CustomEvent('marginalia:insert-text', { detail: { noteId: meta.noteId, afterFile: fileId, paragraphs: segs.map((s) => s.text), quote: true } })); closeDialog(); }}>Insert transcript into note</button>}
          {segs.length > 0 && <button type="button" className="btn" onClick={() => void navigator.clipboard?.writeText(segs.map((s) => `[${formatClock(s.t)}] ${s.text}`).join('\n')).then(() => toast('Copied.', 'success'))}>Copy transcript</button>}
          <button type="button" className="btn" onClick={() => void downloadFile(fileId)}>Download audio</button>
          <button type="button" className="btn btn-danger" onClick={() => { void removeFile(fileId); closeDialog(); }}>Delete recording</button>
        </div>
      </div>
    </Dialog>
  );
}

/** Asked once before any speech feature: in Chrome and Edge the audio is sent to the browser maker for recognition. */
export function SpeechConsentDialog({ then }: { then: 'dictate' | 'record' }) {
  const go = (name: 'dictate' | 'record' | 'record-plain') => { closeDialog(); setTimeout(() => editorCommand(name), 60); };
  return (
    <Dialog title="Turn on speech recognition?" size="sm" onClose={closeDialog}
      footer={<>
        {then === 'record' && <button type="button" className="btn" onClick={() => go('record-plain')}>Record without transcript</button>}
        <button type="button" className="btn" onClick={closeDialog}>{t('Not now')}</button>
        <button type="button" className="btn btn-primary" data-autofocus onClick={() => { setSpeechOk(true); go(then); }}>Allow speech recognition</button>
      </>}>
      <p>Dictation and transcripts use your browser’s speech recognition. <strong>In Chrome and Edge, the audio is sent to Google or Microsoft to be turned into text.</strong> Safari may also use Apple’s servers. Marginalia itself sends nothing.</p>
      <p className="muted">The recording file stays on this device either way. You can turn this off again in Settings → Privacy.</p>
    </Dialog>
  );
}
