import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Dialog } from '../../ui/Dialog';
import { Icon, type IconName } from '../../ui/Icon';
import { useStore, type Theme } from '../../state/store';
import {
  closeDialog, exportBackup, importMarkdownFiles, newNote, removeSamples, requestPersistence, restoreBackupFile, saveNotebook, setRetention, setTheme,
} from '../../state/actions';
import { NOTEBOOK_HUES, BRAND } from '../../brand';
import { TEMPLATES } from '../../domain/templates';
import { canInstall, isStandalone, onInstallChange, promptInstall } from '../../app/pwa';

const THEMES: { id: Theme; label: string; icon: IconName }[] = [
  { id: 'system', label: 'Match system', icon: 'monitor' },
  { id: 'light', label: 'Light', icon: 'sun' },
  { id: 'dark', label: 'Dark', icon: 'moon' },
];

export function SettingsDialog() {
  const prefs = useStore((s) => s.prefs);
  const persisted = useStore((s) => s.persisted);
  const online = useStore((s) => s.online);
  const hasSamples = useStore((s) => Object.values(s.notes).some((n) => n.properties.sample === true));
  const installable = useSyncExternalStore(onInstallChange, canInstall, () => false);
  const backupInput = useRef<HTMLInputElement>(null);
  const mdInput = useRef<HTMLInputElement>(null);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);

  return (
    <Dialog title="Settings" size="md" onClose={closeDialog}>
      <section className="set-sec" aria-labelledby="set-theme">
        <h3 id="set-theme">Appearance</h3>
        <div className="seg" role="radiogroup" aria-label="Theme">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={prefs.theme === t.id} className={prefs.theme === t.id ? 'on' : ''} onClick={() => setTheme(t.id)}>
              <Icon name={t.icon} size={18} /> {t.label}
            </button>
          ))}
        </div>
      </section>

      <section className="set-sec" aria-labelledby="set-data">
        <h3 id="set-data">Your data</h3>
        <p className="muted">Notes are stored in this browser on this device. There is no account and nothing is uploaded.</p>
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

export function NotebookDialog({ id }: { id: string | null }) {
  const existing = useStore((s) => (id ? s.notebooks[id] : undefined));
  const count = useStore((s) => Object.keys(s.notebooks).length);
  const [name, setName] = useState(existing?.name ?? '');
  const [hue, setHue] = useState(existing?.hue ?? count % 8);
  const [err, setErr] = useState('');
  useEffect(() => { setErr(''); }, [name]);
  const submit = () => {
    if (!name.trim()) { setErr('Give the notebook a name, like “Organic Chemistry”.'); return; }
    saveNotebook(id, name, hue);
    closeDialog();
  };
  return (
    <Dialog title={id ? 'Edit notebook' : 'New notebook'} size="sm" onClose={closeDialog}
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" onClick={closeDialog}>Cancel</button><button type="button" className="btn btn-primary" onClick={submit}>{id ? 'Save' : 'Create'}</button></>}>
      <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="field-label" htmlFor="nb-name">Name</label>
        <input id="nb-name" data-autofocus className="field" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Organic Chemistry" autoComplete="off" aria-invalid={!!err} aria-describedby={err ? 'nb-err' : undefined} />
        {err && <p id="nb-err" className="field-error">{err}</p>}
        <fieldset className="hue-set">
          <legend className="field-label">Colour</legend>
          <div className="hues" role="radiogroup" aria-label="Notebook colour">
            {NOTEBOOK_HUES.map((h, i) => (
              <button key={h.name} type="button" role="radio" aria-checked={hue === i} aria-label={h.name} title={h.name} className={`hue${hue === i ? ' on' : ''}`} style={{ background: h.light }} onClick={() => setHue(i)}>
                {hue === i && <Icon name="check" size={16} />}
              </button>
            ))}
          </div>
        </fieldset>
      </form>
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
      footer={<><span className="spacer" /><button type="button" className="btn btn-secondary" data-autofocus onClick={closeDialog}>Cancel</button>
        <button type="button" className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={() => { closeDialog(); run(); }}>{confirmLabel}</button></>}>
      <p>{body}</p>
    </Dialog>
  );
}
