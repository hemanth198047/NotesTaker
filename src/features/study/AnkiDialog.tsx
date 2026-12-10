import { useMemo } from 'react';
import { Dialog } from '../../ui/Dialog';
import { Icon } from '../../ui/Icon';
import { useStore } from '../../state/store';
import { closeDialog, exportAnki } from '../../state/actions';
import { ankiExport } from '../../domain/anki';

export function AnkiDialog() {
  const notes = useStore((s) => s.notes);
  const r = useMemo(() => ankiExport(Object.values(notes)), [notes]);
  return (
    <Dialog title="Export flashcards for Anki" size="md" onClose={closeDialog}>
      <p>Your cards are written for Anki's text import. Basic cards and cloze cards use different note types, so they download as two files.</p>
      <div className="set-row">
        <div><strong>Basic cards</strong><p className="muted">{r.basicCount} card{r.basicCount === 1 ? '' : 's'} from <code>Question:: Answer</code> lines</p></div>
        <button type="button" className="btn btn-secondary" disabled={!r.basic} onClick={() => exportAnki('basic')}><Icon name="download" size={18} /> Download</button>
      </div>
      <div className="set-row">
        <div><strong>Cloze cards</strong><p className="muted">{r.clozeCount} note{r.clozeCount === 1 ? '' : 's'} from <code>{'{{c1::…}}'}</code> lines. Anki makes one card per number.</p></div>
        <button type="button" className="btn btn-secondary" disabled={!r.cloze} onClick={() => exportAnki('cloze')}><Icon name="download" size={18} /> Download</button>
      </div>
      <h3>How to import</h3>
      <ol className="steps">
        <li>In Anki, choose <strong>File, Import</strong> and pick the downloaded file.</li>
        <li>Anki reads the note type and tags from the first lines of the file. Check the preview and import.</li>
      </ol>
      <p className="muted small">Needs Anki 2.1.54 or newer. This is a one-way copy of your cards, not your review history, and it is not an .apkg package.</p>
    </Dialog>
  );
}
