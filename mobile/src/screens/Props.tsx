import { useState } from 'react';
import { Switch, Text, TextInput, View } from 'react-native';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import type { Note } from '../../../src/domain/types';
import { PROP_TYPES, ROLLUP_FNS, fieldsOf, type PropDef, type PropType, type RollupFn } from '../../../src/domain/props';
import { planAddProp, planDeleteProp, planUpdateProp, rollupOptions, setField, todayKey, describeValue } from '../props';
import { displayTitle } from '../../../src/domain/notes';

const chip = (on: boolean) => ({ paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: on ? THEME.accent : THEME.line, backgroundColor: on ? THEME.accent : THEME.card } as const);
function Chip({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return <Text accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={[chip(on), { color: on ? '#fff' : THEME.ink, fontWeight: '600', overflow: 'hidden' }]}>{label}</Text>;
}
const saveDefs = (c: Ctx, defs: PropDef[]) => c.repo.setSetting('propdefs', { defs, updatedAt: Date.now() });
const day = (add: number) => { const d = new Date(); d.setDate(d.getDate() + add); return todayKey(d); };

/** A note's properties (status, due date, course and your own), with adding and managing them. */
export function PropertiesSheet({ c, note, onClose }: { c: Ctx; note: Note; onClose: () => void }) {
  const [cur, setCur] = useState(note); const [defs, setDefs] = useState(c.defs); const [all, setAll] = useState(c.notes); const [msg, setMsg] = useState(''); const [mode, setMode] = useState<'list' | 'add' | 'manage' | { relate: PropDef }>('list');
  const [nm, setNm] = useState(''); const [ty, setTy] = useState<PropType>('text'); const [opts, setOpts] = useState(''); const [rel, setRel] = useState(''); const [tgt, setTgt] = useState(''); const [fn, setFn] = useState<RollupFn>('sum'); const [find, setFind] = useState('');
  const set = async (d: PropDef, v: unknown) => { const n = setField(cur, d, v); if (!n) return; await c.save(n); setCur(n); setAll((a) => a.map((x) => (x.id === n.id ? n : x))); setMsg(''); };
  const applyPlan = async (p: ReturnType<typeof planAddProp>, ok: string) => {
    if (!p.ok) { setMsg(p.error); return false; }
    await saveDefs(c, p.defs); for (const n of p.changed) await c.save(n); setDefs(p.defs); if (p.changed.length) setAll((a) => a.map((x) => p.changed.find((y) => y.id === x.id) ?? x)); setCur((x) => p.changed.find((y) => y.id === x.id) ?? x); setMsg(ok); return true;
  };
  const close = async () => { await c.reload(); onClose(); };
  const f = fieldsOf(cur); const numbers = defs.filter((d) => d.type === 'number'); const rels = defs.filter((d) => d.type === 'relation');
  if (mode === 'add') return <Sheet title="New property" onClose={() => setMode('list')}>
    <TextInput value={nm} onChangeText={setNm} placeholder="Name, e.g. Status" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Property name" maxLength={60} />
    <H>Kind</H><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{PROP_TYPES.map((t) => <Chip key={t.type} label={t.label} on={ty === t.type} onPress={() => setTy(t.type)} />)}</View>
    {(ty === 'select' || ty === 'multi') && <><H>Choices</H><TextInput value={opts} onChangeText={setOpts} placeholder="Todo, Doing, Done" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Choices, separated by commas" /></>}
    {ty === 'rollup' && <>{!rels.length || !numbers.length ? <Text style={[s.muted, { marginTop: 8 }]}>A rollup needs a "Related notes" property and a number property first. Make those, then come back.</Text> : <>
      <H>Related notes property</H><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{rels.map((d) => <Chip key={d.id} label={d.name} on={rel === d.id} onPress={() => setRel(d.id)} />)}</View>
      <H>Number to combine</H><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{numbers.map((d) => <Chip key={d.id} label={d.name} on={tgt === d.id} onPress={() => setTgt(d.id)} />)}</View>
      <H>How</H><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{ROLLUP_FNS.map((r) => <Chip key={r.id} label={r.label} on={fn === r.id} onPress={() => setFn(r.id)} />)}</View></>}</>}
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}><Btn label="Add property" disabled={!nm.trim() || (ty === 'rollup' && (!rel || !tgt))} onPress={async () => { if (await applyPlan(planAddProp(defs, nm, ty, ty === 'rollup' ? rollupOptions(rel, tgt, fn) : opts.split(',').map((x) => x.trim()).filter(Boolean)), 'Added.')) { setNm(''); setOpts(''); setMode('list'); } }} /><Btn kind="quiet" label="Cancel" onPress={() => setMode('list')} /></View>
    {msg ? <Text accessibilityLiveRegion="polite" style={{ color: THEME.danger, marginTop: 12 }}>{msg}</Text> : null}
  </Sheet>;
  if (mode === 'manage') return <Sheet title="Manage properties" onClose={() => setMode('list')}>
    {defs.length === 0 ? <Text style={s.muted}>No properties yet.</Text> : defs.map((d) => <ManageRow key={d.id} def={d} onRename={(name) => applyPlan(planUpdateProp(defs, all, d.id, { name }), 'Renamed.')} onChoices={(o) => applyPlan(planUpdateProp(defs, all, d.id, { options: o }), 'Choices saved. Values that are no longer a choice were cleared.')} onDelete={() => applyPlan(planDeleteProp(defs, all, d.id), 'Removed, along with its values.')} />)}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 8 }]}>{msg}</Text> : null}
  </Sheet>;
  if (typeof mode === 'object') {
    const d = mode.relate; const have = new Set(Array.isArray(f[d.id]) ? (f[d.id] as string[]) : []); const q = find.trim().toLowerCase();
    const list = all.filter((n) => n.id !== cur.id && n.state === 'active' && !n.lock && (!q || displayTitle(n).toLowerCase().includes(q))).slice(0, 40);
    return <Sheet title={d.name} onClose={() => setMode('list')}>
      <TextInput value={find} onChangeText={setFind} placeholder="Find a note" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Find a note" />
      {list.map((n) => <Row key={n.id} label={`${displayTitle(n)}${have.has(n.id) ? ', related' : ''}`} onPress={() => { const next = new Set(have); if (next.has(n.id)) next.delete(n.id); else next.add(n.id); void set(d, [...next]); }}><Text style={s.rowText} numberOfLines={1}>{have.has(n.id) ? '✓ ' : ''}{displayTitle(n) || 'Untitled'}</Text></Row>)}
      <View style={{ marginTop: 10, alignItems: 'flex-start' }}><Btn label="Done" onPress={() => setMode('list')} /></View>
    </Sheet>;
  }
  return <Sheet title="Properties" onClose={close}>
    {defs.length === 0 && <Text style={s.muted}>Properties are fields you choose, like Status, Due date or Course. Add one to start.</Text>}
    {defs.map((d) => <View key={d.id} style={{ marginTop: 12 }}>
      <Text style={{ color: THEME.ink, fontWeight: '600', marginBottom: 6 }}>{d.name}</Text>
      {d.type === 'text' || d.type === 'url' || d.type === 'number' ? <TextInput defaultValue={String(f[d.id] ?? '')} onEndEditing={(e) => void set(d, e.nativeEvent.text)} placeholder={d.type === 'url' ? 'https://…' : ''} placeholderTextColor={THEME.muted} keyboardType={d.type === 'number' ? 'decimal-pad' : d.type === 'url' ? 'url' : 'default'} autoCapitalize="none" style={s.input} accessibilityLabel={d.name} />
        : d.type === 'date' ? <><TextInput defaultValue={String(f[d.id] ?? '')} onEndEditing={(e) => void set(d, e.nativeEvent.text.trim())} placeholder="YYYY-MM-DD" placeholderTextColor={THEME.muted} keyboardType="numbers-and-punctuation" style={s.input} accessibilityLabel={`${d.name}, year-month-day`} />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>{([['Today', 0], ['Tomorrow', 1], ['In a week', 7]] as const).map(([l, a]) => <Chip key={l} label={l} on={f[d.id] === day(a)} onPress={() => void set(d, day(a))} />)}<Chip label="Clear" on={false} onPress={() => void set(d, undefined)} /></View></>
        : d.type === 'checkbox' ? <Switch value={f[d.id] === true} onValueChange={(v) => void set(d, v)} accessibilityLabel={d.name} />
        : d.type === 'select' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{d.options.map((o) => <Chip key={o} label={o} on={f[d.id] === o} onPress={() => void set(d, f[d.id] === o ? undefined : o)} />)}</View>
        : d.type === 'multi' ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{d.options.map((o) => { const cur2 = Array.isArray(f[d.id]) ? (f[d.id] as string[]) : []; const on = cur2.includes(o); return <Chip key={o} label={o} on={on} onPress={() => void set(d, on ? cur2.filter((x) => x !== o) : [...cur2, o])} />; })}</View>
        : d.type === 'relation' ? <Row label={`${d.name}: ${describeValue(d, cur, all, defs)}. Press to change.`} onPress={() => { setFind(''); setMode({ relate: d }); }}><Text style={s.rowText}>{describeValue(d, cur, all, defs)}</Text></Row>
        : <Text style={s.text}>{describeValue(d, cur, all, defs)}</Text>}
    </View>)}
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 16, flexWrap: 'wrap' }}><Btn label="Add a property" onPress={() => { setMsg(''); setMode('add'); }} />{defs.length > 0 && <Btn kind="quiet" label="Manage" onPress={() => { setMsg(''); setMode('manage'); }} />}</View>
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 8 }]}>{msg}</Text> : null}
  </Sheet>;
}

