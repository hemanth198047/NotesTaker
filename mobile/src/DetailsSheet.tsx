import { useMemo, useState } from 'react';
import { Switch, Text, TextInput, View } from 'react-native';
import { buildNotebookTree, type NotebookNode } from '../../src/domain/notebooks';
import { normalizeTag } from '../../src/domain/tags';
import { SWATCHES } from '../../src/domain/colors';
import { fieldsOf, showValue, type PropDef, type PropValue } from '../../src/domain/props';
import type { Note, Notebook } from '../../src/domain/types';
import { readingMinutes, wordCount } from '../../src/domain/notes';
import { related } from './library';
import { THEME } from './theme';
import { Btn, H, Row, Sheet, s } from './ui';

export interface DetailsActions { patch(p: Partial<Note>): void; setField(def: PropDef, value: unknown): void; duplicate(): void; open(id: string): void }

/** Everything about one note that is not its text: where it lives, tags, colour, favourite, archive, links to and from it, and its properties. */
export function DetailsSheet({ note, notes, notebooks, defs, onClose, act }: { note: Note; notes: Note[]; notebooks: Notebook[]; defs: PropDef[]; onClose: () => void; act: DetailsActions }) {
  const [tag, setTag] = useState(''); const [pick, setPick] = useState(false);
  const rel = useMemo(() => related(note.id, notes), [note.id, notes]); const fields = fieldsOf(note);
  const flat = useMemo(() => { const out: NotebookNode[] = []; const walk = (xs: NotebookNode[]) => xs.forEach((x) => { out.push(x); walk(x.children); }); walk(buildNotebookTree(notebooks)); return out; }, [notebooks]);
  const here = notebooks.find((b) => b.id === note.notebookId)?.name ?? 'No notebook';
  const addTag = () => { const t = normalizeTag(tag); if (t && !note.tags.includes(t)) act.patch({ tags: [...note.tags, t] }); setTag(''); };
  const links = (title: string, xs: Note[], empty: string) => <><H>{title}</H>{xs.length ? xs.map((n) => <Row key={n.id} label={`Open ${n.title || 'Untitled note'}`} onPress={() => { onClose(); act.open(n.id); }}><Text style={{ color: THEME.accent, fontSize: 16 }}>{n.title || 'Untitled note'}</Text></Row>) : <Text style={s.muted}>{empty}</Text>}</>;
  return <Sheet title="Note details" onClose={onClose}>
    <Text style={s.muted}>{wordCount(note.text)} words · {readingMinutes(wordCount(note.text))} min read</Text>
    <H>Notebook</H><Row label={`Notebook: ${here}. Change`} onPress={() => setPick(!pick)}><Text style={{ color: THEME.ink, fontSize: 16, flex: 1 }}>{here}</Text><Text style={{ color: THEME.accent }}>{pick ? 'Close' : 'Change'}</Text></Row>
    {pick && <View>{[{ id: null as string | null, name: 'No notebook', depth: 0 }, ...flat.map((x) => ({ id: x.notebook.id as string | null, name: x.notebook.name, depth: x.depth }))].map((o) =>
      <Row key={o.id ?? 'none'} label={o.name} selected={note.notebookId === o.id} onPress={() => { act.patch({ notebookId: o.id }); setPick(false); }}><Text style={{ color: THEME.ink, fontSize: 16, marginLeft: o.depth * 16 }}>{note.notebookId === o.id ? '✓ ' : ''}{o.name}</Text></Row>)}</View>}
    <H>Tags</H>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{note.tags.map((t) => <Btn key={t} small kind="quiet" label={`#${t} ×`} onPress={() => act.patch({ tags: note.tags.filter((x) => x !== t) })} />)}</View>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><TextInput value={tag} onChangeText={setTag} onSubmitEditing={addTag} placeholder="Add a tag, like course/topic" placeholderTextColor={THEME.muted} autoCapitalize="none" style={[s.input, { flex: 1, marginTop: 0 }]} accessibilityLabel="Add a tag" /><Btn label="Add" onPress={addTag} disabled={!normalizeTag(tag)} /></View>
    <H>Marks</H>
    <Row label="Favorite" onPress={() => act.patch({ favorite: !note.favorite })}><Text style={{ flex: 1, color: THEME.ink, fontSize: 16 }}>Favorite</Text><Switch value={note.favorite} onValueChange={(v) => act.patch({ favorite: v })} accessibilityLabel="Favorite" /></Row>
    <Row label="Archived" onPress={() => act.patch(note.state === 'archived' ? { state: 'active' } : { state: 'archived', trashedAt: null })}><Text style={{ flex: 1, color: THEME.ink, fontSize: 16 }}>Archived</Text><Switch value={note.state === 'archived'} onValueChange={(v) => act.patch(v ? { state: 'archived', trashedAt: null } : { state: 'active' })} accessibilityLabel="Archived" /></Row>
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
      <Btn small kind={note.color === null ? 'primary' : 'quiet'} label="No colour" onPress={() => act.patch({ color: null })} />
      {SWATCHES.map((c) => <Btn key={c.id} small kind={note.color === c.id ? 'primary' : 'quiet'} label={c.name} onPress={() => act.patch({ color: c.id })} />)}</View>
    <View style={{ marginTop: 14, alignItems: 'flex-start' }}><Btn kind="quiet" label="Make a copy" onPress={() => { onClose(); act.duplicate(); }} /></View>
    {defs.length > 0 && <><H>Properties</H>{defs.filter((d) => d.type !== 'relation' && d.type !== 'rollup').map((d) => <PropEdit key={d.id} def={d} value={fields[d.id]} onChange={(v) => act.setField(d, v)} />)}</>}
    {links('Linked from', rel.backlinks, 'No other note links here yet.')}{links('Links to', rel.outgoing, 'This note does not link to others.')}{links('Mentioned in (not linked)', rel.mentions, 'No other note mentions this title.')}
  </Sheet>;
}

