import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { PanResponder, Pressable, Text, TextInput, View, Image, ScrollView } from 'react-native';
import Svg, { Path, Rect as SvgRect, Polyline } from 'react-native-svg';
import { captureRef } from 'react-native-view-shot';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s, Confirm } from '../ui';
import type { Note, PMNode } from '../../../src/domain/types';
import type { FileMeta, Stroke } from '../../../src/domain/files';
import { formatBytes, INK_COLORS, kindOf } from '../../../src/domain/files';
import { PdfSheet } from './Pdf';
import { addFromUri, dataUrlOf, openElsewhere, pickFiles, pickPhotos, recordVideo, takePhoto, type Added } from '../files';
import { addOcclusion, addPoint, BLANK_SHEET, cleanLast, commitStroke, newStroke, nodeFor, rectFromDrag, removeOcclusion, svgPath, undoStroke } from '../media';
import { newId } from '../../../src/domain/ids';
import { aiAgreed, agreeAi, aiReady, runAi } from '../ai';
import { fromBase64 } from '../blobs';
import { saveBytes } from '../files';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { buildPdf } from '../pdf';

type Insert = (node: PMNode) => void;

/** Everything attached to a note, with the ways to add more. */
export function AttachSheet({ c, note, insert, onClose, tool }: { c: Ctx; note: Note; insert: Insert; onClose: () => void; tool: (t: 'sketch' | 'scan' | 'record' | 'math' | 'place' | 'cite') => void }) {
  const [files, setFiles] = useState<FileMeta[] | null>(null); const [msg, setMsg] = useState(''); const [sub, setSub] = useState<null | { kind: 'annotate' | 'occlude' | 'text' | 'pdf'; meta: FileMeta }>(null); const [del, setDel] = useState<FileMeta | null>(null);
  const load = async () => { const ids = await c.repo.fileIdsOfNote(note.id); const all = await c.repo.allFileMetas(); setFiles(all.filter((f) => ids.includes(f.id)).sort((a, b) => b.createdAt - a.createdAt)); };
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const took = (r: Added | Added[] | null) => { const list = r === null ? [] : Array.isArray(r) ? r : [r]; const bad = list.find((x) => !x.ok); for (const x of list) if (x.ok) insert(nodeFor(x.meta)); setMsg(bad && !bad.ok ? bad.reason : list.length ? `Added ${list.filter((x) => x.ok).length}` : ''); void load(); };
  const act = (label: string, f: () => Promise<Added | Added[] | null>) => <Btn small kind="quiet" label={label} onPress={async () => took(await f())} />;
  return <Sheet title="Attachments" onClose={onClose}>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {act('Take a photo', () => takePhoto(c.repo, note.id))}{act('Choose pictures', () => pickPhotos(c.repo, note.id))}{act('Attach files', () => pickFiles(c.repo, note.id))}{act('Record a video', () => recordVideo(c.repo, note.id))}
      <Btn small kind="quiet" label="Scan a document" onPress={() => tool('scan')} /><Btn small kind="quiet" label="Handwriting page" onPress={() => tool('sketch')} /><Btn small kind="quiet" label="Record audio" onPress={() => tool('record')} />
      <Btn small kind="quiet" label="Maths solver" onPress={() => tool('math')} /><Btn small kind="quiet" label="Tag place" onPress={() => tool('place')} /><Btn small kind="quiet" label="Citation" onPress={() => tool('cite')} /></View>
    {msg ? <Text style={[s.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{msg}</Text> : null}
    <H>On this note ({files?.length ?? 0})</H>{files && !files.length && <Text style={s.muted}>Nothing attached yet. Files stay on the phone and sync with your account.</Text>}
    {files?.map((f) => <View key={f.id} style={{ backgroundColor: THEME.card, borderRadius: 12, borderWidth: 1, borderColor: THEME.line, padding: 12, marginBottom: 8 }}>
      <Text style={{ color: THEME.ink, fontWeight: '700' }}>{f.name}{f.sketch ? ' (handwriting)' : ''}</Text><Text style={s.muted}>{f.kind} · {formatBytes(f.size)}{f.duration ? ` · ${Math.round(f.duration)} s` : ''}{f.text ? ' · has text' : ''}{f.occlusions?.length ? ` · ${f.occlusions.length} picture cards` : ''}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        <Btn small kind="quiet" label="Put in note" onPress={() => { insert(nodeFor(f)); setMsg('Added to the note'); }} /><Btn small kind="quiet" label="Open in another app" onPress={async () => setMsg((await openElsewhere(c.repo, f.id)) ?? '')} />
        {f.kind === 'pdf' && <Btn small kind="quiet" label="Read and highlight" onPress={() => setSub({ kind: 'pdf', meta: f })} />}
        {f.kind === 'image' && <><Btn small kind="quiet" label={f.sketch ? 'Write on it' : 'Mark up'} onPress={() => setSub({ kind: 'annotate', meta: f })} /><Btn small kind="quiet" label="Picture cards" onPress={() => setSub({ kind: 'occlude', meta: f })} /><Btn small kind="quiet" label="Read text" onPress={() => setSub({ kind: 'text', meta: f })} /></>}
        <Btn small kind="danger" label="Delete" onPress={() => setDel(f)} /></View></View>)}
    {sub?.kind === 'pdf' && <PdfSheet c={c} meta={sub.meta} onClose={() => { setSub(null); void load(); }} />}
    {sub?.kind === 'annotate' && <SketchSheet c={c} noteId={note.id} meta={sub.meta} onClose={() => { setSub(null); void load(); }} insert={insert} />}
    {sub?.kind === 'occlude' && <OcclusionSheet c={c} meta={sub.meta} onClose={() => { setSub(null); void load(); }} />}
    {sub?.kind === 'text' && <ReadTextSheet c={c} meta={sub.meta} insertText={(t) => insert({ type: 'paragraph', content: [{ type: 'text', text: t }] })} onClose={() => { setSub(null); void load(); }} />}
    {del && <Confirm title={`Delete ${del.name}?`} body="It is removed from this phone and from your other devices after sync. The note keeps an empty spot where it was shown." action="Delete file" onCancel={() => setDel(null)} onDone={async () => { await c.repo.deleteFiles([del.id]); setDel(null); void load(); }} />}
  </Sheet>;
}

/** Draw with a finger or stylus. A new handwriting page is a blank sheet saved as a picture plus its strokes; marking up a picture keeps the original and saves the strokes as a layer. */
export function SketchSheet({ c, noteId, meta, onClose, insert }: { c: Ctx; noteId: string; meta?: FileMeta; onClose: () => void; insert: Insert }) {
  const W = 340; const H_ = meta?.w && meta?.h && !meta.sketch ? Math.round((W * meta.h) / meta.w) : Math.round((W * BLANK_SHEET.h) / BLANK_SHEET.w);
  const [strokes, setStrokes] = useState<Stroke[]>(meta?.ink ?? []); const [cur, setCur] = useState<Stroke | null>(null); const [color, setColor] = useState(INK_COLORS[3]); const [thick, setThick] = useState(0.006); const [bg, setBg] = useState<string | null>(null); const [busy, setBusy] = useState(''); const [text, setText] = useState('');
  const view = useRef<ComponentRef<typeof View>>(null); const curRef = useRef<Stroke | null>(null); const listRef = useRef(strokes); listRef.current = strokes;
  useEffect(() => { if (meta && !meta.sketch) void dataUrlOf(c.repo, meta.id).then(setBg); }, [c.repo, meta]);
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: (e) => e.nativeEvent.touches.length <= 1, onMoveShouldSetPanResponder: (e) => e.nativeEvent.touches.length <= 1, // a resting palm or second finger is ignored
    onPanResponderGrant: (e) => { curRef.current = addPoint(newStroke(color, thick), e.nativeEvent.locationX, e.nativeEvent.locationY, W, H_, e.nativeEvent.force); setCur(curRef.current); },
    onPanResponderMove: (e) => { if (e.nativeEvent.touches.length > 1) return; if (curRef.current) { curRef.current = addPoint(curRef.current, e.nativeEvent.locationX, e.nativeEvent.locationY, W, H_, e.nativeEvent.force); setCur(curRef.current); } },
    onPanResponderRelease: () => { if (curRef.current) setStrokes(commitStroke(listRef.current, curRef.current)); curRef.current = null; setCur(null); },
  }), [color, thick, H_]);
  const save = async () => {
    setBusy('Saving…');
    try {
      if (meta && !meta.sketch) { const f = await c.repo.getFile(meta.id); if (f) await c.repo.putFile({ ...f, ink: strokes, version: (f.version ?? 0) + 1 }); }
      else {
        const b64 = await captureRef(view, { format: 'png', result: 'base64', width: 1000, quality: 1 }); const bytes = fromBase64(b64);
        const base: FileMeta = meta ?? { id: newId(), noteId, name: `handwriting-${new Date().toISOString().slice(0, 10)}.png`, mime: 'image/png', size: bytes.byteLength, kind: 'image', createdAt: Date.now(), w: 1000, h: BLANK_SHEET.h, sketch: true };
        await saveBytes(c.repo, { ...base, ink: strokes, sketch: true, version: (meta?.version ?? 0) + 1, text: text || base.text }, bytes); if (!meta) insert(nodeFor(base));
      }
      onClose();
    } catch (e) { setBusy(e instanceof Error ? e.message : 'Could not save'); }
  };
  const clean = () => { const r = cleanLast(strokes, W / H_); if (r) setStrokes(r); else setBusy('The last stroke does not look like a line, box, oval or triangle.'); };
  const read = async () => {
    setBusy('Reading…'); const no = await aiReady(c); if (no) { setBusy(no); return; } if (!(await aiAgreed(c))) { await agreeAi(c); }
    try { const b64 = await captureRef(view, { format: 'png', result: 'base64', width: 800 }); const r = await runAi(c, { task: 'handwriting', image: `data:image/png;base64,${b64}` }); setText(r.text?.trim() ?? ''); setBusy(r.text ? '' : 'Nothing was read.'); } catch (e) { setBusy(e instanceof Error ? e.message : 'Could not read it'); }
  };
  return <Sheet title={meta && !meta.sketch ? 'Mark up picture' : 'Handwriting'} onClose={onClose}>
    <View ref={view} collapsable={false} style={{ width: W, height: H_, backgroundColor: '#FFFFFF', alignSelf: 'center', borderRadius: 6, overflow: 'hidden' }} {...pan.panHandlers} accessibilityLabel="Drawing area. Draw with a finger or stylus." accessible>
      {bg && <Image source={{ uri: bg }} style={{ position: 'absolute', width: W, height: H_ }} resizeMode="stretch" />}
      <Svg width={W} height={H_} pointerEvents="none">{[...strokes, ...(cur ? [cur] : [])].map((st, i) => <Path key={i} d={svgPath(st, W, H_)} stroke={st.color} strokeWidth={Math.max(1, st.width * W)} strokeLinecap="round" strokeLinejoin="round" fill="none" />)}</Svg></View>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
      {INK_COLORS.map((k) => <Pressable key={k} accessibilityRole="button" accessibilityLabel={`Ink ${k}`} accessibilityState={{ selected: color === k }} onPress={() => setColor(k)} style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: k, borderWidth: color === k ? 3 : 1, borderColor: THEME.accent }} />)}
      <Btn small kind="quiet" label={thick > 0.008 ? 'Thin' : 'Thick'} onPress={() => setThick(thick > 0.008 ? 0.006 : 0.014)} /><Btn small kind="quiet" label="Undo" onPress={() => setStrokes(undoStroke(strokes))} disabled={!strokes.length} /><Btn small kind="quiet" label="Clean shape" onPress={clean} disabled={!strokes.length} /><Btn small kind="danger" label="Clear" onPress={() => setStrokes([])} disabled={!strokes.length} /></View>
    {busy ? <Text style={[s.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{busy}</Text> : null}
    {text ? <View style={{ marginTop: 10 }}><H>Read as</H><TextInput value={text} onChangeText={setText} multiline style={[s.input, { minHeight: 80 }]} accessibilityLabel="Recognised handwriting" /><View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn small kind="quiet" label="Put the text in the note" onPress={() => insert({ type: 'paragraph', content: [{ type: 'text', text }] })} /></View></View> : null}
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}><Btn label="Save" onPress={save} /><Btn kind="quiet" label="Read with the AI assistant" onPress={read} disabled={!strokes.length} /></View>
    <Text style={[s.muted, { marginTop: 10 }]}>Reading handwriting sends the picture to your server's AI assistant, only when you tap the button.</Text></Sheet>;
}

