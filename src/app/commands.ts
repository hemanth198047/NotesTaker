import { store, type AppState } from '../state/store';
import {
  relockNote, archiveNote, startPresenting, duplicate, openToday, closeSplit, openInNewWindow, exportNoteHtml, printNote, exportBackup, toggleLecture, editorCommand, exportNoteMarkdown, goView, newNote, openDialog, setTheme, toggleFavorite, toggleFocus, togglePin, trashNote,
} from '../state/actions';
import type { IconName } from '../ui/Icon';
import { pluginCommands } from '../state/plugins';

export interface Command {
  id: string;
  title: string;
  icon: IconName;
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

/** One registry feeds the palette, the shortcut sheet and menus. Features add commands here. */
export function getCommands(s: AppState = store.get()): Command[] {
  const note = s.route.noteId ? s.notes[s.route.noteId] : undefined;
  const live = note && note.state !== 'trashed';
  const cmds: Command[] = [
    { id: 'note.new', title: 'New note', icon: 'plus', shortcut: 'N', keywords: 'create add blank', run: () => newNote() },
    { id: 'daily.today', title: "Open today's note", icon: 'calendar', keywords: 'daily journal diary', run: () => openToday() },
    { id: 'review.start', title: 'Review flashcards', icon: 'cards', keywords: 'study spaced repetition anki cloze quiz', run: () => openDialog({ kind: 'review' }) },
    { id: 'go.calendar', title: 'Go to Calendar', icon: 'calendar', keywords: 'month agenda exam due', run: () => goView({ kind: 'calendar' }) },
    { id: 'sync.open', title: 'Sync across devices…', icon: 'refresh', keywords: 'account sign in cloud devices server conflicts activity', run: () => openDialog({ kind: 'sync' }) },
    { id: 'go.canvas', title: 'Go to Canvas', icon: 'graph', keywords: 'whiteboard map board arrows layout', run: () => goView({ kind: 'canvas', id: null }) },
    { id: 'go.database', title: 'Go to Table and board', icon: 'table', keywords: 'properties database kanban status columns', run: () => goView({ kind: 'database' }) },
    { id: 'go.courses', title: 'Go to Courses', icon: 'school', keywords: 'exam plan study notebooks dashboard', run: () => goView({ kind: 'courses' }) },
    { id: 'study.stats', title: 'Study statistics', icon: 'chart', keywords: 'streak retention forecast cards progress', run: () => openDialog({ kind: 'stats' }) },
    { id: 'study.timer', title: 'Study timer', icon: 'timer', keywords: 'pomodoro focus break session', run: () => openDialog({ kind: 'timer' }) },
    { id: 'study.anki', title: 'Export flashcards for Anki…', icon: 'download', keywords: 'anki export cards txt', run: () => openDialog({ kind: 'anki' }) },
    { id: 'graph.all', title: 'Graph of all linked notes', icon: 'graph', keywords: 'map links network', run: () => openDialog({ kind: 'graph' }) },
    { id: 'go.tasks', title: 'Go to Tasks', icon: 'checklist', keywords: 'todo due overdue', run: () => goView({ kind: 'tasks' }) },
    { id: 'note.template', title: 'New note from template…', icon: 'notes', keywords: 'lecture cornell reading exam problem', run: () => openDialog({ kind: 'templates' }) },
  ];
  if (live) {
    cmds.push(
      { id: 'note.pin', title: note.pinned ? 'Unpin this note' : 'Pin this note', icon: 'pin', run: () => togglePin(note.id) },
      { id: 'note.fav', title: note.favorite ? 'Remove from favourites' : 'Add to favourites', icon: 'star', keywords: 'star favorite', run: () => toggleFavorite(note.id) },
      { id: 'note.history', title: 'Version history…', icon: 'restore', keywords: 'restore earlier previous undo changes', run: () => openDialog({ kind: 'history', id: note.id }) },
      { id: 'note.present', title: 'Present this note as slides', icon: 'play', keywords: 'presentation slideshow fullscreen', run: () => startPresenting(note.id) },
      { id: 'note.graph', title: 'Graph of notes linked to this one', icon: 'graph', run: () => openDialog({ kind: 'graph', noteId: note.id }) },
      { id: 'note.lecture', title: 'Lecture mode: notes, slides and recording', icon: 'school', keywords: 'class record audio pdf side by side', run: () => toggleLecture() },
      { id: 'note.record', title: 'Record audio in this note', icon: 'rec', keywords: 'microphone voice lecture', run: () => editorCommand('record') },
      { id: 'note.dictate', title: 'Dictate into this note', icon: 'mic', keywords: 'speech voice type talk', run: () => editorCommand('dictate') },
      { id: 'note.picture', title: 'Insert picture…', icon: 'image', keywords: 'photo image upload ocr occlusion', run: () => editorCommand('image') },
      { id: 'note.sketch', title: 'Add a handwriting page', icon: 'pen', keywords: 'draw sketch stylus pencil ipad write', run: () => editorCommand('sketch') },
      { id: 'note.scan', title: 'Scan a document…', icon: 'scan', keywords: 'camera photo pdf paper page crop', run: () => editorCommand('scan') },
      { id: 'note.embed', title: 'Embed a block from another note…', icon: 'link', keywords: 'transclusion reference live', run: () => editorCommand('embed') },
      { id: 'note.query', title: 'Insert a query of notes', icon: 'search', keywords: 'database filter results list properties', run: () => editorCommand('query') },
      { id: 'note.attach', title: 'Attach file or PDF…', icon: 'paperclip', keywords: 'pdf document upload', run: () => editorCommand('file') },
      { id: 'note.footnote', title: 'Insert footnote', icon: 'footnote', keywords: 'reference citation', run: () => editorCommand('footnote') },
      { id: 'note.review', title: 'Review flashcards in this note', icon: 'cards', run: () => openDialog({ kind: 'review', noteId: note.id }) },
      { id: 'note.html', title: 'Download this note as HTML', icon: 'download', run: () => exportNoteHtml(note.id) },
      { id: 'note.print', title: 'Print this note or save as PDF', icon: 'printer', keywords: 'pdf', run: () => printNote(note.id) },
      { id: 'note.window', title: 'Open this note in a new window', icon: 'upload', run: () => openInNewWindow(note.id) },
      ...(s.splitId ? [{ id: 'split.close', title: 'Exit side by side view', icon: 'x' as const, run: closeSplit }] : [{ id: 'split.open', title: 'Open another note beside this one…', icon: 'blocks' as const, keywords: 'split compare', run: () => openDialog({ kind: 'pickBeside' as const }) }]),
      { id: 'note.dup', title: 'Duplicate this note', icon: 'copy', run: () => duplicate(note.id) },
      { id: 'note.md', title: 'Download this note as Markdown', icon: 'download', keywords: 'export md', run: () => exportNoteMarkdown(note.id) },
      { id: 'note.find', title: 'Find in this note', icon: 'search', shortcut: 'Ctrl+F', keywords: 'search within', run: () => editorCommand('find') },
      { id: 'note.outline', title: 'Show or hide the outline', icon: 'outline', keywords: 'headings contents toc', run: () => editorCommand('outline') },
      { id: 'note.focus', title: 'Focus mode', icon: 'focus', shortcut: 'F', keywords: 'distraction free zen', run: () => toggleFocus(true) },
      { id: 'note.lock', title: note.lock ? 'Lock this note now' : 'Lock this note…', icon: 'lock', keywords: 'passcode private secure', run: () => (note.lock ? relockNote(note.id) : openDialog({ kind: 'lockNote', id: note.id })) },
      { id: 'note.archive', title: 'Archive this note', icon: 'archive', run: () => archiveNote(note.id) },
      { id: 'note.trash', title: 'Move this note to Trash', icon: 'trash', keywords: 'delete remove', run: () => trashNote(note.id) },
    );
  }
  cmds.push(
    { id: 'go.all', title: 'Go to All notes', icon: 'notes', run: () => goView({ kind: 'all' }) },
    { id: 'go.inbox', title: 'Go to Inbox', icon: 'inbox', run: () => goView({ kind: 'inbox' }) },
    { id: 'go.fav', title: 'Go to Favourites', icon: 'star', run: () => goView({ kind: 'favorites' }) },
    { id: 'go.archive', title: 'Go to Archive', icon: 'archive', run: () => goView({ kind: 'archive' }) },
    { id: 'go.trash', title: 'Go to Trash', icon: 'trash', run: () => goView({ kind: 'trash' }) },
    { id: 'go.search', title: 'Search notes', icon: 'search', shortcut: '/', run: () => { goView({ kind: 'search', q: '' }); setTimeout(() => document.getElementById('list-search')?.focus(), 0); } },
    { id: 'nb.new', title: 'New notebook…', icon: 'book', run: () => openDialog({ kind: 'notebook', id: null }) },
    { id: 'smart.new', title: 'New smart folder…', icon: 'smart', keywords: 'saved filter rule query', run: () => openDialog({ kind: 'savedQuery', id: null, qkind: 'smart' }) },
  );
  for (const b of Object.values(s.notebooks).sort((a, c) => a.sort - c.sort)) {
    cmds.push({ id: `go.nb.${b.id}`, title: `Go to notebook: ${b.name}`, icon: 'book', keywords: 'notebook course', run: () => goView({ kind: 'notebook', id: b.id }) });
  }
  for (const q of s.savedQueries) {
    cmds.push({ id: `go.q.${q.id}`, title: `Go to ${q.kind === 'smart' ? 'smart folder' : 'saved search'}: ${q.name}`, icon: q.kind === 'smart' ? 'smart' : 'bookmark', keywords: 'saved', run: () => goView(q.kind === 'smart' ? { kind: 'smart', id: q.id } : { kind: 'search', q: q.query.text }) });
  }
  cmds.push(
    { id: 'theme.light', title: 'Theme: Light', icon: 'sun', keywords: 'appearance', run: () => setTheme('light') },
    { id: 'theme.dark', title: 'Theme: Dark', icon: 'moon', keywords: 'appearance night', run: () => setTheme('dark') },
    { id: 'theme.system', title: 'Theme: Match system', icon: 'monitor', keywords: 'appearance auto', run: () => setTheme('system') },
    { id: 'data.backup', title: 'Download a backup of all notes', icon: 'download', keywords: 'export json', run: exportBackup },
    { id: 'app.settings', title: 'Open settings', icon: 'settings', run: () => openDialog({ kind: 'settings' }) },
    { id: 'app.shortcuts', title: 'Keyboard shortcuts', icon: 'keyboard', shortcut: '?', run: () => openDialog({ kind: 'shortcuts' }) },
  );
  return [...cmds, ...pluginCommands()];
}

/** Simple subsequence-aware scorer: exact word starts rank above scattered letters. */
export function scoreMatch(query: string, text: string): number {
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  const t = text.toLowerCase();
  if (t.startsWith(q)) return 100;
  const words = t.split(/[\s:/-]+/);
  if (words.some((w) => w.startsWith(q))) return 80;
  if (t.includes(q)) return 60;
  let i = 0;
  for (const ch of t) if (ch === q[i]) i++;
  return i === q.length ? 20 : 0;
}
