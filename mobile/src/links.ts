/** Addresses that open parts of the app: from quick actions on the app icon, widgets, Shortcuts ("Open URL") and other apps (J04, J05). */
export type LinkAction = { kind: 'new' } | { kind: 'note'; id: string } | { kind: 'search' } | { kind: 'tasks' } | { kind: 'inbox' } | { kind: 'review' } | null;
export function parseLink(url: string | null | undefined): LinkAction {
  if (!url) return null; const m = /^notecary:\/\/\/?([a-z]+)(?:\/([A-Za-z0-9_-]{1,64}))?\/?(?:[?#].*)?$/.exec(url.trim()); if (!m) return null;
  switch (m[1]) { case 'new': return { kind: 'new' }; case 'search': return { kind: 'search' }; case 'tasks': return { kind: 'tasks' }; case 'inbox': return { kind: 'inbox' }; case 'review': return { kind: 'review' }; case 'note': return m[2] ? { kind: 'note', id: m[2] } : null; default: return null; }
}
export const QUICK_ACTIONS = [
  { id: 'new', title: 'New note', subtitle: 'Start writing', icon: 'compose', params: { href: 'notecary://new' } },
  { id: 'search', title: 'Search', subtitle: 'Find a note', icon: 'search', params: { href: 'notecary://search' } },
  { id: 'tasks', title: 'Tasks', subtitle: 'What is due', icon: 'task', params: { href: 'notecary://tasks' } },
  { id: 'review', title: 'Review', subtitle: 'Flashcards due today', icon: 'love', params: { href: 'notecary://review' } },
];
