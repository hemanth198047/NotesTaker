/** Share into Notecary from other apps (J03, and the link-saving part of J01): what a shared item becomes. */
import type { Note, PMNode } from '../../src/domain/types';
import { createNote } from '../../src/domain/notes';

export interface SharedItem { type: 'text' | 'weburl' | 'media' | 'file' | null; text?: string | null; webUrl?: string | null; title?: string | null; files: { path: string; fileName: string; mimeType: string; size: number | null; width: number | null; height: number | null; duration: number | null }[] }
const p = (t: string): PMNode => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] }) as PMNode;
const URL_RE = /https?:\/\/[^\s<>"']+/i;
export const MAX_SHARED_TEXT = 200_000;

/** The first web address in shared text, if the text is mostly that address. */
export const linkIn = (t: string): string | null => { const m = URL_RE.exec(t); return m ? m[0].replace(/[).,;]+$/, '') : null; };
export function titleFor(item: Pick<SharedItem, 'title' | 'text' | 'webUrl' | 'files'>): string {
  const t = (item.title ?? '').trim(); if (t) return t.slice(0, 120);
  const line = (item.text ?? '').split('\n').map((x) => x.trim()).find((x) => x && !URL_RE.test(x)); if (line) return line.slice(0, 80);
  if (item.webUrl) { try { return new URL(item.webUrl).hostname.replace(/^www\./, ''); } catch { /* not a URL */ } }
  if (item.files.length) return item.files[0].fileName.replace(/\.[^.]+$/, '').slice(0, 80) || 'Shared file';
  return 'Shared note';
}
/** A new note for a shared item. Files are attached after this by the caller, since they need the note's id. */
export function noteForShare(item: SharedItem, deviceId: string, now = Date.now()): { note: Note; files: SharedItem['files'] } | null {
  const text = (item.text ?? '').slice(0, MAX_SHARED_TEXT).trim(); const url = item.webUrl || (text ? linkIn(text) : null);
  if (!text && !url && !item.files.length) return null;
  const content: PMNode[] = [];
  if (url) content.push({ type: 'paragraph', content: [{ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }] } as PMNode);
  for (const line of text.split('\n')) { const l = line.trim(); if (l && l !== url) content.push(p(l)); }
  const note = createNote({ deviceId, title: titleFor({ ...item, text }), doc: { type: 'doc', content: content.length ? content : [p('')] } as PMNode, tags: ['shared'] });
  return { note: { ...note, createdAt: now, updatedAt: now }, files: item.files };
}
