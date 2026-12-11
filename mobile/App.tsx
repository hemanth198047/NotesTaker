import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { openPhoneRepo, makeDeps } from './src/boot';
import { THEME } from './src/theme';
import { Block, blockText, plainBlock, withText } from './src/blocks';
import type { Repo } from '../src/data/repo';
import type { Note, Notebook, PMNode } from '../src/domain/types';
import { createNote, docToText } from '../src/domain/notes';
import { newId } from '../src/domain/ids';
import { signIn, syncOnce, SyncError, type SyncDeps } from '../src/sync/engine';

type Screen = { name: 'loading' } | { name: 'setup' } | { name: 'list' } | { name: 'note'; id: string };
const deviceIdOf = async (repo: Repo) => { let d = await repo.getMeta<string>('deviceId'); if (!d) { d = newId(); await repo.setMeta('deviceId', d); } return d; };

function Button({ label, onPress, kind = 'primary', disabled }: { label: string; onPress: () => void; kind?: 'primary' | 'quiet' | 'danger'; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [st.btn, kind === 'primary' && st.btnPrimary, kind === 'danger' && { borderColor: THEME.danger }, pressed && { opacity: 0.7 }, disabled && { opacity: 0.4 }]}>
    <Text style={[st.btnText, kind === 'primary' && { color: THEME.onAccent }, kind === 'danger' && { color: THEME.danger }]}>{label}</Text></Pressable>;
}

export default function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const repoRef = useRef<Repo | null>(null); const depsRef = useRef<SyncDeps | null>(null); const deviceRef = useRef('');
  const [notes, setNotes] = useState<Note[]>([]); const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [status, setStatus] = useState<string>(''); const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => { const r = repoRef.current; if (!r) return; setNotes(await r.allNotes()); setNotebooks(await r.allNotebooks()); }, []);
  const sync = useCallback(async () => {
    const d = depsRef.current; if (!d) return; setBusy(true); setStatus('Syncing…');
    try { const r = await syncOnce(d); await reload(); setStatus(r && typeof r === 'object' && 'conflicts' in r && (r as { conflicts: number }).conflicts ? 'Synced; some edits were kept as copies' : 'Up to date'); }
    catch (e) { setStatus(e instanceof SyncError || e instanceof Error ? e.message : 'Sync failed'); } finally { setBusy(false); }
  }, [reload]);

  useEffect(() => { (async () => {
    const repo = await openPhoneRepo(); repoRef.current = repo; deviceRef.current = await deviceIdOf(repo);
    const server = await repo.getSetting<string>('serverUrl', ''); const acc = await repo.sync.get('account');
    if (server && acc) { depsRef.current = makeDeps(repo, server); repo.setSyncOn(true); await reload(); setScreen({ name: 'list' }); void sync(); } else setScreen({ name: 'setup' });
  })(); }, [reload, sync]);

  if (screen.name === 'loading') return <SafeAreaView style={st.root}><ActivityIndicator color={THEME.accent} style={{ marginTop: 80 }} accessibilityLabel="Loading" /></SafeAreaView>;
  if (screen.name === 'setup') return <Setup onDone={async (server) => { const repo = repoRef.current!; await repo.setSetting('serverUrl', server); depsRef.current = makeDeps(repo, server); repo.setSyncOn(true); await repo.markAllDirty(); await reload(); setScreen({ name: 'list' }); void sync(); }} repo={() => repoRef.current!} />;
  if (screen.name === 'note') return <NoteScreen id={screen.id} repo={repoRef.current!} device={deviceRef.current} notes={notes} onBack={async () => { await reload(); setScreen({ name: 'list' }); void sync(); }} />;
  return <ListScreen notes={notes} notebooks={notebooks} status={status} busy={busy} onSync={sync}
    onOpen={(id) => setScreen({ name: 'note', id })}
    onNew={async (nb) => { const n = createNote({ deviceId: deviceRef.current, notebookId: nb }); await repoRef.current!.putNote(n); await reload(); setScreen({ name: 'note', id: n.id }); }}
    onSignOut={async () => { const r = repoRef.current!; r.setSyncOn(false); await r.sync.del('account'); depsRef.current = null; setScreen({ name: 'setup' }); }} />;
}

