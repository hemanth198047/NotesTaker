import { useEffect, useMemo, useState } from 'react';
import { Image, Text, TextInput, View } from 'react-native';
import Svg, { Rect as SvgRect } from 'react-native-svg';
import { dataUrlOf } from '../files';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import { answer, cardsFrom, cleanStudyPrefs, labelsFor, newLeftToday, queue, statesById, studyStats, dashboard, type StudyPrefs } from '../study';
import type { Card, Part } from '../../../src/domain/cards';
import type { CardState, Grade } from '../../../src/domain/srs';
import type { ReviewLog } from '../../../src/domain/stats';
import { studyPlan, daysUntil } from '../../../src/domain/exam';
import { dateKey, parseKey } from '../../../src/domain/dates';
import { cleanReviewLog } from '../../../src/domain/stats';
import { cleanCardStates } from '../../../src/domain/srs';
import { cleanFocusLog, focusMinutes, type FocusLog } from '../../../src/domain/stats';

export function useStudyData(c: Ctx) {
  const [prefs, setPrefs] = useState<StudyPrefs>(cleanStudyPrefs(null)); const [states, setStates] = useState<Record<string, CardState>>({}); const [log, setLog] = useState<ReviewLog[]>([]); const [used, setUsed] = useState<{ date: string; count: number } | null>(null); const [ready, setReady] = useState(false);
  useEffect(() => { (async () => {
    setPrefs(cleanStudyPrefs(await c.repo.getSetting<unknown>('studyPrefs', null))); setStates(statesById(cleanCardStates(await c.repo.allCardStates()))); setLog(cleanReviewLog(await c.repo.allReviews()));
    setUsed(await c.repo.getSetting<{ date: string; count: number } | null>('newToday', null)); setReady(true);
  })(); }, [c.repo]);
  const savePrefs = async (p: Partial<StudyPrefs>) => { const next = cleanStudyPrefs({ ...prefs, ...p }); setPrefs(next); await c.repo.setSetting('studyPrefs', next); };
  return { prefs, states, setStates, log, setLog, used, setUsed, ready, savePrefs };
}

function PictureCard({ c, card, revealed }: { c: Ctx; card: Card; revealed: boolean }) {
  const [url, setUrl] = useState<string | null>(null); const [dim, setDim] = useState<{ w: number; h: number } | null>(null); const img = card.image!; const W = 300;
  useEffect(() => { void dataUrlOf(c.repo, img.fileId).then(setUrl); void c.repo.getFile(img.fileId).then((f) => f && setDim({ w: f.w ?? 4, h: f.h ?? 3 })); }, [c.repo, img.fileId]);
  const H_ = dim ? Math.round((W * dim.h) / dim.w) : 200;
  return url ? <View accessible accessibilityLabel={revealed ? 'Picture with the answer shown' : 'Picture with boxes covering parts. What is hidden under the highlighted box?'}><Image source={{ uri: url }} style={{ width: W, height: H_ }} resizeMode="stretch" />
    <Svg width={W} height={H_} style={{ position: 'absolute' }}>{img.rects.map((r, i) => (revealed && i === img.target ? null : <SvgRect key={i} x={r.x * W} y={r.y * H_} width={r.w * W} height={r.h * H_} fill="#E8590C" opacity={0.9} stroke={i === img.target ? '#FFFFFF' : 'none'} strokeWidth={3} />))}</Svg></View> : <Text style={{ color: THEME.muted }}>The picture is not on this phone yet. Sync, then try again.</Text>;
}
const partText = (ps: Part[], side: 'front' | 'back') => ps.map((p, i) => <Text key={i} style={p.kind === 'hidden' ? (side === 'front' ? { color: THEME.accent, fontWeight: '800' } : { color: THEME.muted }) : p.kind === 'answer' ? { color: THEME.accent, fontWeight: '800' } : undefined}>{p.kind === 'hidden' && side === 'front' ? '[…]' : p.text}</Text>);

