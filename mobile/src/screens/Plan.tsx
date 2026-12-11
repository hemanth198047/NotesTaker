import { useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View, Pressable } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import { allTasks, dayMap, retime, tickTask, TASK_GROUPS, dailyFor } from '../study';
import { monthGrid } from '../../../src/domain/calendar';
import { addDays, addMonths, dateKey, longDate, parseKey } from '../../../src/domain/dates';
import { TEMPLATES } from '../../../src/domain/templates';
import { markdownToDoc } from '../../../src/domain/markdown';
import { createNote, displayTitle } from '../../../src/domain/notes';
import { normalizeTags } from '../../../src/domain/tags';

/** Tasks from every note, as a grouped list or a board with one column per group (G03, G15). */
export function TasksSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [board, setBoard] = useState(false); const [due, setDue] = useState<{ noteId: string; index: number } | null>(null); const [txt, setTxt] = useState(''); const [err, setErr] = useState('');
  const today = dateKey(); const rows = useMemo(() => allTasks(c.notes, today), [c.notes, today]);
  const tick = async (noteId: string, index: number) => { const n = c.notes.find((x) => x.id === noteId); const next = n && tickTask(n, index, c.device, today); if (next) await c.save(next); };
  const setDate = async (noteId: string, index: number, v: string | null) => { const n = c.notes.find((x) => x.id === noteId); const next = n && retime(n, index, v, c.device); if (next) await c.save(next); setDue(null); setErr(''); };
  const card = (r: (typeof rows)[number], w?: number) => <View key={`${r.noteId}:${r.task.index}`} style={{ backgroundColor: THEME.card, borderWidth: 1, borderColor: THEME.line, borderRadius: 12, padding: 10, marginBottom: 8, width: w }}>
    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: r.task.checked }} accessibilityLabel={`${r.task.text}${r.task.due ? `, due ${r.task.due}` : ''}`} onPress={() => !r.task.checked && tick(r.noteId, r.task.index)} style={{ flexDirection: 'row', gap: 10, minHeight: 36 }}>
      <Text style={{ fontSize: 20, color: THEME.accent }}>{r.task.checked ? '☑' : '☐'}</Text><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 16, textDecorationLine: r.task.checked ? 'line-through' : 'none' }}>{r.task.text}</Text>
        <Text style={{ color: THEME.muted, fontSize: 12 }}>{r.noteTitle}{r.task.due ? ` · due ${r.task.due}` : ''}{r.task.repeat ? ` · repeats ${r.task.repeat}` : ''}</Text></View></Pressable>
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}><Btn small kind="quiet" label="Date" onPress={() => { setDue({ noteId: r.noteId, index: r.task.index }); setTxt(r.task.due ?? today); }} /><Btn small kind="quiet" label="Open note" onPress={() => { onClose(); c.open(r.noteId); }} /></View>
    {due && due.noteId === r.noteId && due.index === r.task.index && <View style={{ marginTop: 8 }}><TextInput value={txt} onChangeText={setTxt} autoCapitalize="none" placeholder="YYYY-MM-DD" placeholderTextColor={THEME.muted} style={[s.input, { marginTop: 0 }]} accessibilityLabel="Due date" />{err ? <Text accessibilityRole="alert" style={{ color: THEME.danger }}>{err}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}><Btn small label="Save" onPress={() => (/^\d{4}-\d{2}-\d{2}$/.test(txt) ? setDate(r.noteId, r.task.index, txt) : setErr('Use YYYY-MM-DD.'))} /><Btn small kind="quiet" label="Tomorrow" onPress={() => setDate(r.noteId, r.task.index, addDays(today, 1))} /><Btn small kind="quiet" label="Clear date" onPress={() => setDate(r.noteId, r.task.index, null)} /></View></View>}
  </View>;
  return <Sheet title="Tasks" onClose={onClose}>
    <View style={{ flexDirection: 'row', gap: 8 }}><Btn small kind={board ? 'quiet' : 'primary'} label="List" onPress={() => setBoard(false)} /><Btn small kind={board ? 'primary' : 'quiet'} label="Board" onPress={() => setBoard(true)} /></View>
    {!rows.length && <Text style={[s.muted, { marginTop: 12 }]}>No tasks yet. Add a checklist to a note; write "due:2027-03-14" in an item to give it a date.</Text>}
    {board ? <ScrollView horizontal style={{ marginTop: 12 }}>{TASK_GROUPS.map((g) => <View key={g.id} style={{ width: 260, marginRight: 12 }}><H>{g.label} ({rows.filter((r) => r.group === g.id).length})</H>{rows.filter((r) => r.group === g.id).map((r) => card(r, 250))}</View>)}</ScrollView>
      : TASK_GROUPS.map((g) => { const rs = rows.filter((r) => r.group === g.id); return rs.length ? <View key={g.id}><H>{g.label} ({rs.length})</H>{rs.map((r) => card(r))}</View> : null; })}
  </Sheet>;
}