/** Cover parts of a picture; each box becomes a flashcard ("what is hidden?"). */
export function OcclusionSheet({ c, meta, onClose }: { c: Ctx; meta: FileMeta; onClose: () => void }) {
  const W = 340; const H_ = Math.round((W * (meta.h ?? 3)) / (meta.w ?? 4)); const [occ, setOcc] = useState(meta.occlusions ?? []); const [bg, setBg] = useState<string | null>(null); const [drag, setDrag] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null); const d = useRef<typeof drag>(null);
  useEffect(() => { void dataUrlOf(c.repo, meta.id).then(setBg); }, [c.repo, meta.id]);
  const pan = useMemo(() => PanResponder.create({ onStartShouldSetPanResponder: () => true, onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => { d.current = { x0: e.nativeEvent.locationX, y0: e.nativeEvent.locationY, x1: e.nativeEvent.locationX, y1: e.nativeEvent.locationY }; setDrag(d.current); },
    onPanResponderMove: (e) => { if (d.current) { d.current = { ...d.current, x1: e.nativeEvent.locationX, y1: e.nativeEvent.locationY }; setDrag(d.current); } },
    onPanResponderRelease: () => { const v = d.current; d.current = null; setDrag(null); if (v) { const r = rectFromDrag(v.x0, v.y0, v.x1, v.y1, W, H_); if (r) setOcc((o) => addOcclusion(o, r)); } } }), [H_]);
  const save = async () => { const f = await c.repo.getFile(meta.id); if (f) await c.repo.putFile({ ...f, occlusions: occ }); onClose(); };
  return <Sheet title="Picture cards" onClose={onClose}>
    <Text style={s.muted}>Drag over the parts you want to memorise. Each box becomes one card in Review.</Text>
    <View style={{ width: W, height: H_, alignSelf: 'center', marginTop: 10 }} {...pan.panHandlers} accessible accessibilityLabel="Picture. Drag to cover a part.">
      {bg && <Image source={{ uri: bg }} style={{ width: W, height: H_ }} resizeMode="stretch" />}
      <Svg width={W} height={H_} style={{ position: 'absolute' }} pointerEvents="none">{occ.map((o) => <SvgRect key={o.id} x={o.rect.x * W} y={o.rect.y * H_} width={o.rect.w * W} height={o.rect.h * H_} fill="#E8590C" opacity={0.85} />)}
        {drag && <SvgRect x={Math.min(drag.x0, drag.x1)} y={Math.min(drag.y0, drag.y1)} width={Math.abs(drag.x1 - drag.x0)} height={Math.abs(drag.y1 - drag.y0)} fill="none" stroke="#E8590C" strokeWidth={2} />}</Svg></View>
    <H>Boxes ({occ.length})</H>{occ.map((o, i) => <Row key={o.id} label={`Remove box ${i + 1}`} onPress={() => setOcc(removeOcclusion(occ, o.id))}><Text style={{ color: THEME.ink }}>Box {i + 1}. Tap to remove.</Text></Row>)}
    <View style={{ marginTop: 14 }}><Btn label="Save picture cards" onPress={save} /></View></Sheet>;
}

