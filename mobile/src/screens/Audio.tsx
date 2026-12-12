import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus, useAudioRecorder } from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { File } from 'expo-file-system';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import type { FileMeta, Segment } from '../../../src/domain/files';
import type { PMNode } from '../../../src/domain/types';
import { addSegment, formatClock, MAX_RECORDING_SECONDS, matchMarks, blockText, segmentAt, tidyDictation } from '../../../src/domain/audio';
import { marksFor, newFileMeta, nodeFor, trackMarks } from '../media';
import { cacheUri, saveBytes } from '../files';

export interface AudioHandle { startRecording(transcribe: boolean): Promise<void>; stopRecording(): Promise<void>; toggleDictation(): Promise<void>; onDoc(doc: PMNode): void; mode(): 'record' | 'dictate' | null }
interface Props { c: Ctx; noteId: string; getDoc: () => PMNode; insert: (n: PMNode) => void; insertText: (t: string) => void; onSaved: (m: FileMeta) => void; atSentenceStart: () => boolean }

/** Records audio (with what you type marked on the timeline), live transcription of the recording, or dictation straight into the note. */
export const AudioTools = forwardRef<AudioHandle, Props>(function AudioTools({ c, noteId, getDoc, insert, insertText, onSaved, atSentenceStart }, ref) {
  const rec = useAudioRecorder(RecordingPresets.HIGH_QUALITY); const [mode, setMode] = useState<'record' | 'dictate' | null>(null); const [secs, setSecs] = useState(0); const [msg, setMsg] = useState('');
  const marks = useRef(new Map<number, number>()); const prevDoc = useRef<PMNode | null>(null); const segs = useRef<Segment[]>([]); const startedAt = useRef(0); const transcribe = useRef(false); const modeRef = useRef<typeof mode>(null);
  const now = () => (Date.now() - startedAt.current) / 1000;
  useEffect(() => { if (mode !== 'record') return; const t = setInterval(() => { const n = Math.floor(now()); setSecs(n); if (n >= MAX_RECORDING_SECONDS) void stop(); }, 500); return () => clearInterval(t); }); // eslint-disable-line react-hooks/exhaustive-deps
  useSpeechRecognitionEvent('result', (e) => {
    const r = e.results[0]; if (!r || !e.isFinal) return;
    if (modeRef.current === 'record') segs.current = addSegment(segs.current, now(), r.transcript);
    else if (modeRef.current === 'dictate') { const t = tidyDictation(r.transcript, atSentenceStart()); if (t) insertText(t); }
  });
  useSpeechRecognitionEvent('end', () => { if (modeRef.current === 'dictate') { modeRef.current = null; setMode(null); } else if (modeRef.current === 'record' && transcribe.current) { try { ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: false, continuous: true }); } catch { /* recognition stopped for good */ } } });
  useSpeechRecognitionEvent('error', (e) => setMsg(`Speech recognition: ${e.message || e.error}`));
  const start = async (tr: boolean) => {
    const p = await requestRecordingPermissionsAsync(); if (!p.granted) { setMsg('Microphone permission is off. Turn it on in Settings to record.'); return; }
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await rec.prepareToRecordAsync(); rec.record();
    marks.current = new Map(); prevDoc.current = getDoc(); segs.current = []; startedAt.current = Date.now(); transcribe.current = tr; modeRef.current = 'record'; setMode('record'); setSecs(0); setMsg('');
    if (tr) { const sp = await ExpoSpeechRecognitionModule.requestPermissionsAsync(); if (sp.granted) ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: false, continuous: true }); else setMsg('Speech recognition permission is off, so this recording will have no transcript.'); }
  };
  const stop = async () => {
    if (modeRef.current !== 'record') return; modeRef.current = null; setMode(null); const dur = now(); try { ExpoSpeechRecognitionModule.stop(); } catch { /* not running */ }
    try {
      await rec.stop(); const uri = rec.uri; if (!uri) { setMsg('Nothing was recorded.'); return; } const bytes = await new File(uri).bytes();
      const made = newFileMeta(noteId, { name: `recording-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.m4a`, mime: 'audio/mp4', size: bytes.byteLength, duration: Math.max(1, Math.round(dur)) });
      if (!made.ok) { setMsg(made.reason); return; } const meta: FileMeta = { ...made.meta, marks: marksFor(marks.current, getDoc()), ...(segs.current.length ? { segments: segs.current, text: segs.current.map((x) => x.text).join(' ').slice(0, 400_000) } : {}) };
      await saveBytes(c.repo, meta, bytes); insert(nodeFor(meta)); onSaved(meta); setMsg('Recording saved.');
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not save the recording'); }
  };
  const toggleDictation = async () => {
    if (modeRef.current === 'dictate') { ExpoSpeechRecognitionModule.stop(); modeRef.current = null; setMode(null); return; } if (modeRef.current) return;
    const p = await ExpoSpeechRecognitionModule.requestPermissionsAsync(); if (!p.granted) { setMsg('Microphone or speech permission is off.'); return; }
    modeRef.current = 'dictate'; setMode('dictate'); setMsg(''); ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: false, continuous: true });
  };
  useImperativeHandle(ref, () => ({ startRecording: start, stopRecording: stop, toggleDictation, mode: () => modeRef.current, onDoc: (doc) => { if (modeRef.current === 'record') { trackMarks(marks.current, doc, prevDoc.current, now()); prevDoc.current = doc; } } }));
  if (!mode && !msg) return null;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: THEME.soft }} accessibilityLiveRegion="polite">
    {mode === 'record' && <><Text style={{ color: THEME.danger, fontWeight: '800' }}>● {formatClock(secs)}</Text><Text style={s.muted}>Recording{transcribe.current ? ' with transcript' : ''}. What you type is marked on the timeline.</Text><Btn small kind="danger" label="Stop and save" onPress={stop} /></>}
    {mode === 'dictate' && <><Text style={{ color: THEME.accent, fontWeight: '800' }}>● Listening</Text><Btn small kind="quiet" label="Stop dictating" onPress={toggleDictation} /></>}
    {!mode && msg ? <><Text style={[s.muted, { flex: 1 }]}>{msg}</Text><Btn small kind="quiet" label="OK" onPress={() => setMsg('')} /></> : null}</View>;
});

