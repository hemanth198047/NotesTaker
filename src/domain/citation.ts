import type { DoiInfo } from '../sync/engine';
const initials = (given: string) => given.split(/[\s-]+/).filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join(' ');
/** A short reference in the common author-year style. Shows only what the DOI service knew. */
export function formatCitation(c: Pick<DoiInfo, 'authors' | 'year' | 'title' | 'journal' | 'url'>): string {
  const names = c.authors.filter((a) => a.family).map((a) => (a.given ? `${a.family}, ${initials(a.given)}` : a.family));
  const who = names.length === 0 ? '' : names.length === 1 ? names[0] : names.length <= 6 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : `${names.slice(0, 6).join(', ')}, et al.`;
  const parts = [who ? `${who}${who.endsWith('.') ? '' : '.'}` : '', c.year ? `(${c.year}).` : '(n.d.).', c.title ? `${c.title.replace(/\.$/, '')}.` : '', c.journal ? `${c.journal}.` : '', c.url];
  return parts.filter(Boolean).join(' ');
}
