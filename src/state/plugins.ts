// J07: runs installed plugins, each in its own sandboxed frame, and turns their commands into palette entries.
import { store } from './store';
import { cleanResult, parsePlugin, type InstalledPlugin, type Permission } from '../plugins/manifest';
import { pluginStorage, pluginCreateNote, pluginInsert, toast } from './actions';

interface Live { frame: HTMLIFrameElement; ready: boolean; commands: string[]; waiting: Map<number, { ok: (v: unknown) => void; no: (e: Error) => void; timer: number }>; error: string | null }
const live = new Map<string, Live>(); let installed: InstalledPlugin[] = []; let rid = 0; const listeners = new Set<() => void>();
const tell = () => listeners.forEach((f) => f());
export const pluginList = (): InstalledPlugin[] => installed;
export const pluginInfo = (id: string) => ({ ready: live.get(id)?.ready ?? false, commands: live.get(id)?.commands ?? [], error: live.get(id)?.error ?? null });
export const onPluginsChange = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

const hostUrl = () => new URL('plugin-host.html', document.baseURI).href;
function start(p: InstalledPlugin) {
  stop(p.id); if (!p.enabled) return;
  const frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1; frame.title = `Plugin: ${p.name}`;
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none'; frame.referrerPolicy = 'no-referrer';
  const l: Live = { frame, ready: false, commands: [], waiting: new Map(), error: null }; live.set(p.id, l);
  const timer = window.setTimeout(() => { if (!l.ready) { l.error = 'The plugin did not start.'; tell(); } }, 8000);
  const onMsg = (e: MessageEvent) => {
    if (e.source !== frame.contentWindow) return; const m = e.data as Record<string, unknown>; if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') { frame.contentWindow?.postMessage({ t: 'load', code: p.code }, '*'); }
    else if (m.t === 'ready') { clearTimeout(timer); l.ready = true; l.commands = Array.isArray(m.commands) ? m.commands.filter((c): c is string => typeof c === 'string').slice(0, 20) : []; tell(); }
    else if (m.t === 'error') { clearTimeout(timer); l.error = String(m.message ?? 'The plugin failed to start.'); tell(); }
    else if (m.t === 'result' && typeof m.id === 'number') { const w = l.waiting.get(m.id); if (w) { clearTimeout(w.timer); l.waiting.delete(m.id); if (typeof m.error === 'string') w.no(new Error(m.error)); else w.ok(m.value); } }
    else if (m.t === 'rpc' && typeof m.id === 'number') void answer(p, frame, m.id, String(m.method), m.args);
  };
  window.addEventListener('message', onMsg); (frame as unknown as { _off: () => void })._off = () => window.removeEventListener('message', onMsg);
  frame.src = hostUrl(); document.body.appendChild(frame); tell();
}
function stop(id: string) { const l = live.get(id); if (!l) return; (l.frame as unknown as { _off?: () => void })._off?.(); l.frame.remove(); for (const w of l.waiting.values()) { clearTimeout(w.timer); w.no(new Error('The plugin was stopped.')); } live.delete(id); tell(); }

const openNote = () => { const s = store.get(); const n = s.route.noteId ? s.notes[s.route.noteId] : undefined; return n && n.state !== 'trashed' && !n.lock ? n : null; };
async function answer(p: InstalledPlugin, frame: HTMLIFrameElement, id: number, method: string, args: unknown) {
  const reply = (ok: boolean, value?: unknown, error?: string) => frame.contentWindow?.postMessage({ t: 'rpcResult', id, ok, value, error }, '*');
  const need = (perm: Permission) => { if (!p.permissions.includes(perm)) { reply(false, undefined, `This plugin was not given the “${perm}” permission.`); return false; } return true; };
  const a = (args ?? {}) as Record<string, unknown>;
  if (method === 'toast') { toast(`${p.name}: ${String(a.text ?? '').slice(0, 300)}`, 'info'); return reply(true); }
  if (method === 'note.get') { if (!need('read')) return; const n = openNote(); return reply(true, n ? { id: n.id, title: n.title, text: n.text.slice(0, 50_000) } : null); }
  if (method === 'note.insert') { if (!need('write')) return; const n = openNote(); if (!n) return reply(false, undefined, 'No note is open.'); pluginInsert(n.id, String(a.text ?? '').slice(0, 50_000)); return reply(true); }
  if (method === 'note.create') { if (!need('write')) return; pluginCreateNote(String(a.title ?? '').slice(0, 300), String(a.text ?? '').slice(0, 100_000)); return reply(true); }
  reply(false, undefined, 'Unknown request.');
}

