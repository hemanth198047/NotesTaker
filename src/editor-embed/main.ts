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

/** The phone app's rich editor: the web app's own editor (same extensions, so every block type and the saved format match
 *  exactly) in a bare page. The phone owns navigation, toolbar, notes and files, and talks to this page with small messages. */
let editor: Editor | null = null;
let loading = false;
const root = document.getElementById('editor')!;

const MARKS = ['bold', 'italic', 'strike', 'code', 'underline', 'highlight', 'link'] as const;
const NODES: [string, string, object?][] = [['heading1', 'heading', { level: 1 }], ['heading2', 'heading', { level: 2 }], ['heading3', 'heading', { level: 3 }], ['bulletList', 'bulletList'], ['orderedList', 'orderedList'], ['taskList', 'taskList'], ['blockquote', 'blockquote'], ['codeBlock', 'codeBlock']];
function reportState() {
  if (!editor) return;
  const active: Record<string, boolean> = {};
  for (const m of MARKS) active[m] = editor.isActive(m);
  for (const [k, n, a] of NODES) active[k] = editor.isActive(n, a);
  post({ t: 'state', active, canUndo: editor.can().undo(), canRedo: editor.can().redo() });
}

function create(doc: PMNode, editable: boolean) {
  editor?.destroy();
  loading = true;
  editor = new Editor({
    element: root, extensions: buildExtensions(), content: doc, editable,
    editorProps: { attributes: { class: 'prose', 'aria-label': 'Note body', 'aria-multiline': 'true', spellcheck: 'true', dir: 'auto' } },
    onUpdate: ({ editor: e, transaction }) => {
      if (loading || transaction.getMeta('blockIdsInit')) return; // block ids are added silently on open and saved with the next real edit
      post({ t: 'doc', doc: e.getJSON(), text: e.getText({ blockSeparator: '\n' }), words: wordCount(e.getText({ blockSeparator: '\n' })) });
    },
    onSelectionUpdate: reportState, onTransaction: reportState,
  });
  setTimeout(() => { loading = false; reportState(); }, 0);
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
    case 'blur': editor.commands.blur(); break;
    case 'focus': editor.commands.focus('end'); break;
  }
}

function receive(raw: string) {
  const m = JSON.parse(raw) as { t: string; [k: string]: unknown };
  if (m.t === 'init') {
    document.documentElement.dataset.theme = m.theme === 'dark' ? 'dark' : 'light';
    store.set((s) => ({ ...s, notes: (m.notes ?? {}) as never }));
    create(m.doc as PMNode, m.editable !== false);
  } else if (m.t === 'cmd') run(m.cmd as Cmd);
  else if (m.t === 'theme') document.documentElement.dataset.theme = m.theme === 'dark' ? 'dark' : 'light';
  else if (m.t === 'file') setFileUrl(String(m.id), String(m.url));
  else if (m.t === 'notes') store.set((s) => ({ ...s, notes: (m.notes ?? {}) as never }));
}
// the web editor opens a linked note by changing the address; on the phone that becomes a message
window.addEventListener('hashchange', () => { const m = /\/n\/([^/]+)$/.exec(location.hash); if (m) { post({ t: 'open-note', id: decodeURIComponent(m[1]) }); history.replaceState(null, '', location.pathname); } });
window.NC = { receive };
window.addEventListener('message', (e) => { if (typeof e.data === 'string') { try { receive(e.data); } catch { /* ignore foreign messages */ } } });
document.addEventListener('message', ((e: MessageEvent) => { if (typeof e.data === 'string') { try { receive(e.data); } catch { /* ignore */ } } }) as EventListener); // Android WebView
post({ t: 'ready' });