function ManageRow({ def, onRename, onChoices, onDelete }: { def: PropDef; onRename: (n: string) => Promise<boolean>; onChoices: (o: string[]) => Promise<boolean>; onDelete: () => Promise<boolean> }) {
  const [name, setName] = useState(def.name); const [opts, setOpts] = useState(def.options.join(', ')); const [sure, setSure] = useState(false);
  const kind = PROP_TYPES.find((t) => t.type === def.type)?.label;
  return <View style={{ marginTop: 14 }}>
    <Text style={s.muted}>{kind}</Text>
    <TextInput value={name} onChangeText={setName} onEndEditing={() => { if (name.trim() && name.trim() !== def.name) void onRename(name.trim()); }} style={s.input} accessibilityLabel={`Name of ${def.name}`} maxLength={60} />
    {(def.type === 'select' || def.type === 'multi') && <TextInput value={opts} onChangeText={setOpts} onEndEditing={() => void onChoices(opts.split(',').map((x) => x.trim()).filter(Boolean))} style={s.input} placeholder="Choices, separated by commas" placeholderTextColor={THEME.muted} accessibilityLabel={`Choices for ${def.name}`} />}
    <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>{sure ? <><Btn kind="danger" small label="Yes, remove it and its values" onPress={() => void onDelete()} /><Btn kind="quiet" small label="Keep" onPress={() => setSure(false)} /></> : <Btn kind="quiet" small label="Remove" onPress={() => setSure(true)} />}</View>
  </View>;
}
