import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { openPhoneRepo, makeDeps } from './src/boot';
import { signInMfa } from '../src/sync/engine';
import { THEME } from './src/theme';
import { EditorView, type EditorHandle } from './src/EditorView';
import type { Repo } from '../src/data/repo';
import type { Note, Notebook, PMNode } from '../src/domain/types';
import { createNote, docToText } from '../src/domain/notes';
import { SearchIndex } from '../src/domain/search';
import { cleanSavedQueries, type SavedQuery } from '../src/domain/queries';
import { cleanDefs, withField, type PropDef } from '../src/domain/props';
import { LibrarySheet, type LibraryActions } from './src/LibrarySheet';
import * as reminders from './src/reminders';
import { syncGeofences } from './src/geofence';
import { embedNotes } from './src/embedData';
import { sampleNotes } from './src/sample';
import { syncMessage, RETRY_MS, isOffline } from './src/connection';
import { MoreSheet } from './src/screens/More';
import { AiSheet } from './src/screens/Ai';
import { loadStyles, saveStyles, withStyle, moveStyles } from './src/tagStyle';
import type { TagStyle } from '../src/domain/colors';
import { Linking } from 'react-native';
import { initLocale, t } from './src/locale';
import Storage from 'expo-sqlite/kv-store';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { WIDGET_KEY, TodayView } from './src/widgets/androidWidget';
import { QUICK_CAPTURE_KEY } from './src/screens/QuickCapture';
import type { LiveConfig, LiveInfo } from './src/EditorView';
import { PluginsSheet } from './src/screens/Plugins';
import { SidePane } from './src/screens/SidePane';
import { ErrorBoundary } from './src/ErrorBoundary';
import * as QuickActions from 'expo-quick-actions';
import { parseLink, QUICK_ACTIONS, type LinkAction } from './src/links';
import { widgetProps } from './src/widgetData';
import TodayWidget from './src/widgets/TodayWidget';
import { useShareIntent } from 'expo-share-intent';
import { noteForShare } from './src/shareIn';
import { addFromUri } from './src/files';
import { nodeFor, appendNode } from './src/media';
import { fileTextByNote } from './src/fileText';
import { laterChange, SHARED_POLL_MS } from './src/liveSync';
import { BesidePicker } from './src/screens/Blocks';
import { BlockSheet } from './src/screens/Blocks';
import { PropertiesSheet } from './src/screens/Props';
import { ExportNoteSheet } from './src/screens/Transfer';
import { RemindSheet } from './src/screens/Connections';
import type { Ctx } from './src/ctx';
import { Row, Sheet, Ask, Confirm } from './src/ui';
import { FindBar, FootnotesSheet, HistorySheet, InsertSheet, OutlineSheet, PresentSheet, ReadingSheet, SourceSheet } from './src/screens/NoteTools';
import { AttachSheet, ScanSheet, SketchSheet } from './src/screens/Media';
import { AudioTools, LectureSheet, type AudioHandle } from './src/screens/Audio';
import { CiteSheet, MathSheet, PlaceSheet } from './src/screens/Extras';
import { dataUrlOf } from './src/files';
import type { FileMeta } from '../src/domain/files';
import * as locks from './src/locks';
import { LockSheet, UnlockPane, TwoStepSheet, EncryptionSheet, AccountSheet } from './src/screens/Security';
import { ShareSheet, CommentsSheet, SpacesSheet } from './src/screens/Share';
import { GraphSheet, FilterSheet } from './src/screens/Organise';
import { applyBulk, cleanDensity, type Density, type Bulk } from './src/organise';
import { applyFilter, NO_FILTER, isFiltering, type ListFilter } from '../src/domain/listFilter';
import { snapshotOf, pruneList, cleanReading, DEFAULT_READING, type Reading } from './src/organise';
import type { Version } from '../src/domain/versions';
import { DetailsSheet } from './src/DetailsSheet';
import { listFor, planSaveNotebook, planDeleteNotebook, planRenameTag, planRemoveTag, touch, withDoc, copyOf, type Filter } from './src/library';
import { newId } from '../src/domain/ids';
import { signIn, syncOnce, SyncError, spacesList, type SyncDeps } from '../src/sync/engine';

type Screen = { name: 'loading' } | { name: 'setup' } | { name: 'list' } | { name: 'note'; id: string };
const deviceIdOf = async (repo: Repo) => { let d = await repo.getMeta<string>('deviceId'); if (!d) { d = newId(); await repo.setMeta('deviceId', d); } return d; };

function Button({ label, onPress, kind = 'primary', disabled }: { label: string; onPress: () => void; kind?: 'primary' | 'quiet' | 'danger'; disabled?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} style={({ pressed }) => [st.btn, kind === 'primary' && st.btnPrimary, kind === 'danger' && { borderColor: THEME.danger }, pressed && { opacity: 0.7 }, disabled && { opacity: 0.4 }]}>
    <Text style={[st.btnText, kind === 'primary' && { color: THEME.onAccent }, kind === 'danger' && { color: THEME.danger }]}>{label}</Text></Pressable>;
}

