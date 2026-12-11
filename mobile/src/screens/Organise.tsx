import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import { neighbours, orphans, switcher, loadCanvasList, graphLayout } from '../organise';
import { applyFilter, NO_FILTER, AGE_LABELS, KIND_LABELS, isFiltering, type ListFilter, type Age, type ContentKind } from '../../../src/domain/listFilter';
import { displayTitle } from '../../../src/domain/notes';
import type { Canvas } from '../../../src/domain/canvas';
import { fitView } from '../../../src/domain/canvas';
import { SWATCHES } from '../../../src/domain/colors';

/** Graph, list first (D/T draw it; on a phone a list of connections is easier to use): who a note links to and who links to it. Tap to move along. */
export function GraphSheet({ c, start, onClose }: { c: Ctx; start: string | null; onClose: () => void }) {
  const [centre, setCentre] = useState<string | null>(start); const note = c.notes.find((n) => n.id === centre); const nb = useMemo(() => (centre ? neighbours(c.notes, centre) : null), [c.notes, centre]); const orph = useMemo(() => orphans(c.notes), [c.notes]);
  const [map, setMap] = useState(false); const g = useMemo(() => (map ? graphLayout(c.notes, centre, 320, 320, 2) : null), [map, c.notes, centre]);
  return <Sheet title="Note graph" onClose={onClose}>
    {note ? <><Text style={{ color: THEME.ink, fontSize: 22, fontWeight: '800' }}>{displayTitle(note)}</Text><View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Btn small label="Open note" onPress={() => { onClose(); c.open(note.id); }} /><Btn small kind="quiet" label={map ? 'Hide map' : 'Show map'} onPress={() => setMap(!map)} /></View>
      {g && <View style={{ width: 320, height: 320, backgroundColor: THEME.card, borderRadius: 12, marginTop: 10, alignSelf: 'center' }} accessibilityLabel={`Map of ${g.nodes.length} connected notes. The lists below have the same information.`}>{g.nodes.map((n) => <View key={n.id} style={{ position: 'absolute', left: n.x - 5, top: n.y - 5, width: n.center ? 14 : 10, height: n.center ? 14 : 10, borderRadius: 7, backgroundColor: n.center ? THEME.accent : THEME.muted }} />)}</View>}
      <H>Links to ({nb?.out.length ?? 0})</H>{nb?.out.map((x) => <Row key={x.id} label={`Go to ${x.title}`} onPress={() => setCentre(x.id)}><Text style={{ color: THEME.accent, fontSize: 16 }}>{x.title}</Text></Row>)}{!nb?.out.length && <Text style={s.muted}>None. Add [[a link]] in the note with Insert, then Link to a note.</Text>}
      <H>Linked from ({nb?.into.length ?? 0})</H>{nb?.into.map((x) => <Row key={x.id} label={`Go to ${x.title}`} onPress={() => setCentre(x.id)}><Text style={{ color: THEME.accent, fontSize: 16 }}>{x.title}</Text></Row>)}{!nb?.into.length && <Text style={s.muted}>No other note links here.</Text>}</>
      : <Text style={s.muted}>Pick a note to explore from.</Text>}
    <H>Notes with no links ({orph.length})</H>{orph.slice(0, 25).map((n) => <Row key={n.id} label={`Explore ${displayTitle(n)}`} onPress={() => setCentre(n.id)}><Text style={{ color: THEME.ink, fontSize: 16 }}>{displayTitle(n)}</Text></Row>)}
  </Sheet>;
}

/** Jump to any note by typing part of its title. */
export function SwitcherSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [q, setQ] = useState(''); const hits = useMemo(() => switcher(c.notes, q, 20), [c.notes, q]);
  return <Sheet title="Go to note" onClose={onClose}><TextInput autoFocus value={q} onChangeText={setQ} placeholder="Start typing a title" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Note title" />
    {hits.map((h) => <Row key={h.id} label={h.title} onPress={() => { onClose(); c.open(h.id); }}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 16 }}>{h.title}</Text>{h.hint ? <Text style={s.muted}>{h.hint}</Text> : null}</View></Row>)}{!hits.length && <Text style={s.muted}>No note matches.</Text>}</Sheet>;
}

