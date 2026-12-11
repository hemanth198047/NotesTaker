import { useDeferredValue, useMemo } from 'react';
import { t } from '../../i18n';
import type { Note } from '../../domain/types';
import { useStore } from '../../state/store';
import { links, linkMentionIn } from '../../state/actions';
import { findMentions } from '../../domain/links';
import { displayTitle } from '../../domain/notes';
import { routeHref } from '../../app/route';
import { Icon } from '../../ui/Icon';

/** Under the note: who links here, and who mentions this note's title without linking. */
export function LinksPanel({ note }: { note: Note }) {
  const notes = useStore((s) => s.notes);
  const view = useStore((s) => s.route.view);
  const slow = useDeferredValue(notes);
  const backlinks = useMemo(() => links.backlinks(note.id).map((id) => notes[id]).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt), [notes, note.id]);
  const mentions = useMemo(() => {
    if (note.state === 'trashed') return [];
    const ids = findMentions(note.id, note.title, Object.values(slow), backlinks.map((b) => b.id));
    return ids.map((id) => slow[id]).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 20);
  }, [slow, note.id, note.title, note.state, backlinks]);
  if (!backlinks.length && !mentions.length) return null;
  const row = (n: Note, action?: React.ReactNode) => (
    <li key={n.id} className="link-row">
      <a href={routeHref(view, n.id)} className="link-row-title">{displayTitle(n)}</a>
      {action}
    </li>
  );
  return (
    <section className="links-panel" aria-label="Links to and from this note">
      {backlinks.length > 0 && (
        <details open>
          <summary><Icon name="link" size={16} /> Linked from <span className="links-count">{backlinks.length}</span></summary>
          <ul className="link-list" aria-label="Notes that link here">{backlinks.map((n) => row(n))}</ul>
        </details>
      )}
      {mentions.length > 0 && (
        <details>
          <summary><Icon name="search" size={16} /> Unlinked mentions <span className="links-count">{mentions.length}</span></summary>
          <ul className="link-list" aria-label="Notes that mention this title without a link">
            {mentions.map((n) => row(n, <button type="button" className="btn btn-quiet btn-sm" aria-label={`Link the mention in ${displayTitle(n)}`} onClick={() => linkMentionIn(n.id, note.id)}>{t('Link')}</button>))}
          </ul>
        </details>
      )}
    </section>
  );
}
