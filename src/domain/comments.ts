// H03: comments and @mentions. Comments live in the note's `properties.comments` map (id -> comment), so they travel with
// the note through sync and are merged one comment at a time. A deleted comment stays as a marker so it is not brought back.
import type { Note } from './types';
import { newId } from './ids';

export interface Comment { id: string; by: string; at: number; text: string; blockId?: string; quote?: string; resolved?: boolean; deleted?: boolean }
export const MAX_COMMENT = 2000; export const MAX_COMMENTS = 300;

export const commentsOf = (n: Pick<Note, 'properties'>): Comment[] => {
  const raw = (n.properties?.comments ?? {}) as Record<string, Comment>;
  return Object.values(raw).filter((c) => c && typeof c.id === 'string' && typeof c.text === 'string' && !c.deleted).sort((a, b) => a.at - b.at);
};
export const openCount = (n: Pick<Note, 'properties'>) => commentsOf(n).filter((c) => !c.resolved).length;

const MENTION = /(^|[^\p{L}\p{N}_])@([\p{L}\p{N}_.-]{2,40})/gu;
export const mentionsIn = (text: string): string[] => [...new Set([...text.matchAll(MENTION)].map((m) => m[2].replace(/[.-]+$/, '').toLowerCase()))];
/** The names that count as "me" for mentions: the chosen author name and the part of the account address before the @. */
export const myHandles = (author: string, account: string | null): string[] => [...new Set([author, account?.split('@')[0] ?? ''].map((s) => s.trim().toLowerCase().replace(/\s+/g, '')).filter(Boolean))];
export const mentionsMe = (c: Comment, handles: string[]) => mentionsIn(c.text).some((m) => handles.includes(m));

export function withComment(props: Note['properties'], c: Omit<Comment, 'id' | 'at'> & { id?: string; at?: number }): { properties: Note['properties']; comment: Comment } | null {
  const text = c.text.trim().slice(0, MAX_COMMENT); if (!text) return null;
  const all = (props?.comments ?? {}) as Record<string, Comment>;
  if (Object.values(all).filter((x) => !x.deleted).length >= MAX_COMMENTS) return null;
  const comment: Comment = { id: c.id ?? newId(), by: c.by.slice(0, 60) || 'Someone', at: c.at ?? Date.now(), text, ...(c.blockId ? { blockId: c.blockId } : {}), ...(c.quote ? { quote: c.quote.slice(0, 160) } : {}) };
  return { properties: { ...props, comments: { ...all, [comment.id]: comment } }, comment };
}
export function withCommentPatch(props: Note['properties'], id: string, patch: Partial<Pick<Comment, 'resolved' | 'deleted' | 'text'>>): Note['properties'] | null {
  const all = (props?.comments ?? {}) as Record<string, Comment>; const cur = all[id]; if (!cur) return null;
  const next: Comment = { ...cur, ...(patch.text !== undefined ? { text: patch.text.trim().slice(0, MAX_COMMENT) } : {}), ...(patch.resolved !== undefined ? { resolved: patch.resolved } : {}), ...(patch.deleted ? { deleted: true, text: '' } : {}) };
  if (!next.deleted && !next.text) return null;
  return { ...props, comments: { ...all, [id]: next } };
}
