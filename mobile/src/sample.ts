/** First-run sample notes (L08): a few real-looking notes that show what the app does, added once, only to an empty library. */
import type { Note } from '../../src/domain/types';
import { createNote } from '../../src/domain/notes';

const p = (t: string) => ({ type: 'paragraph', content: [{ type: 'text', text: t }] });
const h = (t: string) => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: t }] });
const task = (t: string, done = false) => ({ type: 'taskItem', attrs: { checked: done }, content: [p(t)] });
export function sampleNotes(deviceId: string): Note[] {
  const mk = (title: string, content: unknown[], tags: string[]) => createNote({ deviceId, title, doc: { type: 'doc', content } as never, tags });
  return [
    mk('Welcome to Notecary', [p('Your notes live on this phone first and sync when you sign in. Tap the + button to start a note; it saves as you type.'), h('Try these'), { type: 'taskList', content: [task('Open Tools and look around'), task('Add a photo or record a lecture from Attach'), task('Delete this note when you are done')] }], ['welcome']),
    mk('Photosynthesis (sample lecture)', [h('Light reactions'), p('Chlorophyll absorbs light in the thylakoid membranes.'), p('What does the Calvin cycle produce?:: G3P, which becomes glucose'), p('The {{c1::stroma}} is where the Calvin cycle runs.')], ['biology', 'sample']),
    mk('Flashcards from your notes', [p('Any line written like Question:: Answer becomes a flashcard. Any {{c1::hidden}} part becomes a fill-in-the-blank card. Open Tools > Review flashcards.')], ['welcome']),
  ];
}
/** The shortcuts and gestures sheet's content (L02): the phone has no keyboard shortcuts to learn, so this lists what the touch controls do. */
export const HELP: { h: string; items: string[] }[] = [
  { h: 'Notes', items: ['+ makes a new note. Notes save as you type.', 'Pull a note\'s menu (More) for find, outline, export, reminders, sharing and locking.', 'Select, in the list, picks several notes to move, tag, pin or delete at once.'] },
  { h: 'Writing', items: ['Type [[ to link to another note.', 'Type Question:: Answer on one line for a flashcard.', 'Type {{c1::word}} to hide a word in a cloze card.', 'Insert adds tables, details, footnotes, maths and links.'] },
  { h: 'Hardware keyboard', items: ['Bold, italic, undo and redo use the usual Ctrl or Cmd keys inside the editor.'] },
];
