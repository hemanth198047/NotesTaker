import { commentsOf } from '../../domain/comments';
import { t } from '../../i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import { buildExtensions } from '../../editor/extensions';
import { useLive } from './useLive';
import { colourFor } from '../../live/provider';
import { fragmentIsBlank } from '../../live/seed';
import { MATH_EDIT_EVENT, type MathEditDetail } from '../../editor/math';
import { BLOCKS, SlashMenu, insertFootnote } from './Blocks';
import { MathDialog } from './MathDialog';
import { FindBar } from './FindBar';
import { SuggestMenu } from './Suggest';
import { LinksPanel } from './LinksPanel';
import { PropertiesPanel } from './PropertiesPanel';
import { FootnotesPanel } from './FootnotesPanel';
import { startRecording, stopRecording, typedWhileRecording, pauseRecording, resumeRecording } from '../../state/recording';
import { listen, speechSupported } from '../../media/speech';
import { formatClock, tidyDictation } from '../../domain/audio';
import { FILE_EVENT, DROP_EVENT, type OpenFileDetail } from '../../editor/media';
import { inList, moveItem, toggleFold } from '../../editor/outliner';
import { OutlineList, OutlinePanel, useOutline } from './Outline';
import { useIsPhone, useMedia } from '../../ui/useMedia';
import { isDateKey, addDays } from '../../domain/dates';
import { nextClozeNumber } from '../../domain/cards';
import { toggleFocus, toggleOutline, closeSplit, openInNewWindow, openDay, exportNoteHtml, printNote, startPresenting, setOutlinerMode, addFiles, downloadFile, toast, appendBlock, toggleLecture, createSketch } from '../../state/actions';
import type { Note } from '../../domain/types';
import type { FileMeta } from '../../domain/files';
import { useStore, store } from '../../state/store';
import { roleForNote, spaces, syncNow, copyToMine } from '../../state/actions';
import { LANGUAGES } from '../../editor/code';
import { SourceDialog } from './SourceDialog';
import { LockedNotePane } from './LockedNotePane';
import { docToText } from '../../domain/notes';
import {
  archiveNote, closeNote, confirmDeleteForever, duplicate, editNote, exportNoteMarkdown, markDirty, moveToNotebook,
  openDialog, removeLock, relockNote, restoreNote, retrySaveNow, setTags, toggleFavorite, togglePin, trashNote, unarchiveNote,
} from '../../state/actions';
import { isSafeUrl } from '../../domain/sanitize';
import { readingMinutes, wordCount } from '../../domain/notes';
import { normalizeTag } from '../../domain/tags';
import { inlineTagsOf } from '../../domain/inlineTags';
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
      {save === 'error' && <button type="button" className="link-btn" onClick={retrySaveNow} title={err ?? undefined}>{t('Try again')}</button>}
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
        {current && <button type="button" className="btn btn-quiet danger-text" onClick={() => { setUrl(''); editor.chain().focus().extendMarkRange('link').unsetLink().run(); onClose(); }}>{t('Remove link')}</button>}
        <span className="spacer" />
        <button type="button" className="btn btn-secondary" onClick={onClose}>{t('Cancel')}</button>
        <button type="button" className="btn btn-primary" onClick={apply}>{t('Apply')}</button>
      </>}>
      <form onSubmit={(e) => { e.preventDefault(); apply(); }}>
        <label className="field-label" htmlFor="link-url">Web address</label>
        <input id="link-url" data-autofocus className="field" value={url} onChange={(e) => { setUrl(e.target.value); setErr(''); }} placeholder="example.com/article" inputMode="url" autoComplete="off" aria-describedby={err ? 'link-err' : undefined} aria-invalid={!!err} />
        {err && <p id="link-err" className="field-error">{err}</p>}
      </form>
    </Dialog>
  );
}

/** Wraps the selected text as {{cN::text}}, numbering it after any clozes already in the paragraph. */
function makeCloze(editor: Editor) {
  const { from, to, empty, $from } = editor.state.selection;
  if (empty || !$from.sameParent(editor.state.selection.$to)) return;
  const selected = editor.state.doc.textBetween(from, to);
  const n = nextClozeNumber($from.parent.textContent);
  editor.chain().focus().insertContentAt({ from, to }, `{{c${n}::${selected}}}`).run();
}

/* ------------------------------------------------------------------- toolbar */