/** Flashcard review: due cards first, then new ones up to today's limit. Each answer is saved straight away. */
export function ReviewSheet({ c, scope, onClose }: { c: Ctx; scope?: { noteId?: string; notebookId?: string }; onClose: () => void }) {
  const d = useStudyData(c);
  const [fmeta, setFmeta] = useState<Record<string, never> | null>(null); useEffect(() => { void c.repo.allFileMetas().then((l) => setFmeta(Object.fromEntries(l.filter((f) => f.occlusions?.length).map((f) => [f.id, f])) as never)); }, [c.repo]);
  const cards = useMemo(() => {
    let ns = c.notes; if (scope?.noteId) ns = ns.filter((n) => n.id === scope.noteId);
    if (scope?.notebookId) { const ids = new Set([scope.notebookId]); for (let g = true; g;) { g = false; for (const b of c.notebooks) if (b.parentId && ids.has(b.parentId) && !ids.has(b.id)) { ids.add(b.id); g = true; } } ns = ns.filter((n) => n.notebookId && ids.has(n.notebookId)); }
    return cardsFrom(ns, fmeta ?? {});
  }, [c.notes, c.notebooks, scope, fmeta]);
  const [q, setQ] = useState<Card[] | null>(null); const [i, setI] = useState(0); const [flip, setFlip] = useState(false); const [done, setDone] = useState(0);
  useEffect(() => { if (d.ready && fmeta !== null && q === null) setQ(queue(cards, d.states, Date.now(), newLeftToday(d.prefs, d.used))); }, [d.ready, fmeta, q, cards, d]);
  const card = q?.[i]; const prev = card ? d.states[card.id] ?? null : null;
  const grade = async (g: Grade) => {
    if (!card) return; const r = answer(card, prev, g, d.prefs);
    d.setStates({ ...d.states, [card.id]: r.state }); d.setLog([...d.log, r.log]); await c.repo.putCardState(r.state); await c.repo.addReview(r.log);
    if (r.wasNew) { const today = dateKey(); const n = { date: today, count: (d.used?.date === today ? d.used.count : 0) + 1 }; d.setUsed(n); await c.repo.setSetting('newToday', n); }
    setDone(done + 1); setFlip(false); setI(i + 1);
  };
  return <Sheet title="Review" onClose={onClose}>
    {!d.ready || q === null ? <Text style={s.muted}>Getting your cards…</Text> : !card ? <View><Text style={{ color: THEME.ink, fontSize: 20, fontWeight: '800' }}>{done ? `Done: ${done} card${done === 1 ? '' : 's'} reviewed.` : 'Nothing is due right now.'}</Text>
      <Text style={[s.muted, { marginTop: 8 }]}>{cards.length ? `${cards.length} cards in this set. New cards today: ${newLeftToday(d.prefs, d.used)} left.` : 'Write cards in a note: type {{c1::the hidden part}} for a cloze, or "Q: question" then "A: answer".'}</Text></View> : <View>
      <Text style={s.muted} accessibilityLiveRegion="polite">{i + 1} of {q.length}</Text>
      <View style={{ backgroundColor: THEME.card, borderRadius: 14, borderWidth: 1, borderColor: THEME.line, padding: 18, minHeight: 160, marginTop: 8 }}>
        {card.image ? <PictureCard c={c} card={card} revealed={flip} /> : <Text style={{ color: THEME.ink, fontSize: 20, lineHeight: 30 }}>{partText(flip ? card.back : card.front, flip ? 'back' : 'front')}</Text>}</View>
      {!flip ? <View style={{ marginTop: 14 }}><Btn label="Show answer" onPress={() => setFlip(true)} /></View> : <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
        {([1, 2, 3, 4] as Grade[]).map((g) => <View key={g} style={{ flex: 1 }}><Btn kind={g === 3 ? 'primary' : 'quiet'} label={`${['Again', 'Hard', 'Good', 'Easy'][g - 1]}, ${labelsFor(card, prev, d.prefs)[g]}`} onPress={() => grade(g)} /></View>)}</View>}
      <View style={{ marginTop: 14, alignItems: 'flex-start' }}><Btn small kind="quiet" label="Open the note" onPress={() => { onClose(); c.open(card.noteId); }} /></View></View>}
  </Sheet>;
}

const Bar = ({ v, max, label }: { v: number; max: number; label: string }) => <View style={{ flex: 1, alignItems: 'center' }} accessible accessibilityLabel={label}><View style={{ height: 60, justifyContent: 'flex-end' }}><View style={{ width: 14, height: Math.max(2, (v / Math.max(1, max)) * 60), backgroundColor: THEME.accent, borderRadius: 3 }} /></View><Text style={{ color: THEME.muted, fontSize: 10 }}>{label.slice(-2)}</Text></View>;