/** Runs one command of a plugin. What it hands back is filtered through the plugin's permissions. */
export async function runPluginCommand(id: string, name: string): Promise<void> {
  const p = installed.find((x) => x.id === id); const l = live.get(id); if (!p || !l?.ready) { toast('That plugin is not running.', 'error'); return; }
  const n = p.permissions.includes('read') ? openNote() : null; const sel = p.permissions.includes('read') ? (window.getSelection()?.toString() ?? '').slice(0, 20_000) : '';
  const ctx = { note: n ? { id: n.id, title: n.title, text: n.text.slice(0, 50_000) } : null, selection: sel };
  const myId = ++rid;
  try {
    const value = await new Promise<unknown>((ok, no) => { const timer = window.setTimeout(() => { l.waiting.delete(myId); no(new Error('The plugin took too long and was stopped.')); stop(id); start(p); }, 10_000); l.waiting.set(myId, { ok, no, timer }); l.frame.contentWindow?.postMessage({ t: 'run', id: myId, name, ctx }, '*'); });
    const { result, denied } = cleanResult(value, p.permissions);
    if (result.insert) { const cur = openNote(); if (cur) pluginInsert(cur.id, result.insert); else toast('Open a note first, then run it again.', 'info'); }
    if (result.newNote) pluginCreateNote(result.newNote.title, result.newNote.text);
    if (result.toast) toast(`${p.name}: ${result.toast}`, 'info');
    if (denied.length) toast(`${p.name} tried to change notes without permission, so that was ignored.`, 'error');
  } catch (e) { toast(`${p.name}: ${e instanceof Error ? e.message : 'failed'}`, 'error'); }
}

async function save() { await pluginStorage.save(installed.map((p) => ({ ...p }))); tell(); }
export async function startPlugins() { installed = (await pluginStorage.load()).flatMap((x) => { const r = parsePlugin(JSON.stringify({ marginaliaPlugin: 1, ...(x as object) })); return 'plugin' in r ? [{ ...r.plugin, enabled: (x as { enabled?: boolean }).enabled !== false, addedAt: Number((x as { addedAt?: number }).addedAt) || Date.now() }] : []; }); installed.forEach(start); tell(); }
/** Reads a plugin file and, once the person has been told what it may do, installs it. Returns an error message or null. */
export async function installPluginFile(file: File, confirmWith: (summary: string) => boolean): Promise<string | null> {
  const r = parsePlugin(await file.text()); if ('error' in r) return r.error;
  const p = r.plugin; const again = installed.some((x) => x.id === p.id);
  const summary = `${again ? 'Replace' : 'Add'} the plugin “${p.name}” (${p.version})?\n\n${p.description || 'No description.'}\n\nIt may:\n${p.permissions.length ? p.permissions.map((x) => `• ${x === 'read' ? 'Read the note you have open when you run it' : 'Add text to your open note or make new notes when you run it'}`).join('\n') : '• Nothing beyond showing messages'}\n\nIt runs in an isolated frame with no network access. Only add plugins from people you trust.`;
  if (!confirmWith(summary)) return null;
  installed = [...installed.filter((x) => x.id !== p.id), { ...p, enabled: true, addedAt: Date.now() }]; await save(); start(installed.find((x) => x.id === p.id)!); return null;
}
export async function setPluginEnabled(id: string, on: boolean) { installed = installed.map((p) => (p.id === id ? { ...p, enabled: on } : p)); await save(); const p = installed.find((x) => x.id === id); if (p) (on ? start(p) : stop(id)); }
export async function removePlugin(id: string) { stop(id); installed = installed.filter((p) => p.id !== id); await save(); }
/** Palette entries for every command of every running plugin. */
export const pluginCommands = () => installed.flatMap((p) => (live.get(p.id)?.ready ? live.get(p.id)!.commands.map((c) => ({ id: `plugin.${p.id}.${c}`, title: `${p.name}: ${c}`, icon: 'blocks' as const, keywords: 'plugin', run: () => void runPluginCommand(p.id, c) })) : []));
