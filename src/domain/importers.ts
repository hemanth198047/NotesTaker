// Importers (I05) and open-format export (I06). Pure functions: files in, a plan out; the app turns the plan into notes.
import { splitFrontMatter } from './markdown';
import { normalizeTags } from './tags';
import { writeZip, type ZipEntry } from './zip';

export interface PlannedNote { title: string; md: string; tags: string[]; folder: string[]; created?: number; updated?: number; pairs: [string, string | string[]][]; note?: string }
export interface ImportPlan { notes: PlannedNote[]; skipped: string[]; attachmentsLost: number }
export type ImportSource = 'markdown' | 'obsidian' | 'notion' | 'enex';

const MAX_NOTE_CHARS = 1_500_000;
const decodeEntities = (s: string) => s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos|nbsp);/g, (_m, e: string) => {
  if (e[0] === '#') { const c = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(c) && c > 0 && c < 0x110000 ? String.fromCodePoint(c) : ''; }
  return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[e] ?? '';
});

/** ENML (Evernote's HTML) to Markdown, with a small tokenizer instead of a DOM so it also runs in tests and workers. */
export function enmlToMarkdown(html: string): { md: string; media: number } {
  let out = ''; let media = 0; const lists: { ordered: boolean; n: number }[] = []; let href: string | null = null; let linkStart = 0; let pre = false; let inTodoLine = false;
  const nl = () => { if (!out.endsWith('\n')) out += '\n'; };
  const blank = () => { nl(); if (!out.endsWith('\n\n') && out.length) out += '\n'; };
  const re = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>|<!--[\s\S]*?-->|([^<]+)/g; let m: RegExpExecArray | null;
  let row: string[] | null = null; let cell = '';
  while ((m = re.exec(html))) {
    if (m[5] !== undefined) { const t = decodeEntities(m[5]); const txt = pre ? t : t.replace(/\s+/g, ' '); if (row) cell += txt; else out += txt; continue; }
    if (!m[2]) continue;
    const close = m[1] === '/'; const tag = m[2].toLowerCase(); const attrs = m[3] ?? '';
    const emit = (s: string) => { if (row) cell += s; else out += s; };
    switch (tag) {
      case 'br': emit(row ? ' ' : '\n'); break;
      case 'div': case 'p': if (!row) { if (close) nl(); else if (out.length && !out.endsWith('\n')) out += '\n'; } inTodoLine = false; break;
      case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': if (!close) { blank(); out += '#'.repeat(Math.min(6, Number(tag[1]))) + ' '; } else blank(); break;
      case 'b': case 'strong': emit('**'); break;
      case 'i': case 'em': emit('*'); break;
      case 'code': if (!pre) emit('`'); break;
      case 'pre': if (!close) { blank(); out += '```\n'; pre = true; } else { pre = false; nl(); out += '```\n'; } break;
      case 'hr': blank(); out += '---\n\n'; break;
      case 'a': if (!close) { href = /href\s*=\s*"([^"]*)"/i.exec(attrs)?.[1] ?? null; linkStart = out.length; } else if (href && /^(https?:|mailto:)/i.test(decodeEntities(href))) { const label = out.slice(linkStart); out = `${out.slice(0, linkStart)}[${label.trim() || href}](${decodeEntities(href)})`; href = null; } break;
      case 'ul': case 'ol': if (!close) { if (!lists.length) blank(); lists.push({ ordered: tag === 'ol', n: 0 }); } else { lists.pop(); if (!lists.length) blank(); else nl(); } break;
      case 'li': if (!close) { nl(); const l = lists[lists.length - 1] ?? { ordered: false, n: 0 }; l.n++; out += `${'  '.repeat(Math.max(0, lists.length - 1))}${l.ordered ? `${l.n}.` : '-'} `; } break;
      case 'en-todo': { const checked = /checked\s*=\s*"true"/i.test(attrs); if (!lists.length && !out.endsWith('\n') && out.length) out += '\n'; if (!lists.length) out += '- '; out += checked ? '[x] ' : '[ ] '; inTodoLine = true; break; }
      case 'en-media': media++; emit('*(attachment not imported)*'); break;
      case 'table': if (!close) { blank(); } else nl(); break;
      case 'tr': if (!close) { row = []; cell = ''; } else if (row) { out += `| ${row.join(' | ')} |\n`; row = null; } break;
      case 'td': case 'th': if (close && row) { row.push(cell.trim().replace(/\|/g, '\\|')); cell = ''; } break;
      default: break; // span, font, u, en-note and anything unknown: keep the text, drop the tag
    }
  }
  void inTodoLine;
  return { md: out.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(), media };
}

const enexDate = (s: string | undefined): number | undefined => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec((s ?? '').trim()); if (!m) return undefined;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]); return Number.isFinite(t) ? t : undefined;
};
const cdata = (s: string) => { const m = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(s); return m ? m[1] : decodeEntities(s); };

