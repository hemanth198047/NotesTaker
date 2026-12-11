import type { PMNode } from './types';
import { isSafeUrl } from './sanitize';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface HtmlOptions { titleOf?: (noteId: string) => string | null; notes?: string[]; /** Address to show a stored picture at (a data address for export, a local one on screen). */ imageSrc?: (fileId: string) => string | null; fileName?: (fileId: string) => string | null }

function inline(nodes: PMNode[] = [], o: HtmlOptions): string {
  return nodes.map((n) => {
    if (n.type === 'hardBreak') return '<br>';
    if (n.type === 'mathInline') return `<code class="math">${esc(String(n.attrs?.latex ?? ''))}</code>`;
    if (n.type === 'wikiLink') return `<span class="wikilink">${esc(o.titleOf?.(String(n.attrs?.noteId)) ?? String(n.attrs?.title ?? ''))}</span>`;
    if (n.type === 'footnote') { const list = o.notes ?? (o.notes = []); list.push(String(n.attrs?.text ?? '')); const k = list.length; return `<sup class="fnref"><a href="#fn${k}" id="fnref${k}">${k}</a></sup>`; }
    if (n.type !== 'text') return '';
    let s = esc(n.text ?? '');
    for (const m of n.marks ?? []) {
      if (m.type === 'code') s = `<code>${s}</code>`;
      else if (m.type === 'bold') s = `<strong>${s}</strong>`;
      else if (m.type === 'italic') s = `<em>${s}</em>`;
      else if (m.type === 'underline') s = `<u>${s}</u>`;
      else if (m.type === 'strike') s = `<s>${s}</s>`;
      else if (m.type === 'highlight') s = `<mark>${s}</mark>`;
      else if (m.type === 'link' && isSafeUrl(m.attrs?.href)) s = `<a href="${esc(String(m.attrs?.href))}" rel="noopener noreferrer">${s}</a>`;
    }
    return s;
  }).join('');
}

function block(n: PMNode, o: HtmlOptions): string {
  const kids = (n.content ?? []).map((c) => block(c, o)).join('');
  switch (n.type) {
    case 'paragraph': return `<p>${inline(n.content, o)}</p>`;
    case 'heading': { const l = Math.min(6, Math.max(1, Number(n.attrs?.level ?? 1))); return `<h${l}>${inline(n.content, o)}</h${l}>`; }
    case 'bulletList': return `<ul>${kids}</ul>`;
    case 'orderedList': return `<ol>${kids}</ol>`;
    case 'listItem': return `<li>${kids}</li>`;
    case 'taskList': return `<ul class="tasks">${kids}</ul>`;
    case 'taskItem': return `<li class="task${n.attrs?.checked === true ? ' done' : ''}"><span class="box" aria-hidden="true">${n.attrs?.checked === true ? '☑' : '☐'}</span><span class="sr">${n.attrs?.checked === true ? 'Done: ' : 'To do: '}</span><div>${kids}</div></li>`;
    case 'blockquote': return `<blockquote>${kids}</blockquote>`;
    case 'codeBlock': return `<pre><code>${esc((n.content ?? []).map((c) => c.text ?? '').join(''))}</code></pre>`;
    case 'horizontalRule': return '<hr>';
    case 'image': {
      const src = o.imageSrc?.(String(n.attrs?.fileId));
      const alt = String(n.attrs?.alt ?? '');
      return src && /^(data:image\/(png|jpeg|webp|gif);base64,|blob:)/.test(src) ? `<figure class="pic"><img src="${esc(src)}" alt="${esc(alt)}"></figure>` : `<p class="pic-missing">[Picture${alt ? `: ${esc(alt)}` : ''}]</p>`;
    }
    case 'attachment': return `<p class="attachment">Attached file: ${esc(String(n.attrs?.name ?? o.fileName?.(String(n.attrs?.fileId)) ?? 'file'))}</p>`;
    case 'webEmbed': return `<p>${esc(String(n.attrs?.provider || 'Web page'))}: <a href="${esc(String(n.attrs?.link ?? ''))}">${esc(String(n.attrs?.link ?? ''))}</a></p>`;
    case 'blockEmbed': return `<blockquote class="embed"><p>${esc(String(n.attrs?.text ?? ''))}</p><footer>Embedded from ${esc(String(n.attrs?.title || 'another note'))}</footer></blockquote>`;
    case 'queryBlock': return `<p class="query">Query: <code>${esc(String(n.attrs?.q ?? ''))}</code></p>`;
    case 'mathBlock': return `<pre class="math"><code>${esc(String(n.attrs?.latex ?? ''))}</code></pre>`;
    case 'table': return `<table>${kids}</table>`;
    case 'tableRow': return `<tr>${kids}</tr>`;
    case 'tableHeader': return `<th${span(n)}>${kids}</th>`;
    case 'tableCell': return `<td${span(n)}>${kids}</td>`;
    case 'details': return `<details${n.attrs?.open === true ? ' open' : ''}>${kids}</details>`;
    case 'detailsSummary': return `<summary>${inline(n.content, o)}</summary>`;
    case 'detailsContent': return `<div>${kids}</div>`;
    default: return kids;
  }
}
const span = (n: PMNode) => `${Number(n.attrs?.colspan) > 1 ? ` colspan="${Number(n.attrs?.colspan)}"` : ''}${Number(n.attrs?.rowspan) > 1 ? ` rowspan="${Number(n.attrs?.rowspan)}"` : ''}`;

