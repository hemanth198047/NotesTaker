import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import type { EditorHandle } from '../EditorView';
import type { Note } from '../../../src/domain/types';
import type { Repo } from '../../../src/data/repo';
import type { Version } from '../../../src/domain/versions';
import { diffLines } from '../../../src/domain/versions';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import { extractOutline } from '../../../src/domain/outline';
import { docToMarkdown, markdownToDoc, markdownLoss } from '../../../src/domain/markdown';
import { splitSlides } from '../../../src/domain/slides';
import { evaluate, formatResult, CalcError } from '../../../src/domain/calc';
import { cleanReading, FONTS, RETENTION_CHOICES, type Reading } from '../organise';
import { switcher } from '../organise';
import { dateKey } from '../../../src/domain/dates';
import { MAX_LATEX } from '../../../src/domain/sanitize';

type Ed = { current: EditorHandle | null };

/** The slash menu on the web, as a list: every block you can add at the cursor. */
export function InsertSheet({ ed, notes, onClose }: { ed: Ed; notes: Note[]; onClose: () => void }) {
  const [mode, setMode] = useState<'menu' | 'math' | 'footnote' | 'link' | 'calc'>('menu'); const [txt, setTxt] = useState(''); const [q, setQ] = useState('');
  const run = (name: string, arg?: unknown) => { ed.current?.cmd(name, arg); onClose(); };
  const items: [string, string, () => void][] = [
    ['Heading 1', 'Large section title', () => run('heading1')], ['Heading 2', 'Section title', () => run('heading2')], ['Heading 3', 'Small title', () => run('heading3')],
    ['Bulleted list', '', () => run('bulletList')], ['Numbered list', '', () => run('orderedList')], ['Checklist', 'Tick items off; add due:2027-03-14 for a date', () => run('taskList')],
    ['Quote', '', () => run('blockquote')], ['Code block', '', () => run('codeBlock')], ['Table', '3 by 3 with a header row', () => run('table')], ['Divider', 'Also starts a new slide when presenting', () => run('rule')],
    ['Collapsible section', 'Hide detail until opened', () => run('insertDetails')], ['Formula', 'LaTeX, inline or on its own line', () => setMode('math')], ['Footnote', 'A numbered note at the end', () => setMode('footnote')],
    ['Query', 'A live list of notes that match, e.g. Status=Doing tag:biology', () => run('insertNode', { type: 'queryBlock', attrs: { q: '' } })], ['Link to a note', 'Wiki link; shows in backlinks and the graph', () => setMode('link')], ['Calculation', 'Work out a sum and insert the answer', () => setMode('calc')], ['Today\'s date', '', () => run('insertText', dateKey())],
  ];
  const calc = (() => { if (mode !== 'calc' || !txt.trim()) return null; try { return formatResult(evaluate(txt)); } catch (e) { return e instanceof CalcError ? e.message : 'Cannot work that out'; } })();
  if (mode === 'menu') return <Sheet title="Insert" onClose={onClose}>{items.map(([n, h, f]) => <Row key={n} label={`${n}. ${h}`} onPress={f}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 17, fontWeight: '700' }}>{n}</Text>{h ? <Text style={s.muted}>{h}</Text> : null}</View></Row>)}</Sheet>;
  if (mode === 'link') { const hits = switcher(notes, q, 20); return <Sheet title="Link to a note" onClose={() => setMode('menu')}><TextInput value={q} onChangeText={setQ} autoFocus placeholder="Find a note" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Find a note" />{hits.map((h) => <Row key={h.id} label={h.title} onPress={() => run('insertLink', { id: h.id, title: h.title })}><Text style={{ color: THEME.ink, fontSize: 16 }}>{h.title}</Text></Row>)}</Sheet>; }
  const label = mode === 'math' ? 'LaTeX, for example \\frac{a}{b}' : mode === 'footnote' ? 'Footnote text' : 'Sum, for example 12 * 3.5 + 4';
  return <Sheet title={mode === 'math' ? 'Formula' : mode === 'footnote' ? 'Footnote' : 'Calculation'} onClose={() => setMode('menu')}>
    <TextInput value={txt} onChangeText={setTxt} autoFocus multiline placeholder={label} placeholderTextColor={THEME.muted} style={[s.input, { minHeight: 80 }]} accessibilityLabel={label} maxLength={MAX_LATEX} autoCapitalize="none" />
    {mode === 'calc' && calc && <Text style={{ color: THEME.accent, fontSize: 20, marginTop: 8 }} accessibilityLiveRegion="polite">= {calc}</Text>}
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
      {mode === 'math' && <><Btn label="Insert inline" onPress={() => run('insertMathInline', txt)} disabled={!txt.trim()} /><Btn kind="quiet" label="Insert as block" onPress={() => run('insertMathBlock', txt)} disabled={!txt.trim()} /></>}
      {mode === 'footnote' && <Btn label="Insert footnote" onPress={() => run('insertFootnote', txt)} disabled={!txt.trim()} />}
      {mode === 'calc' && <Btn label="Insert answer" onPress={() => run('insertText', `${txt.trim()} = ${calc}`)} disabled={!calc || /^[A-Za-z]/.test(calc)} />}</View></Sheet>;
}