function Setup({ onDone, repo }: { onDone: (server: string) => Promise<void>; repo: () => Repo }) {
  const [server, setServer] = useState('https://'); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [mode, setMode] = useState<'login' | 'register'>('login'); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    setErr(''); setBusy(true);
    try {
      const url = server.trim().replace(/\/+$/, ''); if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.)/.test(url)) throw new Error('Use the https:// address of your Notecary server.');
      const ch = await signIn(makeDeps(repo(), url), mode, email.trim(), pw);
      if (ch) throw new Error('This account uses two-step sign-in. That screen is not on the phone yet; turn it off on the web app for now.');
      await onDone(url);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not sign in.'); } finally { setBusy(false); }
  };
  return <SafeAreaView style={st.root}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}><ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
    <Text style={st.brand} accessibilityRole="header">Notecary</Text><Text style={st.muted}>Sign in to the same account you use on the web, and your notes appear here.</Text>
    <Text style={st.label}>Server address</Text><TextInput style={st.input} value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Server address" />
    <Text style={st.label}>Email</Text><TextInput style={st.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" accessibilityLabel="Email" />
    <Text style={st.label}>Password</Text><TextInput style={st.input} value={pw} onChangeText={setPw} secureTextEntry autoComplete="password" accessibilityLabel="Password" />
    {err ? <Text style={st.error} accessibilityRole="alert">{err}</Text> : null}
    <View style={{ gap: 10, marginTop: 16 }}><Button label={busy ? 'Working…' : mode === 'login' ? 'Sign in and sync' : 'Create account and sync'} onPress={go} disabled={busy || !email || !pw} />
      <Button kind="quiet" label={mode === 'login' ? 'I need an account' : 'I already have an account'} onPress={() => setMode(mode === 'login' ? 'register' : 'login')} /></View>
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

function ListScreen({ notes, notebooks, status, busy, onSync, onOpen, onNew, onSignOut }: { notes: Note[]; notebooks: Notebook[]; status: string; busy: boolean; onSync: () => void; onOpen: (id: string) => void; onNew: (nb: string | null) => void; onSignOut: () => void }) {
  const [q, setQ] = useState(''); const [nb, setNb] = useState<string | 'all' | 'trash'>('all');
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return notes.filter((n) => (nb === 'trash' ? n.state === 'trashed' : n.state === 'active' && (nb === 'all' || n.notebookId === nb)) && (!term || `${n.title} ${n.text}`.toLowerCase().includes(term)))
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
  }, [notes, nb, q]);
  return <SafeAreaView style={st.root}>
    <View style={st.bar}><Text style={st.brandSmall} accessibilityRole="header">Notecary</Text><View style={{ flexDirection: 'row', gap: 8 }}><Button kind="quiet" label={busy ? 'Syncing…' : 'Sync'} onPress={onSync} disabled={busy} /><Button kind="quiet" label="Sign out" onPress={onSignOut} /></View></View>
    <TextInput style={[st.input, { marginHorizontal: 16 }]} placeholder="Search notes" placeholderTextColor={THEME.muted} value={q} onChangeText={setQ} accessibilityLabel="Search notes" />
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 12, gap: 8 }}>
      {([['all', 'All notes'], ...notebooks.filter((b) => b.state === 'active').map((b) => [b.id, b.name] as const), ['trash', 'Trash']] as const).map(([id, name]) => (
        <Pressable key={id} accessibilityRole="button" accessibilityState={{ selected: nb === id }} onPress={() => setNb(id)} style={[st.chip, nb === id && st.chipOn]}><Text style={[st.chipText, nb === id && { color: THEME.onAccent }]}>{name}</Text></Pressable>))}
    </ScrollView>
    {status ? <Text style={st.status} accessibilityLiveRegion="polite">{status}</Text> : null}
    <FlatList data={shown} keyExtractor={(n) => n.id} contentContainerStyle={{ padding: 16, gap: 10 }}
      ListEmptyComponent={<Text style={st.muted}>{q ? 'No notes match that search.' : nb === 'trash' ? 'Trash is empty.' : 'No notes here yet. Tap New note, or sync to bring in your web notes.'}</Text>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityLabel={`${item.title || 'Untitled note'}${item.pinned ? ', pinned' : ''}`} onPress={() => onOpen(item.id)} style={st.card}>
        <Text style={st.cardTitle} numberOfLines={1}>{item.pinned ? '📌 ' : ''}{item.title || 'Untitled note'}</Text><Text style={st.cardBody} numberOfLines={2}>{item.text || 'Empty note'}</Text></Pressable>} />
    <View style={st.fab}><Button label="New note" onPress={() => onNew(nb === 'all' || nb === 'trash' ? null : nb)} /></View>
    <StatusBar style="auto" />
  </SafeAreaView>;
}

