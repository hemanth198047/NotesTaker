import type { Note, PMNode } from './types';
import { docToText, emptyDoc } from './notes';
import { isSafeUrl, sanitizeDoc } from './sanitize';

/** Lets Markdown export show a linked note's current title and import find a note by title. Set once by the app. */
export interface LinkResolver { titleOf(id: string): string | null; idOf(title: string): string | null }
let resolver: LinkResolver | null = null;
export function setLinkResolver(r: LinkResolver | null) { resolver = r; }

/* ------------------------------------------------------------------ export */

const esc = (s: string) => s.replace(/([\\*_`\[\]~$])/g, '\\$1').replace(/==/g, '\\=\\=');

let fnList: string[] | null = null;
function inlineToMd(nodes: PMNode[] = []): string {
  return nodes.map((n) => {
    if (n.type === 'footnote' && fnList) { fnList.push(String(n.attrs?.text ?? '').replace(/\s+/g, ' ').trim()); return `[^${fnList.length}]`; }
    if (n.type === 'hardBreak') return '  \n';
    if (n.type === 'mathInline') { const l = String(n.attrs?.latex ?? '').replace(/[$\n]/g, ' ').trim(); return l ? `$${l}$` : ''; }
    if (n.type === 'wikiLink') { const t = (resolver?.titleOf(String(n.attrs?.noteId)) ?? String(n.attrs?.title ?? '')).replace(/[\[\]|\n]/g, ' ').trim(); return t ? `[[${t}]]` : ''; }
    if (n.type !== 'text') return '';
    const raw = n.text ?? '';
    const marks = (n.marks ?? []).map((m) => m.type);
    const isCode = marks.includes('code');
    const lead = raw.match(/^\s*/)![0];
    const trail = raw.slice(lead.length).match(/\s*$/)![0];
    const core = raw.slice(lead.length, raw.length - trail.length);
    if (!core) return raw;
    let s = isCode ? '`' + core.replace(/`/g, "'") + '`' : esc(core);
    if (marks.includes('italic')) s = `*${s}*`;
    if (marks.includes('bold')) s = `**${s}**`;
    if (marks.includes('strike')) s = `~~${s}~~`;
    if (marks.includes('highlight')) s = `==${s}==`;
    const link = n.marks?.find((m) => m.type === 'link');
    if (link && typeof link.attrs?.href === 'string') s = `[${s}](${link.attrs.href.replace(/\)/g, '%29').replace(/\s/g, '%20')})`;
    return lead + s + trail;
  }).join('');
}