/** Find in this note: a bar above the editor with next and previous. */
export function FindBar({ ed, count, index, onClose }: { ed: Ed; count: number; index: number; onClose: () => void }) {
  const [q, setQ] = useState(''); const [cs, setCs] = useState(false);
  const go = (step?: 1 | -1, query = q, c = cs) => ed.current?.cmd('find', { query, cs: c, step });
  return <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 12, alignItems: 'center', paddingBottom: 6 }}>
    <TextInput value={q} onChangeText={(v) => { setQ(v); go(undefined, v); }} autoFocus placeholder="Find in note" placeholderTextColor={THEME.muted} style={[s.input, { flex: 1, marginTop: 0 }]} accessibilityLabel="Find in note" onSubmitEditing={() => go(1)} returnKeyType="search" />
    <Text style={s.muted} accessibilityLiveRegion="polite">{q ? (count ? `${index + 1}/${count}` : 'None') : ''}</Text>
    <Btn small kind="quiet" label="Prev" onPress={() => go(-1)} disabled={!count} /><Btn small kind="quiet" label="Next" onPress={() => go(1)} disabled={!count} />
    <Btn small kind={cs ? 'primary' : 'quiet'} label="Aa" onPress={() => { setCs(!cs); go(undefined, q, !cs); }} /><Btn small kind="quiet" label="Close" onPress={() => { ed.current?.cmd('find', { query: '' }); onClose(); }} />
  </View>;
}

export function OutlineSheet({ note, ed, onClose }: { note: Note; ed: Ed; onClose: () => void }) {
  const items = useMemo(() => extractOutline(note.doc), [note.doc]);
  return <Sheet title="Outline" onClose={onClose}>{!items.length && <Text style={s.muted}>Headings in this note appear here. Add a heading to get an outline.</Text>}
    {items.map((i) => <Row key={i.index} label={`${i.text}, level ${i.level}`} onPress={() => { ed.current?.cmd('goHeading', i.index); onClose(); }}><Text style={{ color: THEME.ink, marginLeft: (i.level - 1) * 16, fontSize: 16 - (i.level - 1) }}>{i.text || '(empty heading)'}</Text></Row>)}</Sheet>;
}

export function FootnotesSheet({ list, ed, onClose }: { list: { pos: number; text: string }[]; ed: Ed; onClose: () => void }) {
  useEffect(() => { ed.current?.cmd('footnotes'); }, [ed]);
  return <Sheet title="Footnotes" onClose={onClose}>{!list.length && <Text style={s.muted}>No footnotes yet. Use Insert, then Footnote.</Text>}
    {list.map((f, i) => <View key={f.pos} style={{ marginBottom: 12 }}><Text style={s.muted}>Footnote {i + 1}</Text>
      <TextInput defaultValue={f.text} onEndEditing={(e) => ed.current?.cmd('setFootnote', { pos: f.pos, text: e.nativeEvent.text })} style={s.input} accessibilityLabel={`Footnote ${i + 1}`} multiline />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}><Btn small kind="quiet" label="Go to it" onPress={() => { ed.current?.cmd('goFootnote', f.pos); onClose(); }} /><Btn small kind="danger" label="Remove" onPress={() => ed.current?.cmd('removeFootnote', f.pos)} /></View></View>)}</Sheet>;
}

/** Markdown source mode: the note as Markdown, editable; Apply turns it back into the note and says what Markdown cannot hold. */
export function SourceSheet({ note, ed, onClose }: { note: Note; ed: Ed; onClose: () => void }) {
  const original = useMemo(() => docToMarkdown(note.doc), [note.doc]); const [md, setMd] = useState(original); const loss = useMemo(() => markdownLoss(note.doc), [note.doc]);
  return <Sheet title="Markdown source" onClose={onClose}>
    {loss.length > 0 && <Text style={[s.muted, { marginBottom: 8 }]} accessibilityRole="alert">Markdown cannot hold: {loss.join(', ')}. Applying will drop them, so edit those parts in the normal editor.</Text>}
    <TextInput value={md} onChangeText={setMd} multiline autoCapitalize="none" autoCorrect={false} style={[s.input, { minHeight: 300, fontFamily: 'Courier', textAlignVertical: 'top' }]} accessibilityLabel="Markdown source" />
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}><Btn label="Apply to note" disabled={md === original} onPress={() => { ed.current?.cmd('setDoc', markdownToDoc(md).doc); onClose(); }} /><Btn kind="quiet" label="Cancel" onPress={onClose} /></View></Sheet>;
}