/** Filter by colour, age and what a note contains. */
export function FilterSheet({ c, value, onChange, onClose }: { c: Ctx; value: ListFilter; onChange: (f: ListFilter) => void; onClose: () => void }) {
  const left = applyFilter(c.notes.filter((n) => n.state === 'active'), value).length;
  return <Sheet title="Filter notes" onClose={onClose}>
    <H>Colour</H><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{SWATCHES.map((sw) => <Btn key={sw.id} small kind={value.color === sw.id ? 'primary' : 'quiet'} label={sw.name} onPress={() => onChange({ ...value, color: value.color === sw.id ? null : sw.id })} />)}</View>
    <H>Edited</H><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{(Object.keys(AGE_LABELS) as Age[]).map((a) => <Btn key={a} small kind={value.age === a ? 'primary' : 'quiet'} label={AGE_LABELS[a]} onPress={() => onChange({ ...value, age: value.age === a ? null : a })} />)}</View>
    <H>Contains</H><View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>{(Object.keys(KIND_LABELS) as ContentKind[]).map((k) => <Btn key={k} small kind={value.kind === k ? 'primary' : 'quiet'} label={KIND_LABELS[k]} onPress={() => onChange({ ...value, kind: value.kind === k ? null : k })} />)}</View>
    <Text style={[s.muted, { marginTop: 14 }]} accessibilityLiveRegion="polite">{isFiltering(value) ? `${left} notes match.` : 'No filter set.'}</Text>
    <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn kind="quiet" label="Clear filters" onPress={() => onChange(NO_FILTER)} disabled={!isFiltering(value)} /></View></Sheet>;
}

/** Canvases made on the web, shown to scale (view and open notes). Moving cards around is done on the web or a tablet. */
export function CanvasSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [list, setList] = useState<Canvas[] | null>(null); const [open, setOpen] = useState<Canvas | null>(null);
  useEffect(() => { (async () => { const ids = await c.repo.getSetting<unknown>('canvasIds', []); const raw: Record<string, unknown> = {}; for (const i of Array.isArray(ids) ? ids.slice(0, 200) : []) raw[String(i)] = await c.repo.getSetting<unknown>(`canvas:${i}`, null); setList(loadCanvasList(ids, (i) => raw[i])); })(); }, [c.repo]);
  if (open) { const W = 340, H_ = 420; const v = fitView(open, W, H_); const px = (x: number) => (x - v.x) * v.k; return <Sheet title={open.name} onClose={() => setOpen(null)}>
    <ScrollView horizontal><View style={{ width: W, height: H_, backgroundColor: THEME.card, borderRadius: 12, overflow: 'hidden' }}>{open.nodes.map((n) => { const note = n.noteId ? c.notes.find((x) => x.id === n.noteId) : null; return <View key={n.id} accessible accessibilityLabel={n.kind === 'note' ? `Note ${note ? displayTitle(note) : 'missing'}` : `Text ${n.text}`} style={{ position: 'absolute', left: px(n.x), top: (n.y - v.y) * v.k, width: n.w * v.k, height: n.h * v.k, borderWidth: 1, borderColor: THEME.line, borderRadius: 6, backgroundColor: THEME.bg, padding: 2, overflow: 'hidden' }}><Text style={{ color: THEME.ink, fontSize: Math.max(8, 13 * v.k) }}>{n.kind === 'note' ? (note ? displayTitle(note) : 'Missing note') : n.text}</Text></View>; })}</View></ScrollView>
    <H>Notes on this canvas</H>{open.nodes.filter((n) => n.noteId && c.notes.some((x) => x.id === n.noteId)).map((n) => <Row key={n.id} label={`Open ${displayTitle(c.notes.find((x) => x.id === n.noteId)!)}`} onPress={() => { onClose(); c.open(n.noteId!); }}><Text style={{ color: THEME.accent, fontSize: 16 }}>{displayTitle(c.notes.find((x) => x.id === n.noteId)!)}</Text></Row>)}</Sheet>; }
  return <Sheet title="Canvases" onClose={onClose}>{list === null ? <Text style={s.muted}>Loading…</Text> : !list.length ? <Text style={s.muted}>No canvases yet. Make one on the web app and sync; it appears here.</Text> : list.map((k) => <Row key={k.id} label={`${k.name}, ${k.nodes.length} cards`} onPress={() => setOpen(k)}><Text style={{ color: THEME.ink, fontSize: 17 }}>{k.name} · {k.nodes.length} cards</Text></Row>)}</Sheet>;
}
