import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import type { Note } from '../../domain/types';
import { useStore } from '../../state/store';
import {
  archiveNote, closeNote, confirmDeleteForever, duplicate, editNote, exportNoteMarkdown, markDirty, moveToNotebook,
  openDialog, restoreNote, retrySaveNow, setTags, toggleFavorite, togglePin, trashNote, unarchiveNote,
} from '../../state/actions';
import { isSafeUrl } from '../../domain/sanitize';
import { readingMinutes, wordCount } from '../../domain/notes';
import { normalizeTag } from '../../domain/tags';
import { Icon, type IconName } from '../../ui/Icon';
import { MenuButton } from '../../ui/Menu';
import { Dialog } from '../../ui/Dialog';
import { formatFull, daysLeft } from '../../ui/format';


/* ---------------------------------------------------------------- save state */

function SaveState() {
  const save = useStore((s) => s.save);
  const online = useStore((s) => s.online);
  const err = useStore((s) => s.saveError);
  let icon: IconName = 'check';
  let text = 'Saved on this device';
  let cls = 'ok';
  if (save === 'dirty' || save === 'saving') { text = 'Saving…'; icon = 'dots'; cls = 'busy'; }
  else if (save === 'error') { text = 'Not saved'; icon = 'alert'; cls = 'bad'; }
  else if (save === 'idle') { text = 'Ready'; }
  return (
    <span className={`save-state ${cls}`}>
      <Icon name={icon} size={14} /> <span>{text}</span>
      {!online && save !== 'error' && <span className="save-offline"><Icon name="offline" size={14} /> Offline</span>}
      {save === 'error' && <button type="button" className="link-btn" onClick={retrySaveNow} title={err ?? undefined}>Try again</button>}
    </span>
  );
}

/* ------------------------------------------------------------------ link dialog */

function LinkDialog({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const current = (editor.getAttributes('link').href as string | undefined) ?? '';
  const [url, setUrl] = useState(current);
  const [err, setErr] = useState('');
  const apply = () => {
    const raw = url.trim();
    if (!raw) { editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); return; }
    const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    if (!isSafeUrl(withScheme)) { setErr('Use a web address (http or https), an email (mailto:) or a phone number (tel:).'); return; }
    editor.chain().focus().extendMarkRange('link').setLink({ href: withScheme }).run();
    onClose();
  };
  return (
    <Dialog title={current ? 'Edit link' : 'Add link'} size="sm" onClose={onClose}
      footer={<>
        {current && <button type="button" className="btn btn-quiet danger-text" onClick={() => { setUrl(''); editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }}>Remove link</button>}
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" onClick={apply}>Apply</button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <label className="field-label" htmlFor="link-url">Web address</label>
        <input id="link-url" data-autofocus className="field" value={url} onChange={(e) => { setUrl(e.target.value); setErr(''); }} placeholder="example.com/article" inputMode="url" autoComplete="off" aria-describedby={err ? 'link-err' : undefined} aria-invalid={!!err} />
        {err && <p id="link-err" className="field-error">{err}</p>}
      </form>
    </Dialog>
  );
}

/* ------------------------------------------------------------------- toolbar */

function Toolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      highlight: e.isActive('highlight'), h1: e.isActive('heading', { level: 1 }), h2: e.isActive('heading', { level: 2 }),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'),
      quote: e.isActive('blockquote'), code: e.isActive('codeBlock'), link: e.isActive('link'),
      canUndo: e.can().undo(), canRedo: e.can().redo(),
    }),
  });
  const B = (icon: IconName, label: string, active: boolean, run: () => void, disabled = false, shortcut = '') => (
    <button type="button" className="tb-btn" aria-label={label} aria-pressed={disabled ? undefined : active} disabled={disabled}
      title={shortcut ? `${label} (${shortcut})` : label} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <Icon name={icon} size={18} />
    </button>
  );
  const c = () => editor.chain().focus();
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
  return (
    <div className="toolbar" role="toolbar" aria-label="Formatting" aria-orientation="horizontal">
      {B('undo', 'Undo', false, () => c().undo().run(), !s.canUndo, `${mod}Z`)}
      {B('redo', 'Redo', false, () => c().redo().run(), !s.canRedo, `${mod}⇧Z`)}
      <span className="tb-sep" role="separator" />
      {B('h1', 'Heading 1', s.h1, () => c().toggleHeading({ level: 1 }).run(), false, `${mod}Alt+1`)}
      {B('h2', 'Heading 2', s.h2, () => c().toggleHeading({ level: 2 }).run(), false, `${mod}Alt+2`)}
      <span className="tb-sep" role="separator" />
      {B('bold', 'Bold', s.bold, () => c().toggleBold().run(), false, `${mod}B`)}
      {B('italic', 'Italic', s.italic, () => c().toggleItalic().run(), false, `${mod}I`)}
      {B('underline', 'Underline', s.underline, () => c().toggleUnderline().run(), false, `${mod}U`)}
      {B('strike', 'Strikethrough', s.strike, () => c().toggleStrike().run(), false, `${mod}⇧S`)}
      {B('highlight', 'Highlight', s.highlight, () => c().toggleHighlight().run(), false, `${mod}⇧H`)}
      <span className="tb-sep" role="separator" />
      {B('list', 'Bulleted list', s.bullet, () => c().toggleBulletList().run(), false, `${mod}⇧8`)}
      {B('listOrdered', 'Numbered list', s.ordered, () => c().toggleOrderedList().run(), false, `${mod}⇧7`)}
      {B('checklist', 'Checklist', s.task, () => c().toggleTaskList().run(), false, `${mod}⇧9`)}
      <span className="tb-sep" role="separator" />
      {B('quote', 'Quote', s.quote, () => c().toggleBlockquote().run(), false, `${mod}⇧B`)}
      {B('code', 'Code block', s.code, () => c().toggleCodeBlock().run(), false, `${mod}Alt+C`)}
      {B('divider', 'Divider', false, () => c().setHorizontalRule().run())}
      {B('link', 'Link', s.link, onLink)}
    </div>
  );
}