let launchedOnce = false;
export default function App() { return <ErrorBoundary><AppInner /></ErrorBoundary>; }
function AppInner() {
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const repoRef = useRef<Repo | null>(null); const depsRef = useRef<SyncDeps | null>(null); const deviceRef = useRef('');
  const [notes, setNotes] = useState<Note[]>([]); const [notebooks, setNotebooks] = useState<Notebook[]>([]);
  const [rev, setRev] = useState(0); const [status, setStatus] = useState<string>(''); const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedQuery[]>([]); const [defs, setDefs] = useState<PropDef[]>([]); const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const [fileText, setFileText] = useState<Record<string, string>>({});
  const index = useMemo(() => { const i = new SearchIndex(); i.rebuild(notes, fileText); return i; }, [notes, fileText]);

  const reload = useCallback(async () => { const r = repoRef.current; if (!r) return; void r.allFileMetas().then((m) => setFileText(fileTextByNote(m))).catch(() => 0); setNotes(await r.allNotes()); setNotebooks(await r.allNotebooks()); setSaved(cleanSavedQueries(await r.getSetting<unknown>('savedQueries', []))); setDefs(cleanDefs((await r.getSetting<{ defs?: unknown }>('propdefs', {}))?.defs)); }, []);
  // Locked notes close again after a minute in the background (L), reminders are rescheduled whenever notes change (G04).
  useEffect(() => { let left = 0; const sub = AppState.addEventListener('change', (st) => { if (st !== 'active') left = Date.now(); else if (left && Date.now() - left > 60_000) { locks.forgetAll(); setRev((r) => r + 1); left = 0; } }); return () => sub.remove(); }, []);
  // Addresses (notecary://...) from quick actions, widgets and Shortcuts open parts of the app (J04, J05).
  const [link, setLink] = useState<LinkAction>(null);
  const handleLink = useCallback(async (url: string | null | undefined) => {
    const a = parseLink(url); if (!a || !repoRef.current) return;
    if (a.kind === 'new') { const n = createNote({ deviceId: deviceRef.current }); await repoRef.current.putNote(n); await reload(); setScreen({ name: 'note', id: n.id } as never); }
    else if (a.kind === 'note') setScreen({ name: 'note', id: a.id } as never); else { setScreen({ name: 'list' }); setLink(a); }
  }, [reload]);
  useEffect(() => { if (screen.name === 'loading' || screen.name === 'setup') return; void Linking.getInitialURL().then((u) => { const first = !launchedOnce; launchedOnce = true; let quick = false; try { quick = first && Storage.getItemSync(QUICK_CAPTURE_KEY) === '1'; } catch { quick = false; } void handleLink(u ?? (quick ? 'notecary://new' : null)); }); const sub = Linking.addEventListener('url', (e) => void handleLink(e.url)); return () => sub.remove(); }, [screen.name === 'loading' || screen.name === 'setup']); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void QuickActions.setItems(QUICK_ACTIONS).catch(() => 0); const sub = QuickActions.addListener((a) => void handleLink(a.params?.href as string | undefined)); return () => sub.remove(); }, [handleLink]);
  useEffect(() => { if (screen.name === 'loading' || screen.name === 'setup') return; try { const wp = widgetProps(notes); if (Platform.OS === 'android') { void Storage.setItem(WIDGET_KEY, JSON.stringify(wp)).then(() => requestWidgetUpdate({ widgetName: 'NotecaryToday', renderWidget: () => TodayView(wp), widgetNotFound: () => undefined })).catch(() => undefined); } else void TodayWidget.updateSnapshot(wp); } catch { /* not on a build with widgets */ } }, [notes]); // eslint-disable-line react-hooks/exhaustive-deps
  // Something shared from another app becomes a note (J03).
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntent();
  useEffect(() => {
    if (!hasShareIntent || !repoRef.current || screen.name === 'loading' || screen.name === 'setup') return;
    void (async () => {
      const r = noteForShare({ type: shareIntent.type, text: shareIntent.text, webUrl: shareIntent.webUrl, title: shareIntent.meta?.title, files: (shareIntent.files ?? []).map((f) => ({ ...f })) }, deviceRef.current);
      resetShareIntent(); if (!r) { setStatus('Nothing to save from that share.'); return; }
      let note = r.note; const repo = repoRef.current!; let skipped = 0;
      for (const f of r.files.slice(0, 20)) { const a = await addFromUri(repo, note.id, { uri: f.path.startsWith('file:') ? f.path : `file://${f.path}`, name: f.fileName, mime: f.mimeType, w: f.width ?? undefined, h: f.height ?? undefined, duration: f.duration ?? undefined }); if (a.ok) note = { ...note, doc: appendNode(note.doc, nodeFor(a.meta)) }; else skipped++; }
      await repo.putNote(note); await reload(); setStatus(skipped ? `Saved. ${skipped} file${skipped === 1 ? '' : 's'} could not be added.` : 'Saved from the share.'); setScreen({ name: 'note', id: note.id } as never);
    })();
  }, [hasShareIntent]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { reminders.setup(); const sub = reminders.onTap((id) => setScreen({ name: 'note', id } as never)); return () => sub.remove(); }, []);
  useEffect(() => { if (screen.name !== 'loading' && screen.name !== 'setup') void reminders.syncReminders(notes).catch(() => 0); void syncGeofences(notes).catch(() => 0); }, [notes]); // eslint-disable-line react-hooks/exhaustive-deps
  const sync = useCallback(async () => {
    const d = depsRef.current; if (!d) return; setBusy(true); setStatus('Syncing…');
    try { const r = await syncOnce(d); await reload(); setStatus(r && typeof r === 'object' && 'conflicts' in r && (r as { conflicts: number }).conflicts ? 'Synced; some edits were kept as copies' : 'Up to date'); }
    catch (e) { setStatus(syncMessage(e)); } finally { setBusy(false); }
  }, [reload]);
  // Retry quietly: when the app returns to the front, and every minute while the last sync failed.
  useEffect(() => { const sub = AppState.addEventListener('change', (st) => { if (st === 'active') void sync(); }); return () => sub.remove(); }, [sync]);
  useEffect(() => { if (!isOffline(status) && !/^Sync failed/.test(status)) return; const t = setInterval(() => void sync(), RETRY_MS); return () => clearInterval(t); }, [status, sync]);

  useEffect(() => { (async () => {
    const repo = await openPhoneRepo(); repoRef.current = repo; await initLocale(repo); deviceRef.current = await deviceIdOf(repo);
    if (!(await repo.getSetting<boolean>('sampled', false))) { await repo.setSetting('sampled', true); if (!(await repo.allNotes()).length) await repo.putNotes(sampleNotes(deviceRef.current)); }
    const server = await repo.getSetting<string>('serverUrl', ''); const acc = await repo.sync.get('account');
    if (server && acc) { depsRef.current = makeDeps(repo, server); repo.setSyncOn(true); await reload(); setScreen({ name: 'list' }); void sync(); }
    else if (await repo.getSetting<boolean>('localOnly', false)) { await reload(); setScreen({ name: 'list' }); } else setScreen({ name: 'setup' });
  })(); }, [reload, sync]);

  const libraryActions: LibraryActions = {
    async saveNotebook(existing, name, hue, parentId) {
      const plan = planSaveNotebook(existing, name, hue, parentId, notebooks); if (!plan.ok) return plan.reason;
      await repoRef.current!.putNotebook(plan.notebook); await reload(); return null;
    },
    async deleteNotebook(id) {
      const plan = planDeleteNotebook(id, notebooks, notes, deviceRef.current); if (!plan.ok) return plan.reason; const r = repoRef.current!;
      await r.putNotes(plan.notes); await r.putNotebooks(plan.notebooks); await r.deleteNotebook(plan.deleteId);
      setFilter((f) => (f.kind === 'notebook' && f.id === id ? { kind: 'all' } : f)); await reload(); return null;
    },
    async renameTag(from, to) { await repoRef.current!.putNotes(planRenameTag(notes, from, to, deviceRef.current)); await reload(); },
    async removeTag(path) { await repoRef.current!.putNotes(planRemoveTag(notes, path, deviceRef.current)); await reload(); },
  };
  const ctx = (): Ctx => ({ repo: repoRef.current!, deps: depsRef.current, device: deviceRef.current, server: depsRef.current?.base ?? '', notes, notebooks, saved, defs, reload, sync,
    open: (id) => setScreen({ name: 'note', id }), say: setStatus, save: async (n) => { await repoRef.current!.putNote(n); await reload(); } });
  if (screen.name === 'loading') return <SafeAreaView style={st.root}><ActivityIndicator color={THEME.accent} style={{ marginTop: 80 }} accessibilityLabel="Loading" /></SafeAreaView>;
  if (screen.name === 'setup') return <Setup onLocal={async () => { await repoRef.current!.setSetting('localOnly', true); await reload(); setScreen({ name: 'list' }); }} onDone={async (server) => { const repo = repoRef.current!; await repo.setSetting('serverUrl', server); depsRef.current = makeDeps(repo, server); repo.setSyncOn(true); await repo.markAllDirty(); await reload(); setScreen({ name: 'list' }); void sync(); }} repo={() => repoRef.current!} />;
  if (screen.name === 'note') return <NoteScreen key={`${screen.id}:${rev}`} remount={() => setRev((r) => r + 1)} id={screen.id} repo={repoRef.current!} device={deviceRef.current} notes={notes} notebooks={notebooks} defs={defs} reload={reload} ctx={ctx} onOpen={async (nid) => { await reload(); setScreen({ name: 'note', id: nid }); }} onBack={async () => { await reload(); setScreen({ name: 'list' }); void sync(); }} />;
  return <ListScreen link={link} linkDone={() => setLink(null)} notes={notes} notebooks={notebooks} saved={saved} index={index} filter={filter} setFilter={setFilter} actions={libraryActions} status={status} busy={busy} onSync={sync} ctx={ctx}
    onOpen={(id) => setScreen({ name: 'note', id })}
    onNew={async (nb) => { const n = createNote({ deviceId: deviceRef.current, notebookId: nb }); await repoRef.current!.putNote(n); await reload(); setScreen({ name: 'note', id: n.id }); }}
    onSignOut={async () => { const r = repoRef.current!; await r.setSetting('localOnly', false); r.setSyncOn(false); await r.sync.del('account'); depsRef.current = null; setScreen({ name: 'setup' }); }} />;
}