/** One .enex file (an Evernote export) holds many notes. Attachments are counted, not imported. */
export function parseEnex(xml: string, folder: string[] = []): ImportPlan {
  const notes: PlannedNote[] = []; let lost = 0;
  const re = /<note>([\s\S]*?)<\/note>/g; let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const body = m[1];
    const title = decodeEntities(/<title>([\s\S]*?)<\/title>/.exec(body)?.[1] ?? '').trim() || 'Untitled';
    const content = cdata(/<content>([\s\S]*?)<\/content>/.exec(body)?.[1] ?? '');
    const tags = normalizeTags([...body.matchAll(/<tag>([\s\S]*?)<\/tag>/g)].map((t) => decodeEntities(t[1]).trim()).filter(Boolean));
    const { md, media } = enmlToMarkdown(content); const resources = (body.match(/<resource>/g) ?? []).length;
    lost += Math.max(media, resources);
    notes.push({ title: title.slice(0, 300), md: md.slice(0, MAX_NOTE_CHARS), tags, folder, created: enexDate(/<created>([^<]*)<\/created>/.exec(body)?.[1]), updated: enexDate(/<updated>([^<]*)<\/updated>/.exec(body)?.[1]), pairs: [], ...(resources ? { note: `${resources} attachment${resources === 1 ? '' : 's'} not imported` } : {}) });
  }
  return { notes, skipped: [], attachmentsLost: lost };
}

const NOTION_ID = /\s+[0-9a-f]{32}$/i;
const stripNotion = (s: string) => s.replace(NOTION_ID, '');
const asDate = (v: unknown): number | undefined => { if (typeof v !== 'string') return undefined; const t = Date.parse(v.replace(/^"|"$/g, '')); return Number.isFinite(t) ? t : undefined; };
const tagsFrom = (pairs: [string, string | string[]][]): string[] => {
  const out: string[] = [];
  for (const [k, v] of pairs) if (/^tags?$/i.test(k)) for (const t of Array.isArray(v) ? v : String(v).split(/[,\s]+/)) { const c = t.replace(/^#/, '').trim(); if (c) out.push(c); }
  return normalizeTags(out);
};

/** Markdown files from a folder or zip: a plain folder, an Obsidian vault, or a Notion "Markdown & CSV" export. */
export function planMarkdownFiles(files: { path: string; text: string }[], source: Exclude<ImportSource, 'enex'>): ImportPlan {
  const notes: PlannedNote[] = []; const skipped: string[] = [];
  for (const f of files) {
    const parts = f.path.replace(/\\/g, '/').split('/').filter(Boolean);
    if (source === 'obsidian' && parts.some((p) => p.startsWith('.'))) continue; // .obsidian settings, .trash
    const file = parts.pop() ?? '';
    if (!/\.(md|markdown|txt)$/i.test(file)) { skipped.push(f.path); continue; }
    if (f.text.length > MAX_NOTE_CHARS * 2) { skipped.push(`${f.path} (too large)`); continue; }
    let folder = parts; let name = file.replace(/\.[^.]+$/, '');
    if (source === 'notion') { folder = parts.map(stripNotion); name = stripNotion(name); }
    const fm = splitFrontMatter(f.text);
    // Notion writes the page title as the first line; the Markdown parser takes a leading H1 as the title, so only the name is a fallback
    notes.push({ title: name.slice(0, 300), md: fm.rest.slice(0, MAX_NOTE_CHARS), tags: tagsFrom(fm.pairs), folder, created: asDate(fm.pairs.find(([k]) => /^(created|date)$/i.test(k))?.[1]), updated: asDate(fm.pairs.find(([k]) => /^(updated|modified)$/i.test(k))?.[1]), pairs: fm.pairs.filter(([k]) => !/^(tags?|created|date|updated|modified)$/i.test(k)) });
  }
  const dropped = skipped.filter((p) => /\.(png|jpe?g|gif|webp|svg|pdf|mp3|m4a|wav|mp4|mov|docx?|xlsx?|pptx?)$/i.test(p)).length;
  return { notes, skipped, attachmentsLost: dropped };
}

/** A common top folder shared by every file (a zip made from a folder) is not a notebook. */
export function trimCommonFolder<T extends { folder: string[] }>(items: T[]): T[] {
  if (!items.length) return items; const first = items[0].folder[0];
  return first && items.every((n) => n.folder[0] === first) ? items.map((n) => ({ ...n, folder: n.folder.slice(1) })) : items;
}

/* ------------------------------------------------------------------ open-format export */

export const cleanSeg = (s: string) => s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 80) || 'Untitled';

/** Markdown files in folders named like the notebooks, each with front matter for tags and dates. Names are made unique. */
export function exportMarkdownZip(notes: { id: string; title: string; text: string; tags: string[]; notebookId: string | null; createdAt: number; updatedAt: number; md: string }[], pathOf: (notebookId: string | null) => string[]): Uint8Array {
  const used = new Set<string>(); const files: ZipEntry[] = []; const enc = new TextEncoder();
  for (const n of notes) {
    const dir = pathOf(n.notebookId).map(cleanSeg).join('/'); const base = cleanSeg(n.title || n.text.slice(0, 40) || 'Untitled');
    let name = `${dir ? `${dir}/` : ''}${base}.md`; let i = 2;
    while (used.has(name.toLowerCase())) name = `${dir ? `${dir}/` : ''}${base} ${i++}.md`;
    used.add(name.toLowerCase());
    const fm = ['---', ...(n.tags.length ? [`tags: [${n.tags.map((t) => JSON.stringify(t)).join(', ')}]`] : []), `created: ${new Date(n.createdAt).toISOString()}`, `updated: ${new Date(n.updatedAt).toISOString()}`, '---', ''].join('\n');
    files.push({ name, data: enc.encode(`${fm}\n${n.md}\n`) });
  }
  return writeZip(files);
}