const CSS = `
:root{color-scheme:light}
body{font:17px/1.65 Georgia,'Times New Roman',serif;color:#1d2433;max-width:42rem;margin:2.5rem auto;padding:0 1.25rem}
h1,h2,h3{font-family:Georgia,serif;line-height:1.25;margin:1.6em 0 .5em}
h1.note-title{font-size:2rem;margin-top:0}
a{color:#9a3412}
blockquote{margin:1em 0;padding:.1em 1em;border-left:3px solid #c9bfae;color:#4a5265}
pre{background:#f4efe6;padding:.8em 1em;border-radius:6px;overflow:auto;font-size:.9em}
code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.92em}
table{border-collapse:collapse;margin:1em 0;max-width:100%}
td,th{border:1px solid #c9bfae;padding:.4em .7em;vertical-align:top}
th{background:#f4efe6;text-align:left}
mark{background:#fde68a;color:inherit}
ul.tasks{list-style:none;padding-left:.2em}
li.task{display:flex;gap:.5em}li.task>div{flex:1}li.task.done>div{color:#5b6475;text-decoration:line-through}
.sr{position:absolute;left:-9999px}
.wikilink{border-bottom:1px dotted #5b6475}
sup.fnref a{text-decoration:none;font-size:.75em;padding:0 .1em}
.footnotes{font-size:.9em;color:#4a5265;margin-top:2.5em;border-top:1px solid #c9bfae}
.footnotes h2{font-size:1rem;margin:1em 0 .3em}
figure.pic{margin:1em 0}figure.pic img{max-width:100%;height:auto;border-radius:4px}.attachment,.pic-missing{color:#4a5265;font-style:italic}
hr{border:0;border-top:1px solid #c9bfae;margin:2em 0}
details{margin:1em 0}summary{cursor:pointer;font-weight:600}
footer{margin-top:3rem;font:13px/1.4 system-ui,sans-serif;color:#5b6475}
@media print{body{margin:0;max-width:none;font-size:11.5pt}a{color:inherit;text-decoration:underline}pre,blockquote,table,li{break-inside:avoid}h1,h2,h3{break-after:avoid}details>*{display:block}footer{display:none}}
`;

/** A complete, self-contained HTML page for one note: no scripts, no external files, print-ready. */
/** HTML for a list of blocks. Footnote markers inside them are numbered through `o.notes`. */
export function blocksToHtml(nodes: PMNode[], o: HtmlOptions = {}): string {
  return nodes.map((c) => block(c, o)).join('\n');
}

/** One slide's content: the blocks plus its own numbered footnotes. */
export function slideHtml(nodes: PMNode[], opts: HtmlOptions = {}): string {
  const o: HtmlOptions = { ...opts, notes: [] };
  let out = blocksToHtml(nodes, o);
  if (o.notes!.length) out += `<ol class="slide-notes">${o.notes!.map((t, i) => `<li value="${i + 1}">${esc(t)}</li>`).join('')}</ol>`;
  return out;
}

export function noteToHtml(note: { title: string; doc: PMNode }, opts: HtmlOptions = {}, exportedAt = new Date()): string {
  const title = note.title.trim() || 'Untitled';
  const o: HtmlOptions = { ...opts, notes: [] };
  let body = blocksToHtml(note.doc.content ?? [], o);
  if (o.notes!.length) body += `\n<section class="footnotes"><h2>Notes</h2><ol>${o.notes!.map((t, i) => `<li id="fn${i + 1}">${esc(t)} <a href="#fnref${i + 1}" aria-label="Back to the text">↩</a></li>`).join('')}</ol></section>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Marginalia">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<article>
<h1 class="note-title">${esc(title)}</h1>
${body}
</article>
<footer>Exported from Marginalia on ${esc(exportedAt.toISOString().slice(0, 10))}. Formulas are shown as LaTeX source.</footer>
</body>
</html>
`;
}