function escapeLineStart(s: string): string {
  return s.replace(/^(\s*)([#>+-]|\d+[.)])(\s|$)/, (_m, a, b, c) => `${a}\\${b}${c}`);
}

function blockToMd(node: PMNode, depth = 0): string {
  const pad = '  '.repeat(depth);
  switch (node.type) {
    case 'paragraph': return escapeLineStart(inlineToMd(node.content));
    case 'heading': return `${'#'.repeat(Number(node.attrs?.level ?? 1))} ${inlineToMd(node.content)}`;
    case 'horizontalRule': return '---';
    case 'blockquote': return (node.content ?? []).map((c) => blockToMd(c)).join('\n\n').split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
    case 'codeBlock': {
      const text = (node.content ?? []).map((c) => c.text ?? '').join('');
      const fence = text.includes('```') ? '~~~~' : '```';
      return `${fence}${node.attrs?.language ?? ''}\n${text}\n${fence}`;
    }
    case 'bulletList':
    case 'orderedList':
    case 'taskList': {
      const start = Number(node.attrs?.start ?? 1);
      return (node.content ?? []).map((item, i) => {
        const marker = node.type === 'orderedList' ? `${start + i}.` : '-';
        const task = node.type === 'taskList' ? (item.attrs?.checked ? '[x] ' : '[ ] ') : '';
        const [first, ...rest] = item.content ?? [];
        const head = first ? blockToMd(first, depth + 1) : '';
        const lines = [`${pad}${marker} ${task}${head}`];
        for (const r of rest) {
          const isList = ['bulletList', 'orderedList', 'taskList'].includes(r.type);
          lines.push(isList ? blockToMd(r, depth + 1) : blockToMd(r, depth + 1).split('\n').map((l) => `${pad}  ${l}`).join('\n'));
        }
        return lines.join('\n');
      }).join('\n');
    }
    case 'mathBlock': return `$$\n${String(node.attrs?.latex ?? '').replace(/\$\$/g, '$ $')}\n$$`;
    case 'table': {
      const rows = (node.content ?? []).map((r) => (r.content ?? []).map((c) => (c.content ?? []).map((p) => inlineToMd(p.content)).join(' ').replace(/\|/g, '\\|').replace(/\n/g, ' ').trim()));
      if (!rows.length) return '';
      const width = Math.max(...rows.map((r) => r.length));
      const fmt = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`;
      return [fmt(rows[0]), `| ${Array.from({ length: width }, () => '---').join(' | ')} |`, ...rows.slice(1).map(fmt)].join('\n');
    }
    case 'details': {
      const [sum, body] = node.content ?? [];
      const inner = (body?.content ?? []).map((c) => blockToMd(c)).join('\n\n');
      return `<details${node.attrs?.open ? ' open' : ''}>\n<summary>${inlineToMd(sum?.content).replace(/</g, '&lt;')}</summary>\n\n${inner}\n\n</details>`;
    }
    case 'image': return `*[Picture${node.attrs?.alt ? `: ${String(node.attrs.alt).replace(/[\[\]*_]/g, ' ')}` : ''}]*`;
    case 'webEmbed': return String(node.attrs?.link ?? '');
    case 'blockEmbed': return `> ${String(node.attrs?.text ?? '').split('\n').join('\n> ')}\n>\n> *Embedded from ${String(node.attrs?.title || 'another note').replace(/[\[\]*_]/g, ' ')}*`;
    case 'queryBlock': return `*[Query: ${String(node.attrs?.q ?? '').replace(/[\[\]*_]/g, ' ')}]*`;
    case 'attachment': return `*[Attached file: ${String(node.attrs?.name ?? 'file').replace(/[\[\]*_]/g, ' ')}]*`;
    default: return (node.content ?? []).map((c) => blockToMd(c, depth)).join('\n\n');
  }
}

export function docToMarkdown(doc: PMNode): string {
  fnList = [];
  try {
    let out = (doc.content ?? []).map((b) => blockToMd(b)).join('\n\n').trim();
    if (fnList.length) out += '\n\n' + fnList.map((t, i) => `[^${i + 1}]: ${t}`).join('\n');
    return out + '\n';
  } finally { fnList = null; }
}

/** Markdown for a whole note: title as H1, then body. Underline has no Markdown syntax and is not exported. */
export function noteToMarkdown(note: Pick<Note, 'title' | 'doc'>, props: [string, string | number | boolean | string[]][] = []): string {
  const body = docToMarkdown(note.doc);
  const text = note.title.trim() ? `# ${esc(note.title.trim())}\n\n${body}` : body;
  return props.length ? `${frontMatter(props)}\n\n${text}` : text;
}

/* ---- properties as YAML front matter (the form Obsidian and most static-site tools read) */
const yamlStr = (s: string) => (/^[A-Za-z0-9][A-Za-z0-9 _./-]*$/.test(s) && !/^(true|false|yes|no|null|~)$/i.test(s) && !/^-?\d/.test(s) ? s : JSON.stringify(s));
export function frontMatter(props: [string, string | number | boolean | string[]][]): string {
  const line = ([k, v]: [string, string | number | boolean | string[]]) => `${yamlStr(k)}: ${Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : typeof v === 'string' ? JSON.stringify(v) : String(v)}`;
  return `---\n${props.map(line).join('\n')}\n---`;
}
const unq = (s: string) => { const t = s.trim(); if (t.startsWith('"')) { try { const v = JSON.parse(t); if (typeof v === 'string') return v; } catch { /* fall through */ } } return t.replace(/^'(.*)'$/, '$1'); };
/** Reads a leading `--- key: value ---` block. Only a block made entirely of `key: value` lines counts, so a divider at the top of a note is left alone. */
export function splitFrontMatter(md: string): { pairs: [string, string | string[]][]; rest: string } {
  const m = /^---\n((?:[^\n]+\n)*?)---[ \t]*(?:\n|$)/.exec(md.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, ''));
  if (!m) return { pairs: [], rest: md };
  const pairs: [string, string | string[]][] = [];
  for (const l of m[1].split('\n').filter((x) => x.trim())) {
    const kv = /^("(?:[^"\\]|\\.)*"|[^:#][^:]*?)\s*:\s*(.*)$/.exec(l); if (!kv) return { pairs: [], rest: md };
    const key = unq(kv[1]); const raw = kv[2].trim();
    if (!key) return { pairs: [], rest: md };
    if (raw.startsWith('[') && raw.endsWith(']')) pairs.push([key, raw.slice(1, -1).split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(unq).filter(Boolean)]);
    else pairs.push([key, unq(raw)]);
  }
  return { pairs, rest: md.slice(m[0].length) };
}

/* ------------------------------------------------------------------ import */

const PUA = 0xe000;
const protect = (s: string) => s.replace(/\\([\\`*_{}\[\]()#+\-.!~=>|$])/g, (_m, c: string) => String.fromCharCode(PUA + c.charCodeAt(0)));
const restore = (s: string) => s.replace(/[\ue000-\ue07f]/g, (c) => String.fromCharCode(c.charCodeAt(0) - PUA));

type Mark = { type: string; attrs?: Record<string, unknown> };
interface Pattern { re: RegExp; kind: 'wiki' | 'math' | 'code' | 'link' | 'bold' | 'strike' | 'highlight' | 'italic' }
const PATTERNS: Pattern[] = [
  { re: /`([^`]+)`/, kind: 'code' },
  { re: /\[\[([^\[\]\n|]{1,300})\]\]/, kind: 'wiki' },
  { re: /(?<![\\$\w])\$(?=[^\s$])([^$\n]+?)(?<=[^\s$])\$(?![\d$\w])/, kind: 'math' },
  { re: /\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/, kind: 'link' },
  { re: /\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)/, kind: 'bold' },
  { re: /~~(.+?)~~/, kind: 'strike' },
  { re: /==(.+?)==/, kind: 'highlight' },
  { re: /(?<![*\w])\*(?!\s)([^*]+?)(?<!\s)\*(?![*\w])/, kind: 'italic' },
  { re: /(?<![_\w])_(?!\s)([^_]+?)(?<!\s)_(?![_\w])/, kind: 'italic' },
];

function textNode(text: string, marks: Mark[]): PMNode[] {
  const t = restore(text);
  if (!t) return [];
  return [marks.length ? { type: 'text', text: t, marks: marks.map((m) => ({ ...m })) } : { type: 'text', text: t }];
}

function parseInline(src: string, marks: Mark[] = []): PMNode[] {
  let best: { idx: number; m: RegExpExecArray; p: Pattern } | null = null;
  for (const p of PATTERNS) {
    const m = p.re.exec(src);
    if (m && (!best || m.index < best.idx)) best = { idx: m.index, m, p };
  }
  if (!best) return textNode(src, marks);
  const { idx, m, p } = best;
  const before = textNode(src.slice(0, idx), marks);
  const after = parseInline(src.slice(idx + m[0].length), marks);
  let mid: PMNode[];
  if (p.kind === 'wiki') {
    const title = restore(m[1]).trim();
    const id = resolver?.idOf(title) ?? null;
    mid = id ? [{ type: 'wikiLink', attrs: { noteId: id, title } }] : textNode(`[[${m[1]}]]`, marks);
  } else if (p.kind === 'math') mid = [{ type: 'mathInline', attrs: { latex: restore(m[1]) } }];
  else if (p.kind === 'code') mid = textNode(m[1], [...marks, { type: 'code' }]);
  else if (p.kind === 'link') {
    const href = restore(m[2]);
    mid = isSafeUrl(href) ? parseInline(m[1], [...marks, { type: 'link', attrs: { href } }]) : parseInline(m[1], marks);
  } else mid = parseInline(m[1], [...marks, { type: p.kind }]);
  return [...before, ...mid, ...after];
}

function inlineWithBreaks(lines: string[]): PMNode[] {
  const out: PMNode[] = [];
  lines.forEach((line, i) => {
    const hard = / {2,}$|\\$/.test(line) && i < lines.length - 1;
    const clean = line.replace(/( {2,}|\\)$/, '');
    out.push(...parseInline(protect(clean.trim())));
    if (hard) out.push({ type: 'hardBreak' });
    else if (i < lines.length - 1) out.push({ type: 'text', text: ' ' });
  });
  return out;
}

const RE_LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const RE_HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const RE_HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RE_FENCE = /^\s{0,3}(```+|~~~+)\s*([\w+-]*)\s*$/;

interface Item { indent: number; ordered: boolean; start: number; task: boolean | null; text: string; children: Item[] }

function itemsToNodes(items: Item[]): PMNode {
  const first = items[0];
  const isTask = first.task !== null;
  const listType = isTask ? 'taskList' : first.ordered ? 'orderedList' : 'bulletList';
  const list: PMNode = { type: listType, content: [] };
  if (listType === 'orderedList') list.attrs = { start: first.start };
  for (const it of items) {
    const p: PMNode = { type: 'paragraph' };
    const inl = parseInline(protect(it.text));
    if (inl.length) p.content = inl;
    const li: PMNode = { type: isTask ? 'taskItem' : 'listItem', content: [p] };
    if (isTask) li.attrs = { checked: it.task === true };
    if (it.children.length) li.content!.push(itemsToNodes(it.children));
    list.content!.push(li);
  }
  return list;
}

function buildTree(flat: Item[]): Item[] {
  const root: Item[] = [];
  const stack: Item[] = [];
  for (const it of flat) {
    while (stack.length && stack[stack.length - 1].indent >= it.indent) stack.pop();
    if (stack.length) stack[stack.length - 1].children.push(it);
    else root.push(it);
    stack.push(it);
  }
  return root;
}

const RE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
function isTableStart(line: string, next?: string): boolean {
  return next !== undefined && line.includes('|') && RE_SEP.test(next) && next.includes('-') && (next.includes('|') || splitRow(line).length > 1);
}
function splitRow(line: string): string[] {
  const t = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return t.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
}

function parseBlocks(lines: string[]): PMNode[] {
  const out: PMNode[] = [];
  let i = 0;
  const startsBlock = (l: string) => /^\s{0,3}\$\$/.test(l) || isTableStart(l) || RE_HEAD.test(l) || RE_HR.test(l) || RE_FENCE.test(l) || /^\s{0,3}>/.test(l) || RE_LIST.test(l);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = RE_FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1].slice(0, 3))) body.push(lines[i++]);
      i++;
      const node: PMNode = { type: 'codeBlock' };
      if (fence[2]) node.attrs = { language: fence[2] };
      if (body.length) node.content = [{ type: 'text', text: body.join('\n') }];
      out.push(node);
      continue;
    }
    const mathLine = /^\s{0,3}\$\$(.*)$/.exec(line);
    if (mathLine) {
      const one = /^\s{0,3}\$\$(.+?)\$\$\s*$/.exec(line);
      if (one) { out.push({ type: 'mathBlock', attrs: { latex: one[1].trim() } }); i++; continue; }
      const body: string[] = mathLine[1].trim() ? [mathLine[1].trim()] : [];
      i++;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i]) && !/\$\$\s*$/.test(lines[i])) body.push(lines[i++]);
      if (i < lines.length) { const last = lines[i].replace(/\$\$\s*$/, '').trim(); if (last) body.push(last); i++; }
      out.push({ type: 'mathBlock', attrs: { latex: body.join('\n').trim() } });
      continue;
    }
    if (isTableStart(line, lines[i + 1])) {
      const rows: string[][] = [splitRow(line)];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) rows.push(splitRow(lines[i++]));
      const width = Math.max(...rows.map((r) => r.length));
      out.push({ type: 'table', content: rows.map((r, ri) => ({ type: 'tableRow', content: Array.from({ length: width }, (_, ci) => {
        const inl = parseInline(protect(r[ci] ?? ''));
        return { type: ri === 0 ? 'tableHeader' : 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content: [inl.length ? { type: 'paragraph', content: inl } : { type: 'paragraph' }] };
      }) })) });
      continue;
    }
    if (RE_HR.test(line) && !RE_LIST.test(line)) { out.push({ type: 'horizontalRule' }); i++; continue; }
    const head = RE_HEAD.exec(line);
    if (head) {
      const content = parseInline(protect(head[2]));
      out.push({ type: 'heading', attrs: { level: head[1].length }, ...(content.length ? { content } : {}) });
      i++;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const inner: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) inner.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      out.push({ type: 'blockquote', content: parseBlocks(inner) });
      continue;
    }
    if (RE_LIST.test(line)) {
      const flat: Item[] = [];
      while (i < lines.length && RE_LIST.test(lines[i]) && !RE_HR.test(lines[i])) {
        const m = RE_LIST.exec(lines[i])!;
        const taskM = /^\[( |x|X)\]\s+(.*)$/.exec(m[3]);
        flat.push({
          indent: m[1].replace(/\t/g, '    ').length,
          ordered: /\d/.test(m[2]),
          start: parseInt(m[2], 10) || 1,
          task: taskM ? taskM[1].toLowerCase() === 'x' : null,
          text: taskM ? taskM[2] : m[3],
          children: [],
        });
        i++;
      }
      out.push(itemsToNodes(buildTree(flat)));
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !startsBlock(lines[i])) para.push(lines[i++]);
    if (!para.length) para.push(lines[i++]);
    const content = inlineWithBreaks(para);
    out.push(content.length ? { type: 'paragraph', content } : { type: 'paragraph' });
  }
  return out;
}

export interface ImportedMarkdown { title: string; doc: PMNode; text: string }

/** Parse Markdown into a sanitised document. A leading H1 becomes the title. */
export function markdownToDoc(md: string, fallbackTitle = ''): ImportedMarkdown {
  const lines = md.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '').split('\n');
  let blocks = parseBlocks(lines);
  let title = fallbackTitle;
  const h = blocks[0];
  if (h?.type === 'heading' && h.attrs?.level === 1) {
    title = (h.content ?? []).map((c) => c.text ?? '').join('') || fallbackTitle;
    blocks = blocks.slice(1);
  }
  const doc = sanitizeDoc(blocks.length ? { type: 'doc', content: blocks } : emptyDoc());
  return { title: title.slice(0, 300), doc, text: docToText(doc) };
}

const countTypes = (n: PMNode, into: Record<string, number> = {}) => { into[n.type] = (into[n.type] ?? 0) + 1; for (const c of n.content ?? []) countTypes(c, into); return into; };
export const LOSSY_NODE_TYPES: string[] = ['image', 'attachment', 'mathBlock', 'mathInline', 'footnote', 'blockEmbed', 'webEmbed', 'queryBlock', 'wikiLink', 'details', 'table'];
const KIND_NAMES: Record<string, string> = { image: 'pictures', attachment: 'attachments', mathBlock: 'maths blocks', mathInline: 'inline maths', footnote: 'footnotes', blockEmbed: 'block embeds', webEmbed: 'web embeds', queryBlock: 'live queries', wikiLink: 'note links', details: 'collapsible sections', table: 'tables', };
/** Kinds of content that would not survive a trip through Markdown, in plain words, so source mode can warn before replacing the note. */
export function markdownLoss(doc: PMNode): string[] {
  const before = countTypes(doc);
  const after = countTypes(markdownToDoc(docToMarkdown(doc)).doc);
  const lost: string[] = [];
  for (const [type, n] of Object.entries(before)) {
    if (!KIND_NAMES[type]) continue;
    if ((after[type] ?? 0) < n) lost.push(KIND_NAMES[type]);
  }
  return lost;
}
