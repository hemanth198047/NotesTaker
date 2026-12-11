import type { PMNode } from './types';
import { sanitizeDoc, isSafeUrl } from './sanitize';

/** Pure part: turn the title / text / url the system share sheet sent into a note title and document. */
export function sharedNote(params: URLSearchParams): { title: string; doc: PMNode } | null {
  const clip = (k: string, max: number) => (params.get(k) ?? '').trim().slice(0, max);
  const title = clip('title', 300), text = clip('text', 20000), url = clip('url', 2000);
  if (!title && !text && !url) return null;
  const content: PMNode[] = [];
  for (const para of text.split(/\n{2,}/).filter(Boolean)) {
    const lines = para.split('\n'); const inline: PMNode[] = [];
    lines.forEach((l, i) => { if (i) inline.push({ type: 'hardBreak' }); if (l) inline.push({ type: 'text', text: l }); });
    content.push({ type: 'paragraph', content: inline });
  }
  if (url && isSafeUrl(url)) content.push({ type: 'paragraph', content: [{ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }] });
  else if (url) content.push({ type: 'paragraph', content: [{ type: 'text', text: url }] });
  if (!content.length) content.push({ type: 'paragraph' });
  return { title: title || (text.split('\n')[0] ?? '').slice(0, 80) || url.slice(0, 80), doc: sanitizeDoc({ type: 'doc', content }) };
}

