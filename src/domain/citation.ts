
export type CiteStyle = 'apa' | 'mla' | 'ieee' | 'harvard';
export const CITE_STYLES: { id: CiteStyle; label: string }[] = [
  { id: 'apa', label: 'APA (author, year)' }, { id: 'mla', label: 'MLA' }, { id: 'ieee', label: 'IEEE' }, { id: 'harvard', label: 'Harvard' },
];
export interface CiteSource { authors: { given: string; family: string }[]; year: string | number | null; title: string; journal: string; url: string }

const initials = (given: string) => given.split(/[\s.-]+/).filter(Boolean).map((p) => `${p[0].toUpperCase()}.`).join(' ');
const clean = (s: string) => s.replace(/\.$/, '');
const join = (parts: (string | undefined)[]) => parts.filter(Boolean).join(' ');

/** A short reference in the chosen style. Shows only what the source knew; nothing is invented. */
export function formatCitation(c: CiteSource, style: CiteStyle = 'apa'): string {
  const as = c.authors.filter((a) => a.family);
  const last = (a: { given: string; family: string }) => (a.given ? `${a.family}, ${initials(a.given)}` : a.family);
  const dot = (s: string) => (s && !s.endsWith('.') ? `${s}.` : s);
  if (style === 'mla') {
    const who = as.length === 0 ? '' : as.length === 1 ? (as[0].given ? `${as[0].family}, ${as[0].given}` : as[0].family) : as.length === 2 ? `${as[0].given ? `${as[0].family}, ${as[0].given}` : as[0].family}, and ${as[1].given ? `${as[1].given} ` : ''}${as[1].family}` : `${as[0].family}, ${as[0].given}, et al`;
    return join([dot(who), c.title ? `"${clean(c.title)}."` : '', c.journal ? `${c.journal},` : '', c.year ? `${c.year},` : '', c.url]).replace(/,$/, '.');
  }
  if (style === 'ieee') {
    const who = as.length === 0 ? '' : as.length > 6 ? `${as[0].given ? initials(as[0].given) + ' ' : ''}${as[0].family} et al.` : as.map((a) => `${a.given ? initials(a.given) + ' ' : ''}${a.family}`).join(', ');
    return join([who ? `${who},` : '', c.title ? `"${clean(c.title)},"` : '', c.journal ? `${c.journal},` : '', c.year ? `${c.year}.` : '', c.url]);
  }
  const names = as.map(last);
  if (style === 'harvard') {
    const who = names.length === 0 ? '' : names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
    return join([who, c.year ? `(${c.year})` : '(n.d.)', c.title ? `${clean(c.title)}.` : '', c.journal ? `${c.journal}.` : '', c.url ? `Available at: ${c.url}` : '']);
  }
  const who = names.length === 0 ? '' : names.length === 1 ? names[0] : names.length <= 6 ? `${names.slice(0, -1).join(', ')}, & ${names[names.length - 1]}` : `${names.slice(0, 6).join(', ')}, et al.`;
  return join([who ? dot(who) : '', c.year ? `(${c.year}).` : '(n.d.).', c.title ? `${clean(c.title)}.` : '', c.journal ? `${c.journal}.` : '', c.url]);
}

/** Reads the common fields of BibTeX entries. Anything it cannot read is skipped, not guessed. */
export function parseBibtex(src: string, max = 500): (CiteSource & { key: string; kind: string })[] {
  const out: (CiteSource & { key: string; kind: string })[] = [];
  const re = /@(\w+)\s*\{\s*([^,\s]+)\s*,/g;
  let m: RegExpExecArray | null;
  const starts: { kind: string; key: string; at: number }[] = [];
  while ((m = re.exec(src)) && starts.length < max) starts.push({ kind: m[1].toLowerCase(), key: m[2], at: re.lastIndex });
  starts.forEach((s, i) => {
    if (['comment', 'string', 'preamble'].includes(s.kind)) return;
    const body = src.slice(s.at, i + 1 < starts.length ? starts[i + 1].at : src.length);
    const f: Record<string, string> = {};
    const fr = /(\w+)\s*=\s*(\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g;
    let k: RegExpExecArray | null;
    while ((k = fr.exec(body))) f[k[1].toLowerCase()] = (k[3] ?? k[4] ?? k[5] ?? '').replace(/[{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, 600);
    if (!f.title && !f.author) return;
    const authors = (f.author ?? '').split(/\s+and\s+/i).filter(Boolean).slice(0, 30).map((a) => {
      if (a.includes(',')) { const [fam, giv] = a.split(','); return { family: fam.trim(), given: (giv ?? '').trim() }; }
      const p = a.trim().split(/\s+/); return { family: p.pop() ?? '', given: p.join(' ') };
    });
    out.push({ key: s.key, kind: s.kind, authors, year: (f.year ?? f.date ?? '').slice(0, 4), title: f.title ?? '', journal: f.journal ?? f.booktitle ?? f.publisher ?? '', url: f.url ?? (f.doi ? `https://doi.org/${f.doi}` : '') });
  });
  return out;
}
