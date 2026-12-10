import type { Note, PMNode } from './types';

export const NOTE_ID_RE = /^[0-9A-Za-z_-]{6,40}$/;

/** Ids of the notes a document links to with [[wiki links]], without repeats. */
export function extractLinks(doc: PMNode): string[] {
  const out = new Set<string>();
  const walk = (n: PMNode) => {
    if (n.type === 'wikiLink' && typeof n.attrs?.noteId === 'string') out.add(n.attrs.noteId);
    (n.content ?? []).forEach(walk);
  };
  walk(doc);
  return [...out];
}

/** Who links to whom. Updated one note at a time so saving stays cheap. */
export class LinkIndex {
  private out = new Map<string, Set<string>>();
  private into = new Map<string, Set<string>>();

  set(note: Pick<Note, 'id' | 'doc' | 'state'>) {
    this.remove(note.id);
    if (note.state === 'trashed') return;
    const targets = new Set(extractLinks(note.doc).filter((t) => t !== note.id));
    if (!targets.size) return;
    this.out.set(note.id, targets);
    for (const t of targets) (this.into.get(t) ?? this.into.set(t, new Set()).get(t)!).add(note.id);
  }
  remove(id: string) {
    const targets = this.out.get(id);
    if (!targets) return;
    for (const t of targets) { const s = this.into.get(t); s?.delete(id); if (s && !s.size) this.into.delete(t); }
    this.out.delete(id);
  }
  rebuild(notes: Pick<Note, 'id' | 'doc' | 'state'>[]) { this.out.clear(); this.into.clear(); notes.forEach((n) => this.set(n)); }
  /** Notes that link to `id`. */
  backlinks(id: string): string[] { return [...(this.into.get(id) ?? [])]; }
  linksFrom(id: string): string[] { return [...(this.out.get(id) ?? [])]; }
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const TOO_SHORT = 3;

/** A title is only worth matching in other notes when it is specific enough not to match everywhere. */
export function mentionable(title: string): boolean {
  const t = title.trim();
  return t.length >= TOO_SHORT && t.toLowerCase() !== 'untitled';
}

function mentionRe(title: string) {
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(title.trim())}(?![\\p{L}\\p{N}_])`, 'iu');
}

/** Notes whose text mentions `title` without linking to `targetId`. */
export function findMentions(targetId: string, title: string, notes: Pick<Note, 'id' | 'text' | 'doc' | 'state'>[], linkedFrom: string[]): string[] {
  if (!mentionable(title)) return [];
  const re = mentionRe(title);
  const skip = new Set([targetId, ...linkedFrom]);
  return notes.filter((n) => n.state !== 'trashed' && !skip.has(n.id) && re.test(n.text) && canLinkMention(n.doc, title)).map((n) => n.id);
}

/** True when the first mention is in plain text that can be turned into a link (not code, not already a link). */
export function canLinkMention(doc: PMNode, title: string): boolean {
  return linkMention(doc, title, 'x'.repeat(8), title) !== null;
}

/** Replaces the first plain-text mention of `title` with a wiki link. Returns null if there is nothing to replace. */
export function linkMention(doc: PMNode, title: string, targetId: string, label: string): PMNode | null {
  const re = mentionRe(title);
  let done = false;
  const walk = (n: PMNode): PMNode[] => {
    if (done) return [n];
    if (n.type === 'codeBlock' || n.type === 'mathBlock' || n.type === 'mathInline' || n.type === 'wikiLink') return [n];
    if (n.type === 'text') {
      if (n.marks?.some((m) => m.type === 'code' || m.type === 'link')) return [n];
      const m = re.exec(n.text ?? '');
      if (!m) return [n];
      done = true;
      const text = n.text!;
      const parts: PMNode[] = [];
      const piece = (t: string) => (t ? [{ ...n, text: t }] : []);
      parts.push(...piece(text.slice(0, m.index)), { type: 'wikiLink', attrs: { noteId: targetId, title: label } }, ...piece(text.slice(m.index + m[0].length)));
      return parts;
    }
    if (!n.content) return [n];
    return [{ ...n, content: n.content.flatMap(walk) }];
  };
  const out = walk(doc)[0];
  return done ? out : null;
}
