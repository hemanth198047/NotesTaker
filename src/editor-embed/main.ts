import '../styles/tokens.css';
import '../styles/base.css';
import '../styles/app.css';
import { Editor } from '@tiptap/core';
import { buildExtensions } from '../editor/extensions';
import { store } from '../state/store';
import { wordCount } from '../domain/notes';
import type { PMNode } from '../domain/types';
import { post } from './bridge';
import { setFileUrl } from './actionsStub';
import { findKey } from '../editor/find';
import { footnotesIn } from '../editor/footnote';
import { MAX_FOOTNOTE } from '../domain/sanitize';
import { stepIndex } from '../domain/find';
import { LiveProvider, colourFor } from '../live/provider';
import { BridgeSocket, bridgeFactory } from './liveBridge';
import { fragmentIsBlank } from '../live/seed';

/** The phone app's rich editor: the web app's own editor (same extensions, so every block type and the saved format match
 *  exactly) in a bare page. The phone owns navigation, toolbar, notes and files, and talks to this page with small messages. */
let editor: Editor | null = null;
let loading = false;
/* H02: a live session for a note in a shared notebook. 'deciding' lasts until the room answers; then the editor is the shared kind or stays as it was. */
let live: LiveProvider | null = null; let liveMode: 'none' | 'deciding' | 'live' = 'none'; let lastDoc: PMNode | null = null; let editableNow = true; let typedWhileConnecting = false; let decideTimer: ReturnType<typeof setTimeout> | null = null;
const savesHere = () => liveMode !== 'live' || !live || live.status !== 'live' || live.writer;
function postLive() { post({ t: 'live-state', mode: liveMode, status: live?.status ?? 'offline', writer: !!live?.writer, others: live ? live.others() : [] }); }
function stopLive() { if (decideTimer) clearTimeout(decideTimer); decideTimer = null; live?.destroy(); live = null; liveMode = 'none'; }
const root = document.getElementById('editor')!;

const MARKS = ['bold', 'italic', 'strike', 'code', 'underline', 'highlight', 'link'] as const;
const NODES: [string, string, object?][] = [['heading1', 'heading', { level: 1 }], ['heading2', 'heading', { level: 2 }], ['heading3', 'heading', { level: 3 }], ['bulletList', 'bulletList'], ['orderedList', 'orderedList'], ['taskList', 'taskList'], ['blockquote', 'blockquote'], ['codeBlock', 'codeBlock']];
function reportState() {
  if (!editor) return;
  const active: Record<string, boolean> = {};
  for (const m of MARKS) active[m] = editor.isActive(m);
  for (const [k, n, a] of NODES) active[k] = editor.isActive(n, a);
  { const { $from } = editor.state.selection; post({ t: 'cursor', start: $from.parentOffset === 0 || /[.!?]\s*$/.test($from.parent.textBetween(0, $from.parentOffset)) }); }
  post({ t: 'state', active, canUndo: editor.can().undo(), canRedo: editor.can().redo() });
}

function create(doc: PMNode, editable: boolean) {
  editor?.destroy(); lastDoc = doc; editableNow = editable;
  loading = true;
  const lv = liveMode === 'live' && live ? { doc: live.doc, awareness: live.awareness, user: { name: live.name || 'Me', color: colourFor(live.name || 'Me') } } : undefined;
  editor = new Editor({
    element: root, extensions: buildExtensions(lv), content: lv ? undefined : doc, editable,
    editorProps: { attributes: { class: 'prose', 'aria-label': 'Note body', 'aria-multiline': 'true', spellcheck: 'true', dir: 'auto' } },
    onUpdate: ({ editor: e, transaction }) => {
      if (loading || transaction.getMeta('blockIdsInit')) return; // block ids are added silently on open and saved with the next real edit
      if (liveMode === 'deciding') { typedWhileConnecting = true; lastDoc = e.getJSON() as PMNode; }
      // in a live session only one person's copy is saved; the others still report the text, marked as not to be saved
      post({ t: 'doc', doc: e.getJSON(), text: e.getText({ blockSeparator: '\n' }), words: wordCount(e.getText({ blockSeparator: '\n' })), ...(savesHere() ? {} : { noSave: true }) });
    },
    onSelectionUpdate: reportState, onTransaction: reportState,
  });
  if (lv && live && live.seed && fragmentIsBlank(live.doc.getXmlFragment('default'))) editor.commands.setContent(doc, { emitUpdate: false });
  setTimeout(() => { loading = false; reportState(); }, 0);
}
function startLive(a: { url: string; token: string; space: string; note: string }) {
  stopLive(); liveMode = 'deciding'; typedWhileConnecting = false; postLive();
  const p = new LiveProvider({ ...a, factory: bridgeFactory }); live = p;
  const giveUp = () => { if (live !== p) return; stopLive(); postLive(); };
  decideTimer = setTimeout(() => { if (!p.ready) giveUp(); }, 2500);
  p.on('ready', () => { if (live !== p) return; if (decideTimer) clearTimeout(decideTimer); if (typedWhileConnecting && !p.seed) { giveUp(); return; } liveMode = 'live'; create(lastDoc ?? ({ type: 'doc', content: [] } as unknown as PMNode), editableNow); postLive(); });
  p.on('status', () => { if (live !== p) return; if (p.status === 'refused') { if (liveMode === 'live') postLive(); else giveUp(); } else postLive(); });
  p.on('writer', () => { if (live !== p) return; postLive(); if (liveMode === 'live' && savesHere() && editor && !editor.isDestroyed) post({ t: 'doc', doc: editor.getJSON(), text: editor.getText({ blockSeparator: '\n' }), words: wordCount(editor.getText({ blockSeparator: '\n' })) }); });
  p.awareness.on('change', () => { if (live === p) postLive(); });
}