function Toolbar({ editor, onLink, outliner, onPick, phone, onRecord, onDictate, onSketch, onScan }: { editor: Editor; onLink: () => void; outliner: boolean; onPick: (what: 'image' | 'photo' | 'file') => void; phone: boolean; onRecord: () => void; onDictate: () => void; onSketch: () => void; onScan: () => void }) {
  const recording = useStore((st) => st.recording);
  const dictating = useStore((st) => st.dictating);
  const s = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      highlight: e.isActive('highlight'), h1: e.isActive('heading', { level: 1 }), h2: e.isActive('heading', { level: 2 }),
      bullet: e.isActive('bulletList'), ordered: e.isActive('orderedList'), task: e.isActive('taskList'),
      quote: e.isActive('blockquote'), code: e.isActive('codeBlock'), link: e.isActive('link'),
      inList: inList(e), canUndo: e.can().undo(), canRedo: e.can().redo(), inTable: e.isActive('table'), headerRow: e.isActive('tableHeader'),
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
    <>
    <div className="toolbar" role="toolbar" aria-label="Formatting" aria-orientation="horizontal">
      <MenuButton label="Insert block" icon="blocks" align="start" buttonClassName="tb-btn" title="Insert block (type / in the text)"
        items={BLOCKS.map((b) => ({ label: b.label, icon: b.icon, hint: b.hint, onSelect: () => b.run(editor) }))} />
      <span className="tb-sep" role="separator" />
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
      {s.code && (
        <select className="tb-select" aria-label="Code language" value={String(editor.getAttributes('codeBlock').language ?? '')} onChange={(e) => c().updateAttributes('codeBlock', { language: e.target.value || null }).run()}>
          {LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
        </select>
      )}
      {B('divider', 'Divider', false, () => c().setHorizontalRule().run())}
      {B('link', 'Link', s.link, onLink)}
      {B('cloze', 'Hide selection as a flashcard blank', false, () => makeCloze(editor))}
      {B('footnote', 'Insert footnote', false, () => insertFootnote(editor))}
      <span className="tb-sep" role="separator" />
      {B('image', 'Insert picture', false, () => onPick('image'))}
      {phone && B('camera', 'Take a photo', false, () => onPick('photo'))}
      {B('paperclip', 'Attach file', false, () => onPick('file'))}
      {B('pen', 'Handwriting page', false, onSketch)}
      {B('scan', 'Scan a document', false, onScan)}
      {B('rec', 'Record audio', !!recording, onRecord, !!recording)}
      {B('mic', dictating ? 'Stop dictation' : 'Dictate', !!dictating, onDictate)}
    </div>
    {(s.inList || outliner) && (
      <div className="toolbar outline-tools" role="toolbar" aria-label="Outline">
        {B('indent', 'Indent item', false, () => c().sinkListItem(s.task ? 'taskItem' : 'listItem').run(), !s.inList)}
        {B('outdent', 'Outdent item', false, () => c().liftListItem(s.task ? 'taskItem' : 'listItem').run(), !s.inList)}
        {B('arrowUp', 'Move item up', false, () => { moveItem(editor, -1); editor.view.focus(); }, !s.inList, 'Alt+↑')}
        {B('arrowDown', 'Move item down', false, () => { moveItem(editor, 1); editor.view.focus(); }, !s.inList, 'Alt+↓')}
        {B('fold', 'Fold or unfold sub-items', false, () => { toggleFold(editor); editor.view.focus(); }, !s.inList, `${mod}Alt+.`)}
      </div>
    )}
    {s.inTable && (
      <div className="toolbar table-tools" role="toolbar" aria-label="Table">
        {B('rowAdd', 'Add row below', false, () => c().addRowAfter().run())}
        {B('rowAdd', 'Add row above', false, () => c().addRowBefore().run())}
        {B('colAdd', 'Add column right', false, () => c().addColumnAfter().run())}
        {B('colAdd', 'Add column left', false, () => c().addColumnBefore().run())}
        <span className="tb-sep" role="separator" />
        {B('rowDel', 'Delete row', false, () => c().deleteRow().run())}
        {B('colDel', 'Delete column', false, () => c().deleteColumn().run())}
        {B('table', 'Toggle header row', s.headerRow, () => c().toggleHeaderRow().run())}
        {B('tableDel', 'Delete table', false, () => c().deleteTable().run())}
      </div>
    )}
    </>
  );
}

/* -------------------------------------------------------------------- tag bar */