export function ReadingSheet({ value, onChange, onClose }: { value: Reading; onChange: (r: Reading) => void; onClose: () => void }) {
  const set = (p: Partial<Reading>) => onChange(cleanReading({ ...value, ...p }));
  return <Sheet title="Reading settings" onClose={onClose}>
    <H>Font</H><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{FONTS.map((f) => <Btn key={f.label} small kind={value.font === f.css ? 'primary' : 'quiet'} label={f.label} onPress={() => set({ font: f.css })} />)}</View>
    <H>Text size: {value.size}</H><View style={{ flexDirection: 'row', gap: 8 }}><Btn small kind="quiet" label="Smaller" onPress={() => set({ size: value.size - 1 })} /><Btn small kind="quiet" label="Larger" onPress={() => set({ size: value.size + 1 })} /></View>
    <H>Line width</H><View style={{ flexDirection: 'row', gap: 8 }}>{[[0, 'Full'], [640, 'Medium'], [480, 'Narrow']].map(([w, l]) => <Btn key={l} small kind={value.width === w ? 'primary' : 'quiet'} label={String(l)} onPress={() => set({ width: Number(w) })} />)}</View>
    <Text style={[s.muted, { marginTop: 14 }]}>These settings stay on this phone and do not change the note.</Text></Sheet>;
}

/** Presentation mode: the note as slides (a new slide at each heading 1 or 2 and each divider), one tap to move on. */
export function PresentSheet({ note, onClose }: { note: Note; onClose: () => void }) {
  const slides = useMemo(() => splitSlides(note.doc, note.title), [note]); const [i, setI] = useState(0); const sl = slides[i];
  const body = docToMarkdown({ type: 'doc', content: sl.nodes.filter((n, k) => !(k === 0 && n.type === 'heading')) } as never);
  return <Sheet title={`Slide ${i + 1} of ${slides.length}`} onClose={onClose}>
    <Text style={{ color: THEME.ink, fontSize: 30, fontWeight: '800' }} accessibilityRole="header">{sl.title ?? ''}</Text><Text style={{ color: THEME.ink, fontSize: 21, lineHeight: 32, marginTop: 14 }}>{body.trim()}</Text>
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 24 }}><Btn kind="quiet" label="Previous" disabled={i === 0} onPress={() => setI(i - 1)} /><Btn label="Next" disabled={i === slides.length - 1} onPress={() => setI(i + 1)} /></View></Sheet>;
}

/** History: snapshots of earlier text, a line diff against now, and restore. */
export function HistorySheet({ note, repo, retention, onRetention, restore, onClose }: { note: Note; repo: Repo; retention: number; onRetention: (d: number) => void; restore: (v: Version) => Promise<void>; onClose: () => void }) {
  const [list, setList] = useState<Version[] | null>(null); const [pick, setPick] = useState<Version | null>(null);
  useEffect(() => { void repo.versionsFor(note.id).then(setList); }, [repo, note.id]);
  const diff = useMemo(() => (pick ? diffLines(pick.text, note.text).filter((d) => d.kind !== 'same').slice(0, 80) : []), [pick, note.text]);
  return <Sheet title="Version history" onClose={onClose}>
    {list === null ? <Text style={s.muted}>Loading…</Text> : !list.length ? <Text style={s.muted}>No earlier versions yet. One is kept for every five minutes of editing.</Text> : list.map((v) => <Row key={v.id} selected={pick?.id === v.id} label={`Version from ${new Date(v.savedAt).toLocaleString()}`} onPress={() => setPick(v)}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink }}>{new Date(v.savedAt).toLocaleString()}</Text><Text style={s.muted} numberOfLines={1}>{v.text.slice(0, 80) || v.title}</Text></View></Row>)}
    {pick && <View><H>Changes since then</H>{diff.length ? diff.map((d, k) => <Text key={k} style={{ color: d.kind === 'add' ? THEME.accent : THEME.danger, fontSize: 14 }}>{d.kind === 'add' ? '+ ' : '− '}{d.text}</Text>) : <Text style={s.muted}>Same text as now.</Text>}
      <View style={{ marginTop: 12, alignItems: 'flex-start' }}><Btn label="Restore this version" onPress={async () => { await restore(pick); onClose(); }} /></View></View>}
    <H>How long to keep history</H><View style={{ flexDirection: 'row', gap: 8 }}>{RETENTION_CHOICES.map((r) => <Btn key={r.days} small kind={retention === r.days ? 'primary' : 'quiet'} label={r.label} onPress={() => onRetention(r.days)} />)}</View></Sheet>;
}
