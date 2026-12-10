import { MAX_RECORDING_SECONDS, pickRecorderMime } from '../domain/audio';
import { MAX_FILE_BYTES } from '../domain/files';

export type RecorderState = 'idle' | 'recording' | 'paused';
export interface Finished { blob: Blob; mime: string; seconds: number; reason: 'stopped' | 'size' | 'time' }

export function recordingSupport(): { ok: true } | { ok: false; why: string } {
  if (typeof window === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') return { ok: false, why: 'This browser cannot record audio.' };
  if (!window.isSecureContext) return { ok: false, why: 'Recording needs a secure (https) connection.' };
  if (!pickRecorderMime((m) => MediaRecorder.isTypeSupported(m))) return { ok: false, why: 'This browser has no audio format it can record.' };
  return { ok: true };
}

/** Records the microphone. One at a time. Time is counted from the recorder's own clock so pauses are not included. */
export class Recorder {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private size = 0;
  private startedAt = 0;
  private banked = 0;
  private mime = '';
  private done: ((f: Finished) => void) | null = null;
  private reason: Finished['reason'] = 'stopped';
  private timer = 0;
  state: RecorderState = 'idle';

  constructor(private onChange: () => void, private now: () => number = () => performance.now()) {}

  seconds(): number { return this.banked + (this.state === 'recording' ? (this.now() - this.startedAt) / 1000 : 0); }

  async start(): Promise<void> {
    const sup = recordingSupport();
    if (!sup.ok) throw new Error(sup.why);
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const name = (e as DOMException)?.name;
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new Error('Microphone access was blocked. Allow it in the browser’s site settings and try again.');
      if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new Error('No microphone was found.');
      throw new Error('The microphone could not be opened. Another app may be using it.');
    }
    this.mime = pickRecorderMime((m) => MediaRecorder.isTypeSupported(m))!;
    this.chunks = []; this.size = 0; this.banked = 0; this.reason = 'stopped';
    this.rec = new MediaRecorder(this.stream, { mimeType: this.mime });
    this.rec.ondataavailable = (e) => {
      if (!e.data.size) return;
      this.chunks.push(e.data); this.size += e.data.size;
      if (this.size >= MAX_FILE_BYTES * 0.98) { this.reason = 'size'; this.stop(); }
    };
    this.rec.onstop = () => this.finish();
    this.rec.onerror = () => { this.reason = 'stopped'; this.stop(); };
    this.rec.start(1000);
    this.startedAt = this.now(); this.state = 'recording';
    this.timer = window.setInterval(() => { if (this.seconds() >= MAX_RECORDING_SECONDS) { this.reason = 'time'; this.stop(); } else this.onChange(); }, 500);
    this.onChange();
  }

  pause() { if (this.state !== 'recording' || !this.rec) return; this.banked = this.seconds(); this.rec.pause(); this.state = 'paused'; this.onChange(); }
  resume() { if (this.state !== 'paused' || !this.rec) return; this.startedAt = this.now(); this.rec.resume(); this.state = 'recording'; this.onChange(); }

  /** Stops and resolves with the finished recording. */
  stop(): Promise<Finished> {
    return new Promise((resolve) => {
      if (!this.rec || this.state === 'idle') return;
      this.banked = this.seconds();
      const prev = this.done;
      this.done = (f) => { prev?.(f); resolve(f); };
      this.state = 'idle';
      try { if (this.rec.state !== 'inactive') this.rec.stop(); else this.finish(); } catch { this.finish(); }
    });
  }

  private finish() {
    clearInterval(this.timer);
    this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null;
    const out: Finished = { blob: new Blob(this.chunks, { type: this.mime }), mime: this.mime, seconds: this.banked, reason: this.reason };
    this.rec = null; this.chunks = []; this.state = 'idle';
    const d = this.done; this.done = null; d?.(out);
    this.onChange();
  }

  /** Drops the recording without keeping anything. */
  discard() { this.done = null; if (this.rec && this.rec.state !== 'inactive') { this.rec.onstop = null; try { this.rec.stop(); } catch { /* already stopped */ } } clearInterval(this.timer); this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; this.rec = null; this.chunks = []; this.state = 'idle'; this.onChange(); }
}
