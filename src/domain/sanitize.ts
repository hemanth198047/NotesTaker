import type { PMNode } from './types';

const NODES = new Set([
  'doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem',
  'blockquote', 'codeBlock', 'horizontalRule', 'hardBreak', 'text',
]);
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
  if (node.attrs && typeof node.attrs === 'object') clean.attrs = { ...node.attrs };
  if (node.type === 'text') {
    clean.text = typeof node.text === 'string' ? node.text : '';
    if (!clean.text) return [];
    const marks = (node.marks ?? []).filter((m) => MARKS.has(m.type) && (m.type !== 'link' || isSafeUrl(m.attrs?.href)));
    if (marks.length) clean.marks = marks.map((m) => (m.attrs ? { type: m.type, attrs: { ...m.attrs } } : { type: m.type }));
    return clean;
  }
  if (children.length) clean.content = children;
  return clean;
}