/** A month: notes edited, tasks due and exams, with the chosen day listed underneath (G06). */
export function CalendarSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [m, setM] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; }); const [sel, setSel] = useState(dateKey());
  const weeks = useMemo(() => monthGrid(m.y, m.m), [m]); const map = useMemo(() => dayMap(c.notes, c.notebooks, weeks.flat()), [c.notes, c.notebooks, weeks]); const day = map.get(sel);
  const shift = (n: number) => { const k = addMonths(`${m.y}-${String(m.m + 1).padStart(2, '0')}-01`, n); const d = parseKey(k); setM({ y: d.getFullYear(), m: d.getMonth() }); };
  const openDaily = async () => { const found = dailyFor(c.notes, sel); if (found) { onClose(); c.open(found.id); return; } const n = createNote({ title: longDate(sel), deviceId: c.device, notebookId: null, properties: { daily: sel } }); await c.save(n); onClose(); c.open(n.id); };
  return <Sheet title="Calendar" onClose={onClose}>
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Btn small kind="quiet" label="Previous month" onPress={() => shift(-1)} /><Text style={{ color: THEME.ink, fontWeight: '800', fontSize: 17 }} accessibilityRole="header">{new Date(m.y, m.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</Text><Btn small kind="quiet" label="Next month" onPress={() => shift(1)} /></View>
    <View style={{ flexDirection: 'row', marginTop: 8 }}>{['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((x, i) => <Text key={i} style={{ flex: 1, textAlign: 'center', color: THEME.muted, fontSize: 12 }}>{x}</Text>)}</View>
    {weeks.map((w, i) => <View key={i} style={{ flexDirection: 'row' }}>{w.map((k) => { const it = map.get(k); const inM = parseKey(k).getMonth() === m.m; return <Pressable key={k} accessibilityRole="button" accessibilityState={{ selected: k === sel }} accessibilityLabel={`${longDate(k)}${it ? `: ${it.notes.length} notes, ${it.tasks.length} tasks due, ${it.exams.length} exams` : ''}`} onPress={() => setSel(k)}
      style={{ flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: k === sel ? THEME.accent : k === dateKey() ? THEME.soft : 'transparent', opacity: inM ? 1 : 0.4 }}>
      <Text style={{ color: k === sel ? THEME.onAccent : THEME.ink, fontWeight: k === dateKey() ? '800' : '500' }}>{parseKey(k).getDate()}</Text>
      <Text style={{ color: k === sel ? THEME.onAccent : THEME.accent, fontSize: 10 }}>{it ? `${it.notes.length ? '●' : ''}${it.tasks.length ? '▲' : ''}${it.exams.length ? '★' : ''}` : ' '}</Text></Pressable>; })}</View>)}
    <Text style={[s.muted, { marginTop: 6 }]}>● notes edited  ▲ tasks due  ★ exams</Text>
    <H>{longDate(sel)}</H>
    {day?.exams.map((e) => <Text key={e.notebookId} style={{ color: THEME.ink }}>★ Exam: {e.name}</Text>)}
    {day?.tasks.map((t, i) => <Row key={i} label={`Task ${t.text}`} onPress={() => { onClose(); c.open(t.noteId); }}><Text style={{ color: THEME.ink }}>{t.checked ? '☑' : '☐'} {t.text}</Text></Row>)}
    {day?.notes.map((n) => <Row key={n.id} label={`Open ${n.title}`} onPress={() => { onClose(); c.open(n.id); }}><Text style={{ color: THEME.accent, fontSize: 16 }}>{n.title}{n.daily ? ' · daily note' : ''}</Text></Row>)}
    {!day && <Text style={s.muted}>Nothing on this day.</Text>}
    <View style={{ marginTop: 12, alignItems: 'flex-start' }}><Btn kind="quiet" label={dailyFor(c.notes, sel) ? 'Open the daily note' : 'Start a daily note for this day'} onPress={openDaily} /></View>
  </Sheet>;
}

/** Start a note from a template (G01) or open today's daily note (G02). */
export function TemplatesSheet({ c, notebookId, onClose }: { c: Ctx; notebookId: string | null; onClose: () => void }) {
  const use = async (id: string) => { const t = TEMPLATES.find((x) => x.id === id)!; const doc = t.markdown ? markdownToDoc(t.markdown).doc : undefined; const n = createNote({ title: t.title, doc, notebookId, tags: normalizeTags(t.tags), deviceId: c.device }); await c.save(n); onClose(); c.open(n.id); };
  const today = dateKey(); const todays = dailyFor(c.notes, today);
  const daily = async () => { if (todays) { onClose(); c.open(todays.id); return; } const n = createNote({ title: longDate(today), deviceId: c.device, notebookId: null, properties: { daily: today } }); await c.save(n); onClose(); c.open(n.id); };
  return <Sheet title="New from template" onClose={onClose}>
    <Row label={todays ? "Open today's daily note" : "Start today's daily note"} onPress={daily}><View><Text style={{ color: THEME.accent, fontSize: 17, fontWeight: '700' }}>{todays ? "Open today's daily note" : "Start today's daily note"}</Text><Text style={s.muted}>{longDate(today)}</Text></View></Row>
    <H>Templates</H>{TEMPLATES.map((t) => <Row key={t.id} label={`${t.name}. ${t.description}`} onPress={() => use(t.id)}><View style={{ flex: 1 }}><Text style={{ color: THEME.ink, fontSize: 17, fontWeight: '700' }}>{t.name}</Text><Text style={s.muted}>{t.description}</Text></View></Row>)}
  </Sheet>;
}
