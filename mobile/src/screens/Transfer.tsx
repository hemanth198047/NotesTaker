import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as Print from 'expo-print';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { Ctx } from '../ctx';
import { THEME } from '../theme';
import { Btn, H, Row, Sheet, s } from '../ui';
import type { Note } from '../../../src/domain/types';
import type { ImportPlan, ImportSource } from '../../../src/domain/importers';
import { applyPlan, ankiExport, makeBackup, markdownBundle, noteHtml, noteMarkdown, parseBackup, planFromFiles, planRestore, stamp, type Picked } from '../transfer';
import { dataUrlOf } from '../files';
import { toBase64, fromBase64, bytesOfBlob, PhoneBlob } from '../blobs';
import { backupGet, backupSet, backupSend, type BackupState } from '../../../src/sync/engine';

const err = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
/** Writes bytes or text to the app's cache and opens the share sheet so the person can save or send it. */
export async function shareFile(name: string, data: Uint8Array | string, mime: string): Promise<string> {
  const f = new File(Paths.cache, name.replace(/[^\p{L}\p{N} ._-]/gu, '') || 'notecary.txt'); if (f.exists) f.delete(); f.create();
  if (typeof data === 'string') f.write(data); else f.write(data);
  if (!(await Sharing.isAvailableAsync())) return 'Sharing is not available on this phone.';
  await Sharing.shareAsync(f.uri, { mimeType: mime, dialogTitle: name }); return '';
}
async function pick(types: string[], multiple = true): Promise<Picked[]> {
  const r = await DocumentPicker.getDocumentAsync({ type: types, multiple, copyToCacheDirectory: true }); if (r.canceled) return [];
  const out: Picked[] = []; for (const a of r.assets) out.push({ name: a.name, bytes: await new File(a.uri).bytes() }); return out;
}