/** Plays a recording. Tapping a marked line (or a spoken line) jumps to that moment. */
export function PlayerSheet({ c, meta, note, onClose }: { c: Ctx; meta: FileMeta; note: { doc: PMNode }; onClose: () => void }) {
  const [uri, setUri] = useState<string | null>(null); useEffect(() => { void cacheUri(c.repo, meta.id).then((r) => setUri(r?.uri ?? null)); }, [c.repo, meta.id]);
  const player = useAudioPlayer(uri ? { uri } : null); const st = useAudioPlayerStatus(player); const blocks = (note.doc.content ?? []).map(blockText); const typed = matchMarks(blocks, meta.marks ?? []); const at = segmentAt(meta.segments ?? [], st.currentTime);
  return <Sheet title={meta.name} onClose={onClose}>
    {!uri ? <Text style={s.muted}>This recording is not on the phone yet. Sync, then try again.</Text> : <View>
      <Text style={{ color: THEME.accent, fontSize: 40, fontWeight: '800', textAlign: 'center' }}>{formatClock(st.currentTime)} / {formatClock(st.duration || meta.duration || 0)}</Text>
      <View style={{ flexDirection: 'row', gap: 8, justifyContent: 'center', marginTop: 8 }}><Btn label={st.playing ? 'Pause' : 'Play'} onPress={() => (st.playing ? player.pause() : player.play())} /><Btn kind="quiet" label="Back 10 s" onPress={() => void player.seekTo(Math.max(0, st.currentTime - 10))} /><Btn kind="quiet" label="Forward 10 s" onPress={() => void player.seekTo(st.currentTime + 10)} /></View></View>}
    {typed.length > 0 && <View><H>What you typed, by time</H>{typed.map((m) => <Row key={m.block} label={`Jump to ${formatClock(m.mark.t)}: ${m.mark.quote}`} onPress={() => { void player.seekTo(m.mark.t); player.play(); }}><Text style={{ color: THEME.accent, width: 56 }}>{formatClock(m.mark.t)}</Text><Text style={{ color: THEME.ink, flex: 1 }} numberOfLines={2}>{blocks[m.block]}</Text></Row>)}</View>}
    {(meta.segments?.length ?? 0) > 0 && <View><H>Transcript</H>{meta.segments!.map((g, i) => <Row key={i} selected={i === at} label={`Jump to ${formatClock(g.t)}`} onPress={() => { void player.seekTo(g.t); player.play(); }}><Text style={{ color: THEME.accent, width: 56 }}>{formatClock(g.t)}</Text><Text style={{ color: THEME.ink, flex: 1 }}>{g.text}</Text></Row>)}</View>}</Sheet>;
}

/** Lecture mode on the phone: pick a recording of this note and see its timeline of typed lines and transcript next to the playback controls. */
export function LectureSheet({ c, noteId, note, onClose }: { c: Ctx; noteId: string; note: { doc: PMNode }; onClose: () => void }) {
  const [list, setList] = useState<FileMeta[] | null>(null); const [pick, setPick] = useState<FileMeta | null>(null);
  useEffect(() => { (async () => { const ids = await c.repo.fileIdsOfNote(noteId); setList((await c.repo.allFileMetas()).filter((f) => ids.includes(f.id) && f.kind === 'audio').sort((a, b) => b.createdAt - a.createdAt)); })(); }, [c.repo, noteId]);
  if (pick) return <PlayerSheet c={c} meta={pick} note={note} onClose={() => setPick(null)} />;
  return <Sheet title="Lecture recordings" onClose={onClose}>{list && !list.length && <Text style={s.muted}>No recordings on this note. Record audio from Attachments while you type notes; they line up here.</Text>}
    {list?.map((m) => <Row key={m.id} label={`Play ${m.name}`} onPress={() => setPick(m)}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 16 }}>{m.name}</Text><Text style={s.muted}>{formatClock(m.duration ?? 0)} · {m.marks?.length ?? 0} typed lines · {m.segments?.length ?? 0} spoken lines</Text></View></Row>)}</Sheet>;
}
