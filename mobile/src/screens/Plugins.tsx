import { useEffect, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import type { ComponentType, Ref } from 'react';
const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import type { InstalledPlugin } from '../../../src/plugins/manifest';
import { PERMISSION_TEXT, cleanResult } from '../../../src/plugins/manifest';
import { createNote } from '../../../src/domain/notes';
import type { Ctx } from '../ctx';
import { PLUGIN_HTML, toPage } from '../pluginHost';
import { install, remove, setEnabled } from '../pluginStore';
import { withDoc } from '../library';
import { THEME } from '../theme';
import { Btn, Row, Sheet, s } from '../ui';

export interface OpenNoteInfo { id: string; title: string; text: string }
const para = (t: string) => ({ type: 'doc', content: t.split(/\n{1,}/).map((x) => (x ? { type: 'paragraph', content: [{ type: 'text', text: x }] } : { type: 'paragraph' })) });

/** One plugin running in its own locked-down hidden page. */
function Runner({ p, note, onReady, onInsert, onCreate, onToast, handle }: { p: InstalledPlugin; note: OpenNoteInfo | null; onReady: (cmds: string[]) => void; onInsert: (t: string) => void; onCreate: (title: string, text: string) => void; onToast: (t: string) => void; handle: (h: { run: (name: string) => Promise<void> } | null) => void }) {
  const ref = useRef<WebView>(null); const waiting = useRef(new Map<number, { ok: () => void; no: (e: Error) => void }>()); const rid = useRef(0);
  const send = (m: unknown) => ref.current?.injectJavaScript(toPage(m));
  useEffect(() => {
    handle({ run: (name) => new Promise<void>((ok, no) => { const id = ++rid.current; const timer = setTimeout(() => { waiting.current.delete(id); no(new Error('The plugin took too long.')); }, 10_000); waiting.current.set(id, { ok: () => { clearTimeout(timer); ok(); }, no: (e) => { clearTimeout(timer); no(e); } }); send({ t: 'run', id, name, ctx: { note: p.permissions.includes('read') ? note : null, selection: '' } }); }) });
    return () => handle(null);
  });
  const onMessage = (e: WebViewMessageEvent) => {
    let m: any; try { m = JSON.parse(e.nativeEvent.data); } catch { return; } if (!m || typeof m !== 'object') return;
    const reply = (id: number, ok: boolean, value?: unknown, error?: string) => send({ t: 'rpcResult', id, ok, value, error });
    if (m.t === 'hello') send({ t: 'load', code: p.code });
    else if (m.t === 'ready') onReady(Array.isArray(m.commands) ? m.commands.filter((c: unknown): c is string => typeof c === 'string').slice(0, 20) : []);
    else if (m.t === 'error') onToast(`${p.name}: ${String(m.message).slice(0, 200)}`);
    else if (m.t === 'rpc' && typeof m.id === 'number') {
      const a = (m.args ?? {}) as Record<string, unknown>; const need = (perm: 'read' | 'write') => { if (!p.permissions.includes(perm)) { reply(m.id, false, undefined, `This plugin was not given the “${perm}” permission.`); return false; } return true; };
      if (m.method === 'toast') { onToast(`${p.name}: ${String(a.text ?? '').slice(0, 300)}`); reply(m.id, true); }
      else if (m.method === 'note.get') { if (need('read')) reply(m.id, true, note ? { ...note, text: note.text.slice(0, 50_000) } : null); }
      else if (m.method === 'note.insert') { if (need('write')) { if (!note) reply(m.id, false, undefined, 'No note is open.'); else { onInsert(String(a.text ?? '').slice(0, 50_000)); reply(m.id, true); } } }
      else if (m.method === 'note.create') { if (need('write')) { onCreate(String(a.title ?? '').slice(0, 300), String(a.text ?? '').slice(0, 100_000)); reply(m.id, true); } }
      else reply(m.id, false, undefined, 'Unknown request.');
    } else if (m.t === 'result' && typeof m.id === 'number') {
      const w = waiting.current.get(m.id); waiting.current.delete(m.id); if (!w) return;
      if (m.error) { w.no(new Error(String(m.error))); return; }
      const { result, denied } = cleanResult(m.value, p.permissions);
      if (result.insert) { if (note) onInsert(result.insert); else onToast('Open a note first, then run it again.'); }
      if (result.newNote) onCreate(result.newNote.title, result.newNote.text);
      if (result.toast) onToast(`${p.name}: ${result.toast}`);
      if (denied.length) onToast(`${p.name} tried to change notes without permission, so that was ignored.`);
      w.ok();
    }
  };
  return <View style={{ height: 0, width: 0, overflow: 'hidden' }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Web ref={ref} source={{ html: PLUGIN_HTML, baseUrl: 'about:blank' }} originWhitelist={['about:*']} onMessage={onMessage} javaScriptEnabled domStorageEnabled={false} cacheEnabled={false} thirdPartyCookiesEnabled={false} sharedCookiesEnabled={false}
      allowFileAccess={false} setSupportMultipleWindows={false} onShouldStartLoadWithRequest={(r: { url: string }) => r.url === 'about:blank' || r.url.startsWith('about:')} javaScriptCanOpenWindowsAutomatically={false} />
  </View>;
}

/** More > Plugins, and Note tools > Plugin commands (J07). Plugins are small JSON files, switched off until you read what they may do. */
export function PluginsSheet({ c, note, onInsert, onClose }: { c: Ctx; note?: OpenNoteInfo | null; onInsert?: (t: string) => void; onClose: () => void }) {
  const [list, setList] = useState<InstalledPlugin[] | null>(null); const [msg, setMsg] = useState(''); const [cmds, setCmds] = useState<Record<string, string[]>>({}); const [confirm, setConfirm] = useState<string | null>(null);
  const handles = useRef(new Map<string, { run: (name: string) => Promise<void> }>());
  useEffect(() => { void c.repo.getSetting<InstalledPlugin[]>('plugins', []).then((l) => setList(Array.isArray(l) ? l : [])); }, [c.repo]);
  const persist = async (l: InstalledPlugin[]) => { setList(l); await c.repo.setSetting('plugins', l); };
  const add = async () => {
    try { const r = await DocumentPicker.getDocumentAsync({ type: ['application/json', 'text/plain', '*/*'], copyToCacheDirectory: true }); if (r.canceled) return;
      const out = install(list ?? [], await new File(r.assets[0].uri).text()); if ('error' in out) { setMsg(out.error); return; } await persist(out.list); setMsg(`“${out.name}” added, switched off. Read what it may do, then switch it on.`); } catch { setMsg('Could not read that file.'); }
  };
  const createNoteFrom = async (title: string, text: string) => { const n0 = createNote({ deviceId: c.device }); await c.save(withDoc(n0, para(text) as never, c.device, title || 'From a plugin')); };
  const run = async (id: string, name: string) => { try { await handles.current.get(id)?.run(name); } catch (e) { setMsg(e instanceof Error ? e.message : 'The plugin failed.'); } };
  const active = (list ?? []).filter((p) => p.enabled);
  return <Sheet title="Plugins" onClose={onClose}>
    {list === null ? <Text style={s.muted}>Loading…</Text> : null}
    {list && list.length === 0 ? <Text style={s.muted}>No plugins yet. A plugin is one small JSON file. It runs in a locked-down page with no network and no storage, and can only do what you allow here.</Text> : null}
    {note !== undefined ? null : <View style={{ alignItems: 'flex-start', marginVertical: 8 }}><Btn label="Add a plugin file" onPress={() => void add()} /></View>}
    {(list ?? []).map((p) => <View key={p.id} style={{ borderTopWidth: 1, borderColor: THEME.line, paddingVertical: 10 }}>
      <Text style={s.rowText}>{p.name} <Text style={{ color: THEME.muted, fontWeight: '400' }}>v{p.version}</Text></Text>
      {p.description ? <Text style={s.muted}>{p.description}</Text> : null}
      {p.permissions.length ? p.permissions.map((q) => <Text key={q} style={s.muted}>• {PERMISSION_TEXT[q]}</Text>) : <Text style={s.muted}>• Needs no access to your notes</Text>}
      {note === undefined ? <View style={{ flexDirection: 'row', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
        {p.enabled ? <Btn small kind="quiet" label="Switch off" onPress={() => void persist(setEnabled(list!, p.id, false))} /> : confirm === p.id ? <Btn small label="Yes, switch on" onPress={() => { setConfirm(null); void persist(setEnabled(list!, p.id, true)); }} /> : <Btn small label="Switch on" onPress={() => setConfirm(p.id)} />}
        <Btn small kind="danger" label="Remove" onPress={() => void persist(remove(list!, p.id))} /></View> : null}
      {p.enabled && note !== undefined ? (cmds[p.id] ?? []).map((name) => <Row key={name} label={`${p.name}: ${name}`} onPress={() => void run(p.id, name)}><Text style={s.rowText}>{name}</Text></Row>) : null}
      {confirm === p.id ? <Text style={s.muted}>Switching on lets it do exactly what is listed above, and nothing else.</Text> : null}
    </View>)}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
    {active.map((p) => <Runner key={p.id} p={p} note={note ?? null} handle={(h) => { if (h) handles.current.set(p.id, h); else handles.current.delete(p.id); }}
      onReady={(cs) => setCmds((o) => ({ ...o, [p.id]: cs }))} onInsert={(t) => onInsert?.(t)} onCreate={(t, x) => void createNoteFrom(t, x)} onToast={setMsg} />)}
  </Sheet>;
}