/** Export one note as Markdown, HTML, or PDF, or print it (I01, I02). */
export function ExportNoteSheet({ c, note, onClose }: { c: Ctx; note: Note; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  const html = async () => { const imgs = new Map<string, string>(); const ids = [...JSON.stringify(note.doc).matchAll(/"fileId":"([^"]+)"/g)].map((m) => m[1]); for (const id of ids) { const u = await dataUrlOf(c.repo, id); if (u) imgs.set(id, u); } return noteHtml(note, c.notes, (id) => imgs.get(id) ?? null); };
  const run = (label: string, fn: () => Promise<string | void>) => async () => { setMsg(`${label}…`); try { setMsg((await fn()) || 'Done.'); } catch (e) { setMsg(err(e)); } };
  const base = (note.title || 'Untitled').slice(0, 60);
  return <Sheet title="Export this note" onClose={onClose}>
    {note.lock ? <Text style={s.muted}>This note is locked, so it can't be exported. Remove the lock first.</Text> : <>
      <Row label="Share as Markdown" onPress={run('Preparing Markdown', () => shareFile(`${base}.md`, noteMarkdown(note), 'text/markdown'))}><Text style={s.rowText}>Markdown file</Text></Row>
      <Row label="Share as web page" onPress={run('Preparing page', async () => shareFile(`${base}.html`, await html(), 'text/html'))}><Text style={s.rowText}>Web page (HTML), pictures included</Text></Row>
      <Row label="Share as PDF" onPress={run('Making the PDF', async () => { const r = await Print.printToFileAsync({ html: await html() }); if (!(await Sharing.isAvailableAsync())) return 'Sharing is not available on this phone.'; await Sharing.shareAsync(r.uri, { mimeType: 'application/pdf', dialogTitle: `${base}.pdf` }); })}><Text style={s.rowText}>PDF</Text></Row>
      <Row label="Print" onPress={run('Opening print', async () => { await Print.printAsync({ html: await html() }); })}><Text style={s.rowText}>Print…</Text></Row></>}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
  </Sheet>;
}

const SOURCES: { id: ImportSource; name: string; hint: string }[] = [
  { id: 'markdown', name: 'Markdown or text files', hint: '.md, .markdown, .txt or a zip of them' },
  { id: 'obsidian', name: 'Obsidian vault (zip)', hint: 'Folders become notebooks; [[links]] and tags are kept' },
  { id: 'notion', name: 'Notion export (zip)', hint: 'Markdown & CSV export; ids in file names are tidied' },
  { id: 'enex', name: 'Evernote (.enex)', hint: 'Notes and tags; attachments are not brought over' },
];

/** Import (I04, I05), Markdown-zip export (I06), JSON backup and restore (I03), Anki (I08), emailed backup (I07). */
export function TransferSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [plan, setPlan] = useState<{ plan: ImportPlan; src: ImportSource } | null>(null); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false); const [mail, setMail] = useState(false);
  const guard = (label: string, fn: () => Promise<string | void>) => async () => { setBusy(true); setMsg(`${label}…`); try { setMsg((await fn()) || 'Done.'); } catch (e) { setMsg(err(e)); } setBusy(false); };
  const choose = (src: ImportSource) => guard('Reading files', async () => {
    const files = await pick(src === 'enex' ? ['*/*'] : ['text/*', 'application/zip', 'application/x-zip-compressed', 'application/octet-stream', '*/*']); if (!files.length) return 'No files were chosen.';
    const p = await planFromFiles(src, files); setPlan({ plan: p, src }); return p.notes.length ? '' : 'Nothing could be read from those files.';
  });
  const doImport = guard('Importing', async () => {
    if (!plan) return; const r = applyPlan(plan.plan, c.notebooks, c.device); await c.repo.putNotebooks(r.notebooks); await c.repo.putNotes(r.notes); await c.reload(); setPlan(null);
    return `Imported ${r.notes.length} note${r.notes.length === 1 ? '' : 's'}${r.notebooks.length ? ` into ${r.notebooks.length} new notebook${r.notebooks.length === 1 ? '' : 's'}` : ''}.`;
  });
  const backup = guard('Making the backup', async () => {
    const files = []; for (const f of await c.repo.allFiles()) { const { blob, ...meta } = f; files.push({ ...meta, data: toBase64(await bytesOfBlob(blob)) }); }
    const [cards, reviews] = await Promise.all([c.repo.allCardStates(), c.repo.allReviews()]); const focus = await c.repo.getSetting<never[]>('focusLog', []);
    const b = makeBackup(c.notes, c.notebooks, Date.now(), c.saved, cards, { reviewLog: reviews, focusLog: focus, files, propDefs: c.defs });
    return (await shareFile(`notecary-backup-${stamp()}.json`, JSON.stringify(b), 'application/json')) || `Backup of ${c.notes.length} notes and ${files.length} file${files.length === 1 ? '' : 's'} ready. Locked notes stay locked inside it.`;
  });
  const restore = guard('Restoring', async () => {
    const f = (await pick(['application/json', '*/*'], false))[0]; if (!f) return 'No file was chosen.'; if (f.bytes.byteLength > 400_000_000) return 'That file is too large to be a backup.';
    const inc = parseBackup(new TextDecoder().decode(f.bytes)); const p = planRestore(c.notes, c.notebooks, inc);
    await c.repo.putNotebooks(p.notebooks); await c.repo.putNotes(p.notes);
    const mine = new Set((await c.repo.allCardStates()).map((x) => `${x.id}:${x.last}`)); const cs = (inc.cardStates ?? []).filter((x) => !mine.has(`${x.id}:${x.last}`)); if (cs.length) await c.repo.putCardStates(cs);
    const haveLog = new Set((await c.repo.allReviews()).map((r) => r.id)); const more = (inc.reviewLog ?? []).filter((r) => !haveLog.has(r.id)); if (more.length) await c.repo.addReviews(more);
    const ids = new Set([...c.notes.map((n) => n.id), ...inc.notes.map((n) => n.id)]); const have = new Set((await c.repo.allFiles()).map((x) => x.id)); let nf = 0;
    for (const x of inc.files ?? []) { if (have.has(x.id) || !ids.has(x.noteId)) continue; const bytes = fromBase64(x.data); if (bytes.length !== x.size) continue; const { data: _d, ...meta } = x; void _d; await c.repo.putFile({ ...meta, blob: new PhoneBlob(bytes, meta.mime) }); nf++; }
    await c.reload(); return `Restored ${p.notes.length} note${p.notes.length === 1 ? '' : 's'}${nf ? ` and ${nf} file${nf === 1 ? '' : 's'}` : ''}${p.skipped ? `. ${p.skipped} already here and as new or newer, so left alone` : ''}.`;
  });
  const zip = guard('Packing Markdown files', async () => { const r = markdownBundle(c.notes, c.notebooks); return (await shareFile(`notecary-markdown-${stamp()}.zip`, r.bytes, 'application/zip')) || `Exported ${r.count} note${r.count === 1 ? '' : 's'}${r.lockedLeftOut ? `. ${r.lockedLeftOut} locked note${r.lockedLeftOut === 1 ? ' is' : 's are'} not included` : ''}.`; });
  const anki = (kind: 'basic' | 'cloze') => guard('Writing the Anki file', async () => { const r = ankiExport(c.notes); const t = r[kind]; if (!t) return `No ${kind} cards were found in your notes.`; return (await shareFile(`notecary-${kind}-anki.txt`, t, 'text/plain')) || `${kind === 'basic' ? r.basicCount : r.clozeCount} cards ready for Anki.`; });
  if (mail) return <EmailBackupSheet c={c} onClose={() => setMail(false)} />;
  const a = ankiExport(c.notes);
  return <Sheet title="Import and export" onClose={onClose}>
    {plan ? <View><H>Ready to import</H><Text style={s.text}>{plan.plan.notes.length} note{plan.plan.notes.length === 1 ? '' : 's'} found{plan.plan.skipped.length ? `, ${plan.plan.skipped.length} skipped` : ''}{plan.plan.attachmentsLost ? `, ${plan.plan.attachmentsLost} attachment${plan.plan.attachmentsLost === 1 ? '' : 's'} can't be brought over` : ''}.</Text>
      {plan.plan.notes.slice(0, 6).map((n, i) => <Text key={i} style={s.muted}>• {[...n.folder, n.title].join(' / ')}</Text>)}{plan.plan.skipped.slice(0, 3).map((x, i) => <Text key={`s${i}`} style={s.muted}>Skipped: {x}</Text>)}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}><Btn label="Import" disabled={busy || !plan.plan.notes.length} onPress={doImport} /><Btn kind="quiet" label="Cancel" onPress={() => setPlan(null)} /></View></View> : <>
      <H>Bring notes in</H>{SOURCES.map((x) => <Row key={x.id} label={`${x.name}. ${x.hint}`} onPress={busy ? undefined : choose(x.id)}><View style={{ flex: 1 }}><Text style={s.rowText}>{x.name}</Text><Text style={s.muted}>{x.hint}</Text></View></Row>)}
      <Row label="Restore from a Notecary backup. Newer notes here are kept." onPress={busy ? undefined : restore}><View style={{ flex: 1 }}><Text style={s.rowText}>Restore a Notecary backup</Text><Text style={s.muted}>A .json file; newer notes here are kept</Text></View></Row>
      <H>Take notes out</H>
      <Row label="Back up everything as one file" onPress={busy ? undefined : backup}><View style={{ flex: 1 }}><Text style={s.rowText}>Back up everything (JSON)</Text><Text style={s.muted}>Notes, notebooks, files and study history</Text></View></Row>
      <Row label="All notes as Markdown files in folders" onPress={busy ? undefined : zip}><View style={{ flex: 1 }}><Text style={s.rowText}>All notes as Markdown (zip)</Text><Text style={s.muted}>One file per note, in notebook folders</Text></View></Row>
      <Row label={`Basic Anki cards, ${a.basicCount}`} onPress={busy || !a.basic ? undefined : anki('basic')}><Text style={s.rowText}>Anki: basic cards ({a.basicCount})</Text></Row>
      <Row label={`Cloze Anki cards, ${a.clozeCount}`} onPress={busy || !a.cloze ? undefined : anki('cloze')}><Text style={s.rowText}>Anki: cloze cards ({a.clozeCount})</Text></Row>
      <Row label="Scheduled backup by email" onPress={() => setMail(true)}><View style={{ flex: 1 }}><Text style={s.rowText}>Backup by email</Text><Text style={s.muted}>Sent on a schedule by the sync server</Text></View></Row>
      <Text style={[s.muted, { marginTop: 8 }]}>Writing into a chosen folder on the phone isn't offered: Android and iOS don't let an app keep a folder in sync like a computer does. Use the Markdown zip, or the web app's notes folder.</Text></>}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
  </Sheet>;
}

