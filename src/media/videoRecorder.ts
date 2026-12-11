import { MAX_FILE_BYTES } from '../domain/files';

export const MAX_VIDEO_SECONDS = 300;
export const VIDEO_BITS = 1_000_000;
const MIMES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];

export function videoSupport(): { ok: true; mime: string } | { ok: false; why: string } {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return { ok: false, why: 'This browser cannot record video.' };
  if (!window.isSecureContext) return { ok: false, why: 'Recording needs a secure (https) connection.' };
  const mime = MIMES.find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } });
  return mime ? { ok: true, mime } : { ok: false, why: 'This browser has no video format it can record.' };
}
export async function openCamera(): Promise<MediaStream> {
  try { return await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) {
    const name = (e as DOMException)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new Error('Camera or microphone access was blocked. Allow it in the browser’s site settings and try again.');
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new Error('No camera was found.');
    throw new Error('The camera could not be opened. Another app may be using it.');
  }
}
export interface VideoDone { blob: Blob; mime: string; seconds: number; reason: 'stopped' | 'size' | 'time' }
/** Records an open stream until stopped, 5 minutes, or the file size limit, whichever comes first. */
export function startRecording(stream: MediaStream, mime: string, tick: (seconds: number) => void): { stop: () => void; done: Promise<VideoDone> } {
  const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: VIDEO_BITS, audioBitsPerSecond: 64_000 });
  const chunks: Blob[] = []; let size = 0; let reason: VideoDone['reason'] = 'stopped'; const t0 = performance.now();
  let finish: (v: VideoDone) => void; const done = new Promise<VideoDone>((r) => { finish = r; });
  const stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  rec.ondataavailable = (e) => { if (!e.data.size) return; chunks.push(e.data); size += e.data.size; if (size >= MAX_FILE_BYTES * 0.9) { reason = 'size'; stop(); } };
  const timer = window.setInterval(() => { const s = (performance.now() - t0) / 1000; tick(s); if (s >= MAX_VIDEO_SECONDS) { reason = 'time'; stop(); } }, 400);
  rec.onstop = () => { clearInterval(timer); finish({ blob: new Blob(chunks, { type: mime.split(';')[0] }), mime: mime.split(';')[0], seconds: (performance.now() - t0) / 1000, reason }); };
  rec.onerror = () => stop();
  rec.start(1000);
  return { stop, done };
}