export function StatsSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const d = useStudyData(c); const cards = useMemo(() => cardsFrom(c.notes), [c.notes]); const st = useMemo(() => studyStats(cards, d.states, d.log), [cards, d.states, d.log]);
  const max14 = Math.max(...st.last14.map((x) => x.count), 1); const maxF = Math.max(...st.forecast.map((x) => x.count), 1);
  return <Sheet title="Study statistics" onClose={onClose}>
    <Text style={{ color: THEME.ink, fontSize: 18 }}>Streak: <Text style={{ fontWeight: '800' }}>{st.streak.current}</Text> day{st.streak.current === 1 ? '' : 's'} (best {st.streak.best})</Text>
    <Text style={[s.muted, { marginTop: 6 }]}>{st.retention === null ? 'Retention shows after you answer some cards.' : `Retention, last 30 days: ${Math.round(st.retention * 100)}% of answers were Hard, Good or Easy.`}</Text>
    <H>Cards</H><Text style={s.muted}>{st.total} total · {st.breakdown.fresh} new · {st.breakdown.learning} learning · {st.breakdown.young} young · {st.breakdown.mature} mature</Text>
    <H>Reviews, last 14 days</H><View style={{ flexDirection: 'row' }}>{st.last14.map((x) => <Bar key={x.date} v={x.count} max={max14} label={`${x.date}: ${x.count} reviews`} />)}</View>
    <H>Due, next 14 days</H><View style={{ flexDirection: 'row' }}>{st.forecast.map((x) => <Bar key={x.date} v={x.count} max={maxF} label={`${x.date}: ${x.count} due`} />)}</View>
    <H>Settings</H>
    <Text style={{ color: THEME.ink, marginBottom: 6 }}>Scheduler</Text><View style={{ flexDirection: 'row', gap: 8 }}><Btn small kind={d.prefs.srsAlgo === 'fsrs' ? 'primary' : 'quiet'} label="FSRS (default)" onPress={() => d.savePrefs({ srsAlgo: 'fsrs' })} /><Btn small kind={d.prefs.srsAlgo === 'sm2' ? 'primary' : 'quiet'} label="SM-2" onPress={() => d.savePrefs({ srsAlgo: 'sm2' })} /></View>
    <Num label="New cards per day" value={d.prefs.newPerDay} onSet={(n) => d.savePrefs({ newPerDay: n })} /><Num label="Target retention, percent" value={Math.round(d.prefs.desiredRetention * 100)} onSet={(n) => d.savePrefs({ desiredRetention: n / 100 })} />
  </Sheet>;
}
export function Num({ label, value, onSet }: { label: string; value: number; onSet: (n: number) => void }) {
  const [t, setT] = useState(String(value)); return <View><Text style={{ color: THEME.ink, marginTop: 12, marginBottom: 4 }}>{label}</Text><TextInput value={t} onChangeText={setT} onEndEditing={() => { const n = Number(t); if (Number.isFinite(n)) onSet(n); }} keyboardType="numeric" style={[s.input, { marginTop: 0, maxWidth: 120 }]} accessibilityLabel={label} /></View>;
}

/** Courses at a glance (C14) with the exam plan (G10): notes, cards, due now, days to the exam and how many new cards to start each day. */
export function DashboardSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const d = useStudyData(c); const rows = useMemo(() => dashboard(c.notes, c.notebooks, d.states), [c.notes, c.notebooks, d.states]); const [edit, setEdit] = useState<string | null>(null); const [txt, setTxt] = useState(''); const [err, setErr] = useState(''); const [study, setStudy] = useState<string | null>(null);
  const setExam = async (id: string, v: string) => {
    const nb = c.notebooks.find((b) => b.id === id)!; if (v === '') { await c.repo.putNotebook({ ...nb, examDate: null, updatedAt: Date.now() }); } else { if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(parseKey(v).getTime())) { setErr('Use the form YYYY-MM-DD, for example 2027-03-14.'); return; } await c.repo.putNotebook({ ...nb, examDate: parseKey(v).getTime() + 9 * 3600_000, updatedAt: Date.now() }); }
    setErr(''); setEdit(null); await c.reload();
  };
  return <Sheet title="Courses" onClose={onClose}>
    {!rows.length && <Text style={s.muted}>Make a notebook for each course and it appears here.</Text>}
    {rows.map((r) => <View key={r.notebook.id} style={{ backgroundColor: THEME.card, borderRadius: 14, borderWidth: 1, borderColor: THEME.line, padding: 14, marginBottom: 10 }}>
      <Text style={{ color: THEME.ink, fontSize: 18, fontWeight: '800' }}>{r.notebook.name}</Text>
      <Text style={s.muted}>{r.notes} notes · {r.cards} cards · {r.due} due now</Text>
      <Text style={{ color: THEME.ink, marginTop: 6 }}>{r.examInDays === null ? 'No exam date set.' : r.examInDays < 0 ? 'Exam date has passed.' : r.examInDays === 0 ? 'Exam is today.' : `Exam in ${r.examInDays} day${r.examInDays === 1 ? '' : 's'}.`}</Text>
      {r.plan.status === 'active' && <Text style={s.muted}>Plan: start {r.plan.perDay} new card{r.plan.perDay === 1 ? '' : 's'} a day ({r.plan.unseen} not started). Due today: {r.plan.dueToday}.</Text>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}><Btn small label="Study this course" onPress={() => setStudy(r.notebook.id)} disabled={!r.cards} /><Btn small kind="quiet" label={r.examInDays === null ? 'Set exam date' : 'Change exam date'} onPress={() => { setEdit(r.notebook.id); setTxt(r.notebook.examDate ? dateKey(new Date(r.notebook.examDate)) : ''); }} /></View>
      {edit === r.notebook.id && <View style={{ marginTop: 8 }}><TextInput value={txt} onChangeText={setTxt} placeholder="YYYY-MM-DD, empty to clear" placeholderTextColor={THEME.muted} autoCapitalize="none" style={[s.input, { marginTop: 0 }]} accessibilityLabel="Exam date" />{err ? <Text accessibilityRole="alert" style={{ color: THEME.danger, marginTop: 4 }}>{err}</Text> : null}<View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Btn small label="Save" onPress={() => setExam(r.notebook.id, txt.trim())} /><Btn small kind="quiet" label="Cancel" onPress={() => setEdit(null)} /></View></View>}
      {r.plan.status === 'active' && <View style={{ marginTop: 8 }}>{r.plan.days.slice(0, 7).map((p) => <Text key={p.date} style={{ color: THEME.muted, fontSize: 13 }}>{p.date}: {p.newCards} new, {p.due} due</Text>)}</View>}
    </View>)}
    {study && <ReviewSheet c={c} scope={{ notebookId: study }} onClose={() => setStudy(null)} />}
  </Sheet>;
}