export function EmailBackupSheet({ c, onClose }: { c: Ctx; onClose: () => void }) {
  const [st, setSt] = useState<BackupState | null>(null); const [email, setEmail] = useState(''); const [days, setDays] = useState('7'); const [msg, setMsg] = useState(''); const [loaded, setLoaded] = useState(false);
  if (!loaded) { setLoaded(true); if (c.deps) void backupGet(c.deps).then((x) => { setSt(x); setEmail(x.prefs?.email ?? ''); if (x.prefs) setDays(String(x.prefs.everyDays)); }).catch((e) => setMsg(err(e))); }
  const run = (fn: () => Promise<void>, ok: string) => async () => { if (!c.deps) { setMsg('Sign in first.'); return; } try { await fn(); setSt(await backupGet(c.deps)); setMsg(ok); } catch (e) { setMsg(err(e)); } };
  return <Sheet title="Backup by email" onClose={onClose}>
    {!c.deps ? <Text style={s.muted}>Sign in to sync first. The server emails a copy of your notes on a schedule.</Text> : st && !st.mail ? <Text style={s.muted}>This server isn't set up to send email, so scheduled backups aren't available. Use "Back up everything" instead.</Text> : <>
      {st?.encrypted && <Text style={s.muted}>Your notes are end-to-end encrypted, so the server can't read them and can't email a readable backup. Use "Back up everything" on this phone.</Text>}
      <TextInput value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor={THEME.muted} keyboardType="email-address" autoCapitalize="none" style={s.input} accessibilityLabel="Email address" />
      <TextInput value={days} onChangeText={setDays} keyboardType="number-pad" placeholder="Every how many days" placeholderTextColor={THEME.muted} style={s.input} accessibilityLabel="Days between backups" />
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}><Btn label="Save schedule" disabled={st?.encrypted || !email.includes('@')} onPress={run(() => backupSet(c.deps!, { email: email.trim(), everyDays: Math.min(90, Math.max(1, Number(days) || 7)) }), 'Schedule saved.')} />
        <Btn kind="quiet" label="Send one now" disabled={st?.encrypted || !st?.prefs} onPress={run(() => backupSend(c.deps!), 'Sent. Check your inbox in a minute.')} />{st?.prefs && <Btn kind="quiet" label="Turn off" onPress={run(() => backupSet(c.deps!, { off: true }), 'Turned off.')} />}</View>
      {st?.prefs?.lastError ? <Text style={s.muted}>Last attempt failed: {st.prefs.lastError}</Text> : null}</>}
    {msg ? <Text accessibilityLiveRegion="polite" style={[s.muted, { marginTop: 10 }]}>{msg}</Text> : null}
  </Sheet>;
}
