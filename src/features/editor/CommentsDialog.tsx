import { useMemo, useState } from 'react';
import { t } from '../../i18n';
import { dateLocale } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { useStore } from '../../state/store';
import { authorName, closeDialog, comments, gotoBlock, openNote, setAuthorName } from '../../state/actions';
import { commentsOf, mentionsMe, myHandles, MAX_COMMENT, type Comment } from '../../domain/comments';
import { listBlocks } from '../../domain/blockIds';
import { displayTitle } from '../../domain/notes';

const when = (t: number) => new Date(t).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' });
/** @name is picked out in the text; nothing is rendered as HTML. */
function Text({ text, handles }: { text: string; handles: string[] }) {
  const parts = text.split(/((?:^|(?<=[^\p{L}\p{N}_]))@[\p{L}\p{N}_.-]{2,40})/gu);
  return <>{parts.map((p, i) => (p.startsWith('@') ? <mark key={i} className={`mention${handles.includes(p.slice(1).toLowerCase().replace(/[.-]+$/, '')) ? ' me' : ''}`}>{p}</mark> : <span key={i}>{p}</span>))}</>;
}

/** H03: comments on a note, anchored to the whole note or to one paragraph, with @mentions. */
export function CommentsDialog({ noteId }: { noteId: string }) {
  const note = useStore((s) => s.notes[noteId]);
  const notes = useStore((s) => s.notes);
  const account = useStore((s) => s.sync.account);
  const pref = useStore((s) => s.prefs.authorName);
  const myRole = useStore((s) => { const nb = note?.notebookId ? s.notebooks[note.notebookId] : null; return nb?.spaceId ? s.sync.spaces.find((x) => x.id === nb.spaceId)?.role ?? null : null; });
  const [text, setText] = useState(''); const [anchor, setAnchor] = useState(''); const [showDone, setShowDone] = useState(false);
  const handles = useMemo(() => myHandles(pref ?? '', account), [pref, account]);
  const blocks = useMemo(() => (note ? listBlocks(note.doc as never) : []), [note]);
  const mine = useMemo(() => Object.values(notes).filter((n) => n.state === 'active' && n.id !== noteId).flatMap((n) => commentsOf(n).filter((c) => !c.resolved && mentionsMe(c, handles)).map((c) => ({ n, c }))).slice(0, 20), [notes, handles, noteId]);
  if (!note) return null;
  const all = commentsOf(note); const shown = all.filter((c) => showDone || !c.resolved);
  const readOnly = myRole === 'view' || note.state === 'trashed';
  const post = () => { const b = blocks.find((x) => x.id === anchor); if (comments.add(noteId, text, b ? { blockId: b.id, quote: b.text } : undefined)) { setText(''); setAnchor(''); } };
  return (
    <Dialog title="Comments" size="md" onClose={closeDialog}>
      <p className="muted">Comments stay with the note and sync with it. Type @name to mention someone; they see it on their own devices when it syncs, and in the list below if @name matches their name. {readOnly ? 'You have read-only access here, so you cannot add comments.' : ''}</p>
      <div className="row-gap">
        <label className="label" htmlFor="cm-name">Your name on comments</label>
        <input id="cm-name" className="field" defaultValue={authorName()} maxLength={60} onBlur={(e) => setAuthorName(e.currentTarget.value)} />
      </div>
      {mine.length > 0 && (
        <section aria-label="Mentions of you in other notes">
          <h3 className="h-sm">Mention you in other notes</h3>
          <ul className="plain-list">{mine.map(({ n, c }) => <li key={c.id}><button type="button" className="btn btn-quiet btn-sm" onClick={() => { closeDialog(); openNote(n.id); }}>{displayTitle(n)}</button> <span className="muted">{c.by}: </span><Text text={c.text.slice(0, 120)} handles={handles} /></li>)}</ul>
        </section>
      )}
      <div className="row-gap" style={{ justifyContent: 'space-between' }}>
        <h3 className="h-sm">{all.filter((c) => !c.resolved).length} open{all.some((c) => c.resolved) ? `, ${all.filter((c) => c.resolved).length} resolved` : ''}</h3>
        <label className="check"><input type="checkbox" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} /> Show resolved</label>
      </div>
      {shown.length === 0 ? <p className="muted">{t('No comments yet.')}</p> : (
        <ul className="cm-list" aria-label="Comments">
          {shown.map((c: Comment) => (
            <li key={c.id} className={`cm${c.resolved ? ' done' : ''}`}>
              <div className="cm-head"><strong>{c.by}</strong> <span className="muted">{when(c.at)}{c.resolved ? ' · resolved' : ''}</span></div>
              {c.blockId && <button type="button" className="cm-quote" onClick={() => { closeDialog(); gotoBlock(noteId, c.blockId!); }} aria-label={`Go to the paragraph: ${c.quote ?? ''}`}>“{c.quote}”</button>}
              <p className="cm-text"><Text text={c.text} handles={handles} /></p>
              {!readOnly && <div className="row-gap">
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => comments.patch(noteId, c.id, { resolved: !c.resolved })}>{c.resolved ? 'Reopen' : 'Resolve'}</button>
                <button type="button" className="btn btn-quiet btn-sm danger-text" onClick={() => comments.patch(noteId, c.id, { deleted: true })}>{t('Delete')}</button>
              </div>}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form onSubmit={(e) => { e.preventDefault(); post(); }} style={{ marginTop: 12 }}>
          <label className="label" htmlFor="cm-text">New comment</label>
          <textarea id="cm-text" className="field" rows={3} maxLength={MAX_COMMENT} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a comment. @name mentions someone." />
          {blocks.length > 0 && (<><label className="label" htmlFor="cm-anchor">About</label>
            <select id="cm-anchor" className="field" value={anchor} onChange={(e) => setAnchor(e.target.value)}><option value="">The whole note</option>{blocks.slice(0, 80).map((b) => <option key={b.id} value={b.id}>{b.text.slice(0, 70)}</option>)}</select></>)}
          <div className="dialog-foot"><span className="spacer" /><button type="button" className="btn btn-quiet" onClick={closeDialog}>{t('Close')}</button><button type="submit" className="btn btn-primary" disabled={!text.trim()}>{t('Add comment')}</button></div>
        </form>
      )}
    </Dialog>
  );
}
