import { isEmbedUrl } from './webEmbed';
import type { PMNode } from './types';
import { NOTE_ID_RE } from './links';
import { isFileId } from './files';
import { isBlockId, isBlockType } from './blockIds';
import { cleanEmbedAttrs, MAX_QUERY } from './embeds';

const NODES = new Set([
  'doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem',
  'blockquote', 'codeBlock', 'horizontalRule', 'hardBreak', 'text',
  'table', 'tableRow', 'tableHeader', 'tableCell', 'details', 'detailsSummary', 'detailsContent', 'mathInline', 'mathBlock', 'wikiLink', 'footnote', 'image', 'attachment', 'blockEmbed', 'webEmbed', 'queryBlock',
]);
export const MAX_LATEX = 2000;
export const MAX_FOOTNOTE = 2000;
const intAttr = (v: unknown) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 50 ? n : 1; };
const MARKS = new Set(['bold', 'italic', 'strike', 'underline', 'code', 'link', 'highlight']);
const SAFE_PROTOCOLS = ['http:', 'https:', 'mailto:', 'tel:'];

export function isSafeUrl(href: unknown): href is string {
  if (typeof href !== 'string') return false;
  const h = href.trim();
  if (/^(#|\/|\.\/)/.test(h)) return true;
  try {
    return SAFE_PROTOCOLS.includes(new URL(h).protocol);
  } catch {
    return false;
  }
}

/** Drops unknown nodes (keeping their children) and unsafe links. Never throws on odd input. */
export function sanitizeDoc(node: PMNode): PMNode {
  const out = sanitizeNode(node);
  const doc = Array.isArray(out) ? { type: 'doc', content: out } : out;
  if (doc.type !== 'doc') return { type: 'doc', content: [doc] };
  if (!doc.content?.length) return { type: 'doc', content: [{ type: 'paragraph' }] };
  return doc;
}

function sanitizeNode(node: PMNode): PMNode | PMNode[] {
  if (!node || typeof node !== 'object' || typeof node.type !== 'string') return [];
  const children = (node.content ?? []).flatMap((c) => {
    const r = sanitizeNode(c);
    return Array.isArray(r) ? r : [r];
  });
  if (!NODES.has(node.type)) return children;
  const clean: PMNode = { type: node.type };
  if (node.type === 'mathInline' || node.type === 'mathBlock') {
    const latex = typeof node.attrs?.latex === 'string' ? node.attrs.latex.slice(0, MAX_LATEX) : '';
    return { type: node.type, attrs: { latex } };
  }
  if (node.type === 'image' || node.type === 'attachment') {
    const id = node.attrs?.fileId;
    if (!isFileId(id)) return [];
    const alt = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : '');
    return node.type === 'image'
      ? { type: 'image', attrs: { fileId: id, alt: alt(node.attrs?.alt, 500) } }
      : { type: 'attachment', attrs: { fileId: id, name: alt(node.attrs?.name, 150), size: typeof node.attrs?.size === 'number' && node.attrs.size >= 0 ? node.attrs.size : 0 } };
  }
  if (node.type === 'footnote') return { type: 'footnote', attrs: { text: typeof node.attrs?.text === 'string' ? node.attrs.text.slice(0, MAX_FOOTNOTE) : '' } };
  if (node.type === 'wikiLink') {
    const id = node.attrs?.noteId;
    if (typeof id !== 'string' || !NOTE_ID_RE.test(id)) return [];
    return { type: 'wikiLink', attrs: { noteId: id, title: typeof node.attrs?.title === 'string' ? node.attrs.title.slice(0, 300) : '', ...(isBlockId(node.attrs?.blockId) ? { blockId: node.attrs.blockId } : {}) } };
  }
  if (node.type === 'webEmbed') { const a = node.attrs ?? {}; if (!isEmbedUrl(a.url)) return []; const link = typeof a.link === 'string' && /^https:\/\/[^\s"'<>]{1,1500}$/.test(a.link) ? a.link : a.url; return { type: 'webEmbed', attrs: { url: a.url, provider: typeof a.provider === 'string' ? a.provider.slice(0, 30) : 'Web page', link } }; }
  if (node.type === 'blockEmbed') { const a = cleanEmbedAttrs(node.attrs); return a ? { type: 'blockEmbed', attrs: { ...a } } : []; }
  if (node.type === 'queryBlock') { const q = typeof node.attrs?.q === 'string' ? node.attrs.q.trim().slice(0, MAX_QUERY) : ''; return { type: 'queryBlock', attrs: { q } }; }
  if (node.type === 'tableCell' || node.type === 'tableHeader') clean.attrs = { colspan: intAttr(node.attrs?.colspan), rowspan: intAttr(node.attrs?.rowspan), colwidth: null };
  else if (node.type === 'listItem') { if (node.attrs?.collapsed === true) clean.attrs = { collapsed: true }; }
  else if (node.type === 'details') clean.attrs = { open: node.attrs?.open === true };
  else if (node.type === 'codeBlock') { const l = node.attrs?.language; if (typeof l === 'string' && /^[a-z0-9+#-]{1,20}$/i.test(l)) clean.attrs = { language: l.toLowerCase() }; }
  else if (node.attrs && typeof node.attrs === 'object') clean.attrs = { ...node.attrs };
  if (isBlockType(node.type)) { // block ids are kept only when well formed; everything else stays as it was
    const bid = node.attrs?.bid; const a = { ...(clean.attrs ?? {}) } as Record<string, unknown>; delete a.bid;
    if (isBlockId(bid)) a.bid = bid;
    if (Object.keys(a).length) clean.attrs = a; else delete clean.attrs;
  }
  if (node.type === 'text') {
    clean.text = typeof node.text === 'string' ? node.text : '';
    if (!clean.text) return [];
    const marks = (node.marks ?? []).filter((m) => MARKS.has(m.type) && (m.type !== 'link' || isSafeUrl(m.attrs?.href)));
    if (marks.length) clean.marks = marks.map((m) => (m.attrs ? { type: m.type, attrs: { ...m.attrs } } : { type: m.type }));
    return clean;
  }
  if (children.length) clean.content = children;
  // A table must contain rows, and a collapsible section needs its summary and body; otherwise the editor would reject the note.
  if ((node.type === 'table' || node.type === 'tableRow') && !children.length) return [];
  if (node.type === 'details') return repairDetails(clean, children);
  return clean;
}

function repairDetails(clean: PMNode, children: PMNode[]): PMNode | PMNode[] {
  const summary = children.find((c) => c.type === 'detailsSummary') ?? { type: 'detailsSummary' };
  const body = children.find((c) => c.type === 'detailsContent') ?? { type: 'detailsContent', content: [{ type: 'paragraph' }] };
  const fixed = { ...summary };
  if (fixed.content) fixed.content = fixed.content.filter((c) => c.type === 'text' || c.type === 'hardBreak');
  const bodyFixed = body.content?.length ? body : { type: 'detailsContent', content: [{ type: 'paragraph' }] };
  return { ...clean, content: [fixed, bodyFixed] };
}
