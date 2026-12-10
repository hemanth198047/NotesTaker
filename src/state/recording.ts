import type { PMNode } from '../domain/types';
import { Recorder, recordingSupport } from '../media/recorder';
import { listen, speechSupported } from '../media/speech';
import { addSegment, finishMarks, noteBlockTyped, transcriptText } from '../domain/audio';
import type { FileMeta, Segment } from '../domain/files';
import { store } from './store';
import { openDialog, saveAudio, toast } from './actions';

/** One recording at a time. It lives here, not in the editor, so it survives the editor being redrawn. */
let recorder: Recorder | null = null;
let marks = new Map<number, number>();
let segments: Segment[] = [];
let speech: { stop: () => void } | null = null;

const sync = () => {
  if (!recorder || recorder.state === 'idle') { store.set({ recording: null }); return; }
  const prev = store.get().recording;
  store.set({ recording: { noteId: prev?.noteId ?? '', state: recorder.state, seconds: recorder.seconds(), speech: prev?.speech ?? false, interim: prev?.interim ?? '', heard: prev?.heard ?? 0 } });
};

export async function startRecording(noteId: string, withSpeech: boolean): Promise<boolean> {
  if (recorder && recorder.state !== 'idle') { toast('A recording is already running.', 'info'); return false; }
  const sup = recordingSupport();
  if (!sup.ok) { toast(sup.why, 'error'); return false; }
  if (withSpeech && !store.get().prefs.speechOk) { openDialog({ kind: 'speechConsent', then: 'record' }); return false; }
  recorder = new Recorder(sync); marks = new Map(); segments = [];
  try { await recorder.start(); } catch (e) { recorder = null; toast(e instanceof Error ? e.message : 'Could not start recording.', 'error'); return false; }
  store.set({ recording: { noteId, state: 'recording', seconds: 0, speech: false, interim: '', heard: 0 } });
  if (withSpeech && speechSupported()) {
    speech = listen({
      onFinal: (t) => { segments = addSegment(segments, recorder?.seconds() ?? 0, t); const r = store.get().recording; if (r) store.set({ recording: { ...r, heard: segments.length, interim: '' } }); },
      onInterim: (t) => { const r = store.get().recording; if (r && r.interim !== t) store.set({ recording: { ...r, interim: t } }); },
      onError: (m) => toast(m, 'error'),
      onEnd: () => { speech = null; const r = store.get().recording; if (r) store.set({ recording: { ...r, speech: false, interim: '' } }); },
    });
    const r = store.get().recording; if (r) store.set({ recording: { ...r, speech: true } });
  } else if (withSpeech) toast('This browser has no speech recognition, so the recording will have no transcript.', 'info');
  return true;
}

export const pauseRecording = () => recorder?.pause();
export const resumeRecording = () => recorder?.resume();

/** Called by the editor when the person types in a block while recording. */
export function typedWhileRecording(noteId: string, blockIndex: number, text: string) {
  const r = store.get().recording;
  if (!recorder || !r || r.noteId !== noteId || recorder.state !== 'recording') return;
  noteBlockTyped(marks, blockIndex, text, recorder.seconds());
}

export const isRecording = () => !!recorder && recorder.state !== 'idle';

/** Stops, keeps the recording with its typing marks and transcript, and returns the stored file. */
export async function stopRecording(blocks: PMNode[]): Promise<FileMeta | null> {
  const r = store.get().recording;
  if (!recorder || !r) return null;
  speech?.stop(); speech = null;
  const done = await recorder.stop();
  recorder = null; store.set({ recording: null });
  if (done.blob.size === 0 || done.seconds < 0.5) { toast('That recording was empty, so nothing was saved.', 'info'); return null; }
  if (done.reason === 'size') toast('The recording reached the 50 MB limit and was stopped.', 'info');
  if (done.reason === 'time') toast('The recording reached the 3 hour limit and was stopped.', 'info');
  const text = transcriptText(segments);
  return saveAudio(r.noteId, done, { marks: finishMarks(marks, blocks), segments: segments.length ? segments : undefined, text: text || undefined });
}

export function discardRecording() { speech?.stop(); speech = null; recorder?.discard(); recorder = null; store.set({ recording: null }); }