type Cmd = { name: string; arg?: unknown };
function run(c: Cmd) {
  if (!editor) return;
  const ch = editor.chain().focus();
  switch (c.name) {
    case 'bold': ch.toggleBold().run(); break;
    case 'italic': ch.toggleItalic().run(); break;
    case 'strike': ch.toggleStrike().run(); break;
    case 'code': ch.toggleCode().run(); break;
    case 'highlight': ch.toggleHighlight().run(); break;
    case 'heading1': ch.toggleHeading({ level: 1 }).run(); break;
    case 'heading2': ch.toggleHeading({ level: 2 }).run(); break;
    case 'heading3': ch.toggleHeading({ level: 3 }).run(); break;
    case 'bulletList': ch.toggleBulletList().run(); break;
    case 'orderedList': ch.toggleOrderedList().run(); break;
    case 'taskList': ch.toggleTaskList().run(); break;
    case 'blockquote': ch.toggleBlockquote().run(); break;
    case 'codeBlock': ch.toggleCodeBlock().run(); break;
    case 'rule': ch.setHorizontalRule().run(); break;
    case 'table': ch.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(); break;
    case 'undo': ch.undo().run(); break;
    case 'redo': ch.redo().run(); break;
    case 'indent': ch.sinkListItem('listItem').run() || ch.sinkListItem('taskItem').run(); break;
    case 'outdent': ch.liftListItem('listItem').run() || ch.liftListItem('taskItem').run(); break;
    case 'link': { const url = String(c.arg ?? ''); if (!url) ch.unsetLink().run(); else ch.extendMarkRange('link').setLink({ href: url }).run(); break; }
    case 'insertText': ch.insertContent(String(c.arg ?? '')).run(); break;
    case 'insertDetails': ch.setDetails().run(); break;
    case 'insertFootnote': ch.insertContent({ type: 'footnote', attrs: { text: String(c.arg ?? '') } }).run(); sendFootnotes(); break;
    case 'insertMathInline': ch.insertContent({ type: 'mathInline', attrs: { latex: String(c.arg ?? 'x^2') } }).run(); break;
    case 'insertMathBlock': ch.insertContent({ type: 'mathBlock', attrs: { latex: String(c.arg ?? 'x^2') } }).run(); break;
    case 'insertLink': { const a = c.arg as { id: string; title: string }; ch.insertContent({ type: 'wikiLink', attrs: { noteId: a.id, title: a.title } }).run(); break; }
    case 'insertTaskDue': ch.insertContent(`${String(c.arg ?? '')} `).run(); break;
    case 'find': { const a = (c.arg ?? {}) as { query?: string; cs?: boolean; step?: 1 | -1 }; findNow(a.query ?? '', !!a.cs, a.step); break; }
    case 'goHeading': goHeading(Number(c.arg)); break;
    case 'goFootnote': { editor.chain().focus().setTextSelection(Number(c.arg) + 1).scrollIntoView().run(); break; }
    case 'setFootnote': { const a = c.arg as { pos: number; text: string }; const n = editor.state.doc.nodeAt(a.pos); if (n?.type.name === 'footnote') editor.view.dispatch(editor.state.tr.setNodeMarkup(a.pos, undefined, { text: a.text.slice(0, MAX_FOOTNOTE) })); sendFootnotes(); break; }
    case 'removeFootnote': { const p = Number(c.arg); editor.chain().focus().deleteRange({ from: p, to: p + 1 }).run(); sendFootnotes(); break; }
    case 'footnotes': sendFootnotes(); break;
    case 'insertNode': ch.insertContentAt(editor.state.selection.to, c.arg as never).run(); break;
    case 'cursorAtStart': post({ t: 'cursor', start: (() => { const { $from } = editor.state.selection; return $from.parentOffset === 0 || /[.!?]\s*$/.test($from.parent.textBetween(0, $from.parentOffset)); })() }); break;
    case 'setDoc': editor.commands.setContent(c.arg as PMNode, { emitUpdate: true }); break;
    case 'selection': post({ t: 'selection', text: editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, ' ') }); break;
    case 'blur': editor.commands.blur(); break;
    case 'focus': editor.commands.focus('end'); break;
  }
}

