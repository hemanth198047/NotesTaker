import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog } from '../../ui/Dialog';
import { Icon, type IconName } from '../../ui/Icon';
import { useStore, type Theme } from '../../state/store';
import { t } from '../../i18n';
import { LOCALES, type LocaleId } from '../../i18n';
import { ACCENTS } from '../../domain/accent';
import {
  importThemeFile, resetCustomTheme, downloadThemeTemplate,
  closeDialog, openDialog, setSpeechOk, setSrsAlgo, setNewPerDay, setDesiredRetention, setVersionRetention, versionStats, resetReading, setReading, bulkAddTags, bulkMove, exportBackup, setNoteColor, setTagStyle, importMarkdownFiles, newNote, removeSamples, requestPersistence, restoreBackupFile, saveNotebook, setRetention, setTheme, setAccent, setLocale,
  closedAppReminders } from '../../state/actions';
import { NOTEBOOK_HUES, BRAND } from '../../brand';
import { SWATCHES, TAG_ICONS, type TagIcon } from '../../domain/colors';
import { buildNotebookTree, canMoveNotebook, type NotebookNode } from '../../domain/notebooks';
import { normalizeTags } from '../../domain/tags';
import { TEMPLATES } from '../../domain/templates';
import { canInstall, isStandalone, onInstallChange, promptInstall } from '../../app/pwa';
import { installPluginFile, onPluginsChange, pluginInfo, pluginList, removePlugin, setPluginEnabled } from '../../state/plugins';