/** Focus timer: work and break blocks; finished focus time is kept and shown for today. */
export function TimerSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const d = useStudyData(c); const [mode, setMode] = useState<'focus' | 'break'>('focus'); const [endsAt, setEndsAt] = useState<number | null>(null); const [left, setLeft] = useState(0); const [log, setLog] = useState<FocusLog[]>([]);
  useEffect(() => { (async () => setLog(cleanFocusLog(await c.repo.getSetting<unknown>('focusLog', []))))(); }, [c.repo]);
  useEffect(() => {
    if (!endsAt) return; const t = setInterval(async () => {
      const ms = endsAt - Date.now(); setLeft(Math.max(0, ms));
      if (ms <= 0) { clearInterval(t); setEndsAt(null); if (mode === 'focus') { const next = [...log, { at: Date.now(), minutes: d.prefs.focusMin }].slice(-3000); setLog(next); await c.repo.setSetting('focusLog', next); c.say('Focus block done. Take a break.'); setMode('break'); } else { c.say('Break over.'); setMode('focus'); } }
    }, 500); return () => clearInterval(t);
  }, [endsAt, mode, log, d.prefs.focusMin, c]);
  const mins = mode === 'focus' ? d.prefs.focusMin : d.prefs.breakMin; const shown = endsAt ? left : mins * 60_000; const mm = String(Math.floor(shown / 60000)).padStart(2, '0'); const ss = String(Math.floor((shown % 60000) / 1000)).padStart(2, '0');
  return <Sheet title="Focus timer" onClose={onClose}>
    <Text style={{ color: THEME.accent, fontSize: 64, fontWeight: '800', textAlign: 'center', marginTop: 20 }} accessibilityLabel={`${mm} minutes ${ss} seconds left, ${mode}`}>{mm}:{ss}</Text>
    <Text style={[s.muted, { textAlign: 'center' }]}>{mode === 'focus' ? 'Focus' : 'Break'} · today {focusMinutes(log, dateKey())} min of focus</Text>
    <View style={{ flexDirection: 'row', gap: 10, justifyContent: 'center', marginTop: 16 }}>{endsAt ? <Btn kind="danger" label="Stop" onPress={() => setEndsAt(null)} /> : <Btn label={`Start ${mode}`} onPress={() => { setLeft(mins * 60_000); setEndsAt(Date.now() + mins * 60_000); }} />}<Btn kind="quiet" label={mode === 'focus' ? 'Switch to break' : 'Switch to focus'} onPress={() => { setEndsAt(null); setMode(mode === 'focus' ? 'break' : 'focus'); }} /></View>
    <Num label="Focus minutes" value={d.prefs.focusMin} onSet={(n) => d.savePrefs({ focusMin: n })} /><Num label="Break minutes" value={d.prefs.breakMin} onSet={(n) => d.savePrefs({ breakMin: n })} />
    <Text style={[s.muted, { marginTop: 14 }]}>The timer runs while this screen is open. A notification when the app is closed comes with reminders.</Text>
  </Sheet>;
}