function Setup({ onDone, onLocal, repo }: { onDone: (server: string) => Promise<void>; onLocal: () => Promise<void>; repo: () => Repo }) {
  const [mfa, setMfa] = useState<null | { ticket: string; url: string; methods: { totp: boolean; recovery: boolean } }>(null); const [code, setCode] = useState(''); const [useRec, setUseRec] = useState(false);
  const [server, setServer] = useState('https://'); const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [mode, setMode] = useState<'login' | 'register'>('login'); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async () => {
    setErr(''); setBusy(true);
    try {
      const url = server.trim().replace(/\/+$/, ''); if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|10\.|192\.168\.)/.test(url)) throw new Error('Use the https:// address of your Notecary server.');
      const ch = await signIn(makeDeps(repo(), url), mode, email.trim(), pw);
      if (ch) { setMfa({ ticket: ch.ticket, url, methods: ch.methods }); return; }
      await onDone(url);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not sign in.'); } finally { setBusy(false); }
  };
  const finish = async () => { if (!mfa) return; setErr(''); setBusy(true); try { await signInMfa(makeDeps(repo(), mfa.url), mfa.ticket, useRec ? { recovery: code.trim() } : { totp: code.trim() }); await onDone(mfa.url); } catch (e) { setErr(e instanceof Error ? e.message : 'That code did not work.'); } finally { setBusy(false); } };
  if (mfa) return <SafeAreaView style={st.root}><ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled"><Text style={st.brand} accessibilityRole="header">Two-step sign-in</Text>
    <Text style={st.muted}>{useRec ? 'Enter one of your recovery codes.' : 'Enter the 6-digit code from your authenticator app.'}</Text>
    <TextInput style={st.input} value={code} onChangeText={setCode} autoCapitalize="none" keyboardType={useRec ? 'default' : 'number-pad'} accessibilityLabel={useRec ? 'Recovery code' : 'Code from the app'} />
    {err ? <Text style={st.error} accessibilityRole="alert">{err}</Text> : null}
    <View style={{ gap: 10, marginTop: 16 }}><Button label={busy ? 'Checking…' : 'Continue'} onPress={finish} disabled={busy || !code.trim()} />{mfa.methods.recovery && <Button kind="quiet" label={useRec ? 'Use the app code instead' : 'Use a recovery code'} onPress={() => { setUseRec(!useRec); setCode(''); }} />}<Button kind="quiet" label="Back" onPress={() => { setMfa(null); setCode(''); }} /></View></ScrollView></SafeAreaView>;
  return <SafeAreaView style={st.root}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}><ScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled">
    <Text style={st.brand} accessibilityRole="header">Notecary</Text><Text style={st.muted}>Sign in to the same account you use on the web, and your notes appear here.</Text>
    <Text style={st.label}>Server address</Text><TextInput style={st.input} value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Server address" />
    <Text style={st.label}>Email</Text><TextInput style={st.input} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" accessibilityLabel="Email" />
    <Text style={st.label}>Password</Text><TextInput style={st.input} value={pw} onChangeText={setPw} secureTextEntry autoComplete="password" accessibilityLabel="Password" />
    {err ? <Text style={st.error} accessibilityRole="alert">{err}</Text> : null}
    <View style={{ gap: 10, marginTop: 16 }}><Button label={busy ? 'Working…' : mode === 'login' ? 'Sign in and sync' : 'Create account and sync'} onPress={go} disabled={busy || !email || !pw} />
      <Button kind="quiet" label={mode === 'login' ? 'I need an account' : 'I already have an account'} onPress={() => setMode(mode === 'login' ? 'register' : 'login')} /><Button kind="quiet" label="Use without an account" onPress={onLocal} /></View><Text style={[st.muted, { marginTop: 12 }]}>Without an account everything stays on this phone. You can sign in later from Tools, then Account, and your notes will sync up.</Text>
  </ScrollView></KeyboardAvoidingView></SafeAreaView>;
}