function NoteScreen({ id, repo, device, notes, onBack }: { id: string; repo: Repo; device: string; notes: Note[]; onBack: () => void }) {
  const note = notes.find((n) => n.id === id);
  const [title, setTitle] = useState(note?.title ?? ''); const [doc, setDoc] = useState<PMNode | null>(note?.doc ?? null); const [dirty, setDirty] = useState(false); const [saved, setSaved] = useState('');
  const save = useCallback(async (patch?: Partial<Note>) => {
    if (!note || !doc) return; const text = docToText(doc);
    await repo.putNote({ ...note, title, doc, text, ...patch, updatedAt: Date.now(), rev: note.rev + 1, deviceId: device }); setDirty(false); setSaved('Saved');
  }, [note, doc, title, repo, device]);
  useEffect(() => { if (!dirty) return; const t = setTimeout(() => { void save(); }, 900); return () => clearTimeout(t); }, [dirty, save]);
  if (!note || !doc) return <SafeAreaView style={st.root}><Text style={st.muted}>This note is not here any more.</Text><Button label="Back" onPress={onBack} /></SafeAreaView>;
  const locked = !!note.lock;
  return <SafeAreaView style={st.root}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
    <View style={st.bar}><Button kind="quiet" label="Back" onPress={async () => { if (dirty) await save(); onBack(); }} /><Text style={st.muted} accessibilityLiveRegion="polite">{dirty ? 'Editing…' : saved}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}><Button kind="quiet" label={note.pinned ? 'Unpin' : 'Pin'} onPress={async () => { await save({ pinned: !note.pinned }); onBack(); }} />
        <Button kind="danger" label={note.state === 'trashed' ? 'Restore' : 'Trash'} onPress={async () => { await save(note.state === 'trashed' ? { state: 'active', trashedAt: null } : { state: 'trashed', trashedAt: Date.now() }); onBack(); }} /></View></View>
    <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
      {locked ? <Text style={st.muted}>This note is locked with a passcode. Unlocking is not on the phone yet.</Text> : <>
        <TextInput style={st.titleInput} value={title} onChangeText={(t) => { setTitle(t); setDirty(true); }} placeholder="Title" placeholderTextColor={THEME.muted} accessibilityLabel="Note title" />
        {(doc.content ?? []).map((b, i) => <Block key={i} n={b} edit={plainBlock(b) ? { value: blockText(b), onChange: (t) => { setDoc({ ...doc, content: (doc.content ?? []).map((x, j) => (j === i ? withText(x, t) : x)) }); setDirty(true); } } : undefined} />)}
        {!(doc.content ?? []).length && <Button kind="quiet" label="Start writing" onPress={() => { setDoc({ ...doc, content: [{ type: 'paragraph' }] }); setDirty(true); }} />}
        {(doc.content ?? []).length > 0 && <Button kind="quiet" label="Add a paragraph" onPress={() => { setDoc({ ...doc, content: [...(doc.content ?? []), { type: 'paragraph' }] }); setDirty(true); }} />}</>}
    </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg }, bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  brand: { fontSize: 34, fontWeight: '800', color: THEME.accent, marginTop: 40 }, brandSmall: { fontSize: 22, fontWeight: '800', color: THEME.accent },
  muted: { color: THEME.muted, fontSize: 14, lineHeight: 20 }, label: { color: THEME.ink, fontWeight: '600', marginTop: 16, marginBottom: 6 }, error: { color: THEME.danger, marginTop: 12 }, status: { color: THEME.muted, paddingHorizontal: 16, fontSize: 13 },
  input: { borderWidth: 1, borderColor: THEME.line, backgroundColor: THEME.card, color: THEME.ink, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 44 },
  titleInput: { fontSize: 28, fontWeight: '800', color: THEME.ink, paddingVertical: 6, marginBottom: 8 },
  btn: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: THEME.line }, btnPrimary: { backgroundColor: THEME.accent, borderColor: THEME.accent }, btnText: { color: THEME.ink, fontWeight: '600', fontSize: 15 },
  chip: { minHeight: 36, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: THEME.line, backgroundColor: THEME.card }, chipOn: { backgroundColor: THEME.accent, borderColor: THEME.accent }, chipText: { color: THEME.ink, fontWeight: '600' },
  card: { backgroundColor: THEME.card, borderRadius: 14, borderWidth: 1, borderColor: THEME.line, padding: 14, minHeight: 64 }, cardTitle: { color: THEME.ink, fontSize: 17, fontWeight: '700' }, cardBody: { color: THEME.muted, marginTop: 4 },
  fab: { position: 'absolute', right: 16, bottom: 20 },
});