function sendFootnotes() { if (editor) post({ t: 'footnotes', list: footnotesIn(editor.state.doc) }); }
function findNow(query: string, cs: boolean, step?: 1 | -1) {
  if (!editor) return;
  editor.view.dispatch(editor.state.tr.setMeta(findKey, step ? { query, caseSensitive: cs } : { query, caseSensitive: cs, index: 0 }));
  let st = findKey.getState(editor.state)!;
  if (step && st.matches.length) { const index = stepIndex(st.index, st.matches.length, step); editor.view.dispatch(editor.state.tr.setMeta(findKey, { index })); st = findKey.getState(editor.state)!; }
  const m = st.matches[st.index];
  if (m) { const $p = editor.state.doc.resolve(m.from); const tr = editor.state.tr; let open = false; for (let d = $p.depth; d > 0; d--) { const n = $p.node(d); if (n.type.name === 'details' && !n.attrs.open) { tr.setNodeMarkup($p.before(d), undefined, { ...n.attrs, open: true }); open = true; } } if (open) editor.view.dispatch(tr); editor.chain().setTextSelection({ from: m.from, to: m.to }).scrollIntoView().run(); document.querySelector('.find-current')?.scrollIntoView({ block: 'center' }); }
  post({ t: 'find', count: st.matches.length, index: st.index });
}
function goHeading(index: number) {
  if (!editor) return; let i = 0; let target = -1;
  editor.state.doc.descendants((n, pos) => { if (n.type.name === 'heading') { if (i === index) target = pos; i++; } return target < 0; });
  if (target >= 0) { editor.chain().setTextSelection(target + 1).scrollIntoView().run(); (editor.view.nodeDOM(target) as HTMLElement | null)?.scrollIntoView({ block: 'start' }); }
}
function receive(raw: string) {
  const m = JSON.parse(raw) as { t: string; [k: string]: unknown };
  if (m.t === 'init') {
    document.documentElement.dataset.theme = m.theme === 'dark' ? 'dark' : 'light';
    store.set((s) => ({ ...s, notes: (m.notes ?? {}) as never, files: (m.files ?? {}) as never, propDefs: (m.propDefs ?? []) as never, notebooks: Object.fromEntries(((m.notebooks ?? []) as { id: string }[]).map((b) => [b.id, b])) as never }));
    create(m.doc as PMNode, m.editable !== false);
  } else if (m.t === 'cmd') run(m.cmd as Cmd);
  else if (m.t === 'reading') { const r = m.reading as { font: string; size: number; width: number }; const st = document.documentElement.style; st.setProperty('--reading-font', r.font); st.setProperty('--reading-size', `${r.size}px`); st.setProperty('--reading-width', `${r.width}px`); root.style.fontFamily = r.font; root.style.fontSize = `${r.size}px`; root.style.maxWidth = r.width ? `${r.width}px` : 'none'; root.style.margin = '0 auto'; }
  else if (m.t === 'theme') document.documentElement.dataset.theme = m.theme === 'dark' ? 'dark' : 'light';
  else if (m.t === 'file') setFileUrl(String(m.id), String(m.url));
  else if (m.t === 'files') store.set((s) => ({ ...s, files: (m.files ?? {}) as never }));
  else if (m.t === 'meta') store.set((s) => ({ ...s, propDefs: (m.propDefs ?? []) as never, notebooks: Object.fromEntries(((m.notebooks ?? []) as { id: string }[]).map((b) => [b.id, b])) as never }));
  else if (m.t === 'live-start') startLive(m as unknown as { url: string; token: string; space: string; note: string });
  else if (m.t === 'live-status') BridgeSocket.status(!!m.open, Number(m.code ?? 1006));
  else if (m.t === 'live-data') BridgeSocket.data(m as { text?: string; bin?: string });
  else if (m.t === 'live-stop') { stopLive(); postLive(); }
  else if (m.t === 'notes') store.set((s) => ({ ...s, notes: (m.notes ?? {}) as never }));
}
// the web editor opens a linked note by changing the address; on the phone that becomes a message
window.addEventListener('hashchange', () => { const m = /\/n\/([^/]+)$/.exec(location.hash); if (m) { post({ t: 'open-note', id: decodeURIComponent(m[1]) }); history.replaceState(null, '', location.pathname); } });
window.NC = { receive };
window.addEventListener('message', (e) => { if (typeof e.data === 'string') { try { receive(e.data); } catch { /* ignore foreign messages */ } } });
document.addEventListener('message', ((e: MessageEvent) => { if (typeof e.data === 'string') { try { receive(e.data); } catch { /* ignore */ } } }) as EventListener); // Android WebView
post({ t: 'ready' });