function TagBar({ note }: { note: Note }) {
  const notebooks = useStore((s) => s.notebooks);
  const notes = useStore((s) => s.notes);
  const [draft, setDraft] = useState('');
  const suggestions = useMemo(() => [...new Set(Object.values(notes).flatMap((n) => n.tags))].sort(), [notes]);
  const locked = note.state === 'trashed' || roleForNote(note) === 'view';
  const inline = inlineTagsOf(note);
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
        <span className="sr-only">{t('Notebook')}</span>
        <span className="nb-dot" aria-hidden="true" style={{ background: book ? `var(--hue-${book.hue % 8})` : 'var(--ink-3)' }} />
        <select value={note.notebookId ?? ''} disabled={locked} onChange={(e) => moveToNotebook(note.id, e.target.value || null)}>
          <option value="">{t('Inbox')}</option>
          {books.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <Icon name="chevD" size={14} />
      </label>
      <ul className="chips" aria-label="Tags">
        {note.tags.map((t) => (
          <li key={t} className="chip">
            <span title={inline.includes(t) ? 'Typed in the text. Delete it there to remove the tag.' : undefined}>#{t}</span>
            {!locked && !inline.includes(t) && <button type="button" aria-label={`Remove tag ${t}`} onClick={() => setTags(note.id, note.tags.filter((x) => x !== t))}><Icon name="x" size={12} /></button>}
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

/** Shows a locked note's editor only while it is unlocked; otherwise a passcode prompt. */
export function EditorPane({ note, secondary = false }: { note: Note; secondary?: boolean }) {
  const open = useStore((s) => s.unlocked[note.id]);
  if (!note.lock) return <EditorPaneInner note={note} secondary={secondary} />;
  if (!open) return <LockedNotePane note={note} />;
  return <EditorPaneInner note={{ ...note, title: open.title, doc: open.doc as never, text: docToText(open.doc as never) }} secondary={secondary} />;
}

function EditorPaneInner({ note, secondary = false }: { note: Note; secondary?: boolean }) {
  const retention = useStore((s) => s.prefs.retentionDays);
  const nbHue = useStore((s) => (note.notebookId ? s.notebooks[note.notebookId]?.hue : undefined));
  const inTrash = note.state === 'trashed';
  const myRole = useStore((s) => { const nb = note.notebookId ? s.notebooks[note.notebookId] : null; return nb?.spaceId ? s.sync.spaces.find((x) => x.id === nb.spaceId)?.role ?? null : null; });
  const readOnlyShared = myRole === 'view';
  const openComments = useMemo(() => commentsOf(note).filter((c) => !c.resolved).length, [note.properties]);
  const trashed = inTrash || readOnlyShared; // a note you may only read behaves like one in Trash: nothing can be changed
  const [linkOpen, setLinkOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [mathEdit, setMathEdit] = useState<MathEditDetail | null>(null);
  const outlineOpen = useStore((s) => s.outlineOpen);
  const phone = useIsPhone();
  const wide = useMedia('(min-width: 1100px)');
  const splitting = useStore((s) => s.splitId !== null);
  const isDaily = isDateKey(note.properties.daily);
  const rootRef = useRef<HTMLElement>(null);
  const [title, setTitle] = useState(note.title);
  const [stats, setStats] = useState(() => wordCount(note.text));
  const docTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyDoc = useRef(false);
  const seenDoc = useRef<unknown>(null);
  const dirtyTitle = useRef<string | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const id = note.id;
  const isNew = note.rev === 1 && !note.title && !note.text;

  /* H02: edited together with the others in a shared notebook, with their cursors shown; anywhere that cannot connect, the ordinary editor. */
  const liveWanted = !secondary && !trashed && !!note.notebookId && roleForNote(note) !== null && roleForNote(note) !== 'view';
  const typedRef = useRef<{ id: string; doc: unknown } | null>(null); const typedDoc = (): unknown => (typedRef.current?.id === id ? typedRef.current.doc : null); // what the person typed before the shared editor was ready: never thrown away
  const lv = useLive(note, liveWanted, (seed) => typedDoc() === null || seed);
  const lvModeRef = useRef(lv.mode); lvModeRef.current = lv.mode;
  const liveOn = lv.mode === 'live' && !!lv.provider;
  const savesHere = !liveOn || !lv.provider || lv.status !== 'live' || lv.writer; // one person saves the shared note; someone offline saves their own copy
  const savesRef = useRef(savesHere); savesRef.current = savesHere;
  const editor = useEditor({
    extensions: buildExtensions(liveOn && lv.provider ? { doc: lv.provider.doc, awareness: lv.provider.awareness, user: { name: lv.provider.name || 'Me', color: colourFor(lv.provider.name || 'Me') } } : undefined),
    content: liveOn ? undefined : (typedDoc() ?? note.doc),
    editable: !trashed,
    editorProps: { attributes: { class: 'prose', 'aria-label': 'Note body', 'aria-multiline': 'true', spellcheck: 'true', dir: 'auto' } },
    onUpdate: ({ editor: e, transaction }) => {
      if (transaction.getMeta('blockIdsInit')) return; // ids added silently on open; they are saved with the next real edit
      setStats(wordCount(e.getText({ blockSeparator: '\n' })));
      if (lvModeRef.current === 'deciding') typedRef.current = { id, doc: e.getJSON() };
      if (!savesRef.current || (lvModeRef.current === 'live' && !seededRef.current)) return; // in a live session only one person saves the note, and not before the note is in it
      markDirty();
      dirtyDoc.current = true;
      if (store.get().recording?.noteId === id) { const { $from } = e.state.selection; if ($from.depth >= 1) typedWhileRecording(id, $from.index(0), $from.node(1).textContent); }
      if (docTimer.current) clearTimeout(docTimer.current);
      docTimer.current = setTimeout(flush, 600);
    },
  }, [id, lv.mode]);

  /* H02: the first person into an empty live room puts the saved note into it; the others receive it from the room.
     Until that has happened this person must not save, or an empty shared text could replace the real note. */
  const seededRef = useRef(false);
  useEffect(() => { seededRef.current = false; }, [id, lv.provider]);
  useEffect(() => {
    const p = lv.provider; if (!liveOn || !p || !editor || editor.isDestroyed) return;
    if (!editor.extensionManager.extensions.some((x) => x.name === 'collaboration')) return; // still the old editor
    if (p.seed && !seededRef.current && fragmentIsBlank(p.doc.getXmlFragment('default'))) editor.commands.setContent((typedDoc() ?? store.get().notes[id]?.doc ?? note.doc) as never, { emitUpdate: false });
    seededRef.current = true; dirtyDoc.current = dirtyDoc.current || (p.seed && savesRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, liveOn]);
  /* Whoever becomes the person who saves makes sure the latest text is saved. */
  useEffect(() => { if (liveOn && savesHere && editor && !editor.isDestroyed) { dirtyDoc.current = true; if (!docTimer.current) docTimer.current = setTimeout(flush, 600); } }, [liveOn, savesHere]); // eslint-disable-line react-hooks/exhaustive-deps

  /* A change that arrives from elsewhere (a synced device, a file read back from the notes folder) shows up here when nothing is waiting to be saved. */
  useEffect(() => {
    if (!editor || editor.isDestroyed || liveOn) return;
    const first = seenDoc.current === null; const same = seenDoc.current === note.doc; seenDoc.current = note.doc;
    if (first || same || dirtyDoc.current || docTimer.current) return;
    if (JSON.stringify(editor.getJSON()) === JSON.stringify(note.doc)) return; // our own save coming back
    editor.commands.setContent(note.doc as never, { emitUpdate: false });
  }, [editor, note.doc, liveOn]);

  /* H02: in a shared notebook, say who else is here, and pick up their changes quickly. */
  const spaceNb = useStore((st) => (note.notebookId && st.notebooks[note.notebookId]?.spaceId ? note.notebookId : null));
  const [others, setOthers] = useState(0);
  useEffect(() => {
    if (!spaceNb || inTrash) { setOthers(0); return; }
    let live = true;
    const tick = () => { if (document.visibilityState !== 'visible') return; void spaces.presence(spaceNb, id).then((n) => { if (live) setOthers(n); }, () => { if (live) setOthers(0); }); void syncNow(); };
    tick(); const t = setInterval(tick, 6000);
    return () => { live = false; clearInterval(t); };
  }, [spaceNb, id, inTrash]);

  const outline = useOutline(editor);
  const lectureOn = useStore((s) => s.lecture);
  /* ---- audio: recording and dictation */
  const startRec = useCallback(() => {
    if (!store.get().prefs.speechOk && speechSupported() && !askedSpeech) { askedSpeech = true; openDialog({ kind: 'speechConsent', then: 'record' }); return; }
    void startRecording(id, store.get().prefs.speechOk && speechSupported());
  }, [id]);
  const stopRec = useCallback(async () => {
    const blocks = editor && !editor.isDestroyed ? (editor.getJSON().content ?? []) : (store.get().notes[id]?.doc.content ?? []);
    const meta = await stopRecording(blocks);
    if (!meta) return;
    const node = { type: 'attachment', attrs: { fileId: meta.id, name: meta.name, size: meta.size } };
    if (editor && !editor.isDestroyed) editor.chain().focus().insertContentAt(editor.state.selection.to, node).run();
    else appendBlock(id, node);
    toast('Recording saved in the note.', 'success');
  }, [editor, id]);
  const newSketch = useCallback(async () => {
    const meta = await createSketch(id); if (!meta) return;
    const node = { type: 'image', attrs: { fileId: meta.id, alt: '' } };
    if (editor && !editor.isDestroyed) editor.chain().focus().insertContentAt(editor.state.selection.to, node).run(); else appendBlock(id, node);
    openDialog({ kind: 'sketch', fileId: meta.id });
  }, [editor, id]);
  const dictRef = useRef<{ stop: () => void } | null>(null);
  const stopDictate = useCallback(() => { dictRef.current?.stop(); dictRef.current = null; store.set({ dictating: null }); }, []);
  const toggleDictate = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    if (store.get().dictating) { stopDictate(); return; }
    if (!speechSupported()) { toast('This browser has no speech recognition. Chrome, Edge and Safari have it.', 'error'); return; }
    if (!store.get().prefs.speechOk) { openDialog({ kind: 'speechConsent', then: 'dictate' }); return; }
    store.set({ dictating: { noteId: id, interim: '' } });
    dictRef.current = listen({
      onFinal: (t) => {
        if (editor.isDestroyed) return;
        const before = editor.state.doc.textBetween(Math.max(0, editor.state.selection.from - 2), editor.state.selection.from, '\n');
        const start = before === '' || /[.!?]\s*$/.test(before) || before.endsWith('\n');
        const text = tidyDictation(t, start);
        if (text) editor.chain().focus().insertContent(`${before && !/\s$/.test(before) ? ' ' : ''}${text}`).run();
      },
      onInterim: (t) => store.set({ dictating: store.get().dictating ? { noteId: id, interim: t } : null }),
      onError: (m) => toast(m, 'error'),
      onEnd: () => { dictRef.current = null; store.set({ dictating: null }); },
    });
  }, [editor, id, stopDictate]);
  useEffect(() => () => {
    stopDictate();
    // Leaving the note while recording keeps the recording and puts it at the end of this note.
    if (store.get().recording?.noteId === id) { void stopRecording(store.get().notes[id]?.doc.content ?? []).then((m) => { if (m) appendBlock(id, { type: 'attachment', attrs: { fileId: m.id, name: m.name, size: m.size } }); }); }
  }, [id, stopDictate]);
  const imgInput = useRef<HTMLInputElement>(null);
  const camInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pick = (what: 'image' | 'photo' | 'file') => (what === 'image' ? imgInput : what === 'photo' ? camInput : fileInput).current?.click();
  const insertFiles = useCallback(async (files: File[]) => {
    if (!editor || editor.isDestroyed || !files.length) return;
    const metas = await addFiles(id, files);
    if (!metas.length || editor.isDestroyed) return;
    // Insert after the current selection so a picture that is still selected is not replaced by the next one.
    editor.chain().focus().insertContentAt(editor.state.selection.to, metas.map((m: FileMeta) => (m.kind === 'image' ? { type: 'image', attrs: { fileId: m.id, alt: '' } } : { type: 'attachment', attrs: { fileId: m.id, name: m.name, size: m.size } }))).run();
  }, [editor, id]);

  useEffect(() => {
    if (!editor) return;
    const dom = editor.view.dom;
    const onMath = (e: Event) => setMathEdit((e as CustomEvent<MathEditDetail>).detail);
    dom.addEventListener(MATH_EDIT_EVENT, onMath);
    const onOpen = (e: Event) => {
      const fid = (e as CustomEvent<OpenFileDetail>).detail.fileId;
      const m = store.get().files[fid];
      if (!m) { toast('That file is not stored on this device.', 'error'); return; }
      if (m.kind === 'image') openDialog(m.sketch ? { kind: 'sketch', fileId: fid } : { kind: 'image', fileId: fid });
      else if (m.kind === 'pdf') openDialog({ kind: 'pdf', fileId: fid });
      else if (m.kind === 'audio') openDialog({ kind: 'audio', fileId: fid });
      else if (m.kind === 'video') openDialog({ kind: 'video', fileId: fid });
      else void downloadFile(fid);
    };
    const onDrop = (e: Event) => { void insertFiles((e as CustomEvent<File[]>).detail); };
    dom.addEventListener(FILE_EVENT, onOpen); dom.addEventListener(DROP_EVENT, onDrop);
    const onText = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; afterFile?: string; paragraphs: string[]; quote?: boolean }>).detail;
      if (d.noteId !== id || editor.isDestroyed) return;
      let at = editor.state.doc.content.size;
      if (d.afterFile) editor.state.doc.descendants((n, pos) => { if (n.type.name === 'image' && n.attrs.fileId === d.afterFile) { at = pos + n.nodeSize; return false; } return true; });
      const nodes = d.paragraphs.filter(Boolean).map((t) => (d.quote ? { type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] } : { type: 'paragraph', content: [{ type: 'text', text: t }] }));
      if (nodes.length) editor.chain().insertContentAt(at, nodes).run();
    };
    const onAlt = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; fileId: string; alt: string }>).detail;
      if (d.noteId !== id || editor.isDestroyed) return;
      editor.state.doc.descendants((n, pos) => { if (n.type.name === 'image' && n.attrs.fileId === d.fileId) { editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, alt: d.alt.slice(0, 500) })); return false; } return true; });
    };
    const onRemove = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; fileId: string }>).detail;
      if (d.noteId !== id || editor.isDestroyed) return;
      const tr = editor.state.tr; const spans: [number, number][] = [];
      editor.state.doc.descendants((n, pos) => { if ((n.type.name === 'image' || n.type.name === 'attachment') && n.attrs.fileId === d.fileId) spans.push([pos, pos + n.nodeSize]); return true; });
      spans.reverse().forEach(([a, b]) => tr.delete(a, b));
      if (spans.length) editor.view.dispatch(tr);
    };
    const onAttach = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; fileId: string; name: string; size: number }>).detail;
      if (d.noteId !== id || editor.isDestroyed || secondary) return;
      editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'attachment', attrs: { fileId: d.fileId, name: d.name, size: d.size } }).run();
    };
    const onEmbed = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; attrs: Record<string, string> }>).detail;
      if (d.noteId !== id || editor.isDestroyed || secondary) return;
      editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'blockEmbed', attrs: d.attrs }).run();
    };
    const onBlockLink = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; attrs: Record<string, string> }>).detail;
      if (d.noteId !== id || editor.isDestroyed || secondary) return;
      editor.chain().focus().insertContentAt(editor.state.selection.to, [{ type: 'wikiLink', attrs: d.attrs }, { type: 'text', text: ' ' }]).run();
    };
    const onWebEmbed = (e: Event) => {
      const d = (e as CustomEvent<{ noteId: string; attrs: Record<string, string> }>).detail;
      if (d.noteId !== id || editor.isDestroyed || secondary) return;
      editor.chain().focus().insertContentAt(editor.state.selection.to, { type: 'webEmbed', attrs: { url: d.attrs.url, provider: d.attrs.provider, link: d.attrs.link } }).run();
    };
    window.addEventListener('marginalia:insert-webembed', onWebEmbed);
    window.addEventListener('marginalia:insert-blocklink', onBlockLink);
    window.addEventListener('marginalia:insert-embed', onEmbed);
    window.addEventListener('marginalia:insert-attach', onAttach);
    window.addEventListener('marginalia:remove-file', onRemove);
    window.addEventListener('marginalia:insert-text', onText); window.addEventListener('marginalia:set-alt', onAlt);
    const onCmd = (e: Event) => {
      const name = (e as CustomEvent<string>).detail;
      if (name === 'find') setFindOpen(true);
      else if (name === 'outline') toggleOutline();
      else if (name === 'insert') editor.chain().focus().insertContent('/').run();
      else if (name === 'footnote') insertFootnote(editor);
      else if (name === 'image' || name === 'photo' || name === 'file') pick(name);
      else if (name === 'record') startRec();
      else if (name === 'record-stop') void stopRec();
      else if (name === 'record-plain') void startRecording(id, false);
      else if (name === 'dictate') toggleDictate();
      else if (name === 'sketch') void newSketch();
      else if (name === 'embed') openDialog({ kind: 'embed', noteId: id });
      else if (name === 'query') editor.chain().focus().insertContent({ type: 'queryBlock', attrs: { q: '' } }).run();
      else if (name === 'scan') openDialog({ kind: 'scan', noteId: id });
    };
    if (!secondary) window.addEventListener('marginalia:editor', onCmd);
    return () => { dom.removeEventListener(MATH_EDIT_EVENT, onMath); dom.removeEventListener(FILE_EVENT, onOpen); dom.removeEventListener(DROP_EVENT, onDrop); window.removeEventListener('marginalia:editor', onCmd); window.removeEventListener('marginalia:insert-text', onText); window.removeEventListener('marginalia:insert-attach', onAttach); window.removeEventListener('marginalia:insert-webembed', onWebEmbed); window.removeEventListener('marginalia:insert-blocklink', onBlockLink); window.removeEventListener('marginalia:insert-embed', onEmbed); window.removeEventListener('marginalia:remove-file', onRemove); window.removeEventListener('marginalia:set-alt', onAlt); };
  }, [editor, secondary, id, insertFiles]);

  const flush = useCallback(() => {
    if (docTimer.current) { clearTimeout(docTimer.current); docTimer.current = null; }
    if (titleTimer.current) { clearTimeout(titleTimer.current); titleTimer.current = null; }
    if (dirtyTitle.current !== null) { editNote(id, { title: dirtyTitle.current }); dirtyTitle.current = null; }
    if (dirtyDoc.current && editor && !editor.isDestroyed) { editNote(id, { doc: editor.getJSON() as never }); dirtyDoc.current = false; }
  }, [editor, id]);

  useEffect(() => {
    window.addEventListener('marginalia:flush', flush); // sync asks for unsaved typing to be saved first
    return () => window.removeEventListener('marginalia:flush', flush);
  }, [flush]);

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
    { label: t('Duplicate'), icon: 'copy' as const, onSelect: () => { flush(); duplicate(note.id); } },
    { label: t('Find in note'), icon: 'search' as const, hint: 'Ctrl+F', onSelect: () => setFindOpen(true), disabled: trashed },
    { label: t('Outline'), icon: 'outline' as const, onSelect: () => toggleOutline() },
    { label: note.properties.outliner === true ? 'Turn outliner mode off' : 'Outliner mode', icon: 'indent' as const, onSelect: () => setOutlinerMode(note.id, note.properties.outliner !== true), disabled: trashed },
    { label: lectureOn ? 'Leave lecture mode' : 'Lecture mode', icon: 'school' as const, onSelect: () => toggleLecture() },
    { label: t('Present as slides'), icon: 'play' as const, onSelect: () => { flush(); startPresenting(note.id); } },
    { label: t('Graph of linked notes…'), icon: 'graph' as const, onSelect: () => openDialog({ kind: 'graph', noteId: note.id }) },
    { label: t('Focus mode'), icon: 'focus' as const, hint: 'F', onSelect: () => toggleFocus(true) },
    { separator: true, label: '' },
    { label: t('Colour…'), icon: 'highlight' as const, onSelect: () => openDialog({ kind: 'noteColor', ids: [note.id] }), disabled: trashed },
    { label: t('Version history…'), icon: 'restore' as const, onSelect: () => { flush(); openDialog({ kind: 'history', id: note.id }); } },
    ...(wide && !secondary && !splitting && !trashed ? [{ label: t('Open another note beside this one'), icon: 'blocks' as const, onSelect: () => { flush(); openDialog({ kind: 'pickBeside' }); } }] : []),
    { label: t('Open in a new window'), icon: 'upload' as const, onSelect: () => { flush(); openInNewWindow(note.id); } },
    { label: t('Review flashcards in this note'), icon: 'cards' as const, onSelect: () => { flush(); openDialog({ kind: 'review', noteId: note.id }); } },
    { label: t('Download as Markdown'), icon: 'download' as const, onSelect: () => { flush(); exportNoteMarkdown(note.id); } },
    { label: t('Download as HTML'), icon: 'download' as const, onSelect: () => { flush(); exportNoteHtml(note.id); } },
    { label: t('Print or save as PDF…'), icon: 'printer' as const, onSelect: () => { flush(); printNote(note.id); } },
    { separator: true, label: '' },
    note.state === 'archived'
      ? { label: t('Unarchive'), icon: 'archive' as const, onSelect: () => unarchiveNote(note.id) }
      : { label: t('Archive'), icon: 'archive' as const, onSelect: () => { flush(); archiveNote(note.id); }, disabled: trashed },
    { label: t('AI assistant…'), icon: 'star' as const, onSelect: () => { const sel = editor && !editor.state.selection.empty ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n') : ''; flush(); openDialog({ kind: 'ai', noteId: note.id, selection: sel }); }, disabled: trashed },
    { label: t('Record a video…'), icon: 'camera' as const, onSelect: () => { flush(); openDialog({ kind: 'videoRecord', noteId: note.id }); }, disabled: trashed },
    { label: openComments ? `Comments (${openComments})…` : 'Comments…', icon: 'edit' as const, onSelect: () => { flush(); openDialog({ kind: 'comments', noteId: note.id }); } },
    { label: t('Maths tools (graph, solve)…'), icon: 'sigma' as const, onSelect: () => { flush(); openDialog({ kind: 'mathTools', noteId: note.id }); }, disabled: trashed },
    { label: t('Embed a web page…'), icon: 'link' as const, onSelect: () => { flush(); openDialog({ kind: 'webEmbed', noteId: note.id }); }, disabled: trashed },
    { label: t('Insert citation (DOI)…'), icon: 'book' as const, onSelect: () => { flush(); openDialog({ kind: 'cite', noteId: note.id }); }, disabled: trashed },
    { label: t('Location…'), icon: 'bookmark' as const, onSelect: () => { flush(); openDialog({ kind: 'place', noteId: note.id }); }, disabled: trashed },
    { label: t('Remind me…'), icon: 'calendar' as const, onSelect: () => { flush(); openDialog({ kind: 'remind', id: note.id }); }, disabled: trashed },
    { label: t('Share a link…'), icon: 'share' as const, onSelect: () => { flush(); openDialog({ kind: 'share', id: note.id }); }, disabled: trashed },
    { label: t('Markdown source…'), icon: 'code' as const, onSelect: () => { flush(); setSourceOpen(true); }, disabled: trashed },
    note.lock
      ? { label: t('Remove the lock'), icon: 'lock' as const, onSelect: () => { flush(); void removeLock(note.id); } }
      : { label: t('Lock this note…'), icon: 'lock' as const, onSelect: () => { flush(); openDialog({ kind: 'lockNote', id: note.id }); }, disabled: trashed },
    ...(note.lock ? [{ label: t('Lock now'), icon: 'lock' as const, onSelect: () => { flush(); relockNote(note.id); } }] : []),
    { label: t('Move to Trash'), icon: 'trash' as const, danger: true, onSelect: () => { flush(); trashNote(note.id); }, disabled: trashed },
  ];

  return (
    <article ref={rootRef} data-note-id={note.id} className={`editor-pane${note.properties.outliner === true ? ' outliner-mode' : ''}${secondary ? ' split-secondary' : ''}${outlineOpen && !phone ? ' with-outline' : ''}`} aria-label="Note editor" onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f' && !trashed) { e.preventDefault(); setFindOpen(true); } }} style={nbHue !== undefined ? ({ '--nb': `var(--hue-${nbHue % 8})` } as React.CSSProperties) : undefined}>
      <header className="ed-head">
        {secondary
          ? <button type="button" className="icon-btn" aria-label="Close this pane" title="Close this pane" onClick={() => { flush(); closeSplit(); }}><Icon name="x" /></button>
          : <button type="button" className="icon-btn back-btn" aria-label={splitting ? 'Exit side by side view' : 'Back to notes'} title={splitting ? 'Exit side by side view' : undefined} onClick={() => { flush(); if (splitting) closeSplit(); else closeNote(); }}><Icon name="back" /></button>}
        <SaveState />
        {isDaily && (
          <span className="day-nav">
            <button type="button" className="icon-btn small" aria-label="Previous day" onClick={() => { flush(); openDay(addDays(note.properties.daily as string, -1)); }}><Icon name="back" size={16} /></button>
            <button type="button" className="icon-btn small" aria-label="Next day" onClick={() => { flush(); openDay(addDays(note.properties.daily as string, 1)); }}><Icon name="chevR" size={16} /></button>
          </span>
        )}
        <span className="spacer" />
        <button type="button" className={`icon-btn${note.favorite ? ' on' : ''}`} aria-label={note.favorite ? 'Remove from favourites' : 'Add to favourites'} aria-pressed={note.favorite} disabled={trashed} onClick={() => toggleFavorite(note.id)}><Icon name="star" /></button>
        <button type="button" className={`icon-btn${note.pinned ? ' on' : ''}`} aria-label={note.pinned ? 'Unpin note' : 'Pin note'} aria-pressed={note.pinned} disabled={trashed} onClick={() => togglePin(note.id)}><Icon name="pin" /></button>
        <MenuButton label="More actions" items={menu} />
      </header>

      {liveOn && lv.others.length > 0 ? <div className="presence-chip" role="status" style={{ margin: '4px 16px' }}>{lv.others.map((o) => <span key={o.name} className="live-who"><span className="live-dot" style={{ background: o.color }} aria-hidden="true" />{o.name}</span>)} {lv.others.length === 1 ? 'is' : 'are'} editing this note with you</div>
        : others > 0 && <div className="presence-chip" role="status" style={{ margin: '4px 16px' }}>{others === 1 ? '1 other person has' : `${others} other people have`} this note open</div>}
      {lv.mode === 'deciding' && <div className="presence-chip" role="status" aria-busy="true" style={{ margin: '4px 16px' }}>Connecting so you can edit together…</div>}
      {liveOn && lv.status !== 'live' && <div className="presence-chip" role="status" style={{ margin: '4px 16px' }}>Offline: your changes are kept and join the others when the connection is back.</div>}
      {readOnlyShared && !inTrash && (
        <div className="banner banner-info" role="note"><Icon name="lock" size={18} /><span>You can read this note but not change it. It is in a shared notebook where you have read access.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyToMine(note.id)}>Make my own copy</button></div>
      )}
      {inTrash && (
        <div className="banner banner-warn" role="note">
          <Icon name="trash" size={18} />
          <span>This note is in Trash{note.trashedAt ? ` and will be deleted in ${daysLeft(note.trashedAt, retention)} days` : ''}. Restore it to edit.</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => restoreNote(note.id)}><Icon name="restore" size={16} /> Restore</button>
          <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => confirmDeleteForever([note.id])}>{t('Delete forever')}</button>
        </div>
      )}

      {editor && !trashed && <Toolbar editor={editor} onLink={() => setLinkOpen(true)} outliner={note.properties.outliner === true} onPick={pick} phone={phone} onRecord={startRec} onDictate={toggleDictate} onSketch={newSketch} onScan={() => openDialog({ kind: 'scan', noteId: id })} />}
      {!trashed && <RecordBar noteId={id} onStop={stopRec} />}
      {editor && findOpen && <FindBar editor={editor} onClose={() => setFindOpen(false)} />}
      <button type="button" className="btn btn-secondary btn-sm focus-exit" onClick={() => toggleFocus(false)}><Icon name="focus" size={16} /> Exit focus mode</button>

      <div className="ed-body">
      <div className="ed-scroll">
        <div className="ed-col">
          <input ref={titleRef} className="title-input" value={title} placeholder="Untitled" aria-label="Note title" maxLength={300} readOnly={trashed}
            onChange={(e) => onTitle(e.target.value)} dir="auto" enterKeyHint="next"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); editor?.commands.focus('start'); } }} />
          <TagBar note={note} />
          <PropertiesPanel note={note} readOnly={trashed} />
          <EditorContent editor={editor} className="ed-content" />
          {editor && <FootnotesPanel editor={editor} readOnly={trashed} />}
          <LinksPanel note={note} />
        </div>
      </div>
      {editor && outlineOpen && !phone && <OutlinePanel editor={editor} items={outline} onClose={() => toggleOutline(false)} />}
      </div>

      <footer className="ed-foot">
        <span>{stats} {stats === 1 ? 'word' : 'words'}{stats > 0 && <> · {readingMinutes(stats)} min read</>}</span>
        <span className="foot-date">Edited {formatFull(note.updatedAt)}</span>
      </footer>
      <input ref={imgInput} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden aria-label="Choose pictures" onChange={(e) => { void insertFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={camInput} type="file" accept="image/*" capture="environment" hidden aria-label="Take a photo" onChange={(e) => { void insertFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={fileInput} type="file" multiple hidden aria-label="Choose files to attach" onChange={(e) => { void insertFiles([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {sourceOpen && editor && <SourceDialog editor={editor} onClose={() => setSourceOpen(false)} />}
      {linkOpen && editor && <LinkDialog editor={editor} onClose={() => setLinkOpen(false)} />}
      {editor && !trashed && <SlashMenu editor={editor} />}
      {editor && !trashed && <SuggestMenu editor={editor} noteId={note.id} />}
      {editor && mathEdit && <MathDialog editor={editor} pos={mathEdit.pos} initial={mathEdit.latex} block={mathEdit.block} onClose={() => { setMathEdit(null); setTimeout(() => editor.commands.focus(), 0); }} />}
      {editor && outlineOpen && phone && (
        <Dialog title="Outline" size="sm" onClose={() => toggleOutline(false)}><OutlineList editor={editor} items={outline} onJump={() => toggleOutline(false)} /></Dialog>
      )}
    </article>
  );
}

/** The speech question is asked once per visit, not before every recording. */
let askedSpeech = false;

/* --------------------------------------------------------------- recording bar */

function RecordBar({ noteId, onStop }: { noteId: string; onStop: () => void }) {
  const r = useStore((s) => (s.recording?.noteId === noteId ? s.recording : null));
  const d = useStore((s) => (s.dictating?.noteId === noteId ? s.dictating : null));
  if (!r && !d) return null;
  if (!r && d) return <div className="rec-bar" role="status"><span className="rec-dot live" aria-hidden="true" /><span>Listening… speak and it is typed at the cursor.</span>{d.interim && <span className="rec-interim">{d.interim}</span>}</div>;
  if (!r) return null;
  return (
    <div className="rec-bar" role="group" aria-label="Recording">
      <span className={`rec-dot${r.state === 'recording' ? ' live' : ''}`} aria-hidden="true" />
      <strong className="rec-time" aria-label={`${r.state === 'recording' ? 'Recording' : 'Paused'} ${formatClock(r.seconds)}`}>{formatClock(r.seconds)}</strong>
      <button type="button" className="btn btn-sm" onClick={() => (r.state === 'recording' ? pauseRecording() : resumeRecording())}>{r.state === 'recording' ? 'Pause' : 'Resume'}</button>
      <button type="button" className="btn btn-sm btn-primary" onClick={onStop}>Stop and save</button>
      <span className="rec-hint">Whatever you type is marked on the recording.{r.speech ? ` Transcribing${r.heard ? ` (${r.heard} phrase${r.heard === 1 ? '' : 's'})` : ''}.` : ''} Keep this page open and in front while recording.</span>
      {r.interim && <span className="rec-interim" aria-live="off">{r.interim}</span>}
    </div>
  );
}