const filterName = (f: Filter, notebooks: Notebook[], saved: SavedQuery[]) => f.kind === 'notebook' ? (notebooks.find((b) => b.id === f.id)?.name ?? 'Notebook') : f.kind === 'tag' ? `#${f.path}` : f.kind === 'smart' ? (saved.find((q) => q.id === f.id)?.name ?? 'Smart folder') : ({ all: 'All notes', favorites: 'Favorites', archive: 'Archive', trash: 'Trash', search: 'Search' } as const)[f.kind];

function ListScreen({ notes, notebooks, saved, index, filter, setFilter, actions, status, busy, onSync, ctx, onOpen, onNew, onSignOut, link, linkDone }: { link: LinkAction; linkDone: () => void; ctx: () => Ctx; notes: Note[]; notebooks: Notebook[]; saved: SavedQuery[]; index: SearchIndex; filter: Filter; setFilter: (f: Filter) => void; actions: LibraryActions; status: string; busy: boolean; onSync: () => void; onOpen: (id: string) => void; onNew: (nb: string | null) => void; onSignOut: () => void }) {
  const [tagStyles, setTagStyles] = useState<Record<string, TagStyle>>({}); useEffect(() => { void loadStyles(ctx().repo).then(setTagStyles); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [q, setQ] = useState(''); const searchBox = useRef<ComponentRef<typeof TextInput>>(null); const [moreTool, setMoreTool] = useState<string | undefined>(undefined); const [lib, setLib] = useState(false); const [more, setMore] = useState(false); const [lf, setLf] = useState<ListFilter>(NO_FILTER); const [filt, setFilt] = useState(false);
  useEffect(() => { if (!link) return; if (link.kind === 'search') setTimeout(() => searchBox.current?.focus(), 300); else if (link.kind === 'tasks' || link.kind === 'review') { setMoreTool(link.kind); setMore(true); } else if (link.kind === 'inbox') setFilter({ kind: 'all' }); linkDone(); }, [link]); // eslint-disable-line react-hooks/exhaustive-deps
  const [density, setDensity] = useState<Density>('comfortable'); const [sel, setSel] = useState<Set<string> | null>(null); const [bulkAsk, setBulkAsk] = useState<null | 'tag' | 'move' | 'trash'>(null);
  useEffect(() => { void ctx().repo.getSetting<unknown>('listView', 'comfortable').then((v) => setDensity(cleanDensity(v))); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const doBulk = async (b: Bulk) => { const c = ctx(); if (!sel) return; const changed = applyBulk(notes, sel, b, c.device); if (changed.length) await c.repo.putNotes(changed); await c.reload(); setSel(null); setBulkAsk(null); c.say(`${changed.length} note${changed.length === 1 ? '' : 's'} updated`); };
  const shown = useMemo(() => {
    const base = applyFilter(listFor(filter, notes, notebooks, saved, index), lf);
    if (!q.trim()) return base;
    const hits = new Map(index.search(q).map((h, i) => [h.id, i])); // best match first; typos and word starts still match
    return base.filter((n) => hits.has(n.id)).sort((a, b) => hits.get(a.id)! - hits.get(b.id)!);
  }, [notes, notebooks, saved, index, filter, q, lf]);
  const newIn = filter.kind === 'notebook' ? filter.id : null;
  return <SafeAreaView style={st.root}>
    <View style={st.bar}><Text style={st.brandSmall} accessibilityRole="header">Notecary</Text><View style={{ flexDirection: 'row', gap: 8 }}><Button kind="quiet" label={busy ? 'Syncing…' : 'Sync'} onPress={onSync} disabled={busy} /><Button kind="quiet" label="Tools" onPress={() => setMore(true)} /><Button kind="quiet" label="Sign out" onPress={onSignOut} /></View></View>
    <View style={{ flexDirection: 'row', gap: 8, marginHorizontal: 16, alignItems: 'center' }}>
      <Button kind="quiet" label={`Library: ${filterName(filter, notebooks, saved)}`} onPress={() => setLib(true)} />
      <TextInput ref={searchBox} style={[st.input, { flex: 1 }]} placeholder={t('Search notes')} placeholderTextColor={THEME.muted} value={q} onChangeText={setQ} accessibilityLabel="Search notes" clearButtonMode="while-editing" /></View>
    <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 6, flexWrap: 'wrap' }}>
      <Button kind={isFiltering(lf) ? 'primary' : 'quiet'} label={isFiltering(lf) ? 'Filtered' : 'Filter'} onPress={() => setFilt(true)} />
      <Button kind="quiet" label={`View: ${density}`} onPress={() => { const n: Density = density === 'comfortable' ? 'compact' : density === 'compact' ? 'cards' : 'comfortable'; setDensity(n); void ctx().repo.setSetting('listView', n); }} />
      <Button kind={sel ? 'primary' : 'quiet'} label={sel ? 'Cancel select' : 'Select'} onPress={() => setSel(sel ? null : new Set())} /></View>
    {sel && <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 16, paddingTop: 6, flexWrap: 'wrap', alignItems: 'center' }} accessibilityRole="toolbar"><Text style={st.muted} accessibilityLiveRegion="polite">{sel.size} selected</Text>
      <Button kind="quiet" label="All shown" onPress={() => setSel(new Set(shown.map((n) => n.id)))} /><Button kind="quiet" label="Favorite" onPress={() => doBulk({ kind: 'favorite', on: true })} disabled={!sel.size} /><Button kind="quiet" label="Archive" onPress={() => doBulk({ kind: 'archive' })} disabled={!sel.size} /><Button kind="quiet" label="Tag" onPress={() => setBulkAsk('tag')} disabled={!sel.size} /><Button kind="quiet" label="Move" onPress={() => setBulkAsk('move')} disabled={!sel.size} /><Button kind="danger" label="Trash" onPress={() => setBulkAsk('trash')} disabled={!sel.size} /></View>}
    {status ? <Text style={[st.status, isOffline(status) && { backgroundColor: THEME.card, color: THEME.ink, fontWeight: '700' }]} accessibilityLiveRegion="polite">{status}</Text> : null}
    <FlatList data={shown} keyExtractor={(n) => n.id} contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: 90 }}
      ListEmptyComponent={<Text style={st.muted}>{q ? 'No notes match that search.' : filter.kind === 'trash' ? 'Trash is empty.' : filter.kind === 'all' ? 'No notes here yet. Tap New note, or sync to bring in your web notes.' : 'Nothing here yet.'}</Text>}
      renderItem={({ item }) => <Pressable accessibilityRole="button" accessibilityState={{ selected: !!sel?.has(item.id) }} accessibilityLabel={`${sel?.has(item.id) ? 'Selected, ' : ''}${item.title || 'Untitled note'}${item.pinned ? ', pinned' : ''}${item.favorite ? ', favorite' : ''}`} onPress={() => (sel ? setSel(new Set(sel.has(item.id) ? [...sel].filter((x) => x !== item.id) : [...sel, item.id])) : onOpen(item.id))} onLongPress={() => !sel && setSel(new Set([item.id]))} style={[st.card, density === 'compact' && { minHeight: 44, paddingVertical: 8 }, sel?.has(item.id) && { borderColor: THEME.accent, borderWidth: 2 }]}>
        <Text style={st.cardTitle} numberOfLines={1}>{item.pinned ? '📌 ' : ''}{item.favorite ? '★ ' : ''}{item.title || 'Untitled note'}</Text>{density !== 'compact' && <Text style={st.cardBody} numberOfLines={density === 'cards' ? 5 : 2}>{item.text || 'Empty note'}</Text>}
        {item.tags.length > 0 && <Text style={st.tags} numberOfLines={1}>{item.tags.map((t) => `#${t}`).join('  ')}</Text>}</Pressable>} />
    <View style={st.fab}><Button label="New note" onPress={() => onNew(newIn)} /></View>
    {lib && <LibrarySheet notes={notes} notebooks={notebooks} saved={saved} filter={filter} onPick={setFilter} onClose={() => setLib(false)} actions={{ ...actions, renameTag: async (a, b) => { await actions.renameTag(a, b); const n = moveStyles(tagStyles, a, b.replace(/^#/, '').trim().toLowerCase()); setTagStyles(n); await saveStyles(ctx().repo, n); } }} tagStyles={tagStyles} onTagStyle={(path, st) => { const next = withStyle(tagStyles, path, st); setTagStyles(next); void saveStyles(ctx().repo, next); }} />}
    {filt && <FilterSheet c={ctx()} value={lf} onChange={setLf} onClose={() => setFilt(false)} />}
    {bulkAsk === 'tag' && <Ask title="Add which tag to the selected notes?" action="Add tag" placeholder="e.g. exam/biology" onDone={(v) => doBulk({ kind: 'tag', tag: v.trim().replace(/^#/, '') })} onCancel={() => setBulkAsk(null)} />}
    {bulkAsk === 'trash' && sel && <Confirm title={`Move ${sel.size} notes to trash?`} body="They stay in Trash for 30 days and can be restored." action="Move to trash" onDone={() => doBulk({ kind: 'trash' })} onCancel={() => setBulkAsk(null)} />}
    {bulkAsk === 'move' && <Sheet title="Move to notebook" onClose={() => setBulkAsk(null)}><Row label="No notebook" onPress={() => doBulk({ kind: 'move', notebookId: null })}><Text style={{ color: THEME.ink }}>No notebook</Text></Row>{notebooks.filter((b) => b.state === 'active').map((b) => <Row key={b.id} label={b.name} onPress={() => doBulk({ kind: 'move', notebookId: b.id })}><Text style={{ color: THEME.ink, fontSize: 16 }}>{b.name}</Text></Row>)}</Sheet>}
    {more && <MoreSheet c={ctx()} signOut={onSignOut} initial={moreTool} onClose={() => { setMore(false); setMoreTool(undefined); }} />}
    <StatusBar style="auto" />
  </SafeAreaView>;
}

function NoteScreen({ remount, id, repo, device, notes, notebooks, defs, reload, onBack, onOpen, ctx }: { remount: () => void; ctx: () => Ctx; id: string; repo: Repo; device: string; notes: Note[]; notebooks: Notebook[]; defs: PropDef[]; reload: () => Promise<void>; onBack: () => void; onOpen: (id: string) => void }) {
  const note = notes.find((n) => n.id === id);
  const opened = note?.lock ? locks.contentOf(note.id) : null; const [title, setTitle] = useState(opened?.title ?? note?.title ?? ''); const docRef = useRef<PMNode | null>(opened?.doc ?? note?.doc ?? null); const [dirty, setDirty] = useState(false); const [saved, setSaved] = useState(''); const [words, setWords] = useState(0);
  const dirtyRef = useRef(false); const noteRef = useRef(note); noteRef.current = note ?? noteRef.current; const titleRef = useRef(title); titleRef.current = title;
  const editor = useRef<EditorHandle>(null); const [details, setDetails] = useState(false);
  const [panel, setPanel] = useState<null | 'share' | 'comments' | 'lock' | 'attach' | 'sketch' | 'scan' | 'math' | 'place' | 'cite' | 'lecture' | 'insert' | 'menu' | 'outline' | 'footnotes' | 'source' | 'reading' | 'present' | 'history' | 'graph' | 'ai' | 'export' | 'remind' | 'props' | 'plugins' | 'block' | 'beside'>(null); const { width: winW } = useWindowDimensions(); const wide = winW >= 700; const [sideId, setSideId] = useState<string | null>(null); const sideNote = sideId ? notes.find((n) => n.id === sideId && !n.lock) ?? null : null; const [sel, setSel] = useState(''); const [find, setFind] = useState<{ on: boolean; count: number; index: number }>({ on: false, count: 0, index: -1 });
  const [fns, setFns] = useState<{ pos: number; text: string }[]>([]); const [focus, setFocus] = useState(false); const [reading, setReading] = useState<Reading>(DEFAULT_READING); const [retention, setRetention] = useState(30); const lastSnap = useRef<number | null | undefined>(undefined);
  const audio = useRef<AudioHandle>(null); const [fileMeta, setFileMeta] = useState<Record<string, FileMeta>>({}); const startFlag = useRef(true);
  const loadFiles = useCallback(async () => { const ids = new Set(await repo.fileIdsOfNote(id)); const m: Record<string, FileMeta> = {}; for (const f of await repo.allFileMetas()) if (ids.has(f.id)) m[f.id] = f; setFileMeta(m); editor.current?.files(m); }, [repo, id]);
  useEffect(() => { void loadFiles(); }, [loadFiles]);
  const insertNode = (n: PMNode) => { editor.current?.cmd('insertNode', n); void loadFiles(); };
  const insertText = (t: string) => editor.current?.cmd('insertText', t);
  useEffect(() => { (async () => { setReading(cleanReading(await repo.getSetting<unknown>('reading', null))); const d = await repo.getSetting<number>('versionRetentionDays', 30); setRetention(typeof d === 'number' ? d : 30); })(); }, [repo]);
  const known = useMemo(() => embedNotes(notes), [notes]);
  const save = useCallback(async (patch?: Partial<Note>) => {
    const n = noteRef.current; const doc = docRef.current; if (!n || !doc) return;
    if (n.lock) { const r = await locks.reseal(n, { title: titleRef.current, doc }, device); if (r) { await repo.putNote(r); noteRef.current = r; setDirty(false); setSaved('Saved (locked)'); } else setSaved('Could not save: unlock the note again.'); return; }
    let next: Note; try { next = touch(withDoc(n, doc, device, titleRef.current), patch ?? {}, device); } catch (e) { setSaved(e instanceof Error ? e.message : 'Could not save'); return; }
    try { // history keeps the text from before this burst of editing, at most once per five minutes
      if (lastSnap.current === undefined) lastSnap.current = await repo.latestVersionAt(n.id).catch(() => null);
      const v = snapshotOf(n, lastSnap.current ?? null); if (v) { lastSnap.current = v.savedAt; await repo.putVersion(v); const days = await repo.getSetting<number>('versionRetentionDays', 30); await repo.deleteVersions(pruneList(await repo.versionSummary(), Date.now(), typeof days === 'number' ? days : 30)); }
    } catch { /* history is a convenience: never block saving */ }
    await repo.putNote(next); noteRef.current = next; setDirty(false); setSaved('Saved');
  }, [repo, device]);
  useEffect(() => { if (!dirty) return; const t = setTimeout(() => { void save(); }, 900); return () => clearTimeout(t); }, [dirty, save]);
  if (!note || !docRef.current) return <SafeAreaView style={st.root}><Text style={st.muted}>This note is not here any more.</Text><Button label="Back" onPress={onBack} /></SafeAreaView>;
  const locked = !!note.lock && !locks.isOpen(note.id); const trashed = note.state === 'trashed';
  dirtyRef.current = dirty;
  // A note in a shared notebook: look for other people's changes every 6 seconds and show them when nothing here is unsaved (H02).
  const shared = !!(note?.notebookId && notebooks.find((b) => b.id === note.notebookId)?.spaceId);
  // H02: edit together with the others, with their cursors. The phone app holds the connection; the editor page does the shared editing.
  const [liveCfg, setLiveCfg] = useState<LiveConfig | null>(null); const [liveInfo, setLiveInfo] = useState<LiveInfo>({ mode: 'none', status: 'offline', writer: false, others: [] });
  const spaceId = note?.notebookId ? notebooks.find((b) => b.id === note.notebookId)?.spaceId ?? '' : '';
  useEffect(() => {
    setLiveCfg(null); setLiveInfo({ mode: 'none', status: 'offline', writer: false, others: [] }); if (!spaceId || locked || trashed || !ctx().deps) return; let stop = false;
    void (async () => { try {
      const d = ctx().deps!; const mine = (await spacesList(d)).find((x) => x.id === spaceId); if (stop || !mine || (mine.role !== 'owner' && mine.role !== 'edit')) return;
      const acc = await repo.sync.get<{ token: string }>('account'); if (stop || !acc?.token || !d.base) return;
      setLiveCfg({ url: `${d.base.replace(/^http/, 'ws')}/api/live`, token: acc.token, space: spaceId, note: id });
    } catch { /* no connection: the ordinary editor */ } })();
    return () => { stop = true; };
  }, [spaceId, locked, trashed, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const liveOn = liveInfo.mode === 'live'; const liveRef = useRef(false); liveRef.current = liveOn;
  useEffect(() => {
    if (!shared || locked || trashed) return; let stop = false;
    const t = setInterval(async () => {
      if (stop || dirtyRef.current || !ctx().deps) return;
      if (liveRef.current) { try { await ctx().sync(); } catch { /* offline */ } return; } // being edited live: the editor already has the others' changes
      try { await ctx().sync(); const fresh = await repo.getNote(id); if (stop || dirtyRef.current || !fresh || !noteRef.current) return; if (laterChange(noteRef.current, fresh)) { noteRef.current = fresh; await reload(); remount(); } } catch { /* offline: try again next time */ }
    }, SHARED_POLL_MS);
    return () => { stop = true; clearInterval(t); };
  }, [shared, locked, trashed, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const leave = async (then: () => void) => { if (dirty) await save(); then(); };
  return <SafeAreaView style={st.root}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
    {!focus && <View style={st.bar}><Button kind="quiet" label="Back" onPress={() => leave(onBack)} /><Text style={st.muted} accessibilityLiveRegion="polite">{dirty ? 'Editing…' : saved ? `${saved} · ${words || wordCountOf(note.text)} words` : `${wordCountOf(note.text)} words`}</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>{!locked && !trashed && <Button kind="quiet" label="Insert" onPress={() => setPanel('insert')} />}{!locked && !trashed && <Button kind="quiet" label="Attach" onPress={() => setPanel('attach')} />}{!locked && <Button kind="quiet" label="More" onPress={() => setPanel('menu')} />}<Button kind="quiet" label="Details" onPress={async () => { if (dirty) await save(); await reload(); setDetails(true); }} /><Button kind="quiet" label={note.pinned ? 'Unpin' : 'Pin'} onPress={async () => { await save({ pinned: !note.pinned }); onBack(); }} />
        <Button kind="danger" label={trashed ? 'Restore' : 'Trash'} onPress={async () => { await save(trashed ? { state: 'active', trashedAt: null } : { state: 'trashed', trashedAt: Date.now() }); onBack(); }} /></View></View>}
    {focus && <View style={{ alignItems: 'flex-end', paddingHorizontal: 12 }}><Button kind="quiet" label="Exit focus mode" onPress={() => setFocus(false)} /></View>}
    <AudioTools ref={audio} c={ctx()} noteId={id} getDoc={() => docRef.current!} insert={insertNode} insertText={insertText} onSaved={() => void loadFiles()} atSentenceStart={() => startFlag.current} />
    {find.on && <FindBar ed={editor} count={find.count} index={find.index} onClose={() => setFind({ on: false, count: 0, index: -1 })} />}
    {locked && !locks.isOpen(id) ? <UnlockPane note={note} onOpened={remount} /> : <>
      <TextInput style={[st.titleInput, { paddingHorizontal: 16 }]} value={title} editable={!trashed} onChangeText={(t) => { setTitle(t); setDirty(true); }} placeholder="Title" placeholderTextColor={THEME.muted} accessibilityLabel="Note title" />
      {liveInfo.mode === 'deciding' ? <View style={{ paddingHorizontal: 12, paddingVertical: 4 }} accessibilityLiveRegion="polite"><Text style={st.muted}>Connecting so you can edit together… typing starts in a moment.</Text></View> : null}
      {liveOn && (liveInfo.others.length > 0 || liveInfo.status !== 'live') ? <View accessibilityRole="summary" accessibilityLiveRegion="polite" style={{ paddingHorizontal: 12, paddingVertical: 4, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
        {liveInfo.status !== 'live' ? <Text style={st.muted}>Offline: your changes are kept and join the others when the connection is back.</Text>
          : <>{liveInfo.others.map((o) => <View key={o.name} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 10 }}><View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: o.color, borderWidth: 1, borderColor: THEME.line, marginRight: 4 }} /><Text style={{ color: THEME.ink, fontWeight: '700' }}>{o.name}</Text></View>)}<Text style={st.muted}>{liveInfo.others.length === 1 ? 'is' : 'are'} editing this note with you</Text></>}</View> : null}
      <View style={{ flex: 1, flexDirection: 'row' }}><View style={{ flex: 1, paddingHorizontal: 12 }}><EditorView ref={editor} live={liveCfg} onLive={setLiveInfo} propDefs={defs} notebooks={notebooks} doc={docRef.current} editable={!trashed} notes={known} fileMeta={fileMeta} onNeedFile={async (fid) => { const u = await dataUrlOf(repo, fid); if (u) editor.current?.file(fid, u); }} onCursor={(st0) => { startFlag.current = st0; }} reading={reading} hideBar={focus} onFind={(count, index) => setFind((f) => ({ ...f, count, index }))} onFootnotes={setFns} onSelection={setSel}
        onDoc={(d, _t, w, noSave) => { docRef.current = d; setWords(w); if (!noSave) setDirty(true); audio.current?.onDoc(d); }} onOpenNote={(nid) => leave(() => onOpen(nid))} /></View>{sideNote && wide && <SidePane repo={repo} device={device} note={sideNote} known={known} defs={defs} notebooks={notebooks} onSwap={() => leave(() => onOpen(sideNote.id))} onClose={() => setSideId(null)} onOpen={(nid) => setSideId(nid)} onSaved={() => void reload()} />}</View></>}
  </KeyboardAvoidingView>

    {panel === 'attach' && <AttachSheet c={ctx()} note={note} insert={insertNode} onClose={() => setPanel(null)} tool={(k) => { if (k === 'record') { setPanel(null); void audio.current?.startRecording(false); } else setPanel(k); }} />}
    {panel === 'sketch' && <SketchSheet c={ctx()} noteId={id} insert={insertNode} onClose={() => { setPanel(null); void loadFiles(); }} />}
    {panel === 'scan' && <ScanSheet c={ctx()} noteId={id} insert={insertNode} onClose={() => { setPanel(null); void loadFiles(); }} />}
    {panel === 'math' && <MathSheet insertText={insertText} onClose={() => setPanel(null)} />}
    {panel === 'place' && <PlaceSheet c={ctx()} note={note} onSaved={(n) => { noteRef.current = n; }} onClose={() => setPanel(null)} />}
    {panel === 'cite' && <CiteSheet c={ctx()} insertText={insertText} onClose={() => setPanel(null)} />}
    {panel === 'lecture' && <LectureSheet c={ctx()} noteId={id} note={{ doc: docRef.current! }} onClose={() => setPanel(null)} />}
    {panel === 'ai' && <AiSheet c={ctx()} note={{ ...note, doc: docRef.current!, title }} selection={sel} insertParagraphs={(ps) => ps.forEach((p) => insertNode({ type: 'paragraph', content: [{ type: 'text', text: p }] } as PMNode))} onSaved={(n) => { noteRef.current = n; void reload().then(remount); }} onClose={() => { setPanel(null); setSel(''); }} />}
    {panel === 'plugins' && <PluginsSheet c={ctx()} note={{ id, title, text: docRef.current ? docToText(docRef.current) : '' }} onInsert={insertText} onClose={() => setPanel(null)} />}
    {panel === 'beside' && <Sheet title="Show another note beside this" onClose={() => setPanel(null)}>{!wide ? <Text style={st.muted}>This needs a wider screen: a tablet, a foldable, or the phone turned sideways. The other note is shown for reading; Swap makes it the one you edit.</Text> : <BesidePicker notes={notes} hostId={note.id} onPick={(nid) => { setSideId(nid); setPanel(null); }} />}</Sheet>}
    {panel === 'block' && <BlockSheet c={ctx()} hostId={note.id} insert={insertNode} onClose={() => setPanel(null)} />}
    {panel === 'props' && <PropertiesSheet c={ctx()} note={note} onClose={() => { setPanel(null); remount(); }} />}
    {panel === 'export' && <ExportNoteSheet c={ctx()} note={{ ...note, doc: docRef.current!, title }} onClose={() => setPanel(null)} />}
    {panel === 'remind' && <RemindSheet c={ctx()} note={note} onClose={() => { setPanel(null); void reload(); }} />}
    {panel === 'share' && <ShareSheet c={ctx()} note={note} onClose={() => setPanel(null)} />}
    {panel === 'comments' && <CommentsSheet c={ctx()} note={note} onSaved={(n) => { noteRef.current = n; }} onClose={() => setPanel(null)} />}
    {panel === 'lock' && <LockSheet c={ctx()} note={{ ...note, doc: docRef.current!, title }} onLocked={(n) => { noteRef.current = n; setPanel(null); void reload().then(remount); }} onClose={() => setPanel(null)} />}
    {panel === 'insert' && <InsertSheet ed={editor} notes={notes} onClose={() => setPanel(null)} />}
    {panel === 'menu' && <Sheet title="Note tools" onClose={() => setPanel(null)}>{([['find', 'Find in note'], ['outline', 'Outline'], ['footnotes', 'Footnotes'], ['source', 'Markdown source'], ['reading', 'Reading settings'], ['present', 'Present as slides'], ['focus', 'Focus mode'], ['history', 'Version history'], ['graph', 'Links and graph'], ['lecture', 'Lecture recordings'], ['dictate', 'Dictate into the note'], ['place', 'Place'], ['cite', 'Citation'], ['math', 'Maths'], ['props', 'Properties'], ['block', 'Show a block from another note'], ['beside', 'Show another note beside this'], ['ai', 'AI assistant'], ['export', 'Export or print'], ['plugins', 'Plugin commands'], ['remind', 'Remind me'], ['share', 'Share a link'], ['comments', 'Comments'], ['lock', note.lock ? 'Remove the lock' : 'Lock this note']] as const).map(([k, l]) => <Row key={k} label={l} onPress={() => { if (k === 'find') { setFind({ on: true, count: 0, index: -1 }); setPanel(null); } else if (k === 'focus') { setFocus(true); setPanel(null); } else if (k === 'lock' && note.lock) { const p = locks.unlocked(note, device); setPanel(null); if (p) { void repo.putNote(p).then(() => { noteRef.current = p; return reload(); }).then(remount); } } else if (k === 'ai') { editor.current?.cmd('selection'); setTimeout(() => setPanel('ai'), 120); } else if (k === 'dictate') { setPanel(null); void audio.current?.toggleDictation(); } else setPanel(k); }}><Text style={{ color: THEME.ink, fontSize: 17 }}>{l}</Text></Row>)}</Sheet>}
    {panel === 'outline' && <OutlineSheet note={note} ed={editor} onClose={() => setPanel(null)} />}
    {panel === 'footnotes' && <FootnotesSheet list={fns} ed={editor} onClose={() => setPanel(null)} />}
    {panel === 'source' && <SourceSheet note={{ ...note, doc: docRef.current! }} ed={editor} onClose={() => setPanel(null)} />}
    {panel === 'reading' && <ReadingSheet value={reading} onChange={(r) => { setReading(r); editor.current?.reading(r); void repo.setSetting('reading', r); }} onClose={() => setPanel(null)} />}
    {panel === 'present' && <PresentSheet note={{ ...note, doc: docRef.current!, title }} onClose={() => setPanel(null)} />}
    {panel === 'graph' && <GraphSheet c={ctx()} start={note.id} onClose={() => setPanel(null)} />}
    {panel === 'history' && <HistorySheet note={{ ...note, text: note.text }} repo={repo} retention={retention} onRetention={(d) => { setRetention(d); void repo.setSetting('versionRetentionDays', d); }} onClose={() => setPanel(null)}
      restore={async (v: Version) => { const n = noteRef.current!; const snap = snapshotOf(n, null, Date.now(), true); if (snap) await repo.putVersion(snap); const next = touch(n, { title: v.title, doc: v.doc as PMNode, text: v.text }, device); await repo.putNote(next); noteRef.current = next; docRef.current = next.doc; setTitle(v.title); await reload(); remount(); }} />}
    {details && <DetailsSheet note={note} notes={notes} notebooks={notebooks} defs={defs} onClose={() => setDetails(false)}
      act={{ patch: async (p) => { const n = noteRef.current!; const next = touch(n, p, device); await repo.putNote(next); noteRef.current = next; await reload(); },
        setField: async (d, v) => { const n = noteRef.current!; const next = touch(n, { properties: withField(n, d, v) }, device); await repo.putNote(next); noteRef.current = next; await reload(); },
        duplicate: async () => { const c = copyOf(noteRef.current!, device); await repo.putNote(c); await reload(); onOpen(c.id); }, open: (nid) => onOpen(nid) }} />}</SafeAreaView>;
}
const wordCountOf = (t: string) => (t.trim() ? t.trim().split(/\s+/).length : 0);

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: THEME.bg }, bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 12 },
  brand: { fontSize: 34, fontWeight: '800', color: THEME.accent, marginTop: 40 }, brandSmall: { fontSize: 22, fontWeight: '800', color: THEME.accent },
  muted: { color: THEME.muted, fontSize: 14, lineHeight: 20 }, label: { color: THEME.ink, fontWeight: '600', marginTop: 16, marginBottom: 6 }, error: { color: THEME.danger, marginTop: 12 }, status: { color: THEME.muted, paddingHorizontal: 16, fontSize: 13 },
  input: { borderWidth: 1, borderColor: THEME.line, backgroundColor: THEME.card, color: THEME.ink, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16, minHeight: 44 },
  titleInput: { fontSize: 28, fontWeight: '800', color: THEME.ink, paddingVertical: 6, marginBottom: 8 },
  btn: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderRadius: 10, borderWidth: 1, borderColor: THEME.line }, btnPrimary: { backgroundColor: THEME.accent, borderColor: THEME.accent }, btnText: { color: THEME.ink, fontWeight: '600', fontSize: 15 },
  chip: { minHeight: 36, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: THEME.line, backgroundColor: THEME.card }, chipOn: { backgroundColor: THEME.accent, borderColor: THEME.accent }, chipText: { color: THEME.ink, fontWeight: '600' },
  card: { backgroundColor: THEME.card, borderRadius: 14, borderWidth: 1, borderColor: THEME.line, padding: 14, minHeight: 64 }, cardTitle: { color: THEME.ink, fontSize: 17, fontWeight: '700' }, cardBody: { color: THEME.muted, marginTop: 4 },
  fab: { position: 'absolute', right: 16, bottom: 20 }, tags: { color: THEME.accent, marginTop: 6, fontSize: 13 },
});