const THEMES: { id: Theme; label: string; icon: IconName }[] = [
  { id: 'system', label: 'Match system', icon: 'monitor' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
];

export function SettingsDialog() {
  const prefs = useStore((s) => s.prefs);
  const accentHue = useStore((s) => s.accentHue); const locale = useStore((s) => s.locale);
  const persisted = useStore((s) => s.persisted);
  const online = useStore((s) => s.online);
  const syncAccount = useStore((s) => s.sync.account);
  const hasSamples = useStore((s) => Object.values(s.notes).some((n) => n.properties.sample === true));
  const installable = useSyncExternalStore(onInstallChange, canInstall, () => false);
  const [stats, setStats] = useState<{ count: number; bytes: number } | null>(null);
  useEffect(() => { void versionStats().then(setStats); }, []);
  const backupInput = useRef<HTMLInputElement>(null);
  const mdInput = useRef<HTMLInputElement>(null);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);

  return (
    <Dialog title={t('Settings')} size="md" onClose={closeDialog}>
      <section className="set-sec" aria-labelledby="set-theme">
        <h3 id="set-theme">{t('Appearance')}</h3>
        <div className="seg" role="radiogroup" aria-label={t('Theme')}>
          {THEMES.map((th) => (
            <button key={th.id} type="button" role="radio" aria-checked={prefs.theme === th.id} className={prefs.theme === th.id ? 'on' : ''} onClick={() => setTheme(th.id)}>
              <Icon name={th.icon} size={18} /> {th.id === 'system' ? t('System') : th.id === 'light' ? t('Light') : t('Dark')}
            </button>
          ))}
        </div>
        <div className="row-gap" role="radiogroup" aria-label={t('Accent colour')}>
          {ACCENTS.map((a) => <button key={a.id} type="button" role="radio" aria-checked={accentHue === a.hue} className={`btn btn-sm ${accentHue === a.hue ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setAccent(a.hue)}>{a.label}</button>)}
        </div>
        <div className="row-gap"><label className="label" htmlFor="ui-lang">{t('Language')}</label>
          <select id="ui-lang" className="field tb-select" value={locale} onChange={(e) => setLocale(e.target.value as LocaleId)}>{LOCALES.map((l) => <option key={l.id} value={l.id} lang={l.tag}>{l.label}</option>)}</select></div>
        <div className="row-gap"><label className="label" htmlFor="accent-hue">{t('Custom colour')}</label>
          <input id="accent-hue" type="range" min={0} max={359} value={accentHue ?? 258} onChange={(e) => setAccent(Number(e.target.value))} aria-valuetext={`Hue ${accentHue ?? 258} degrees`} />
          <span className="muted">The shade is picked so text stays easy to read.</span></div>
        <ThemeFileRow />
        <ClosedAppRow />
        <PluginsRow />
      </section>

      <ReadingSection />

      <section className="set-sec" aria-labelledby="set-data">
        <h3 id="set-data">Your data</h3>
        <p className="muted">{syncAccount ? `Notes are stored in this browser and synced to your account (${syncAccount}).` : 'Notes are stored in this browser on this device. There is no account and nothing is uploaded unless you turn on sync.'}</p>
        <div className="set-row">
          <div><strong>Sync across devices</strong><p className="muted">{syncAccount ? 'Signed in. Open to see status and the conflict activity log.' : 'Optional. Needs the Marginalia sync server.'}</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => openDialog({ kind: 'sync' })}><Icon name="refresh" size={18} /> {syncAccount ? 'Sync settings' : 'Set up sync'}</button>
        </div>
        <div className="set-row">
          <div><strong>Export flashcards for Anki</strong><p className="muted">Your Question:: Answer and cloze lines as Anki text files.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => openDialog({ kind: 'anki' })}><Icon name="cards" size={18} /> Export…</button>
        </div>
        <div className="set-row">
          <div><strong>Download a backup</strong><p className="muted">Everything as one JSON file. It is not encrypted, so store it somewhere private.</p></div>
          <button type="button" className="btn btn-secondary" onClick={exportBackup}><Icon name="download" size={18} /> Download</button>
        </div>
        <div className="set-row">
          <div><strong>Restore from a backup</strong><p className="muted">Adds missing notes and keeps whichever copy is newer. Nothing is deleted.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => backupInput.current?.click()}><Icon name="upload" size={18} /> Choose file</button>
          <input ref={backupInput} type="file" accept="application/json,.json" hidden aria-label="Backup file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void restoreBackupFile(f); e.target.value = ''; }} />
        </div>
        <div className="set-row">
          <div><strong>{t('Import and export')}</strong><p className="muted">Evernote, Notion, Obsidian and Markdown folders in; a zip of Markdown files out.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => openDialog({ kind: 'import' })}>{t('Open')}</button>
        </div>
        <div className="set-row">
          <div><strong>{t('AI assistant')}</strong><p className="muted">Summarise, rewrite, translate, ask your notes, make flashcards. Needs a sync server with an AI key.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => openDialog({ kind: 'ai' })}>{t('Open')}</button>
        </div>
        <div className="set-row">
          <div><strong>Manage tags</strong><p className="muted">Rename, merge, nest or remove tags across all notes.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => openDialog({ kind: 'tags' })}>{t('Open')}</button>
        </div>
        <div className="set-row">
          <div><strong>{t('Connections')}</strong><p className="muted">Web clipper, email-in, API tokens and webhooks.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => openDialog({ kind: 'connections' })}>{t('Open')}</button>
        </div>
        <div className="set-row">
          <div><strong>Import Markdown files</strong><p className="muted">.md and .txt files become notes in your Inbox.</p></div>
          <button type="button" className="btn btn-secondary" onClick={() => mdInput.current?.click()}><Icon name="upload" size={18} /> Choose files</button>
          <input ref={mdInput} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" multiple hidden aria-label="Markdown files" onChange={(e) => { const fs = [...(e.target.files ?? [])]; if (fs.length) void importMarkdownFiles(fs); e.target.value = ''; }} />
        </div>
        <div className="set-row">
          <div><strong>Keep Trash for</strong><p className="muted">Then notes are deleted permanently.</p></div>
          <select className="field field-sm" aria-label="Trash retention" value={prefs.retentionDays} onChange={(e) => setRetention(Number(e.target.value))}>
            {[7, 14, 30, 90].map((d) => <option key={d} value={d}>{d} days</option>)}
          </select>
        </div>
        <div className="set-row">
          <div><strong>Flashcard scheduling</strong><p className="muted">FSRS predicts when you will forget a card. SM-2 is the classic, simpler method. Switching keeps your progress.</p></div>
          <select className="field field-sm" aria-label="Scheduling method" value={prefs.srsAlgo} onChange={(e) => setSrsAlgo(e.target.value as 'fsrs' | 'sm2')}>
            <option value="fsrs">FSRS</option><option value="sm2">SM-2</option>
          </select>
        </div>
        <div className="set-row">
          <div><strong>New cards per day</strong><p className="muted">Cards you have not seen yet. Due cards are always shown.</p></div>
          <input type="number" className="field field-sm" aria-label="New cards per day" min={0} max={200} value={prefs.newPerDay} onChange={(e) => setNewPerDay(Number(e.target.value))} />
        </div>
        <div className="set-row">
          <div><strong>Target recall</strong><p className="muted">Higher means more reviews. 90% suits most people.</p></div>
          <select className="field field-sm" aria-label="Target recall" value={String(prefs.desiredRetention)} onChange={(e) => setDesiredRetention(Number(e.target.value))}>
            {[0.8, 0.85, 0.9, 0.95].map((r) => <option key={r} value={String(r)}>{Math.round(r * 100)}%</option>)}
          </select>
        </div>
        <div className="set-row">
          <div><strong>Keep note history for</strong>
            <p className="muted">{stats ? `${stats.count} earlier version${stats.count === 1 ? '' : 's'} using about ${stats.bytes < 1_000_000 ? `${Math.max(1, Math.round(stats.bytes / 1000))} kB` : `${(stats.bytes / 1_000_000).toFixed(1)} MB`}. At most 100 per note.` : 'Earlier versions of each note, so you can go back.'}</p></div>
          <select className="field field-sm" aria-label="History retention" value={prefs.versionRetentionDays} onChange={(e) => { setVersionRetention(Number(e.target.value)); setTimeout(() => void versionStats().then(setStats), 300); }}>
            {[7, 30, 90, 365].map((d) => <option key={d} value={d}>{d} days</option>)}
            <option value={0}>Forever</option>
          </select>
        </div>
        <div className="set-row">
          <div><strong>Protect from automatic clean-up</strong>
            <p className="muted">{persisted ? 'On. This browser will not clear your notes when space runs low.' : 'Browsers can clear site data when storage is short. Asking for protection lowers that risk.'}</p></div>
          <button type="button" className="btn btn-secondary" disabled={persisted === true} onClick={() => void requestPersistence()}>{persisted ? 'Protected' : 'Protect'}</button>
        </div>
        {hasSamples && (
          <div className="set-row">
            <div><strong>Sample notes</strong><p className="muted">Remove the example notes and notebooks. Notes you wrote yourself stay.</p></div>
            <button type="button" className="btn btn-secondary" onClick={() => void removeSamples()}>Remove samples</button>
          </div>
        )}
      </section>

      <section className="set-sec" aria-labelledby="set-priv">
        <h3 id="set-priv">Privacy</h3>
        <p className="muted"><Icon name="shield" size={16} /> {BRAND.name} sends nothing anywhere. It has no analytics, no trackers and no external fonts or scripts. Optional features that would send data (sync, AI, web embeds) will be off by default and will say exactly what leaves your device.</p>
        <label className="set-row set-check"><input type="checkbox" checked={prefs.speechOk} onChange={(e) => setSpeechOk(e.target.checked)} /> <span>Allow speech recognition (dictation and transcripts)<small className="muted"> In Chrome and Edge the audio is sent to Google or Microsoft to be turned into text. Off by default. Recordings themselves never leave this device.</small></span></label>
      </section>

      <section className="set-sec" aria-labelledby="set-app">
        <h3 id="set-app">App</h3>
        <div className="set-row">
          <div><strong>Install on this device</strong>
            <p className="muted">{isStandalone() ? 'You are using the installed app.' : installable ? 'Opens in its own window and works offline.' : ios ? 'In Safari, tap Share, then “Add to Home Screen”.' : 'Use your browser’s menu and choose “Install” or “Add to Home screen” if it is offered.'}</p></div>
          {installable && <button type="button" className="btn btn-secondary" onClick={() => void promptInstall()}>Install</button>}
        </div>
        <p className="muted small">Connection: {online ? 'online' : 'offline'}. Everything works either way. Version 0.1.0 (Stage 1).</p>
      </section>
    </Dialog>
  );
}

function Seg<T extends string>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'on' : ''} onClick={() => onPick(v)}>{text}</button>)}
    </div>
  );
}

function ReadingSection() {
  const r = useStore((s) => s.prefs.reading);
  return (
    <section className="set-sec" aria-labelledby="set-read">
      <h3 id="set-read">Reading</h3>
      <p className="muted">How notes look while you read and write. Saved on this device only.</p>
      <div className="set-row"><div><strong>Font</strong></div>
        <Seg label="Font" value={r.font} options={[['serif', 'Serif'], ['sans', 'Sans'], ['mono', 'Mono']]} onPick={(font) => setReading({ font })} /></div>
      <div className="set-row"><div><strong>Text size</strong><p className="muted">{r.size} px</p></div>
        <input type="range" min={14} max={24} step={1} value={r.size} aria-label="Text size" onChange={(e) => setReading({ size: Number(e.target.value) })} /></div>
      <div className="set-row"><div><strong>Line width</strong></div>
        <Seg label="Line width" value={r.width} options={[['narrow', 'Narrow'], ['medium', 'Medium'], ['wide', 'Wide']]} onPick={(width) => setReading({ width })} /></div>
      <div className="set-row"><div><strong>Line spacing</strong></div>
        <Seg label="Line spacing" value={r.spacing} options={[['tight', 'Tight'], ['normal', 'Normal'], ['relaxed', 'Relaxed']]} onPick={(spacing) => setReading({ spacing })} /></div>
      <div className="reading-preview prose" aria-label="Preview">
        <p>The Krebs cycle turns acetyl-CoA into carbon dioxide while loading carriers with electrons. Reading comfort matters when a chapter runs long.</p>
      </div>
      <button type="button" className="btn btn-quiet btn-sm" onClick={resetReading}>Reset to defaults</button>
    </section>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl/⌘ K', 'Open the command palette'],
  ['N', 'New note (when not typing)'],
  ['/', 'Search notes'],
  ['J / K', 'Next / previous note in the list'],
  ['?', 'Show this list'],
  ['Esc', 'Close a dialog, or go back on a phone'],
  ['Ctrl/⌘ B / I / U', 'Bold / italic / underline'],
  ['Ctrl/⌘ Shift S', 'Strikethrough'],
  ['Ctrl/⌘ Shift H', 'Highlight'],
  ['Ctrl/⌘ Alt 1 / 2 / 3', 'Heading 1 / 2 / 3'],
  ['Ctrl/⌘ Shift 8 / 7 / 9', 'Bulleted / numbered / checklist'],
  ['Ctrl/⌘ Shift B', 'Quote'],
  ['Ctrl/⌘ E', 'Inline code'],
  ['Ctrl/⌘ Alt C', 'Code block'],
  ['/', 'In the text: insert a block (table, formula, collapsible section…)'],
  ['Ctrl/⌘ F', 'Find in the open note (Enter / Shift+Enter to step)'],
  ['F', 'Focus mode on a note (Esc to leave)'],
  ['$x^2$', 'Type between dollar signs to write an inline formula'],
  ['Ctrl/⌘ Z / Shift Z', 'Undo / redo'],
  ['Tab / Shift Tab', 'Indent / outdent a list item'],
];

export function ShortcutsDialog() {
  return (
    <Dialog title="Keyboard shortcuts" size="md" onClose={closeDialog}>
      <dl className="shortcuts">
        {SHORTCUTS.map(([k, d]) => (<div key={k}><dt>{k.split(' ').map((p, i) => (['/', '→'].includes(p) ? <span key={i}> {p} </span> : <kbd key={i} className="kbd">{p}</kbd>))}</dt><dd>{d}</dd></div>))}
      </dl>
      <p className="muted small">Typing “# ”, “## ”, “- ”, “1. ”, “- [ ] ”, “&gt; ” or three backticks at the start of a line applies the matching format.</p>
    </Dialog>
  );
}

function flatten(nodes: NotebookNode[], out: NotebookNode[] = []): NotebookNode[] {
  for (const n of nodes) { out.push(n); flatten(n.children, out); }
  return out;
}

export function NotebookDialog({ id, parentId: initialParent }: { id: string | null; parentId?: string | null }) {
  const existing = useStore((s) => (id ? s.notebooks[id] : undefined));
  const notebooks = useStore((s) => s.notebooks);
  const [name, setName] = useState(existing?.name ?? '');
  const [hue, setHue] = useState(existing?.hue ?? Object.keys(notebooks).length % 8);
  const [parent, setParent] = useState<string>(existing?.parentId ?? initialParent ?? '');
  const [err, setErr] = useState('');
  useEffect(() => { setErr(''); }, [name]);
  const all = Object.values(notebooks);
  const options = flatten(buildNotebookTree(all)).filter((n) => {
    if (!id) return n.depth + 1 < 4;
    return canMoveNotebook(id, n.notebook.id, all).ok || n.notebook.id === existing?.parentId;
  });
  const submit = () => {
    if (!name.trim()) { setErr('Give the notebook a name, like “Organic Chemistry”.'); return; }
    if (saveNotebook(id, name, hue, parent || null) === false) return;
    closeDialog();
  };
  return (
    <Dialog title={id ? 'Edit notebook' : initialParent ? 'New sub-notebook' : 'New notebook'} size="sm" onClose={closeDialog}
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" onClick={closeDialog}>{t('Cancel')}</button><button type="button" className="btn btn-primary" onClick={submit}>{id ? 'Save' : 'Create'}</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field-label" htmlFor="nb-name">{t('Name')}</label>
        <input id="nb-name" data-autofocus className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Organic Chemistry" autoComplete="off" aria-invalid={!!err} aria-describedby={err ? 'nb-err' : undefined} />
        {err && <p id="nb-err" className="field-error">{err}</p>}
        <label className="field-label spaced" htmlFor="nb-parent">Inside</label>
        <select id="nb-parent" className="field" value={parent} onChange={(e) => setParent(e.target.value)}>
          <option value="">Top level</option>
          {options.filter((o) => o.notebook.id !== id).map((o) => (
            <option key={o.notebook.id} value={o.notebook.id}>{'\u00A0\u00A0'.repeat(o.depth)}{o.notebook.name}</option>
          ))}
        </select>
        <fieldset className="hue-set">
          <legend className="field-label">{t('Colour')}</legend>
          <div className="hues" role="radiogroup" aria-label="Notebook colour">
            {NOTEBOOK_HUES.map((h, i) => (
              <button key={h.name} type="button" role="radio" aria-checked={hue === i} aria-label={h.name} title={h.name} className={`hue${hue === i ? ' on' : ''}`} style={{ background: `var(--hue-${i})` }} onClick={() => setHue(i)}>
                {hue === i && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

function SwatchPicker({ value, onPick, label }: { value: string | null; onPick: (id: string | null) => void; label: string }) {
  return (
    <div className="swatches" role="radiogroup" aria-label={label}>
      <button type="button" role="radio" aria-checked={value === null} className={`swatch none${value === null ? ' on' : ''}`} onClick={() => onPick(null)}>
        <span className="swatch-dot" aria-hidden="true"><Icon name="x" size={14} /></span> None
      </button>
      {SWATCHES.map((sw) => (
        <button key={sw.id} type="button" role="radio" aria-checked={value === sw.id} className={`swatch${value === sw.id ? ' on' : ''}`} onClick={() => onPick(sw.id)}>
          <span className="swatch-dot" style={{ background: `var(--sw-${sw.id})` }} aria-hidden="true">{value === sw.id && <Icon name="check" size={14} />}</span> {sw.name}
        </button>
      ))}
    </div>
  );
}

export function NoteColorDialog({ ids }: { ids: string[] }) {
  const current = useStore((s) => (ids.length === 1 ? s.notes[ids[0]]?.color ?? null : null));
  return (
    <Dialog title={ids.length > 1 ? `Colour ${ids.length} notes` : 'Note colour'} size="sm" onClose={closeDialog}
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" onClick={closeDialog}>{t('Done')}</button></>}>
      <p className="muted">A colour helps you spot a note in the list. Its name is shown too, so it never relies on colour alone.</p>
      <SwatchPicker label="Note colour" value={current} onPick={(c) => { setNoteColor(ids, c); }} />
    </Dialog>
  );
}

export function TagStyleDialog({ path }: { path: string }) {
  const style = useStore((s) => s.prefs.tagStyles[path]);
  const color = style?.color ?? null;
  const icon = style?.icon ?? null;
  return (
    <Dialog title={`Appearance of #${path}`} size="sm" onClose={closeDialog}
      footer={<><button type="button" className="btn btn-quiet" onClick={() => setTagStyle(path, null)}>Reset</button><span className="spacer" /><button type="button" className="btn btn-secondary" onClick={closeDialog}>{t('Done')}</button></>}>
      <p className="field-label">{t('Colour')}</p>
      <SwatchPicker label="Tag colour" value={color} onPick={(c) => setTagStyle(path, { color: c, icon })} />
      <p className="field-label spaced">Icon</p>
      <div className="swatches" role="radiogroup" aria-label="Tag icon">
        <button type="button" role="radio" aria-checked={icon === null} className={`swatch${icon === null ? ' on' : ''}`} onClick={() => setTagStyle(path, { color, icon: null })}>#</button>
        {TAG_ICONS.map((ic: TagIcon) => (
          <button key={ic} type="button" role="radio" aria-checked={icon === ic} aria-label={ic} className={`swatch icon-only${icon === ic ? ' on' : ''}`} onClick={() => setTagStyle(path, { color, icon: ic })}><Icon name={ic} size={18} /></button>
        ))}
      </div>
    </Dialog>
  );
}

export function BulkTagDialog({ ids }: { ids: string[] }) {
  const [text, setText] = useState('');
  const submit = () => { const tags = normalizeTags(text.split(/[\s,]+/).filter(Boolean)); if (!tags.length) return; bulkAddTags(ids, tags); closeDialog(); };
  return (
    <Dialog title={`Add tags to ${ids.length} note${ids.length === 1 ? '' : 's'}`} size="sm" onClose={closeDialog}
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" onClick={closeDialog}>{t('Cancel')}</button><button type="button" className="btn btn-primary" onClick={submit} disabled={!normalizeTags(text.split(/[\s,]+/).filter(Boolean)).length}>Add tags</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field-label" htmlFor="bulk-tags">Tags, separated by spaces</label>
        <input id="bulk-tags" data-autofocus className="field" value={text} onChange={(e) => setText(e.target.value)} placeholder="exam chem/organic" autoComplete="off" />
      </form>
    </Dialog>
  );
}

export function BulkMoveDialog({ ids }: { ids: string[] }) {
  const notebooks = useStore((s) => s.notebooks);
  const rows = flatten(buildNotebookTree(Object.values(notebooks)));
  const pick = (id: string | null) => { bulkMove(ids, id); closeDialog(); };
  return (
    <Dialog title={`Move ${ids.length} note${ids.length === 1 ? '' : 's'}`} size="sm" onClose={closeDialog}>
      <ul className="pick-list">
        <li><button type="button" className="pick" data-autofocus onClick={() => pick(null)}><Icon name="inbox" size={18} /> Inbox (no notebook)</button></li>
        {rows.map((n) => (
          <li key={n.notebook.id}><button type="button" className="pick" style={{ paddingLeft: 12 + n.depth * 16 }} onClick={() => pick(n.notebook.id)}>
            <span className="nb-dot" style={{ background: `var(--hue-${n.notebook.hue % 8})` }} aria-hidden="true" /> {n.notebook.name}
          </button></li>
        ))}
      </ul>
      {rows.length === 0 && <p className="muted">You have no notebooks yet. Create one from the sidebar first.</p>}
    </Dialog>
  );
}

export function TemplatesDialog() {
  return (
    <Dialog title="New note" size="md" onClose={closeDialog}>
      <ul className="tpl-list">
        {TEMPLATES.map((t, i) => (
          <li key={t.id}>
            <button type="button" className="tpl" data-autofocus={i === 0 ? true : undefined} onClick={() => { closeDialog(); newNote({ templateId: t.id }); }}>
              <strong>{t.name}</strong><span>{t.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

export function ConfirmDialog({ title, body, confirmLabel, danger, run }: { title: string; body: string; confirmLabel: string; danger?: boolean; run: () => void }) {
  return (
    <Dialog title={title} size="sm" onClose={closeDialog}
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" data-autofocus onClick={closeDialog}>{t('Cancel')}</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { closeDialog(); run(); }}>{confirmLabel}</button></>}>
      <p>{body}</p>
    </Dialog>
  );
}


/** J07: import a colour set from a file; refused with the reason if any text would be hard to read. */
function ThemeFileRow() {
  const name = useStore((s) => s.customTheme); const input = useRef<HTMLInputElement>(null); const [err, setErr] = useState<string | null>(null);
  return (
    <div>
      <div className="row-gap"><strong>Colour theme file</strong><span className="muted">{name ? `Using “${name}”` : 'None'}</span></div>
      <div className="row-gap">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => input.current?.click()}>Import a theme…</button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={downloadThemeTemplate}>Download a template</button>
        {name && <button type="button" className="btn btn-quiet btn-sm" onClick={() => { resetCustomTheme(); setErr(null); }}>Remove the theme</button>}
        <input ref={input} type="file" accept="application/json,.json" hidden aria-label="Theme file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importThemeFile(f).then(setErr); }} />
      </div>
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  );
}

/** Reminders that arrive while Marginalia is closed (Web Push). */
function ClosedAppRow() {
  const [st, setSt] = useState<'loading' | 'unsupported' | 'off' | 'on' | 'denied'>('loading'); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const signedIn = useStore((x) => x.sync.account !== null);
  useEffect(() => { void closedAppReminders.state().then(setSt, () => setSt('off')); }, []);
  const flip = async () => {
    setBusy(true); setErr(null);
    try { if (st === 'on') await closedAppReminders.disable(); else await closedAppReminders.enable(); setSt(await closedAppReminders.state()); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not change this.'); } finally { setBusy(false); }
  };
  return (
    <div id="closed-app-row">
      <div className="row-gap"><strong>Reminders when the app is closed</strong><span className="muted">{st === 'on' ? 'On for this device' : st === 'unsupported' ? 'Not available' : st === 'denied' ? 'Blocked' : 'Off'}</span></div>
      <p className="muted">Your sync server sends a short, encrypted message at the reminder time, so this device can notify you even when Marginalia is not open. Needs sign-in to sync and permission to show notifications. On iPhone and iPad, install the app to the Home Screen first. On end-to-end encrypted accounts the notification says only "Reminder", never the note title.</p>
      {st === 'unsupported' && <p className="muted">This browser does not support it. Reminders still appear while the app is open.</p>}
      {st === 'denied' && <p className="muted">Notifications are blocked for this site. Allow them in the browser's site settings, then come back.</p>}
      {(st === 'on' || st === 'off') && <button type="button" className="btn btn-quiet btn-sm" disabled={busy || (st === 'off' && !signedIn)} onClick={() => void flip()}>{st === 'on' ? 'Turn off' : 'Turn on'}</button>}
      {st === 'off' && !signedIn && <p className="muted small">Sign in to sync first.</p>}
      {err && <p role="alert" className="error-text">{err}</p>}
    </div>
  );
}

/** J07: plugins. Each is one JSON file and runs in an isolated frame; the person is told what it may do before it is added. */
function PluginsRow() {
  const [, bump] = useState(0); const input = useRef<HTMLInputElement>(null); const [err, setErr] = useState<string | null>(null);
  useEffect(() => onPluginsChange(() => bump((n) => n + 1)), []);
  const list = pluginList();
  return (
    <div id="plugins-row">
      <div className="row-gap"><strong>Plugins</strong><span className="muted">{list.length ? `${list.length} added` : 'None'}</span></div>
      <p className="muted">A plugin adds commands to the command palette (Ctrl+K). It runs in an isolated frame with no network access and can only do what you allow here. Add plugins only from people you trust.</p>
      {list.length > 0 && (
        <ul className="plain-list">
          {list.map((p) => { const info = pluginInfo(p.id); return (
            <li key={p.id}>
              <strong>{p.name}</strong> <span className="muted">{p.version} · {p.permissions.length ? `may ${p.permissions.map((x) => (x === 'read' ? 'read your open note' : 'change notes')).join(' and ')}` : 'no access to notes'}</span>
              <div className="muted small">{p.description}{info.error ? ` Problem: ${info.error}` : p.enabled ? (info.ready ? ` Commands: ${info.commands.join(', ') || 'none'}.` : ' Starting…') : ' Turned off.'}</div>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => void setPluginEnabled(p.id, !p.enabled)}>{p.enabled ? 'Turn off' : 'Turn on'}</button>
              <button type="button" className="btn btn-quiet btn-sm danger-text" aria-label={`Remove ${p.name}`} onClick={() => void removePlugin(p.id)}>Remove</button>
            </li>); })}
        </ul>
      )}
      <div className="row-gap">
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => input.current?.click()}>Add a plugin…</button>
        <input ref={input} type="file" accept="application/json,.json" hidden aria-label="Plugin file" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void installPluginFile(f, (s) => window.confirm(s)).then(setErr); }} />
      </div>
      {err && <p className="field-error" role="alert">{err}</p>}
    </div>
  );
}