function PropEdit({ def, value, onChange }: { def: PropDef; value: PropValue | undefined; onChange: (v: unknown) => void }) {
  const [text, setText] = useState(showValue(value));
  const label = <Text style={{ color: THEME.ink, fontWeight: '600', marginTop: 10, marginBottom: 4 }}>{def.name}</Text>;
  if (def.type === 'checkbox') return <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}><Text style={{ color: THEME.ink, fontWeight: '600', flex: 1 }}>{def.name}</Text><Switch value={value === true} onValueChange={onChange} accessibilityLabel={def.name} /></View>;
  if (def.type === 'select' || def.type === 'multi') {
    const cur = def.type === 'multi' ? (Array.isArray(value) ? value : []) : value;
    const toggle = (o: string) => def.type === 'multi' ? onChange((cur as string[]).includes(o) ? (cur as string[]).filter((x) => x !== o) : [...(cur as string[]), o]) : onChange(cur === o ? '' : o);
    return <View>{label}<View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{def.options.map((o) => { const on = def.type === 'multi' ? (cur as string[]).includes(o) : cur === o; return <Btn key={o} small kind={on ? 'primary' : 'quiet'} label={o} onPress={() => toggle(o)} />; })}</View></View>;
  }
  return <View>{label}<TextInput value={text} onChangeText={setText} onEndEditing={() => onChange(def.type === 'number' ? (text.trim() === '' ? '' : Number(text)) : text)} keyboardType={def.type === 'number' ? 'numeric' : def.type === 'url' ? 'url' : 'default'} placeholder={def.type === 'date' ? 'YYYY-MM-DD' : ''} placeholderTextColor={THEME.muted} autoCapitalize="none" style={[s.input, { marginTop: 0 }]} accessibilityLabel={def.name} /></View>;
}
