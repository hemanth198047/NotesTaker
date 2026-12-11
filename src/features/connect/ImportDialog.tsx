import { useRef, useState } from 'react';
import { t } from '../../i18n';
import { Dialog } from '../../ui/Dialog';
import { CITE_STYLES, type CiteStyle } from '../../domain/citation';
import { FolderTools, DavTools } from './FolderTools';
import { closeDialog, importBibtexFile, planImportFiles, applyImportPlan, toast, exportMarkdownZipFile, tools } from '../../state/actions';
import type { ImportPlan, ImportSource } from '../../domain/importers';

const SOURCES: { id: ImportSource; label: string; help: string; accept: string; folder?: boolean }[] = [
  { id: 'enex', label: 'Evernote', help: 'Export notes from Evernote as .enex files (File, Export), then choose them here. Pictures and files are not imported.', accept: '.enex,.zip' },
  { id: 'notion', label: 'Notion', help: 'In Notion choose Export, format Markdown & CSV, and choose the .zip you get. Pages become notes; folders become notebooks. Databases (CSV) and pictures are not imported.', accept: '.zip,.md' },
  { id: 'obsidian', label: 'Obsidian vault', help: 'Choose the vault’s .zip, or pick the vault folder. Folders become notebooks; tags and properties in the front matter are kept. Pictures and plugins are not imported.', accept: '.zip,.md', folder: true },
  { id: 'markdown', label: 'Markdown files', help: 'Any .md or .txt files, or a .zip of them.', accept: '.zip,.md,.markdown,.txt' },
];

/** Import from other apps (I05): choose files, look at what was found, then confirm. */
export function ImportDialog() {
  const [bibStyle, setBibStyle] = useState<CiteStyle>('apa'); const bibInput = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<ImportSource>('enex');
  const [plan, setPlan] = useState<ImportPlan | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null); const dir = useRef<HTMLInputElement>(null);
  const src = SOURCES.find((s) => s.id === source)!;
  const pick = async (files: File[]) => {
    if (!files.length) return; setBusy(true); setErr(null); setPlan(null);
    try { const p = await planImportFiles(source, files); if (!p.notes.length) setErr('No notes were found in those files.'); setPlan(p); } catch (e) { setErr(e instanceof Error ? e.message : 'Those files could not be read.'); } finally { setBusy(false); }
  };
  const folders = plan ? new Set(plan.notes.filter((n) => n.folder.length).map((n) => n.folder.join('/'))).size : 0;
  return (
    <Dialog title="Import and export" size="md" onClose={closeDialog}>
      <div role="radiogroup" aria-label="Import from" className="row-gap">
        {SOURCES.map((s) => <button key={s.id} type="button" role="radio" aria-checked={source === s.id} className={`btn btn-sm ${source === s.id ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setSource(s.id); setPlan(null); setErr(null); }}>{s.label}</button>)}
      </div>
      <p className="muted">{src.help}</p>
      <div className="row-gap">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => file.current?.click()}>Choose files…</button>
        {src.folder && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => dir.current?.click()}>Choose a folder…</button>}
      </div>
      <input ref={file} type="file" hidden multiple accept={src.accept} aria-label={`${src.label} files`} onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
      <input ref={dir} type="file" hidden multiple aria-label="Folder" {...({ webkitdirectory: '' } as object)} onChange={(e) => { void pick([...(e.target.files ?? [])]); e.target.value = ''; }} />
      {busy && <p className="muted" role="status">Reading…</p>}
      {err && <p className="error" role="alert">{err}</p>}
      {plan && plan.notes.length > 0 && (
        <div role="status">
          <p><strong>{plan.notes.length}</strong> note{plan.notes.length === 1 ? '' : 's'} found{folders ? `, in ${folders} folder${folders === 1 ? '' : 's'} that will become notebooks` : ''}.</p>
          {(plan.skipped.length > 0 || plan.attachmentsLost > 0) && <p className="muted">Not imported: {plan.attachmentsLost > 0 ? `${plan.attachmentsLost} attachment${plan.attachmentsLost === 1 ? '' : 's'}` : ''}{plan.attachmentsLost > 0 && plan.skipped.length ? ' and ' : ''}{plan.skipped.length ? `${plan.skipped.length} other file${plan.skipped.length === 1 ? '' : 's'} (${plan.skipped.slice(0, 3).join(', ')}${plan.skipped.length > 3 ? ', …' : ''})` : ''}.</p>}
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => { setBusy(true); void applyImportPlan(plan).then((n) => { toast(`Imported ${n} note${n === 1 ? '' : 's'}.`, 'success'); closeDialog(); }).finally(() => setBusy(false)); }}>Import {plan.notes.length} note{plan.notes.length === 1 ? '' : 's'}</button>
        </div>
      )}
      <hr />
      <h3 className="h-sub">Export as open files</h3>
      <p className="muted">One Markdown file per note, in folders named like your notebooks, with tags and dates in the front matter. Obsidian, Logseq and most editors open them. Locked notes are left out; pictures and files are not included.</p>
      <button type="button" className="btn btn-secondary" onClick={exportMarkdownZipFile}>Download Markdown (.zip)</button>
      <FolderTools />
      <DavTools />
      <h3 className="h-sub">Calendar file</h3>
      <h3 className="h-sm">References (.bib)</h3>
      <p className="muted">A BibTeX file from Zotero, Mendeley or Google Scholar becomes one note per reference, tagged “reference”, written in the style you pick.</p>
      <div className="row-gap">
        <label className="label" htmlFor="bib-style">{t('Style')}</label>
        <select id="bib-style" className="field" value={bibStyle} onChange={(e) => setBibStyle(e.target.value as CiteStyle)}>{CITE_STYLES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button type="button" className="btn btn-secondary" onClick={() => bibInput.current?.click()}>Choose a .bib file</button>
        <input ref={bibInput} type="file" accept=".bib,text/plain" hidden aria-label="BibTeX file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void importBibtexFile(f, bibStyle); e.target.value = ''; }} />
      </div>
      <p className="muted">Open task due dates, waiting reminders and exam dates in any calendar app (.ics). It is a copy made now, not a live feed.</p>
      <button type="button" className="btn btn-secondary" onClick={tools.downloadIcs}>Download calendar (.ics)</button>
    </Dialog>
  );
}