/** Text from a picture (or handwriting), read by your server's AI assistant; kept with the file so it is found by search. */
export function ReadTextSheet({ c, meta, insertText, onClose }: { c: Ctx; meta: FileMeta; insertText: (t: string) => void; onClose: () => void }) {
  const [text, setText] = useState(meta.text ?? ''); const [busy, setBusy] = useState(''); const [ok, setOk] = useState(false);
  const go = async () => {
    setBusy('Checking…'); const no = await aiReady(c); if (no) { setBusy(no); return; } if (!ok && !(await aiAgreed(c))) { setBusy('Agree below first.'); return; }
    try {
      const f = await c.repo.getFile(meta.id); if (!f) { setBusy('The picture is not on this phone.'); return; }
      const url = await dataUrlOf(c.repo, meta.id); if (!url) { setBusy('Could not open the picture.'); return; }
      const r = await runAi(c, { task: 'handwriting', image: url.startsWith('data:image/png') || url.startsWith('data:image/jpeg') ? url : url.replace(/^data:[^;]+/, 'data:image/jpeg') });
      const t = r.text?.trim() ?? ''; setText(t); setBusy(t ? '' : 'No text found.'); if (t) await c.repo.putFile({ ...f, text: t.slice(0, 400_000) });
    } catch (e) { setBusy(e instanceof Error ? e.message : 'Could not read it'); }
  };
  return <Sheet title="Text in picture" onClose={onClose}>
    {!ok && <View><Text style={s.muted}>This sends the picture to your server's AI assistant.</Text><View style={{ marginTop: 8, alignItems: 'flex-start' }}><Btn small kind="quiet" label="I agree to send this picture" onPress={async () => { await agreeAi(c); setOk(true); }} /></View></View>}
    <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn label="Read the text" onPress={go} /></View>
    {busy ? <Text style={[s.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{busy}</Text> : null}
    {text ? <View><H>Text</H><TextInput value={text} onChangeText={setText} multiline style={[s.input, { minHeight: 120 }]} accessibilityLabel="Text found in the picture" /><View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Btn small label="Put in the note" onPress={() => insertText(text)} /></View></View> : null}</Sheet>;
}

/** Scan: take photos of pages, trim them, and keep them as pictures or as one PDF. */
export function ScanSheet({ c, noteId, insert, onClose }: { c: Ctx; noteId: string; insert: Insert; onClose: () => void }) {
  const [pages, setPages] = useState<{ uri: string; w: number; h: number }[]>([]); const [msg, setMsg] = useState('');
  const add = async (cam: boolean) => {
    const p = cam ? await ImagePicker.requestCameraPermissionsAsync() : { granted: true }; if (!p.granted) { setMsg('Camera permission is off.'); return; }
    const r = cam ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 }) : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }); if (r.canceled || !r.assets[0]) return; const a = r.assets[0];
    setPages([...pages, { uri: a.uri, w: a.width, h: a.height }]);
  };
  const trim = async (i: number, side: 'l' | 'r' | 't' | 'b') => { const p = pages[i]; const dx = Math.round(p.w * 0.04), dy = Math.round(p.h * 0.04); const o = { originX: side === 'l' ? dx : 0, originY: side === 't' ? dy : 0, width: p.w - (side === 'l' || side === 'r' ? dx : 0), height: p.h - (side === 't' || side === 'b' ? dy : 0) };
    const r = await manipulateAsync(p.uri, [{ crop: o }], { format: SaveFormat.JPEG, compress: 0.9 }); setPages(pages.map((x, k) => (k === i ? { uri: r.uri, w: r.width, h: r.height } : x))); };
  const turn = async (i: number) => { const r = await manipulateAsync(pages[i].uri, [{ rotate: 90 }], { format: SaveFormat.JPEG, compress: 0.9 }); setPages(pages.map((x, k) => (k === i ? { uri: r.uri, w: r.width, h: r.height } : x))); };
  const keepPictures = async () => { for (const p of pages) { const r = await addFromUri(c.repo, noteId, { uri: p.uri, name: `scan-${Date.now()}.jpg`, mime: 'image/jpeg', w: p.w, h: p.h }); if (r.ok) insert(nodeFor(r.meta)); else setMsg(r.reason); } onClose(); };
  const keepPdf = async () => {
    try {
      const jpegs: { bytes: Uint8Array; w: number; h: number }[] = []; for (const p of pages) { const r = await manipulateAsync(p.uri, [{ resize: { width: Math.min(p.w, 1600) } }], { format: SaveFormat.JPEG, compress: 0.8, base64: true }); jpegs.push({ bytes: fromBase64(r.base64 ?? ''), w: r.width, h: r.height }); }
      const pdf = buildPdf(jpegs); const { newFileMeta } = await import('../media'); const made = newFileMeta(noteId, { name: `scan-${new Date().toISOString().slice(0, 10)}.pdf`, mime: 'application/pdf', size: pdf.byteLength });
      if (!made.ok) { setMsg(made.reason); return; } await saveBytes(c.repo, made.meta, pdf); insert(nodeFor(made.meta)); onClose();
    } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not make the PDF'); }
  };
  return <Sheet title="Scan documents" onClose={onClose}>
    <View style={{ flexDirection: 'row', gap: 8 }}><Btn label="Scan a page" onPress={() => add(true)} /><Btn kind="quiet" label="From photos" onPress={() => add(false)} /></View>
    {msg ? <Text style={[s.muted, { marginTop: 8 }]} accessibilityLiveRegion="polite">{msg}</Text> : null}
    <ScrollView horizontal style={{ marginTop: 12 }}>{pages.map((p, i) => <View key={i} style={{ marginRight: 12, width: 160 }}><Image source={{ uri: p.uri }} style={{ width: 160, height: 200, backgroundColor: THEME.card }} resizeMode="contain" accessibilityLabel={`Page ${i + 1}`} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>{(['l', 'r', 't', 'b'] as const).map((sd) => <Btn key={sd} small kind="quiet" label={`Trim ${{ l: 'left', r: 'right', t: 'top', b: 'bottom' }[sd]}`} onPress={() => trim(i, sd)} />)}<Btn small kind="quiet" label="Turn" onPress={() => turn(i)} /><Btn small kind="danger" label="Remove" onPress={() => setPages(pages.filter((_, k) => k !== i))} /></View></View>)}</ScrollView>
    {pages.length > 0 && <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}><Btn label={`Keep as one PDF (${pages.length})`} onPress={keepPdf} /><Btn kind="quiet" label="Keep as pictures" onPress={keepPictures} /></View>}
    <Text style={[s.muted, { marginTop: 12 }]}>Trimming is manual on the phone: tap the trim buttons to cut a little from an edge.</Text></Sheet>;
}