/* -------------------------------------------------------------------- tag bar */

function TagBar({ note }: { note: Note }) {
  const notebooks = useStore((s) => s.notebooks);
  const notes = useStore((s) => s.notes);
  const [draft, setDraft] = useState('');
  const suggestions = useMemo(() => [...new Set(Object.values(notes).flatMap((n) => n.tags))].sort(), [notes]);
  const locked = note.state === 'trashed';
  const add = () => {
    const t = normalizeTag(draft);
    setDraft('');
    if (t && !note.tags.includes(t)) setTags(note.id, [...note.tags, t]);
  };
  const books = Object.values(notebooks).sort((a, b) => a.sort - b.sort);
  const book = note.notebookId ? notebooks[note.notebookId] : undefined;
  return (
    <div className="meta-bar">
      <label className="nb-select" style={book ? ({ '--nb': `var(--hue-${book.hue % 8})` } as React.CSSProperties) : undefined}>
        <span className="sr-only">Notebook</span>
        <span className="nb-dot" aria-hidden="true" style={{ background: book ? `var(--hue-${book.hue % 8})` : 'var(--ink-3)' }} />
        <select value={note.notebookId ?? ''} disabled={locked} onChange={(e) => moveToNotebook(note.id, e.target.value || null)}>
          <option value="">Inbox</option>
          {books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <Icon name="chevD" size={14} />
      </label>
      <ul className="chips" aria-label="Tags">
        {note.tags.map((t) => (
          <li key={t} className="chip">
            <span>#{t}</span>
            {!locked && <button type="button" aria-label={`Remove tag ${t}`} onClick={() => setTags(note.id, note.tags.filter((x) => x !== t))}><Icon name="x" size={12} /></button>}
          </li>
        ))}
      </ul>
      {!locked && (
        <>
          <input className="tag-input" list="tag-suggestions" value={draft} aria-label="Add a tag" placeholder={note.tags.length ? 'Add tag' : 'Add a tag, e.g. exam or chem/organic'}
            onChange={(e) => setDraft(e.target.value)} autoComplete="off" autoCapitalize="none" enterKeyHint="done"
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } else if (e.key === 'Backspace' && !draft && note.tags.length) setTags(note.id, note.tags.slice(0, -1)); }}
            onBlur={add} />
          <datalist id="tag-suggestions">{suggestions.filter((t) => !note.tags.includes(t)).map((t) => <option key={t} value={t} />)}</datalist>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ the pane */

export function EditorPane({ note }: { note: Note }) {
  const retention = useStore((s) => s.prefs.retentionDays);
  const nbHue = useStore((s) => (note.notebookId ? s.notebooks[note.notebookId]?.hue : undefined));
  const trashed = note.state === 'trashed';
  const [linkOpen, setLinkOpen] = useState(false);
  const [title, setTitle] = useState(note.title);
  const [stats, setStats] = useState(() => wordCount(note.text));
  const docTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyDoc = useRef(false);
  const dirtyTitle = useRef<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const id = note.id;
  const isNew = note.rev === 1 && !note.title && !note.text;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https', isAllowedUri: (url, ctx) => ctx.defaultValidate(url) && isSafeUrl(url) },
      }),
      Highlight,
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: 'Start writing. Type “- [ ] ” for a checklist or “## ” for a heading.' }),
    ],
    content: note.doc,
    editable: !trashed,
    editorProps: { attributes: { class: 'prose', 'aria-label': 'Note body', 'aria-multiline': 'true', spellcheck: 'true', dir: 'auto' } },
    onUpdate: ({ editor: e }) => {
      markDirty();
      dirtyDoc.current = true;
      setStats(wordCount(e.getText({ blockSeparator: '\n' })));
      if (docTimer.current) clearTimeout(docTimer.current);
      docTimer.current = setTimeout(flush, 600);
    },
  }, [id]);

  const flush = useCallback(() => {
    if (docTimer.current) { clearTimeout(docTimer.current); docTimer.current = null; }
    if (titleTimer.current) { clearTimeout(titleTimer.current); titleTimer.current = null; }
    if (dirtyTitle.current !== null) { editNote(id, { title: dirtyTitle.current }); dirtyTitle.current = null; }
    if (dirtyDoc.current && editor && !editor.isDestroyed) { editNote(id, { doc: editor.getJSON() as never }); dirtyDoc.current = false; }
  }, [editor, id]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('visibilitychange', onHide);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('visibilitychange', onHide);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);

  useEffect(() => { if (isNew && !trashed) titleRef.current?.focus(); }, [isNew, trashed]);

  const onTitle = (v: string) => {
    setTitle(v);
    markDirty();
    dirtyTitle.current = v;
    if (titleTimer.current) clearTimeout(titleTimer.current);
    titleTimer.current = setTimeout(flush, 400);
  };

  const menu = () => [
    { label: note.pinned ? 'Unpin' : 'Pin to top', icon: 'pin' as const, onSelect: () => togglePin(note.id), disabled: trashed },
    { label: note.favorite ? 'Remove from favourites' : 'Add to favourites', icon: 'star' as const, onSelect: () => toggleFavorite(note.id), disabled: trashed },
    { label: 'Duplicate', icon: 'copy' as const, onSelect: () => { flush(); duplicate(note.id); } },
    { label: 'Colour…', icon: 'highlight' as const, onSelect: () => openDialog({ kind: 'noteColor', ids: [note.id] }), disabled: trashed },
    { label: 'Download as Markdown', icon: 'download' as const, onSelect: () => { flush(); exportNoteMarkdown(note.id); } },
    { separator: true, label: '' },
    note.state === 'archived'
      ? { label: 'Unarchive', icon: 'archive' as const, onSelect: () => unarchiveNote(note.id) }
      : { label: 'Archive', icon: 'archive' as const, onSelect: () => { flush(); archiveNote(note.id); }, disabled: trashed },
    { label: 'Move to Trash', icon: 'trash' as const, danger: true, onSelect: () => { flush(); trashNote(note.id); }, disabled: trashed },
  ];

  return (
    <article className="editor-pane" aria-label="Note editor" style={nbHue !== undefined ? ({ '--nb': `var(--hue-${nbHue % 8})` } as React.CSSProperties) : undefined}>
      <header className="ed-head">
        <button type="button" className="icon-btn back-btn" aria-label="Back to notes" onClick={() => { flush(); closeNote(); }}><Icon name="back" /></button>
        <SaveState />
        <span className="spacer" />
        <button type="button" className={`icon-btn${note.favorite ? ' on' : ''}`} aria-label={note.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={note.favorite} disabled={trashed} onClick={() => toggleFavorite(note.id)}><Icon name="star" /></button>
        <button type="button" className={`icon-btn${note.pinned ? ' on' : ''}`} aria-label={note.pinned ? 'Unpin note' : 'Pin note'} aria-pressed={note.pinned} disabled={trashed} onClick={() => togglePin(note.id)}><Icon name="pin" /></button>
        <MenuButton label="More actions" items={menu} />
      </header>

      {trashed && (
        <div className="banner banner-warn" role="note">
          <Icon name="trash" size={18} />
          <span>This note is in Trash{note.trashedAt ? ` and will be deleted in ${daysLeft(note.trashedAt, retention)} days` : ''}. Restore it to edit.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreNote(note.id)}><Icon name="restore" size={16} /> Restore</button>
          <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => confirmDeleteForever([note.id])}>Delete forever</button>
        </div>
      )}

      {editor && !trashed && <Toolbar editor={editor} onLink={() => setLinkOpen(true)} />}

      <div className="ed-scroll">
        <div className="ed-col">
          <input ref={titleRef} className="title-input" value={title} placeholder="Untitled" aria-label="Note title" maxLength={300} readOnly={trashed}
            onChange={(e) => onTitle(e.target.value)} dir="auto" enterKeyHint="next"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus('start'); } }} />
          <TagBar note={note} />
          <EditorContent editor={editor} className="ed-content" />
        </div>
      </div>

      <footer className="ed-foot">
        <span>{stats} {stats === 1 ? 'word' : 'words'}{stats > 0 && <> · {readingMinutes(stats)} min read</>}</span>
        <span className="foot-date">Edited {formatFull(note.updatedAt)}</span>
      </footer>
      {linkOpen && editor && <LinkDialog editor={editor} onClose={() => setLinkOpen(false)} />}
    </article>
  );
}
