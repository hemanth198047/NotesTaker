import { useEffect, useRef, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { addFiles, closeDialog, downloadFile, fileUrl, removeFile, toast } from '../../state/actions';
import { formatClock } from '../../domain/audio';
import { MAX_VIDEO_SECONDS, openCamera, startRecording, videoSupport, type VideoDone } from '../../media/videoRecorder';

/** Record a short video with the camera and keep it in the note (E07). Nothing leaves the device. */
export function VideoRecordDialog({ noteId }: { noteId: string }) {
  const sup = videoSupport();
  const [stream, setStream] = useState<MediaStream | null>(null); const [err, setErr] = useState(''); const [secs, setSecs] = useState(0);
  const [rec, setRec] = useState<ReturnType<typeof startRecording> | null>(null); const [out, setOut] = useState<VideoDone | null>(null); const [url, setUrl] = useState('');
  const live = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  useEffect(() => { if (live.current) live.current.srcObject = stream; streamRef.current = stream; }, [stream]);
  useEffect(() => () => { streamRef.current?.getTracks().forEach((t) => t.stop()); }, []);
  useEffect(() => { if (!out) { setUrl(''); return; } const u = URL.createObjectURL(out.blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [out]);
  if (!sup.ok) return <Dialog title="Record a video" onClose={closeDialog}><p>{sup.why}</p></Dialog>;
  const open = async () => { setErr(''); try { setStream(await openCamera()); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not open the camera.'); } };
  const begin = () => { if (!stream) return; const r = startRecording(stream, sup.mime, setSecs); setRec(r); void r.done.then((d) => { setOut(d); setRec(null); stream.getTracks().forEach((t) => t.stop()); setStream(null); if (d.reason !== 'stopped') toast(d.reason === 'size' ? 'Stopped: the file reached its size limit.' : 'Stopped at the 5 minute limit.', 'info'); }); };
  const save = async () => {
    if (!out) return;
    const ext = out.mime === 'video/mp4' ? 'mp4' : 'webm';
    const metas = await addFiles(noteId, [new File([out.blob], `Video ${new Date().toISOString().replace(/[\\/:,]/g, '-')}.${ext}`, { type: out.mime })]);
    if (metas[0]) { window.dispatchEvent(new CustomEvent('marginalia:insert-attach', { detail: { noteId, fileId: metas[0].id, name: metas[0].name, size: metas[0].size } })); toast('Video added to the note', 'success'); closeDialog(); }
  };
  return (
    <Dialog title="Record a video" size="lg" onClose={closeDialog}>
      <div className="media-dialog">
        {!out && <video ref={live} className="vid" autoPlay muted playsInline aria-label="Camera preview" />}
        {out && url && <video className="vid" src={url} controls aria-label="Your recording" />}
        <p className="muted" role="status">{rec ? `Recording ${formatClock(secs)} of ${formatClock(MAX_VIDEO_SECONDS)}` : out ? `Recorded ${formatClock(out.seconds)}, ${(out.blob.size / 1048576).toFixed(1)} MB.` : stream ? 'Camera is on. Nothing is recorded yet.' : 'The camera and microphone are used only while this window is open. The video stays on this device (and syncs with the note if you sync).'}</p>
        {err && <p className="error" role="alert">{err}</p>}
        <div className="media-actions">
          {!stream && !out && <button type="button" className="btn btn-primary" onClick={() => void open()}>Turn on camera</button>}
          {stream && !rec && <button type="button" className="btn btn-primary" onClick={begin}>Start recording</button>}
          {rec && <button type="button" className="btn btn-danger" onClick={() => rec.stop()}>{t('Stop')}</button>}
          {out && <button type="button" className="btn btn-primary" onClick={() => void save()}>{t('Add to the note')}</button>}
          {out && <button type="button" className="btn" onClick={() => setOut(null)}>Record again</button>}
        </div>
      </div>
    </Dialog>
  );
}

/** Play a video kept in a note. */
export function VideoPlayDialog({ fileId }: { fileId: string }) {
  const meta = useStore((s) => s.files[fileId]); const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { let on = true; void fileUrl(fileId).then((u) => { if (on) setUrl(u); }); return () => { on = false; }; }, [fileId]);
  if (!meta) return <Dialog title="Video" onClose={closeDialog}><p>This video is no longer stored on this device.</p></Dialog>;
  return (
    <Dialog title={meta.name} size="lg" onClose={closeDialog}>
      <div className="media-dialog">
        {url ? <video className="vid" src={url} controls preload="metadata" aria-label={`Play ${meta.name}`} /> : <p className="muted">{t('Loading…')}</p>}
        <div className="media-actions">
          <button type="button" className="btn" onClick={() => void downloadFile(fileId)}>{t('Download')}</button>
          <button type="button" className="btn btn-danger" onClick={() => { void removeFile(fileId); closeDialog(); }}>Delete video</button>
        </div>
      </div>
    </Dialog>
  );
}
