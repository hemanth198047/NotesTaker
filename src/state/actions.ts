import { spacesList, spaceCreate, spaceInvite, spaceJoin, spaceMembers, spaceSetRole, spaceRemove, spaceLeave, spaceDelete, spacePresence, spaceInviteMany, publishOriginGet, reconcileSpaces, type MemberRow, type SpaceRow } from '../sync/engine';
import { dateLocale } from '../i18n';
import { shareCreate as shareCreateSync, shareUpdate as shareUpdateSync, shareDelete as shareDeleteSync, shareList as shareListSync } from '../sync/engine';
import { sealShare, resealShare, snapshotOf, shareLink, type PwParams } from '../sync/share';
import { changePassphrase as changePassphraseSync, disableEncryption as disableEncryptionSync, acceptEncryptionOff as acceptEncryptionOffSync, newRecoveryKey as newRecoveryKeySync, exportServerCopy as exportServerCopySync, backupGet as backupGetSync, backupSet as backupSetSync, backupSend as backupSendSync, syncOnce, signIn as signInSync, signInMfa, mfaStatus as mfaStatusSync, totpBegin as totpBeginSync, totpConfirm as totpConfirmSync, totpDisable as totpDisableSync, newRecoveryCodes as newRecoveryCodesSync, passkeyAdd as passkeyAddSync, passkeyDelete as passkeyDeleteSync, passkeyAssert, type MfaChallenge, type MfaStatus, signOut as signOutSync, enableEncryption as enableEncryptionSync, unlockEncryption as unlockEncryptionSync, deleteAccount as deleteAccountSync, readActivity, SyncError, type SyncDeps } from '../sync/engine';
import type { SyncState } from './store';
import { store, DEFAULT_READING, type DbView, type Prefs, type Theme, type ListView, type Reading } from './store';
import { openRepo, type Repo } from '../data/repo';
import type { BackupFile, Note, Notebook, PMNode } from '../domain/types';
import { createNote, docToText, duplicateNote, isExpiredTrash, validateNote } from '../domain/notes';
import { SearchIndex } from '../domain/search';
import { markdownToDoc } from '../domain/markdown';
import { readZip } from '../domain/zip';
import { parseEnex, planMarkdownFiles, trimCommonFolder, exportMarkdownZip, type ImportPlan, type ImportSource } from '../domain/importers';
import { geoRemindOf, withGeoRemind, geoStep, armedGeo, type GeoRemind } from '../domain/geoRemind';
import { withReminder, markReminded, dueReminders, reminderOf, upcomingReminders } from '../domain/reminders';
import { makePlace, withPlace, type Place } from '../domain/place';
import { buildIcs } from '../domain/ics';
import { doiLookup as doiLookupSync } from '../sync/engine';
import { accentCss } from '../domain/accent';
import { isLocale, setLocaleId, localeInfo, guessLocale, type LocaleId } from '../i18n';
import { aiStatus as aiStatusSync, aiRun as aiRunSync, type AiRequest, type AiStatus } from '../sync/engine';
import { pushCall, feedCall, aliasCall, tokenList as tokenListSync, tokenCreate as tokenCreateSync, tokenDelete as tokenDeleteSync, hookList as hookListSync, hookCreate as hookCreateSync, hookDelete as hookDeleteSync, type TokenRow } from '../sync/engine';
import { buildSample } from '../domain/sample';
import { TEMPLATES } from '../domain/templates';
import { makeBackup, parseBackup, planRestore } from '../domain/backup';
import { diffLines } from '../domain/versions';
import { BUILTIN as THEME_BUILTIN, parseTheme, themeCss, type ThemeFile } from '../domain/themeFile';
import { commentsOf, withComment, withCommentPatch, type Comment } from '../domain/comments';
import { bodyOf as folderBody, folderFiles, planPull, type FolderFile } from '../domain/folderSync';
import { davBackend, davCheck, type DavConfig } from '../media/webdav';
import { cleanDavConfig, davAllowedHere } from '../domain/davSync';
import { allowed as folderAllowed, folderSupported, pickFolder, readFolder as folderRead, removeFile as folderRemove, statText as folderStat, writeText as folderWrite } from '../media/folder';
import { normalizeTag, normalizeTags, renameTagIn, removeTagIn } from '../domain/tags';
import { formatCitation, parseBibtex, type CiteStyle } from '../domain/citation';
import { newId } from '../domain/ids';
import { subtreeIds, canMoveNotebook, depthOf, MAX_NOTEBOOK_DEPTH } from '../domain/notebooks';
import { isSwatchId, cleanTagStyles, type TagStyle } from '../domain/colors';
import { routeHref, type View, parseRoute } from '../app/route';
import { LinkIndex, linkMention } from '../domain/links';
import { sanitizeDoc } from '../domain/sanitize';
import { sharedNote } from '../domain/share';
import { dateKey, longDate, isDateKey, parseKey } from '../domain/dates';
import { extractTasks, completeTask, setTaskDue, setTaskChecked } from '../domain/tasks';
import { shouldSnapshot, versionId, versionsToPrune, type Version } from '../domain/versions';
import { setLinkResolver, noteToMarkdown, splitFrontMatter } from '../domain/markdown';
import { schedule, type Grade, type CardState } from '../domain/srs';
import { cleanFocusLog, type FocusLog } from '../domain/stats';
import { noteToHtml } from '../domain/html';
import { ankiExport } from '../domain/anki';
import { checkFile, cleanMeta, kindOf, safeName, searchableText, type FileMeta } from '../domain/files';
import type { Card } from '../domain/cards';
import { syncInlineTags } from '../domain/inlineTags';
import { deriveLockKey, sealContent, openContent, newSalt, LOCK_KDF, LOCKED_TITLE, MIN_PASSCODE, type LockContent } from '../domain/lock';
import { cleanCanvas, addEdge, moveNode, resizeNode, removeNode, freeSpot, type Canvas, type CanvasNode } from '../domain/canvas';
import { cleanDefs, cleanValue, fieldsOf, withField, MAX_PROPS, type PropDef, type PropType, type PropValue } from '../domain/props';
import { cleanSavedQueries, cleanQuery, type SavedQuery, type SmartQuery } from '../domain/queries';

export const index = new SearchIndex();
/** Which notes link to which. Kept in step with every save. */
export const links = new LinkIndex();
let repo: Repo | null = null;
let deviceId = 'local';

/* ----------------------------------------------------------------- toasts */

let toastSeq = 1;
export function toast(message: string, kind: 'info' | 'success' | 'error' = 'info', action?: { label: string; run: () => void }) {
  const id = toastSeq++;
  store.set((s) => ({ toasts: [...s.toasts.slice(-2), { id, kind, message, action }] }));
  return id;
}
export function dismissToast(id: number) {
  store.set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

/* ---------------------------------------------------- write queue (F08) */

const pending = new Map<string, Note>();
let pumping = false;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;

async function pump() {
  if (pumping || !repo) return;
  pumping = true;
  try {
    while (pending.size) {
      const [id, n] = pending.entries().next().value as [string, Note];
      await repo.putNote(n);
      if (pending.get(id) === n) pending.delete(id);
    }
    attempt = 0;
    store.set({ save: 'saved', saveError: null });
  } catch (e) {
    attempt++;
    const wait = Math.min(30_000, 2000 * 2 ** (attempt - 1));
    store.set({ save: 'error', saveError: e instanceof Error ? e.message : 'Unknown storage error' });
    retryTimer = setTimeout(() => { retryTimer = null; void pump(); }, wait);
  } finally {
    pumping = false;
  }
}

export function retrySaveNow() {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  store.set({ save: 'saving' });
  void pump();
}

export function hasUnsavedWrites() { return pending.size > 0; }

function commit(n: Note) {
  links.set(n);
  store.set((s) => ({ notes: { ...s.notes, [n.id]: n }, save: 'saving' }));
  index.upsert(n);
  pending.set(n.id, n);
  void pump();
}

/** The editor calls this on the first keystroke so the header can say "Unsaved" before the debounce fires. */
export function markDirty() {
  if (store.get().save !== 'saving') store.set({ save: 'dirty' });
}

/* ------------------------------------------------------------------- init */

export async function init() {
  try {
    repo = watched(await openRepo());
    repo.setSyncOn(!!(await repo.sync.get('account'))); // before any write below, so nothing goes untracked
    startSync(); startReminders(); listenForNotificationTaps(); void closedAppReminders.state(); syncGeoWatch(); void import('./plugins').then((m) => m.startPlugins());
    // the roles we last saw, so a shared note stays read-only when the app opens offline or before the first sync
    const savedSpaces = await repo.sync.get<import('../sync/engine').SpaceRow[]>('spaces');
    if (Array.isArray(savedSpaces) && repo && (await repo.sync.get('account'))) store.set((st) => ({ sync: { ...st.sync, spaces: savedSpaces } }));
    const [notes, notebooks, prefs, dev] = await Promise.all([
      repo.allNotes(),
      repo.allNotebooks(),
      repo.getSetting<Prefs>('prefs', store.get().prefs),
      repo.getMeta<string>('deviceId'),
    ]);
    if (dev) deviceId = dev;
    else { deviceId = newId(); await repo.setMeta('deviceId', deviceId); }

    const expired = notes.filter((n) => isExpiredTrash(n, prefs.retentionDays));
    if (expired.length) { await repo.deleteNotes(expired.map((n) => n.id)); await repo.deleteVersionsForNotes(expired.map((n) => n.id)); }
    const live = notes.filter((n) => !expired.includes(n));
    prefs.versionRetentionDays = typeof prefs.versionRetentionDays === 'number' ? prefs.versionRetentionDays : 30;
    prefs.srsAlgo = prefs.srsAlgo === 'sm2' ? 'sm2' : 'fsrs';
    prefs.newPerDay = typeof prefs.newPerDay === 'number' ? prefs.newPerDay : 20;
    prefs.desiredRetention = typeof prefs.desiredRetention === 'number' ? Math.min(0.97, Math.max(0.7, prefs.desiredRetention)) : 0.9;
    prefs.focusMin = typeof prefs.focusMin === 'number' ? Math.min(180, Math.max(1, Math.round(prefs.focusMin))) : 25;
    prefs.speechOk = prefs.speechOk === true;
    prefs.breakMin = typeof prefs.breakMin === 'number' ? Math.min(60, Math.max(1, Math.round(prefs.breakMin))) : 5;

    const fileMetas = (await repo.allFileMetas()).map((m) => cleanMeta(m)).filter((m): m is FileMeta => !!m);
    index.rebuild(live, fileTextByNote(fileMetas));
    links.rebuild(live);
    const savedQueries = cleanSavedQueries(await repo.getSetting<unknown>('savedQueries', []));
    const propDefs = cleanDefs((await repo.getSetting<{ defs?: unknown }>('propdefs', {}))?.defs);
    const canvasIds = await repo.getSetting<string[]>('canvasIds', []);
    const canvases: Record<string, Canvas> = {};
    for (const cid of (Array.isArray(canvasIds) ? canvasIds : []).slice(0, 200)) { const c = cleanCanvas(await repo.getSetting<unknown>(`canvas:${cid}`, null)); if (c) canvases[c.id] = c; }
    const dbView = cleanDbView(await repo.getSetting<unknown>('dbView', null), propDefs);
    const cardList = await repo.allCardStates();
    const newToday = await repo.getSetting<{ date: string; count: number }>('newToday', { date: '', count: 0 });
    const reviewLog = await repo.allReviews();
    const focusLog = cleanFocusLog(await repo.getSetting<unknown>('focusLog', []));
    const timer = await repo.getSetting<AppStateTimer | null>('timer', null);
    store.set({
      files: Object.fromEntries(fileMetas.map((m) => [m.id, m])),
      reviewLog, focusLog, timer: timer && typeof timer.endsAt === 'number' ? timer : null,
      savedQueries, propDefs, dbView, canvases,
      cardStates: Object.fromEntries(cardList.map((s) => [s.id, s])),
      newToday,
      ready: true,
      notes: Object.fromEntries(live.map((n) => [n.id, n])),
      notebooks: Object.fromEntries(notebooks.map((b) => [b.id, b])),
      prefs: { ...store.get().prefs, ...prefs, tagStyles: cleanTagStyles(prefs.tagStyles), reading: cleanReading(prefs.reading), collapsedNotebooks: Array.isArray(prefs.collapsedNotebooks) ? prefs.collapsedNotebooks : [] },
    });
    applyTheme(prefs.theme);
    { const saved = await repo.getSetting<string | null>('locale', null); applyLocale(isLocale(saved) ? saved : guessLocale(navigator.languages ?? [navigator.language])); }
    { const saved = await repo.getSetting<number | null>('accent', null); const hue = typeof saved === 'number' && Number.isFinite(saved) ? saved : null; applyAccent(hue); store.set({ accentHue: hue }); }
    { const saved = await repo.getSetting<ThemeFile | null>('customTheme', null); if (saved) { const r = parseTheme(JSON.stringify(saved), THEME_BUILTIN); if ('theme' in r) { applyCustomTheme(r.theme); store.set({ customTheme: r.theme.name }); } } }
    void startSyncIfSignedIn();
    setLinkResolver({
      titleOf: (id) => store.get().notes[id]?.title.trim() || null,
      idOf: (title) => Object.values(store.get().notes).find((n) => n.state !== 'trashed' && n.title.trim().toLowerCase() === title.toLowerCase())?.id ?? null,
    });
    void pruneAllVersions();
    void checkStorage();
  } catch (e) {
    store.set({ ready: true, loadError: e instanceof Error ? e.message : 'Storage is unavailable.' });
  }
}

async function checkStorage() {
  try {
    if (navigator.storage?.persisted) {
      const p = await navigator.storage.persisted();
      store.set({ persisted: p });
    }
    if (navigator.storage?.estimate) {
      const { usage = 0, quota = 0 } = await navigator.storage.estimate();
      if (quota && usage / quota > 0.8) store.set({ storageWarning: 'This device is running low on storage space for Notecary. Download a backup and clear some space.' });
    }
  } catch { /* storage API unavailable: nothing to report */ }
}

export async function requestPersistence() {
  try {
    const ok = (await navigator.storage?.persist?.()) ?? false;
    store.set({ persisted: ok });
    toast(ok ? 'Your notes are now protected from automatic clean-up.' : "This browser didn't grant persistent storage. Installing the app or downloading backups helps.", ok ? 'success' : 'info');
  } catch { toast("Couldn't change storage protection on this browser.", 'error'); }
}

/* ------------------------------------------------------------------ theme */

/** Applies a custom accent hue (null = the original violet). Kept in localStorage too so the colour is right from the first paint. */
export function applyAccent(hue: number | null) {
  let el = document.getElementById('accent-style') as HTMLStyleElement | null;
  const css = accentCss(hue);
  if (!css) { el?.remove(); } else { if (!el) { el = document.createElement('style'); el.id = 'accent-style'; document.head.appendChild(el); } el.textContent = css; }
  try { if (hue === null) localStorage.removeItem('marginalia-accent'); else localStorage.setItem('marginalia-accent', String(hue)); } catch { /* private mode */ }
}
/** J07: applies an imported colour set after the accent, so it wins where both set the same colour. */
export function applyCustomTheme(t: ThemeFile | null) {
  let el = document.getElementById('custom-theme') as HTMLStyleElement | null; const css = themeCss(t);
  if (!css) el?.remove(); else { if (!el) { el = document.createElement('style'); el.id = 'custom-theme'; document.head.appendChild(el); } el.textContent = css; }
}
export async function importThemeFile(file: File): Promise<string | null> {
  if (file.size > 20_000) return 'That file is too large for a theme.';
  const r = parseTheme(await file.text(), THEME_BUILTIN); if ('error' in r) return r.error;
  applyCustomTheme(r.theme); void repo?.setSetting('customTheme', r.theme); store.set({ customTheme: r.theme.name }); toast(`Theme “${r.theme.name}” applied`, 'success'); return null;
}
export function resetCustomTheme() { applyCustomTheme(null); void repo?.setSetting('customTheme', null); store.set({ customTheme: null }); }
export function downloadThemeTemplate() {
  const t: ThemeFile = { marginaliaTheme: 1, name: 'My theme', light: { accent: THEME_BUILTIN.light.accent, 'accent-soft': THEME_BUILTIN.light['accent-soft'], paper: THEME_BUILTIN.light.paper }, dark: { accent: THEME_BUILTIN.dark.accent, paper: THEME_BUILTIN.dark.paper } };
  download('notecary-theme.json', JSON.stringify(t, null, 2), 'application/json');
}
export function setAccent(hue: number | null) { applyAccent(hue); void repo?.setSetting('accent', hue); store.set({ accentHue: hue }); }
/** Sets the interface language, the page language and the reading direction (right to left for Arabic). */
export function applyLocale(id: LocaleId) {
  setLocaleId(id); const info = localeInfo(id); const root = document.documentElement;
  root.setAttribute('lang', info.tag); root.setAttribute('dir', info.dir);
  try { localStorage.setItem('marginalia-locale', id); } catch { /* private mode */ }
  store.set({ locale: id });
}
export function setLocale(id: LocaleId) { applyLocale(id); void repo?.setSetting('locale', id); }
export function applyTheme(t: Theme) {
  const root = document.documentElement;
  if (t === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', t);
  try { localStorage.setItem('marginalia-theme', t); } catch { /* private mode */ }
}

async function savePrefs(p: Partial<Prefs>) {
  const next = { ...store.get().prefs, ...p };
  store.set({ prefs: next });
  try { await repo?.setSetting('prefs', next); } catch { toast("Couldn't save that setting.", 'error'); }
}

/** H05: which workspace the sidebar and list show: 'all', 'mine' or a shared notebook's space id. */
export const setWorkspace = (w: string) => void savePrefs({ workspace: w === 'all' ? undefined : w });
export const setWebEmbeds = (on: boolean) => void savePrefs({ webEmbeds: on });
export function setTheme(t: Theme) { applyTheme(t); void savePrefs({ theme: t }); }
export function setRetention(days: number) { void savePrefs({ retentionDays: days }); }
export function setListView(v: ListView) { void savePrefs({ listView: v }); }

export function cleanReading(raw: unknown): Reading {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Reading>;
  const size = Number(r.size);
  return {
    font: r.font === 'sans' || r.font === 'mono' ? r.font : 'serif',
    size: Number.isFinite(size) ? Math.min(24, Math.max(14, Math.round(size))) : DEFAULT_READING.size,
    width: r.width === 'narrow' || r.width === 'wide' ? r.width : 'medium',
    spacing: r.spacing === 'tight' || r.spacing === 'relaxed' ? r.spacing : 'normal',
  };
}
export function setReading(p: Partial<Reading>) { void savePrefs({ reading: cleanReading({ ...store.get().prefs.reading, ...p }) }); }
export function resetReading() { void savePrefs({ reading: DEFAULT_READING }); }
export function toggleFocus(on = !store.get().focusMode) { store.set({ focusMode: on }); }
export function toggleOutline(on = !store.get().outlineOpen) { store.set({ outlineOpen: on }); }
/** Editor-level commands that palette entries and keys can trigger without importing the editor. */
export const editorCommand = (name: 'find' | 'outline' | 'insert' | 'footnote' | 'image' | 'photo' | 'file' | 'record' | 'record-stop' | 'record-plain' | 'sketch' | 'scan' | 'embed' | 'query' | 'dictate') => window.dispatchEvent(new CustomEvent('marginalia:editor', { detail: name }));
export function toggleNotebookCollapsed(id: string) {
  const cur = store.get().prefs.collapsedNotebooks;
  void savePrefs({ collapsedNotebooks: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] });
}
export function setTagStyle(path: string, style: TagStyle | null) {
  const next = { ...store.get().prefs.tagStyles };
  if (style && (style.color || style.icon)) next[path] = style; else delete next[path];
  void savePrefs({ tagStyles: next });
}

/* -------------------------------------------------------------- note colour */

export function setNoteColor(ids: string[], color: string | null) {
  if (color !== null && !isSwatchId(color)) return;
  ids.forEach((id) => patchMeta(id, { color }));
}

/* ------------------------------------------------------------- bulk actions */

export function clearSelection() { store.set({ selection: [], selectAnchor: null }); }
export function toggleSelected(id: string) {
  store.set((s) => ({ selection: s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id], selectAnchor: id }));
}
/** Ticks every note between the anchor and `id` (inclusive) in list order. */
export function selectRange(id: string, orderedIds: string[]) {
  const { selectAnchor, selection } = store.get();
  const a = selectAnchor ? orderedIds.indexOf(selectAnchor) : -1;
  const b = orderedIds.indexOf(id);
  if (a < 0 || b < 0) { toggleSelected(id); return; }
  const [lo, hi] = a < b ? [a, b] : [b, a];
  store.set({ selection: [...new Set([...selection, ...orderedIds.slice(lo, hi + 1)])] });
}
export function selectAll(ids: string[]) { store.set({ selection: [...ids] }); }

function undoable(ids: string[], patch: Partial<Note>, message: string) {
  const before = ids.map((id) => store.get().notes[id]).filter(Boolean) as Note[];
  if (!before.length) return;
  before.forEach((n) => commit(touch(n, patch)));
  clearSelection();
  const r = store.get().route;
  if (r.noteId && ids.includes(r.noteId)) closeNote();
  toast(message, 'success', { label: 'Undo', run: () => before.forEach((n) => { const cur = store.get().notes[n.id]; if (cur) commit(touch(cur, { state: n.state, trashedAt: n.trashedAt, pinned: n.pinned, notebookId: n.notebookId, tags: n.tags })); }) });
}
const plural = (n: number) => `${n} note${n === 1 ? '' : 's'}`;
export const bulkArchive = (ids: string[]) => undoable(ids, { state: 'archived', trashedAt: null }, `${plural(ids.length)} archived`);
export const bulkTrash = (ids: string[]) => undoable(ids, { state: 'trashed', trashedAt: Date.now(), pinned: false }, `${plural(ids.length)} moved to Trash`);
export const bulkMove = (ids: string[], notebookId: string | null) => undoable(ids, { notebookId }, `${plural(ids.length)} moved`);
export function bulkPin(ids: string[], pinned: boolean) { ids.forEach((id) => patchMeta(id, { pinned })); clearSelection(); }
/** C03: rename or merge a tag (and the tags under it) in every note; deleting removes it from every note. */
export function renameTag(from: string, to: string): number {
  let n = 0;
  for (const note of Object.values(store.get().notes)) {
    const next = renameTagIn(note.tags, from, to);
    if (next.join('\n') !== note.tags.join('\n')) { patchMeta(note.id, { tags: next }); n++; }
  }
  const dest = normalizeTag(to);
  if (dest && store.get().prefs.tagStyles[from] && !store.get().prefs.tagStyles[dest]) { const ts = { ...store.get().prefs.tagStyles, [dest]: store.get().prefs.tagStyles[from] }; delete ts[from]; void savePrefs({ tagStyles: ts }); }
  toast(n ? `Tag changed on ${plural(n)}` : 'No notes use that tag', n ? 'success' : 'info');
  return n;
}
export function deleteTag(path: string): number {
  let n = 0;
  for (const note of Object.values(store.get().notes)) {
    const next = removeTagIn(note.tags, path);
    if (next.length !== note.tags.length) { patchMeta(note.id, { tags: next }); n++; }
  }
  toast(`Tag removed from ${plural(n)}`, 'success');
  return n;
}
export function bulkAddTags(ids: string[], tags: string[]) {
  const add = normalizeTags(tags);
  ids.forEach((id) => { const n = store.get().notes[id]; if (n) patchMeta(id, { tags: normalizeTags([...n.tags, ...add]) }); });
  clearSelection();
  toast(`Tagged ${plural(ids.length)}`, 'success');
}

/* --------------------------------------------------------------- navigation */

export function go(hash: string) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}
export function goView(view: View, noteId: string | null = null) { go(routeHref(view, noteId)); }
export function openNote(id: string) { goView(store.get().route.view, id); }
/** C08: open a note and bring one paragraph into view, flashing it so the eye finds it. */
export function gotoBlock(noteId: string, blockId: string) {
  if (store.get().route.noteId !== noteId) openNote(noteId);
  let tries = 0;
  const seek = () => {
    const el = document.querySelector<HTMLElement>(`.prose [data-bid="${CSS.escape(blockId)}"]`);
    if (el) { el.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); el.classList.add('block-flash'); setTimeout(() => el.classList.remove('block-flash'), 1800); return; }
    if (++tries < 20) setTimeout(seek, 100); else toast('That paragraph is no longer in the note', 'info');
  };
  setTimeout(seek, 80);
}
export function closeNote() {
  const r = store.get().route;
  goView(r.view, null);
}

/* ------------------------------------------------------------------- notes */

export function newNote(opts: { templateId?: string; notebookId?: string | null; tags?: string[] } = {}) {
  const { route } = store.get();
  const tpl = TEMPLATES.find((t) => t.id === opts.templateId) ?? TEMPLATES[0];
  const { doc } = markdownToDoc(tpl.markdown);
  let notebookId = opts.notebookId;
  const tags = [...(opts.tags ?? []), ...tpl.tags];
  if (notebookId === undefined) notebookId = route.view.kind === 'notebook' ? route.view.id : null;
  if (route.view.kind === 'tag') tags.push(route.view.path);
  const n = createNote({ title: tpl.title, doc, notebookId, tags, deviceId });
  commit(n);
  const v = route.view.kind === 'search' || route.view.kind === 'trash' || route.view.kind === 'archive' || route.view.kind === 'library' ? { kind: 'all' as const } : route.view;
  goView(v, n.id);
  return n;
}

function touch(n: Note, patch: Partial<Note>): Note {
  return { ...n, ...patch, updatedAt: Date.now(), rev: n.rev + 1, deviceId };
}

export function editNote(id: string, patch: { title?: string; doc?: PMNode }) {
  const n = store.get().notes[id];
  if (!n) return;
  if (n.lock) { editLocked(n, patch); return; }
  const next: Partial<Note> = {};
  if (patch.title !== undefined) next.title = patch.title.slice(0, 300);
  if (patch.doc) {
    next.doc = patch.doc; next.text = docToText(patch.doc);
    const s = syncInlineTags({ doc: patch.doc, tags: n.tags, properties: n.properties });
    next.tags = s.tags; next.properties = s.properties;
  }
  try { validateNote({ ...n, ...next }); } catch (e) {
    store.set({ save: 'error', saveError: e instanceof Error ? e.message : 'Invalid note' });
    return;
  }
  void snapshotBefore(n);
  commit(touch(n, next));
}

function patchMeta(id: string, patch: Partial<Note>) {
  const n = store.get().notes[id];
  if (n) commit(touch(n, patch));
}

export const setOutlinerMode = (id: string, on: boolean) => { const n = store.get().notes[id]; if (n) commit(touch(n, { properties: { ...n.properties, outliner: on } })); };
export const togglePin = (id: string) => patchMeta(id, { pinned: !store.get().notes[id]?.pinned });
export const toggleFavorite = (id: string) => patchMeta(id, { favorite: !store.get().notes[id]?.favorite });
export const setTags = (id: string, tags: string[]) => patchMeta(id, { tags: normalizeTags(tags) });
export const moveToNotebook = (id: string, notebookId: string | null) => patchMeta(id, { notebookId });

function leaveIfCurrent(id: string) {
  if (store.get().route.noteId === id) closeNote();
}

export function archiveNote(id: string) {
  const prev = store.get().notes[id]?.state;
  if (!prev) return;
  patchMeta(id, { state: 'archived', trashedAt: null });
  leaveIfCurrent(id);
  toast('Moved to Archive', 'success', { label: 'Undo', run: () => patchMeta(id, { state: prev }) });
}
export function unarchiveNote(id: string) {
  patchMeta(id, { state: 'active' });
  toast('Moved back to your notes', 'success');
}
/** Turns off the public link of a note, if this device made one. Quiet when offline: the link is listed in Settings to turn off later. */
function dropLinkQuietly(noteId: string) {
  void (async () => {
    try { if (await shareOf(noteId)) await sharing.stop(noteId); }
    catch { toast('This note has a public link that could not be turned off right now. Turn it off from the Share dialog of any note.', 'error'); }
  })();
}
export function trashNote(id: string) {
  const prev = store.get().notes[id]?.state;
  if (!prev) return;
  dropLinkQuietly(id);
  patchMeta(id, { state: 'trashed', trashedAt: Date.now(), pinned: false });
  leaveIfCurrent(id);
  const days = store.get().prefs.retentionDays;
  toast(`Moved to Trash. It will be deleted after ${days} days.`, 'success', { label: 'Undo', run: () => patchMeta(id, { state: prev, trashedAt: null }) });
}
export function restoreNote(id: string) {
  patchMeta(id, { state: 'active', trashedAt: null });
  leaveIfCurrent(id);
  toast('Note restored', 'success');
}

export async function deleteForever(ids: string[]) {
  if (!repo) return;
  try {
    for (const id of ids) { pending.delete(id); dropLinkQuietly(id); }
    await repo.deleteNotes(ids);
    await repo.deleteVersionsForNotes(ids);
    await repo.deleteCardStatesForNotes(ids);
    await repo.deleteReviewsForNotes(ids);
    await repo.deleteFilesForNotes(ids);
    store.set((s) => ({ files: Object.fromEntries(Object.entries(s.files).filter(([, f]) => !ids.includes(f.noteId))) }));
    store.set((s) => ({ cardStates: Object.fromEntries(Object.entries(s.cardStates).filter(([k]) => !ids.some((id) => k.startsWith(`${id}:`)))), reviewLog: s.reviewLog.filter((r) => !ids.some((id) => r.cardId.startsWith(`${id}:`))) }));
    ids.forEach((id) => { index.remove(id); links.remove(id); });
    store.set((s) => {
      const notes = { ...s.notes };
      ids.forEach((id) => delete notes[id]);
      return { notes };
    });
    if (ids.includes(store.get().route.noteId ?? '')) closeNote();
    toast(ids.length === 1 ? 'Note deleted permanently' : `${ids.length} notes deleted permanently`, 'success');
  } catch {
    toast("Couldn't delete that. Nothing was removed; try again.", 'error');
  }
}

export function confirmDeleteForever(ids: string[]) {
  store.set({
    dialog: {
      kind: 'confirm', title: ids.length === 1 ? 'Delete this note forever?' : `Delete ${ids.length} notes forever?`,
      body: "This can't be undone. Consider downloading a backup first if you aren't sure.", confirmLabel: 'Delete forever', danger: true,
      run: () => void deleteForever(ids),
    },
  });
}

export function emptyTrash() {
  const ids = Object.values(store.get().notes).filter((n) => n.state === 'trashed').map((n) => n.id);
  if (ids.length) confirmDeleteForever(ids);
}

export function duplicate(id: string) {
  const n = store.get().notes[id];
  if (!n) return;
  const copy = duplicateNote(n, deviceId);
  commit(copy);
  openNote(copy.id);
  toast('Duplicated', 'success');
}

/* --------------------------------------------------------------- notebooks */

export function saveNotebook(id: string | null, name: string, hue: number, parentId?: string | null) {
  const clean = name.trim().slice(0, 80);
  if (!clean || !repo) return false;
  const now = Date.now();
  const existing = id ? store.get().notebooks[id] : null;
  const all = Object.values(store.get().notebooks);
  let parent = parentId === undefined ? (existing?.parentId ?? null) : parentId;
  if (existing && parent !== existing.parentId) {
    const check = canMoveNotebook(existing.id, parent, all);
    if (!check.ok) { toast(check.reason, 'error'); return false; }
  } else if (!existing && parent && depthOf(parent, all) >= MAX_NOTEBOOK_DEPTH) {
    toast(`Notebooks can be nested ${MAX_NOTEBOOK_DEPTH} levels deep at most.`, 'error'); return false;
  }
  if (parent && !store.get().notebooks[parent]) parent = null;
  const nb: Notebook = existing
    ? { ...existing, name: clean, hue, parentId: parent, updatedAt: now }
    : { id: newId(), name: clean, emoji: null, hue, parentId: parent, sort: Object.keys(store.get().notebooks).length, examDate: null, createdAt: now, updatedAt: now, state: 'active' };
  // H05: a notebook made or moved inside a shared notebook is shared with it, so its notes follow the same people
  const pSpace = parent ? store.get().notebooks[parent]?.spaceId : undefined;
  if (pSpace && nb.spaceId !== pSpace) {
    const role = store.get().sync.spaces.find((x) => x.id === pSpace)?.role;
    if (role === 'view') { toast('You can only read this shared notebook, so you cannot add notebooks to it.', 'error'); return existing?.id ?? ''; }
    nb.spaceId = pSpace;
    if (existing) void adoptScope([nb.id], pSpace);
  }
  store.set((s) => ({ notebooks: { ...s.notebooks, [nb.id]: nb } }));
  repo.putNotebook(nb).catch(() => toast("Couldn't save the notebook. Try again.", 'error'));
  return nb.id;
}

/** Makes these notebooks (and their notes) part of a shared space, so they sync to the people who have it. */
async function adoptScope(ids: string[], spaceId: string) {
  if (!repo) return;
  for (const id of ids) {
    const nb = store.get().notebooks[id]; if (!nb) continue;
    if (nb.spaceId !== spaceId) await repo.putNotebook({ ...nb, spaceId, updatedAt: Date.now() });
    await repo.sync.dirtyForce('notebooks', id);
    for (const n of Object.values(store.get().notes)) if (n.notebookId === id) { await repo.sync.dirtyForce('notes', n.id); for (const f of Object.values(store.get().files)) if (f.noteId === n.id) await repo.sync.dirtyForce('files', f.id); }
  }
  await reloadFromStorage();
}
export function deleteNotebook(id: string) {
  const nb = store.get().notebooks[id];
  if (!nb || !repo) return;
  if (nb.spaceId) { toast('This notebook is shared. Stop sharing it (or leave it) first, from its menu.', 'error'); return; }
  const affected = Object.values(store.get().notes).filter((n) => n.notebookId === id);
  affected.forEach((n) => commit(touch(n, { notebookId: nb.parentId })));
  // Sub-notebooks move up one level; nothing inside is lost.
  const children = Object.values(store.get().notebooks).filter((b) => b.parentId === id).map((b) => ({ ...b, parentId: nb.parentId, updatedAt: Date.now() }));
  store.set((s) => {
    const notebooks = { ...s.notebooks };
    delete notebooks[id];
    children.forEach((c) => { notebooks[c.id] = c; });
    return { notebooks };
  });
  repo.putNotebooks(children).catch(() => toast("Couldn't update the sub-notebooks. Try again.", 'error'));
  repo.deleteNotebook(id).catch(() => toast("Couldn't remove the notebook. Try again.", 'error'));
  if (store.get().route.view.kind === 'notebook') goView({ kind: 'all' });
  toast(`Notebook deleted. ${affected.length} note${affected.length === 1 ? '' : 's'} moved to ${nb.parentId && store.get().notebooks[nb.parentId] ? `“${store.get().notebooks[nb.parentId].name}”` : 'Inbox'}.`, 'success');
}

/* -------------------------------------------------------------- onboarding */

export async function startWithSamples() {
  if (!repo) return;
  const { notes, notebooks } = buildSample(deviceId);
  try {
    await repo.putNotebooks(notebooks);
    await repo.putNotes(notes);
    await repo.setMeta('sampleNotebooks', notebooks.map((b) => b.id));
    notes.forEach((n) => index.upsert(n));
    store.set((s) => ({
      notes: { ...s.notes, ...Object.fromEntries(notes.map((n) => [n.id, n])) },
      notebooks: { ...s.notebooks, ...Object.fromEntries(notebooks.map((b) => [b.id, b])) },
    }));
    await savePrefs({ welcomeDone: true });
    const welcome = notes.find((n) => n.title === 'Welcome to Notecary');
    if (welcome) openNote(welcome.id);
  } catch {
    toast("Couldn't add the sample notes. Your storage may be full or blocked.", 'error');
  }
}

export async function startBlank() { await savePrefs({ welcomeDone: true }); }

export async function removeSamples() {
  if (!repo) return;
  const all = Object.values(store.get().notes);
  const ids = all.filter((n) => n.properties.sample === true).map((n) => n.id);
  const bookIds = (await repo.getMeta<string[]>('sampleNotebooks')) ?? [];
  const keep = new Set(all.filter((n) => !ids.includes(n.id)).map((n) => n.notebookId));
  const removable = bookIds.filter((b) => !keep.has(b));
  await deleteForever(ids);
  for (const b of removable) { await repo.deleteNotebook(b); }
  store.set((s) => {
    const notebooks = { ...s.notebooks };
    removable.forEach((b) => delete notebooks[b]);
    return { notebooks };
  });
  await repo.setMeta('sampleNotebooks', []);
}

/* ---------------------------------------------------------- import/export */

export function safeFileName(s: string, ext: string) {
  const base = s.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim().slice(0, 80) || 'Untitled';
  return `${base}.${ext}`;
}

export function download(name: string, content: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function exportNoteMarkdown(id: string) {
  const n = store.get().notes[id];
  if (!n) return;
  const props = store.get().propDefs.flatMap((d): [string, string | number | boolean | string[]][] => { const v = fieldsOf(n)[d.id]; return v === undefined ? [] : [[d.name, v]]; });
  download(safeFileName(n.title || n.text.split('\n')[0] || 'Untitled', 'md'), noteToMarkdown(n, props), 'text/markdown');
}

const MAX_BACKUP_FILE_BYTES = 200 * 1024 * 1024;
const blobToBase64 = async (b: Blob) => { const u = await blobToDataUrl(b); return u.slice(u.indexOf(',') + 1); };

export async function exportBackup() {
  const s = store.get();
  const metas = Object.values(s.files).filter((m) => s.notes[m.noteId]);
  const total = metas.reduce((t, m) => t + m.size, 0);
  const withFiles = total <= MAX_BACKUP_FILE_BYTES;
  const files: BackupFile[] = [];
  if (withFiles) for (const m of metas) { const blob = await fileBlob(m.id); if (blob) files.push({ ...m, data: await blobToBase64(blob) }); }
  const b = makeBackup(Object.values(s.notes), Object.values(s.notebooks), Date.now(), s.savedQueries, Object.values(s.cardStates), { reviewLog: s.reviewLog, focusLog: s.focusLog, files, propDefs: s.propDefs, canvases: Object.values(s.canvases) });
  const stamp = new Date().toISOString().slice(0, 10);
  download(`Notecary backup ${stamp}.json`, JSON.stringify(b), 'application/json');
  toast(`Backup downloaded (${b.notes.length} notes${files.length ? `, ${files.length} file${files.length === 1 ? '' : 's'}` : ''}). It is not encrypted, so keep it somewhere private.${!withFiles && metas.length ? ' Your pictures and files total over 200 MB, so they were left out of this backup.' : ''}`, withFiles || !metas.length ? 'success' : 'info');
}

const MAX_IMPORT_BYTES = 2_000_000;

/** G14: a .bib file becomes one note per entry, tagged "reference", with the citation written out in the chosen style. */
export async function importBibtexFile(file: File, style: CiteStyle): Promise<number> {
  if (file.size > MAX_IMPORT_BYTES) { toast('That file is larger than 2 MB', 'error'); return 0; }
  const entries = parseBibtex(await file.text());
  if (!entries.length) { toast('No references were found in that file', 'error'); return 0; }
  for (const e of entries) {
    const line = formatCitation(e, style);
    const { title, doc } = markdownToDoc(`${line}\n\nKey: ${e.key} (${e.kind})`, (e.title || e.key).slice(0, 120));
    commit(createNote({ title, doc, deviceId, notebookId: null, tags: ['reference'], properties: {} }));
  }
  toast(`Imported ${entries.length} reference${entries.length === 1 ? '' : 's'} into your Inbox, tagged reference`, 'success');
  return entries.length;
}
export async function importMarkdownFiles(files: File[]) {
  let ok = 0;
  const problems: string[] = [];
  for (const f of files) {
    if (f.size > MAX_IMPORT_BYTES) { problems.push(`${f.name} is larger than 2 MB`); continue; }
    if (!/\.(md|markdown|txt)$/i.test(f.name)) { problems.push(`${f.name} isn't a Markdown or text file`); continue; }
    try {
      const raw = await f.text(); const fm = splitFrontMatter(raw);
      const { title, doc } = markdownToDoc(fm.rest, f.name.replace(/\.[^.]+$/, ''));
      const fields = await fieldsFromImport(fm.pairs);
      commit(createNote({ title, doc, deviceId, notebookId: null, tags: [], properties: Object.keys(fields).length ? { fields } : {} }));
      ok++;
    } catch { problems.push(`${f.name} couldn't be read`); }
  }
  if (ok) toast(`Imported ${ok} note${ok === 1 ? '' : 's'} into your Inbox${problems.length ? `. Skipped: ${problems.join('; ')}` : ''}`, problems.length ? 'info' : 'success');
  else toast(problems.length ? `Nothing imported. ${problems.join('; ')}` : 'No files were chosen.', 'error');
  return ok;
}

export async function restoreBackupFile(file: File) {
  if (!repo) return;
  try {
    if (file.size > 400_000_000) throw new Error('That file is too large to be a backup.');
    const incoming = parseBackup(await file.text());
    const s = store.get();
    const plan = planRestore(Object.values(s.notes), Object.values(s.notebooks), incoming);
    for (const c of incoming.canvases ?? []) { const have = store.get().canvases[c.id]; if (!have || have.updatedAt < c.updatedAt) { store.set((st) => ({ canvases: { ...st.canvases, [c.id]: c } })); await writeCanvas(c, c.id); } }
    // Property definitions: add the ones we lack; a definition with the same name and type as ours is the same property, so its values move to our id.
    if (incoming.propDefs?.length) {
      const mine = [...store.get().propDefs]; const remap = new Map<string, string>(); let added = false;
      for (const d of incoming.propDefs) {
        const byId = mine.find((m) => m.id === d.id); if (byId) continue;
        const byName = mine.find((m) => m.name.toLowerCase() === d.name.toLowerCase());
        if (byName) { if (byName.type === d.type) remap.set(d.id, byName.id); continue; }
        mine.push(d); added = true;
      }
      if (added) await persistDefs(mine);
      if (remap.size) plan.notes = plan.notes.map((n) => { const f = n.properties?.fields as Record<string, unknown> | undefined; if (!f) return n; const nf: Record<string, unknown> = {}; for (const [k, v] of Object.entries(f)) nf[remap.get(k) ?? k] = v; return { ...n, properties: { ...n.properties, fields: nf } }; });
    }
    await repo.putNotebooks(plan.notebooks);
    await repo.putNotes(plan.notes);
    plan.notes.forEach((n) => { index.upsert(n); links.set(n); });
    const mine = store.get().cardStates;
    const newer = (incoming.cardStates ?? []).filter((c) => !mine[c.id] || mine[c.id].last < c.last);
    if (newer.length) { await repo.putCardStates(newer); store.set((st) => ({ cardStates: { ...st.cardStates, ...Object.fromEntries(newer.map((c) => [c.id, c])) } })); }
    const haveLog = new Set(store.get().reviewLog.map((r) => r.id));
    const moreLog = (incoming.reviewLog ?? []).filter((r) => !haveLog.has(r.id));
    if (moreLog.length) { await repo.addReviews(moreLog); store.set((st) => ({ reviewLog: [...st.reviewLog, ...moreLog] })); }
    const haveFocus = new Set(store.get().focusLog.map((r) => r.at));
    const moreFocus = (incoming.focusLog ?? []).filter((r) => !haveFocus.has(r.at));
    if (moreFocus.length) { const all = [...store.get().focusLog, ...moreFocus].sort((x, y) => x.at - y.at); store.set({ focusLog: all }); await repo.setSetting('focusLog', all); }
    let restoredFiles = 0;
    // A file is restored when its note is here already or is arriving in this same backup.
    const noteIds = new Set([...Object.keys(store.get().notes), ...incoming.notes.map((n) => n.id)]);
    for (const f of incoming.files ?? []) {
      if (store.get().files[f.id] || !noteIds.has(f.noteId)) continue;
      const bin = atob(f.data); const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const { data: _d, ...meta } = f; void _d;
      if (bytes.length !== meta.size) continue;
      await repo.putFile({ ...meta, blob: new Blob([bytes], { type: meta.mime }) });
      store.set((st) => ({ files: { ...st.files, [meta.id]: meta } }));
      refreshFileText(meta.noteId);
      restoredFiles++;
    }
    const have = new Set(s.savedQueries.map((q) => q.id));
    const addedQueries = (incoming.savedQueries ?? []).filter((q) => !have.has(q.id));
    if (addedQueries.length) await persistQueries([...s.savedQueries, ...addedQueries]);
    store.set((st) => ({
      notes: { ...st.notes, ...Object.fromEntries(plan.notes.map((n) => [n.id, n])) },
      notebooks: { ...st.notebooks, ...Object.fromEntries(plan.notebooks.map((b) => [b.id, b])) },
    }));
    toast(`Restored ${plan.notes.length} note${plan.notes.length === 1 ? '' : 's'}${restoredFiles ? ` and ${restoredFiles} file${restoredFiles === 1 ? '' : 's'}` : ''}${plan.skipped ? `. ${plan.skipped} already here and as new or newer, so left alone` : ''}.`, 'success');
  } catch (e) {
    toast(e instanceof Error ? e.message : "Couldn't restore that file.", 'error');
  }
}

/* ------------------------------------------------------- version history */

const lastTaken = new Map<string, number | null>();

/** Keeps the content a note had before the current burst of editing, at most once per five minutes. */
async function snapshotBefore(n: Note, force = false) {
  if (n.lock) return; // a locked note keeps no readable history
  if (!repo || n.state === 'trashed' || !n.text.trim()) return; // a title alone is not worth keeping
  const now = Date.now();
  let last = lastTaken.get(n.id);
  if (last === undefined) { lastTaken.set(n.id, now); last = await repo.latestVersionAt(n.id).catch(() => null); }
  if (!force && !shouldSnapshot(last, now)) { lastTaken.set(n.id, last); return; }
  lastTaken.set(n.id, now);
  try {
    await repo.putVersion({ id: versionId(n.id, now), noteId: n.id, savedAt: now, title: n.title, text: n.text, doc: n.doc });
    await pruneNote(n.id);
  } catch { /* history is a convenience: never block editing */ }
}

async function pruneNote(noteId: string) {
  if (!repo) return;
  const days = store.get().prefs.versionRetentionDays;
  const list = await repo.versionsFor(noteId);
  const gone = versionsToPrune(list, Date.now(), days);
  if (gone.length) await repo.deleteVersions(gone);
}

export async function pruneAllVersions() {
  if (!repo) return;
  try {
    const gone = versionsToPrune(await repo.versionSummary(), Date.now(), store.get().prefs.versionRetentionDays);
    if (gone.length) await repo.deleteVersions(gone);
  } catch { /* try again next start */ }
}

export const loadVersions = async (noteId: string): Promise<Version[]> => (repo ? repo.versionsFor(noteId) : []);
export async function versionStats(): Promise<{ count: number; bytes: number }> {
  if (!repo) return { count: 0, bytes: 0 };
  const s = await repo.versionSummary();
  return { count: s.length, bytes: s.reduce((a, v) => a + v.bytes, 0) };
}
/* ------------------------------------------------ flashcards and review */

export function newCardsLeftToday(): number {
  const s = store.get();
  const today = dateKey();
  const used = s.newToday.date === today ? s.newToday.count : 0;
  return Math.max(0, s.prefs.newPerDay - used);
}

/** Records an answer: the scheduler decides when the card is next due. */
export function gradeCard(card: Card, g: Grade): CardState {
  const s = store.get();
  const prev = s.cardStates[card.id] ?? null;
  const next = schedule(s.prefs.srsAlgo, prev, g, Date.now(), card.id, s.prefs.desiredRetention);
  const wasNew = !prev || prev.reps === 0;
  const today = dateKey();
  const newToday = wasNew ? { date: today, count: (s.newToday.date === today ? s.newToday.count : 0) + 1 } : s.newToday;
  store.set({ cardStates: { ...s.cardStates, [card.id]: next }, newToday });
  void repo?.putCardState(next).catch(() => toast("Couldn't save that answer. Your progress may not be kept.", 'error'));
  if (wasNew) void repo?.setSetting('newToday', newToday);
  const entry = { id: newId(), cardId: card.id, at: Date.now(), grade: g };
  store.set((st) => ({ reviewLog: [...st.reviewLog, entry] }));
  void repo?.addReview(entry).catch(() => { /* statistics are a convenience; the card itself was saved above */ });
  return next;
}
export const setSrsAlgo = (algo: 'fsrs' | 'sm2') => void savePrefs({ srsAlgo: algo });
export const setSpeechOk = (on: boolean) => void savePrefs({ speechOk: on });
export const toggleLecture = (on = !store.get().lecture) => store.set({ lecture: on });
export const setNewPerDay = (n: number) => void savePrefs({ newPerDay: Math.max(0, Math.min(200, Math.round(n) || 0)) });
export const setDesiredRetention = (r: number) => void savePrefs({ desiredRetention: Math.min(0.97, Math.max(0.7, r)) });

/* ------------------------------------------------------ HTML export, print */

const blobToDataUrl = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(b); });
/** The note as a standalone page. Pictures are embedded, so the page is one file. */
async function noteHtml(id: string): Promise<string | null> {
  const n = store.get().notes[id];
  if (!n) return null;
  const images: Record<string, string> = {};
  const want: string[] = [];
  const walk = (x: PMNode) => { if (x.type === 'image' && typeof x.attrs?.fileId === 'string') want.push(x.attrs.fileId); (x.content ?? []).forEach(walk); };
  walk(n.doc);
  for (const fid of new Set(want)) { const b = await fileBlob(fid); if (b) images[fid] = await blobToDataUrl(b); }
  return noteToHtml(n, { titleOf: (nid) => store.get().notes[nid]?.title.trim() || null, imageSrc: (fid) => images[fid] ?? null, fileName: (fid) => store.get().files[fid]?.name ?? null });
}
export async function exportNoteHtml(id: string) {
  const n = store.get().notes[id]; const html = await noteHtml(id);
  if (n && html) download(safeFileName(n.title || n.text.split('\n')[0] || 'Untitled', 'html'), html, 'text/html');
}
/** Prints through a hidden frame holding the exported page, so the app's own screen is not printed. */
export async function printNote(id: string) {
  const html = await noteHtml(id);
  if (!html) return;
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.title = 'Print preview';
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  frame.srcdoc = html;
  let cleaned = false;
  const clean = () => { if (!cleaned) { cleaned = true; frame.remove(); } };
  frame.onload = () => {
    const w = frame.contentWindow;
    if (!w) { clean(); return; }
    w.addEventListener('afterprint', clean);
    try { w.focus(); w.print(); } catch { toast("Couldn't open the print dialog. Download as HTML and print that instead.", 'error'); clean(); }
    setTimeout(clean, 120_000);
  };
  document.body.appendChild(frame);
}

export function setVersionRetention(days: number) { void savePrefs({ versionRetentionDays: days }).then(() => pruneAllVersions()); }

export async function restoreVersion(noteId: string, v: Version) {
  const n = store.get().notes[noteId];
  if (!n || n.state === 'trashed') return;
  await snapshotBefore(n, true); // so the restore itself can be undone
  editNote(noteId, { title: v.title, doc: sanitizeDoc(v.doc as PMNode) });
  store.set((s) => ({ editorEpoch: s.editorEpoch + 1 }));
  toast('Version restored. The text from just before is kept in history.', 'success');
}

/* --------------------------------------------------------- daily notes, tasks */

export function openDay(key: string = dateKey()) {
  const found = Object.values(store.get().notes).find((n) => n.state !== 'trashed' && n.properties.daily === key);
  const view = store.get().route.view;
  const v = view.kind === 'search' || view.kind === 'trash' || view.kind === 'archive' || view.kind === 'library' ? ({ kind: 'all' } as View) : view;
  if (found) { goView(v, found.id); return found; }
  const n = createNote({ title: longDate(key), deviceId, notebookId: null, properties: { daily: key } });
  commit(n);
  goView(v, n.id);
  return n;
}
export const openToday = () => openDay(dateKey());

const isOpenInEditor = (id: string) => store.get().route.noteId === id || store.get().splitId === id;
function applyTaskDoc(noteId: string, doc: PMNode) {
  editNote(noteId, { doc });
  if (isOpenInEditor(noteId)) store.set((s) => ({ editorEpoch: s.editorEpoch + 1 }));
}

export function completeTaskIn(noteId: string, index: number) {
  const n = store.get().notes[noteId];
  const task = n && extractTasks(n.doc).find((t) => t.index === index);
  if (!n || !task) return;
  const r = completeTask(n.doc, task, dateKey());
  if (!r) return;
  applyTaskDoc(noteId, r.doc);
  if (r.next) toast(`Done. Next one is due ${r.next}.`, 'success');
}
export function reopenTaskIn(noteId: string, index: number) {
  const n = store.get().notes[noteId];
  const doc = n && setTaskChecked(n.doc, index, false);
  if (doc) applyTaskDoc(noteId, doc);
}
export function setTaskDueIn(noteId: string, index: number, due: string | null) {
  const n = store.get().notes[noteId];
  const doc = n && setTaskDue(n.doc, index, due);
  if (doc) applyTaskDoc(noteId, doc);
}

/* ------------------------------------------------- side by side, windows */

export function openBeside(id: string) {
  const s = store.get();
  if (!s.notes[id] || s.route.noteId === id) return;
  store.set({ splitId: id });
}
export function closeSplit() { store.set({ splitId: null }); }
export function openInNewWindow(id: string) {
  const url = `${location.origin}${location.pathname}#/all/n/${encodeURIComponent(id)}`;
  if (!window.open(url, '_blank', 'popup,width=960,height=820,noopener')) toast('Your browser blocked the new window. Allow pop-ups for this site and try again.', 'error');
}

let channel: BroadcastChannel | null = null;
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
let reloadTimer: ReturnType<typeof setTimeout> | null = null;
const SYNC_WRITES = /^(put|delete|set)(?!.*Version)/;

/** Tells other windows of this app that storage changed, so they can reload. */
function notifyOthers() {
  if (!channel || notifyTimer) return;
  notifyTimer = setTimeout(() => { notifyTimer = null; try { channel?.postMessage('changed'); } catch { /* closed */ } }, 80);
}

function watched(r: Repo): Repo {
  return new Proxy(r, {
    get(t, k, recv) {
      const f = Reflect.get(t, k, recv);
      if (typeof f !== 'function' || typeof k !== 'string' || !SYNC_WRITES.test(k)) return f;
      return async (...a: unknown[]) => { const out = await (f as (...x: unknown[]) => unknown).apply(t, a); notifyOthers(); if (/Note|Notebook/.test(k)) scheduleSync(); return out; };
    },
  });
}

function startSync() {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel('marginalia-sync');
  channel.onmessage = () => { if (reloadTimer) clearTimeout(reloadTimer); reloadTimer = setTimeout(() => void reloadFromStorage(), 150); };
}

/** Pulls in changes another window saved. Notes with unsaved local edits here are left alone (the later save wins). */
export async function reloadFromStorage() {
  if (!repo) return;
  try {
    const [dbNotes, dbBooks, prefs, queries, cardList, newToday, reviewLog] = await Promise.all([repo.allNotes(), repo.allNotebooks(), repo.getSetting<Prefs>('prefs', store.get().prefs), repo.getSetting<unknown>('savedQueries', []), repo.allCardStates(), repo.getSetting<{ date: string; count: number }>('newToday', store.get().newToday), repo.allReviews()]);
    const defsNow = cleanDefs((await repo.getSetting<{ defs?: unknown }>('propdefs', {}))?.defs);
    const canvasIdsNow = await repo.getSetting<string[]>('canvasIds', []);
    const canvasesNow: Record<string, Canvas> = {};
    for (const cid of (Array.isArray(canvasIdsNow) ? canvasIdsNow : []).slice(0, 200)) { const c = cleanCanvas(await repo.getSetting<unknown>(`canvas:${cid}`, null)); if (c) canvasesNow[c.id] = c; }
    store.set({ propDefs: defsNow, canvases: canvasesNow });
    const fileMetas = (await repo.allFileMetas()).map((m) => cleanMeta(m)).filter((m): m is FileMeta => !!m);
    store.set({ files: Object.fromEntries(fileMetas.map((m) => [m.id, m])) });
    const cur = store.get().notes;
    const next = { ...cur };
    let reopen = false;
    const dirty = store.get().save === 'dirty' || store.get().save === 'saving';
    const ids = new Set(dbNotes.map((n) => n.id));
    for (const n of dbNotes) {
      if (pending.has(n.id)) continue;
      const c = cur[n.id];
      if (c && (c.rev > n.rev || (c.rev === n.rev && c.updatedAt >= n.updatedAt))) continue;
      if (c && dirty && isOpenInEditor(n.id)) continue;
      next[n.id] = n; index.upsert(n); links.set(n);
      if (c && isOpenInEditor(n.id)) reopen = true;
    }
    for (const id of Object.keys(cur)) if (!ids.has(id) && !pending.has(id)) { delete next[id]; index.remove(id); links.remove(id); }
    const p = { ...store.get().prefs, ...prefs, tagStyles: cleanTagStyles(prefs.tagStyles), reading: cleanReading(prefs.reading), collapsedNotebooks: Array.isArray(prefs.collapsedNotebooks) ? prefs.collapsedNotebooks : [] };
    store.set((s) => ({ notes: next, notebooks: Object.fromEntries(dbBooks.map((b) => [b.id, b])), prefs: p, savedQueries: cleanSavedQueries(queries), cardStates: Object.fromEntries(cardList.map((c) => [c.id, c])), newToday, reviewLog, editorEpoch: reopen ? s.editorEpoch + 1 : s.editorEpoch }));
    const stale = Object.keys(store.get().unlocked).filter((id) => store.get().notes[id]?.lock?.iv !== store.get().unlocked[id].iv);
    if (stale.length) store.set((s) => { const u = { ...s.unlocked }; for (const id of stale) delete u[id]; return { unlocked: u, editorEpoch: s.editorEpoch + 1 }; }); // changed on another device: ask for the passcode again
    if (p.theme !== prefs.theme) applyTheme(p.theme);
  } catch (e) { void e; /* the next change will try again */ }
}

/* ----------------------------------------------- smart folders, saved searches */

async function persistQueries(list: SavedQuery[]) {
  store.set({ savedQueries: list });
  try { await repo?.setSetting('savedQueries', list); } catch { toast("Couldn't save that change.", 'error'); }
}

export function saveQuery(id: string | null, name: string, kind: 'smart' | 'search', query: SmartQuery): string {
  const clean = cleanQuery(query);
  const list = store.get().savedQueries;
  const existing = id ? list.find((q) => q.id === id) : undefined;
  const rec: SavedQuery = { id: existing?.id ?? newId(), name: name.trim().slice(0, 80) || 'Untitled', kind: existing?.kind ?? kind, query: clean, createdAt: existing?.createdAt ?? Date.now() };
  void persistQueries(existing ? list.map((q) => (q.id === rec.id ? rec : q)) : [...list, rec]);
  return rec.id;
}

export function deleteQuery(id: string) {
  const list = store.get().savedQueries;
  const gone = list.find((q) => q.id === id);
  if (!gone) return;
  void persistQueries(list.filter((q) => q.id !== id));
  if (store.get().route.view.kind === 'smart' && (store.get().route.view as { id: string }).id === id) go('#/all');
  toast(`Removed “${gone.name}”. Your notes were not changed.`, 'info', { label: 'Undo', run: () => void persistQueries([...store.get().savedQueries, gone]) });
}

/** Turns the first plain mention of a note's title in another note into a [[link]]. */
export function linkMentionIn(sourceId: string, targetId: string): boolean {
  const s = store.get().notes[sourceId];
  const t = store.get().notes[targetId];
  if (!s || !t) return false;
  const label = t.title.trim();
  const doc = linkMention(s.doc, label, targetId, label);
  if (!doc) return false;
  editNote(sourceId, { doc });
  return true;
}

/** Creates an empty note for an unresolved [[link]] and returns its id. Does not navigate. */
export function createNoteForLink(title: string): string {
  const n = createNote({ title: title.trim().slice(0, 300), deviceId, notebookId: store.get().route.view.kind === 'notebook' ? (store.get().route.view as { id: string }).id : null });
  commit(n);
  return n.id;
}

/* --------------------------------------------------------------- share target (A09) */

/** When the app is opened from the system share sheet (`?title=&text=&url=`), file what arrived as a new note in the inbox. */
export function receiveShare(): string | null {
  const p = new URLSearchParams(location.search);
  const s = sharedNote(p);
  const clean = () => history.replaceState(null, '', location.pathname + '#/all');
  if (!s) { if (p.has('title') || p.has('text') || p.has('url')) clean(); return null; }
  const n = createNote({ title: s.title, doc: s.doc, notebookId: null, tags: [], deviceId });
  commit(n);
  clean();
  goView({ kind: 'all' }, n.id);
  return n.id;
}

/* --------------------------------------------------------------- app level */

export function handleRouteChange() {
  const join = /^#\/join\/([\w-]{10,60})$/.exec(location.hash);
  if (join && !store.get().ready) return; // the app is still loading: init() calls this again when it is ready
  // The invitation stays in the address until the person answers, so a reload (the first visit installs the offline worker and reloads once) does not lose it.
  if (join) { if (store.get().dialog?.kind !== 'join') { store.set({ pendingJoin: join[1] }); openDialog({ kind: 'join' }); } return; }
  const r = parseRoute(location.hash);
  if (r.create) { history.replaceState(null, '', '#/all'); store.set({ route: { ...r, create: false } }); newNote(); return; }
  const prev = store.get().route;
  if (store.get().splitId && (!r.noteId || r.noteId === store.get().splitId)) store.set({ splitId: null });
  const patch: Partial<ReturnType<typeof store.get>> = { route: r, drawerOpen: false };
  if (r.view.kind !== 'search' && !r.noteId) patch.lastBrowseHash = location.hash || '#/all';
  else if (r.view.kind !== 'search' && prev.view.kind === 'search') patch.lastBrowseHash = location.hash;
  store.set(patch);
}

export function setOnline(online: boolean) { store.set({ online }); }
export function setUpdateReady(v: boolean) { store.set({ updateReady: v }); }
export const openDialog = (d: ReturnType<typeof store.get>['dialog']) => store.set({ dialog: d });
export const closeDialog = () => store.set({ dialog: null });
export const setDrawer = (open: boolean) => store.set({ drawerOpen: open });


/* ------------------------------------------------------------- study timer */

type AppStateTimer = NonNullable<ReturnType<typeof store.get>['timer']>;
export const setTimerLengths = (focusMin: number, breakMin: number) => void savePrefs({ focusMin: Math.min(180, Math.max(1, Math.round(focusMin) || 25)), breakMin: Math.min(60, Math.max(1, Math.round(breakMin) || 5)) });
export function startTimer(mode: 'focus' | 'break') {
  const p = store.get().prefs;
  const minutes = mode === 'focus' ? p.focusMin : p.breakMin;
  const timer: AppStateTimer = { mode, endsAt: Date.now() + minutes * 60_000, minutes };
  store.set({ timer });
  void repo?.setSetting('timer', timer);
}
export function stopTimer() {
  store.set({ timer: null });
  void repo?.setSetting('timer', null);
}
/** Called when the clock reaches zero: a finished focus session is logged and a break is offered. */
export function finishTimer() {
  const t = store.get().timer;
  if (!t) return;
  store.set({ timer: null });
  void repo?.setSetting('timer', null);
  if (t.mode === 'focus') {
    const log: FocusLog[] = [...store.get().focusLog, { at: Date.now(), minutes: t.minutes }].slice(-3000);
    store.set({ focusLog: log });
    void repo?.setSetting('focusLog', log);
    toast(`Focus session done: ${t.minutes} minutes. Time for a break.`, 'success');
  } else toast('Break over. Ready for another session?', 'info');
}

/* ------------------------------------------------------------ presentation */

export const startPresenting = (id: string) => { if (store.get().notes[id]) store.set({ presenting: id }); };
export const stopPresenting = () => store.set({ presenting: null });

/* -------------------------------------------------------------- Anki export */

export function exportAnki(which: 'basic' | 'cloze') {
  const r = ankiExport(Object.values(store.get().notes));
  const text = which === 'basic' ? r.basic : r.cloze;
  if (!text) { toast('There are no cards of that kind to export.', 'info'); return; }
  download(`Notecary Anki ${which} ${dateKey()}.txt`, text, 'text/plain');
}

/* ------------------------------------------------------------------ courses */

export function setExamDate(notebookId: string, key: string | null) {
  const nb = store.get().notebooks[notebookId];
  if (!nb || !repo) return;
  if (key !== null && !isDateKey(key)) return;
  const next: Notebook = { ...nb, examDate: key === null ? null : parseKey(key).getTime(), updatedAt: Date.now() };
  store.set((s) => ({ notebooks: { ...s.notebooks, [nb.id]: next } }));
  repo.putNotebook(next).catch(() => toast("Couldn't save the exam date. Try again.", 'error'));
}

/* -------------------------------------------------------- files and images */

function fileTextByNote(metas: FileMeta[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of metas) { const t = searchableText(m); if (t) out[m.noteId] = out[m.noteId] ? `${out[m.noteId]}\n${t}` : t; }
  return out;
}
const refreshFileText = (noteId: string) => index.setFileText(noteId, fileTextByNote(Object.values(store.get().files).filter((f) => f.noteId === noteId))[noteId] ?? '');

const urlCache = new Map<string, string>();
const urlPending = new Map<string, Promise<string | null>>();
/** A local address for a stored file, so an <img> or viewer can show it. Kept until the page closes. */
export function fileUrl(id: string): Promise<string | null> {
  const hit = urlCache.get(id);
  if (hit) return Promise.resolve(hit);
  let p = urlPending.get(id);
  if (!p) {
    p = (repo?.getFile(id) ?? Promise.resolve(undefined)).then((rec) => {
      urlPending.delete(id);
      if (!rec) return null;
      const u = URL.createObjectURL(rec.blob);
      urlCache.set(id, u);
      return u;
    }, () => { urlPending.delete(id); return null; });
    urlPending.set(id, p);
  }
  return p;
}
export const fileUrlNow = (id: string) => urlCache.get(id) ?? null;
export async function fileBlob(id: string): Promise<Blob | null> { return (await repo?.getFile(id))?.blob ?? null; }

/** Stores picked, pasted or dropped files for a note and returns what was kept. Pictures are shrunk and stripped of location data. */
export async function addFiles(noteId: string, files: File[]): Promise<FileMeta[]> {
  if (!repo) return [];
  const kept: FileMeta[] = [];
  for (const f of files) {
    const problem = checkFile(f);
    if (problem) { toast(problem, 'error'); continue; }
    try {
      const kind = kindOf(f.type, f.name);
      let duration: number | undefined;
      let blob: Blob = f; let mime = f.type || (kind === 'pdf' ? 'application/pdf' : 'application/octet-stream');
      let w: number | undefined; let h: number | undefined; let text: string | undefined;
      if (kind === 'image') {
        const { processImage } = await import('../media/image');
        const r = await processImage(f, f.type);
        blob = r.blob; w = r.w; h = r.h; mime = r.mime;
      } else if (kind === 'audio') {
        const { audioDuration } = await import('../media/audio');
        duration = (await audioDuration(f)) ?? undefined;
      } else if (kind === 'pdf') {
        try { const { extractPdfText } = await import('../media/pdf'); text = (await extractPdfText(f)).text || undefined; } catch { /* unreadable PDF: still attach it */ }
      }
      const name = safeName(f.name || (kind === 'image' ? `picture.${mime.split('/')[1] === 'jpeg' ? 'jpg' : mime.split('/')[1]}` : 'file'));
      const meta: FileMeta = { id: newId(), noteId, name, mime, size: blob.size, kind, createdAt: Date.now(), ...(w ? { w, h } : {}), ...(text ? { text } : {}), ...(duration ? { duration } : {}) };
      await repo.putFile({ ...meta, blob });
      store.set((s) => ({ files: { ...s.files, [meta.id]: meta } }));
      refreshFileText(noteId);
      kept.push(meta);
    } catch (e) {
      toast(`Couldn't add ${f.name || 'that file'}${e instanceof Error && e.message ? `: ${e.message}` : ''}.`, 'error');
    }
  }
  if (kept.length) void checkStorage();
  return kept;
}

/** Replaces the picture of a stored file (a redrawn sketch) and tells open views to reload it. */
export function replaceFileBlob(id: string, blob: Blob, patch: Partial<Pick<FileMeta, 'ink' | 'w' | 'h'>> = {}): Promise<void> {
  const run = fileQueue.then(async () => {
    if (!repo) return;
    const rec = await repo.getFile(id); if (!rec) return;
    const merged = cleanMeta({ ...rec, ...patch, size: blob.size, version: (rec.version ?? 0) + 1 });
    if (!merged) return;
    await repo.putFile({ ...merged, blob });
    const old = urlCache.get(id); if (old) { URL.revokeObjectURL(old); urlCache.delete(id); }
    store.set((s) => ({ files: { ...s.files, [id]: merged } }));
  });
  fileQueue = run.catch(() => undefined);
  return run;
}

/** A new blank handwritten page for a note. */
export async function createSketch(noteId: string): Promise<FileMeta | null> {
  if (!repo) return null;
  const { renderSketch, SKETCH_W, SKETCH_H } = await import('../media/sketch');
  const blob = await renderSketch([]);
  const n = Object.values(store.get().files).filter((f) => f.noteId === noteId && f.sketch).length + 1;
  const meta = cleanMeta({ id: newId(), noteId, name: `Handwritten page ${n}.png`, mime: 'image/png', size: blob.size, createdAt: Date.now(), w: SKETCH_W, h: SKETCH_H, sketch: true, ink: [], version: 0 });
  if (!meta) return null;
  await repo.putFile({ ...meta, blob });
  store.set((s) => ({ files: { ...s.files, [meta.id]: meta } }));
  return meta;
}

/** Stores a finished recording as an audio file for a note. */
export async function saveAudio(noteId: string, r: { blob: Blob; mime: string; seconds: number }, extra: Pick<FileMeta, 'marks' | 'segments' | 'text'>): Promise<FileMeta | null> {
  if (!repo) return null;
  const when = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const ext = r.mime.includes('mp4') ? 'm4a' : r.mime.includes('ogg') ? 'ogg' : 'webm';
  const meta = cleanMeta({ id: newId(), noteId, name: `Recording ${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}.${pad(when.getMinutes())}.${ext}`, mime: r.mime, size: r.blob.size, createdAt: Date.now(), duration: r.seconds, ...extra });
  if (!meta) { toast('That recording could not be saved (it may be empty or too large).', 'error'); return null; }
  await repo.putFile({ ...meta, blob: r.blob });
  store.set((s) => ({ files: { ...s.files, [meta.id]: meta } }));
  refreshFileText(noteId);
  void checkStorage();
  return meta;
}

/** Adds a block to the end of a note that is not open in an editor. */
export function appendBlock(noteId: string, node: PMNode) {
  const n = store.get().notes[noteId];
  if (!n) return;
  editNote(noteId, { doc: { ...n.doc, content: [...(n.doc.content ?? []), node] } });
}

/** Saves a change to a file's description (annotations, occlusions, recognised text, name). The bytes are left alone. */
/** Changes to a file's description run one after another, so two quick saves cannot overwrite each other. */
let fileQueue: Promise<unknown> = Promise.resolve();
export function updateFile(id: string, patch: Partial<Pick<FileMeta, 'name' | 'text' | 'highlights' | 'ink' | 'occlusions' | 'marks' | 'segments'>>): Promise<void> {
  const run = fileQueue.then(() => applyFilePatch(id, patch));
  fileQueue = run.catch(() => undefined);
  return run;
}
async function applyFilePatch(id: string, patch: Partial<Pick<FileMeta, 'name' | 'text' | 'highlights' | 'ink' | 'occlusions' | 'marks' | 'segments'>>) {
  if (!repo) return;
  const rec = await repo.getFile(id);
  if (!rec) return;
  const merged = cleanMeta({ ...rec, ...patch });
  if (!merged) return;
  await repo.putFile({ ...merged, blob: rec.blob });
  store.set((s) => ({ files: { ...s.files, [id]: merged } }));
  refreshFileText(merged.noteId);
}

/** Deletes a stored file and asks the open editor to drop its picture or chip. */
export async function removeFile(id: string) {
  const m = store.get().files[id];
  if (!repo || !m) return;
  await repo.deleteFiles([id]);
  const u = urlCache.get(id);
  if (u) { URL.revokeObjectURL(u); urlCache.delete(id); }
  store.set((s) => { const f = { ...s.files }; delete f[id]; return { files: f }; });
  refreshFileText(m.noteId);
  window.dispatchEvent(new CustomEvent('marginalia:remove-file', { detail: { noteId: m.noteId, fileId: id } }));
  toast('Removed.', 'info');
}

export async function downloadFile(id: string) {
  const rec = await repo?.getFile(id);
  if (!rec) { toast('That file is no longer stored on this device.', 'error'); return; }
  const url = URL.createObjectURL(rec.blob);
  const a = document.createElement('a');
  a.href = url; a.download = rec.name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}


/* ---- typed properties (C10) */
const newPropId = () => `p${newId().slice(-10)}`;
export function cleanDbView(raw: unknown, defs: PropDef[]): DbView {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<DbView>;
  const ids = new Set(defs.map((d) => d.id));
  const groupBy = typeof r.groupBy === 'string' && ids.has(r.groupBy) ? r.groupBy : null;
  const sortBy = typeof r.sortBy === 'string' && (['title', 'updated', 'created'].includes(r.sortBy) || ids.has(r.sortBy)) ? r.sortBy : 'updated';
  return { mode: r.mode === 'board' ? 'board' : 'table', groupBy, sortBy, sortDir: r.sortDir === 'asc' ? 'asc' : 'desc', filter: typeof r.filter === 'string' ? r.filter.slice(0, 300) : '', notebookId: typeof r.notebookId === 'string' ? r.notebookId : null };
}
async function persistDefs(defs: PropDef[]) {
  store.set({ propDefs: defs });
  try { await repo?.setSetting('propdefs', { defs, updatedAt: Date.now() }); } catch { toast("Couldn't save that property.", 'error'); }
}
export function setDbView(patch: Partial<DbView>) {
  const next = cleanDbView({ ...store.get().dbView, ...patch }, store.get().propDefs);
  store.set({ dbView: next }); void repo?.setSetting('dbView', next);
}
/** Adds a property, or returns the existing one with the same name. */
export async function addProp(name: string, type: PropType, options: string[] = []): Promise<PropDef | null> {
  const defs = store.get().propDefs; const nm = name.trim().slice(0, 60);
  if (!nm) return null;
  const same = defs.find((d) => d.name.toLowerCase() === nm.toLowerCase()); if (same) return same;
  if (defs.length >= MAX_PROPS) { toast(`You can have up to ${MAX_PROPS} properties.`, 'error'); return null; }
  const [def] = cleanDefs([{ id: newPropId(), name: nm, type, options, updatedAt: Date.now() }]);
  if (!def) return null;
  await persistDefs([...defs, def]); return def;
}
export async function updateProp(id: string, patch: { name?: string; options?: string[] }) {
  const defs = store.get().propDefs; const cur = defs.find((d) => d.id === id); if (!cur) return;
  const taken = patch.name !== undefined && defs.some((d) => d.id !== id && d.name.toLowerCase() === patch.name!.trim().toLowerCase());
  if (taken) { toast('Another property already has that name.', 'error'); return; }
  const [next] = cleanDefs([{ ...cur, ...patch, updatedAt: Date.now() }]); if (!next) return;
  await persistDefs(defs.map((d) => (d.id === id ? next : d)));
  if (patch.options) { // values that are no longer a choice are dropped from notes
    for (const n of Object.values(store.get().notes)) { const v = fieldsOf(n)[id]; if (v !== undefined && cleanValue(next, v) === undefined) patchMeta(n.id, { properties: withField(n, next, undefined) }); }
  }
}
export async function deleteProp(id: string) {
  const defs = store.get().propDefs; if (!defs.some((d) => d.id === id)) return;
  for (const n of Object.values(store.get().notes)) if (fieldsOf(n)[id] !== undefined) { const f = { ...fieldsOf(n) }; delete f[id]; const props = { ...n.properties }; if (Object.keys(f).length) props.fields = f; else delete props.fields; patchMeta(n.id, { properties: props }); }
  await persistDefs(defs.filter((d) => d.id !== id));
  if (store.get().dbView.groupBy === id || store.get().dbView.sortBy === id) setDbView({});
}
export function setNoteField(noteId: string, propId: string, value: unknown) {
  const n = store.get().notes[noteId]; const def = store.get().propDefs.find((d) => d.id === propId); if (!n || !def) return;
  const props = withField(n, def, value);
  if (JSON.stringify(props) === JSON.stringify(n.properties)) return;
  patchMeta(noteId, { properties: props });
}

/** Turns front matter into property values. A key that matches a property by name sets it; any other key becomes a new text property, so nothing in the file is dropped. */
async function fieldsFromImport(pairs: [string, string | string[]][]): Promise<Record<string, PropValue>> {
  const out: Record<string, PropValue> = {};
  for (const [key, raw] of pairs.slice(0, 40)) {
    let def = store.get().propDefs.find((d) => d.name.toLowerCase() === key.toLowerCase());
    if (!def) def = (await addProp(key, 'text')) ?? undefined;
    if (!def) continue;
    let value: unknown = Array.isArray(raw) && def.type !== 'multi' ? raw.join(', ') : raw;
    if ((def.type === 'select' || def.type === 'multi') && value) { // a choice we have not seen becomes a choice
      const want = Array.isArray(value) ? value : [String(value)]; const missing = want.filter((w) => !def!.options.includes(w));
      if (missing.length) { await updateProp(def.id, { options: [...def.options, ...missing] }); def = store.get().propDefs.find((d) => d.id === def!.id) ?? def; }
    }
    if (def.type === 'checkbox') value = ['true', 'yes', '1'].includes(String(value).toLowerCase());
    const v = cleanValue(def, value);
    if (v !== undefined) out[def.id] = v;
    else if (typeof raw === 'string' && raw) { // does not fit the type: keep it in a text property of its own rather than lose it
      const keep = (await addProp(`${key} (imported)`, 'text')) ?? undefined; if (keep) out[keep.id] = raw.slice(0, 2000);
    }
  }
  return out;
}


/* ---- canvas (C12) */
let canvasQueue: Promise<void> = Promise.resolve();
async function writeCanvas(c: Canvas | null, id: string) {
  const ids = Object.keys(store.get().canvases);
  canvasQueue = canvasQueue.then(async () => {
    try { await repo?.setSetting(`canvas:${id}`, c); await repo?.setSetting('canvasIds', ids); } catch { toast("Couldn't save the canvas.", 'error'); }
  });
  await canvasQueue;
}
export async function createCanvas(name = 'Untitled canvas'): Promise<string> {
  const id = `cv${newId().slice(-10)}`; const now = Date.now();
  const c: Canvas = { id, name: name.trim().slice(0, 80) || 'Untitled canvas', nodes: [], edges: [], createdAt: now, updatedAt: now };
  store.set((s) => ({ canvases: { ...s.canvases, [id]: c } })); await writeCanvas(c, id); return id;
}
/** Applies a change to one canvas and saves it. */
export function editCanvas(id: string, fn: (c: Canvas) => Canvas) {
  const cur = store.get().canvases[id]; if (!cur) return;
  const next = cleanCanvas({ ...fn(cur), updatedAt: Date.now() }); if (!next) return;
  store.set((s) => ({ canvases: { ...s.canvases, [id]: next } })); void writeCanvas(next, id);
}
export async function deleteCanvas(id: string) {
  store.set((s) => { const rest = { ...s.canvases }; delete rest[id]; return { canvases: rest }; });
  await writeCanvas(null, id);
  if (store.get().route.view.kind === 'canvas' && (store.get().route.view as { id: string | null }).id === id) goView({ kind: 'canvas', id: null });
}
export const renameCanvas = (id: string, name: string) => editCanvas(id, (c) => ({ ...c, name }));
export function addCanvasNote(id: string, noteId: string, near?: { x: number; y: number }) {
  editCanvas(id, (c) => { if (c.nodes.some((n) => n.kind === 'note' && n.noteId === noteId)) return c; const at = freeSpot(c, 240, 110, near); return { ...c, nodes: [...c.nodes, { id: `n${newId().slice(-10)}`, kind: 'note', noteId, ...at, w: 240, h: 110 }] }; });
}
export function addCanvasText(id: string, text = '', near?: { x: number; y: number }): string {
  const nid = `n${newId().slice(-10)}`;
  editCanvas(id, (c) => { const at = freeSpot(c, 220, 100, near); return { ...c, nodes: [...c.nodes, { id: nid, kind: 'text', text, ...at, w: 220, h: 100 } as CanvasNode] }; });
  return nid;
}
export const moveCanvasNode = (id: string, nid: string, x: number, y: number) => editCanvas(id, (c) => moveNode(c, nid, x, y));
export const resizeCanvasNode = (id: string, nid: string, w: number, h: number) => editCanvas(id, (c) => resizeNode(c, nid, w, h));
export const removeCanvasNode = (id: string, nid: string) => editCanvas(id, (c) => removeNode(c, nid));
export const setCanvasText = (id: string, nid: string, text: string) => editCanvas(id, (c) => ({ ...c, nodes: c.nodes.map((n) => (n.id === nid && n.kind === 'text' ? { ...n, text } : n)) }));
export const connectCanvas = (id: string, from: string, to: string) => editCanvas(id, (c) => addEdge(c, `e${newId().slice(-10)}`, from, to));
export const disconnectCanvas = (id: string, eid: string) => editCanvas(id, (c) => ({ ...c, edges: c.edges.filter((e) => e.id !== eid) }));

/* ------------------------------------------------------ cross-device sync (F05, F06) */

let syncing = false;
let syncAgain = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;
let syncIntervalSet = false;

const syncDeps = (): SyncDeps => ({
  repo: repo!, fetch: (i, o) => fetch(i, o), newId: () => newId(),
  onApplied: () => { void reloadFromStorage(); notifyOthers(); },
});

async function refreshSyncState(patch: Partial<SyncState> = {}) {
  if (!repo) return;
  const acc = await repo.sync.get<{ email: string }>('account');
  const pending = acc ? (await repo.sync.dirty()).length : 0;
  const last = (await repo.sync.get<number>('lastSync')) ?? null;
  const activity = acc ? await readActivity(repo) : [];
  const encryption: SyncState['encryption'] = !acc ? 'off' : (await repo.sync.get('key')) ? 'on' : (await repo.sync.get<boolean>('encOn')) ? 'locked' : 'off';
  store.set((s) => ({ sync: { ...s.sync, spaces: acc ? s.sync.spaces : [], encryption, account: acc?.email ?? null, pending, last, activity, status: acc ? (s.sync.status === 'off' ? 'idle' : s.sync.status) : 'off', ...patch } }));
}

/** Called once the database is open: turns on change tracking if this device is signed in, and starts syncing. */
async function startSyncIfSignedIn() {
  if (!repo) return;
  const acc = await repo.sync.get<{ email: string }>('account');
  repo.setSyncOn(!!acc);
  await refreshSyncState();
  if (!acc) return;
  void syncNow();
  if (!syncIntervalSet && typeof window !== 'undefined') {
    syncIntervalSet = true;
    window.addEventListener('online', () => { store.set((s) => ({ sync: { ...s.sync, status: s.sync.status === 'offline' ? 'idle' : s.sync.status } })); void syncNow(); });
    window.addEventListener('offline', () => store.set((s) => ({ sync: { ...s.sync, status: s.sync.account ? 'offline' : 'off' } })));
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void syncNow(); });
    setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 60_000);
  }
}

/** Waits until queued editor saves have reached the database, so they are part of what is synced. */
async function settleWrites() {
  window.dispatchEvent(new Event('marginalia:flush'));
  for (let i = 0; i < 100 && pending.size; i++) await new Promise((r) => setTimeout(r, 20));
}

export async function syncNow(): Promise<boolean> {
  if (!repo || !store.get().sync.account) return false;
  if (syncing) { syncAgain = true; return false; }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) { store.set((s) => ({ sync: { ...s.sync, status: 'offline' } })); return false; }
  syncing = true; store.set((s) => ({ sync: { ...s.sync, status: 'syncing', error: null } }));
  let ok = false;
  try {
    await settleWrites();
    const r = await syncOnce(syncDeps());
    ok = true;
    await refreshSpaces();
    await refreshSyncState({ status: 'idle', error: null });
    if (r.conflicts) toast('Some changes from another device were merged. See Activity in Sync settings.', 'info');
  } catch (e) {
    const err = e instanceof SyncError ? e : new SyncError('Sync failed.', 'server');
    if (err.kind === 'locked') await repo.sync.set('encOn', true);
    if (err.kind === 'auth') { await repo.sync.del('account'); repo.setSyncOn(false); }
    await refreshSyncState({ status: err.kind === 'network' ? 'offline' : 'error', error: err.message });
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; scheduleSync(300); }
  }
  return ok;
}

/** Syncs soon after a local change (debounced). */
export function scheduleSync(delay = 2500) {
  if (!store.get().sync.account) return;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { syncTimer = null; void syncNow(); }, delay);
}

export async function syncSignIn(mode: 'login' | 'register', email: string, password: string): Promise<string | MfaChallenge | null> {
  if (!repo) return 'The app is still starting.';
  try {
    await settleWrites();
    const ch = await signInSync(syncDeps(), mode, email, password);
    if (ch) return ch; // a second step is needed first
  } catch (e) { return e instanceof Error ? e.message : 'Could not sign in.'; }
  await afterSignIn();
  return null;
}
async function afterSignIn() { await refreshSyncState({ status: 'idle', error: null }); void startSyncIfSignedIn(); void syncNow(); }
/** Second step of sign-in. `proof` is a code, a recovery code, or 'passkey' (then the device is asked for it). */
export async function syncSignInMfa(ch: MfaChallenge, proof: { totp: string } | { recovery: string } | 'passkey'): Promise<string | null> {
  if (!repo) return 'The app is still starting.';
  try {
    const p = proof === 'passkey' ? { passkey: await passkeyAssert(ch.passkey!) } : proof;
    await signInMfa(syncDeps(), ch.ticket, p);
  } catch (e) { return e instanceof Error ? (e.name === 'NotAllowedError' ? 'The passkey was not used.' : e.message) : 'Could not sign in.'; }
  await afterSignIn(); return null;
}
export const security = {
  status: () => mfaStatusSync(syncDeps()), totpBegin: () => totpBeginSync(syncDeps()), totpConfirm: (c: string) => totpConfirmSync(syncDeps(), c), totpDisable: (pw: string) => totpDisableSync(syncDeps(), pw),
  newCodes: (pw: string) => newRecoveryCodesSync(syncDeps(), pw), passkeyAdd: (name: string) => passkeyAddSync(syncDeps(), name), passkeyDelete: (id: string, pw: string) => passkeyDeleteSync(syncDeps(), id, pw),
};
export type { MfaChallenge, MfaStatus };

/* --------------------------------------------------------------- share links (H01, H06) */

export interface ShareLocal { id: string; key: string | null; pw?: PwParams; created: number; updated: number }
const shareKey = (noteId: string) => `share/${noteId}`;
export const shareOf = async (noteId: string): Promise<ShareLocal | null> => (repo ? (await repo.sync.get<ShareLocal>(shareKey(noteId))) ?? null : null);
let publishOrigin: string | null = null;
const originOf = () => publishOrigin ?? ((syncDeps().base ?? '') || location.origin);
export const sharing = {
  /** H08: when the server publishes on its own domain, links use it. */
  async init() { publishOrigin = await publishOriginGet(syncDeps()); },
  link: (s: ShareLocal) => shareLink(originOf(), s.id, s.key),
  async create(noteId: string, password?: string): Promise<ShareLocal> {
    const n = store.get().notes[noteId]; if (!n || !repo) throw new Error('No such note.');
    if (n.lock) throw new Error('Locked notes cannot be shared. Remove the lock first.');
    if (password !== undefined && password.length < 8) throw new Error('Use a password of at least 8 characters.');
    const sealed = await sealShare(snapshotOf(n), password || undefined);
    const id = await shareCreateSync(syncDeps(), sealed.ct, sealed.pw, sealed.verifier);
    const now = Date.now(); const rec: ShareLocal = { id, key: sealed.key, pw: sealed.pw, created: now, updated: now };
    await repo.sync.set(shareKey(noteId), rec); return rec;
  },
  /** Sends the current text of the note to the same link. A password link needs its password again. */
  async update(noteId: string, password?: string): Promise<ShareLocal> {
    const n = store.get().notes[noteId]; const rec = await shareOf(noteId); if (!n || !rec || !repo) throw new Error('This note has no link.');
    if (n.lock) throw new Error('Locked notes cannot be shared. Remove the lock first.');
    const r = await resealShare(snapshotOf(n), rec.key ? { key: rec.key } : { password: password ?? '', pw: rec.pw! });
    await shareUpdateSync(syncDeps(), rec.id, r.ct, r.verifier);
    const next = { ...rec, updated: Date.now() }; await repo.sync.set(shareKey(noteId), next); return next;
  },
  async stop(noteId: string) {
    const rec = await shareOf(noteId); if (!rec || !repo) return;
    try { await shareDeleteSync(syncDeps(), rec.id); } catch (e) { if (!(e instanceof Error) || !/No such link/.test(e.message)) throw e; }
    await repo.sync.del(shareKey(noteId));
  },
  list: () => shareListSync(syncDeps()),
  /** Turns off a link by its id, for links made on another device. */
  async revoke(id: string) {
    await shareDeleteSync(syncDeps(), id);
    if (repo) for (const n of Object.keys(store.get().notes)) { const r = await shareOf(n); if (r?.id === id) await repo.sync.del(shareKey(n)); }
  },
};

export async function syncDeleteAccount(password: string): Promise<boolean> {
  if (!repo) return false;
  try { await deleteAccountSync(syncDeps(), password); }
  catch (e) { store.set((s) => ({ sync: { ...s.sync, error: e instanceof Error ? e.message : 'Could not delete the account.' } })); return false; }
  store.set((s) => ({ sync: { ...s.sync, account: null, encryption: 'off', status: 'off', last: null, error: null, pending: 0, activity: [] } }));
  toast('Your sync account and everything stored on the server are deleted. Your notes stay on this device.', 'success');
  return true;
}

/** Turns on end-to-end encryption. Returns the recovery key to show once, or an error message. */
export async function syncEnableEncryption(passphrase: string): Promise<{ recovery: string } | { error: string }> {
  if (!repo) return { error: 'Not ready.' };
  if (syncing) return { error: 'A sync is running. Try again in a moment.' };
  syncing = true; store.set((s) => ({ sync: { ...s.sync, status: 'syncing', error: null } }));
  try { const r = await enableEncryptionSync(syncDeps(), passphrase); await refreshSyncState({ status: 'idle', error: null }); return r; }
  catch (e) { const m = e instanceof Error ? e.message : 'Could not turn on encryption.'; await refreshSyncState({ status: 'error', error: m }); return { error: m }; }
  finally { syncing = false; }
}
/** F06: settle a conflict copy. mine = keep this note and bin the copy; theirs = replace this note's text with the copy's; both-lines = add the lines only the copy has to the end of this note. The copy goes to Trash, so it can be brought back. */
export function resolveConflict(origId: string, copyId: string, how: 'mine' | 'theirs' | 'add-lines'): boolean {
  const a = store.get().notes[origId]; const b = store.get().notes[copyId];
  if (!a || !b || a.lock || b.lock) { toast('One of the notes is locked or gone, so it cannot be combined here.', 'error'); return false; }
  if (how === 'theirs') editNote(origId, { doc: b.doc });
  else if (how === 'add-lines') {
    const added = diffLines(a.text, b.text).filter((d) => d.kind === 'add' && d.text.trim()).map((d) => d.text.trim());
    if (added.length) editNote(origId, { doc: { ...a.doc, content: [...(a.doc.content ?? []), ...added.map((t) => ({ type: 'paragraph', content: [{ type: 'text', text: t.slice(0, 5000) }] }))] } });
  }
  patchMeta(copyId, { state: 'trashed', trashedAt: Date.now(), pinned: false });
  toast(how === 'mine' ? 'Kept your version. The copy is in Trash.' : how === 'theirs' ? 'Used the other version. The copy is in Trash.' : 'Added the other version’s extra lines. The copy is in Trash.', 'success');
  return true;
}
/** K01: turn end-to-end encryption off. Returns an error message, or null on success. */
export async function syncDisableEncryption(passphrase: string, password: string): Promise<string | null> {
  if (!repo) return 'Not ready.';
  if (syncing) return 'A sync is running. Try again in a moment.';
  syncing = true; store.set((s) => ({ sync: { ...s.sync, status: 'syncing', error: null } }));
  try {
    if (!(await disableEncryptionSync(syncDeps(), passphrase, password))) { await refreshSyncState({ status: 'idle', error: null }); return 'That passphrase is not right.'; }
    await refreshSyncState({ status: 'idle', error: null }); toast('Encryption is off. Your notes on the server are readable by it again.', 'success'); return null;
  } catch (e) { const m = e instanceof Error ? e.message : 'Could not turn encryption off.'; await refreshSyncState({ status: 'error', error: m }); return m; }
  finally { syncing = false; }
}
/** K01: this device still holds the key, but another device turned encryption off. Send everything here readable. */
export async function syncAcceptEncryptionOff(): Promise<string | null> {
  if (!repo) return 'Not ready.';
  if (syncing) return 'A sync is running. Try again in a moment.';
  syncing = true; store.set((s) => ({ sync: { ...s.sync, status: 'syncing', error: null } }));
  try {
    const ok = await acceptEncryptionOffSync(syncDeps()); await refreshSyncState({ status: 'idle', error: null });
    return ok ? null : 'The server says encryption is still on.';
  } catch (e) { const m = e instanceof Error ? e.message : 'Could not continue.'; await refreshSyncState({ status: 'error', error: m }); return m; }
  finally { syncing = false; }
}
/** K01: change the encryption passphrase. Returns an error message, or null on success. */
export async function syncChangePassphrase(current: string, next: string, password: string): Promise<string | null> {
  if (!repo) return 'Not ready.';
  try { return (await changePassphraseSync(syncDeps(), current, next, password)) ? null : 'The current passphrase is not right.'; } catch (e) { return e instanceof Error ? e.message : 'Could not change the passphrase.'; }
}
/** K01: make a new recovery key (the old one stops working). Returns the key text or an error. */
export async function syncNewRecoveryKey(passphrase: string, password: string): Promise<{ recovery: string } | { error: string }> {
  if (!repo) return { error: 'Not ready.' };
  try { const r = await newRecoveryKeySync(syncDeps(), passphrase, password); return r ? { recovery: r } : { error: 'That passphrase is not right.' }; } catch (e) { return { error: e instanceof Error ? e.message : 'Could not make a new recovery key.' }; }
}
/** K06: download everything the server holds. Returns an error message, or null. */
export async function syncExportServerCopy(password: string): Promise<string | null> {
  if (!repo) return 'Not ready.';
  try {
    const { zip, skipped } = await exportServerCopySync(syncDeps(), password);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' })); a.download = `marginalia-server-copy-${new Date().toISOString().slice(0, 10)}.zip`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast(skipped ? `Downloaded. ${skipped} large attachment${skipped === 1 ? ' was' : 's were'} left out.` : 'Downloaded everything the server holds', skipped ? 'info' : 'success'); return null;
  } catch (e) { return e instanceof Error ? e.message : 'Could not download.'; }
}
export const syncBackupGet = () => backupGetSync(syncDeps());
export const syncBackupSet = (b: { off: true } | { email: string; everyDays: number }) => backupSetSync(syncDeps(), b);
export const syncBackupSend = () => backupSendSync(syncDeps());
/** Unlocks this device. Returns an error message, or null on success. */
export async function syncUnlock(secret: string, kind: 'passphrase' | 'recovery'): Promise<string | null> {
  if (!repo) return 'Not ready.';
  try {
    if (!(await unlockEncryptionSync(syncDeps(), secret, kind))) return kind === 'passphrase' ? 'That passphrase is not right.' : 'That recovery key is not right.';
  } catch (e) { return e instanceof Error ? e.message : 'Could not unlock.'; }
  await refreshSyncState({ status: 'idle', error: null }); void syncNow(); return null;
}

export async function syncSignOut() {
  if (!repo) return;
  await signOutSync(syncDeps());
  store.set((s) => ({ sync: { ...s.sync, account: null, encryption: 'off', status: 'off', last: null, error: null, pending: 0, activity: [] } }));
  toast('Signed out. Your notes stay on this device.', 'success');
}


/* ---- locked notes (K02) ---- */
const lockKeys = new Map<string, CryptoKey>();      // derived keys by salt, in memory only
const sealTokens = new Map<string, number>();        // latest write per note wins
let lockTimer: ReturnType<typeof setTimeout> | null = null;
const AUTO_LOCK_MS = 5 * 60_000;

function armAutoLock() {
  if (lockTimer) clearTimeout(lockTimer);
  if (Object.keys(store.get().unlocked).length === 0) return;
  lockTimer = setTimeout(() => relockAll(), AUTO_LOCK_MS);
}
/** Forgets every open locked note and every derived key. */
export function relockAll() {
  if (lockTimer) clearTimeout(lockTimer); lockTimer = null; lockKeys.clear();
  if (Object.keys(store.get().unlocked).length) store.set((s) => ({ unlocked: {}, editorEpoch: s.editorEpoch + 1 }));
}
export function relockNote(id: string) {
  if (!store.get().unlocked[id]) return;
  store.set((s) => { const u = { ...s.unlocked }; delete u[id]; return { unlocked: u, editorEpoch: s.editorEpoch + 1 }; });
  if (!Object.keys(store.get().unlocked).length) { lockKeys.clear(); if (lockTimer) clearTimeout(lockTimer); }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > 60_000) relockAll(); });
let hiddenAt = 0;

const emptyDoc = (): PMNode => ({ type: 'doc', content: [{ type: 'paragraph' }] });
async function keyFor(pass: string, env: { salt: string; m: number; t: number; p: number }) {
  const k = await deriveLockKey(pass, env.salt, { m: env.m, t: env.t, p: env.p }); lockKeys.set(env.salt, k); return k;
}
/** Locks a note with a passcode. The first locked note chooses the passcode; later ones must use the same one. */
export async function lockNote(id: string, pass: string, confirm: string): Promise<string | null> {
  const n = store.get().notes[id]; if (!n || n.lock) return 'This note is already locked.';
  if (await shareOf(id)) { try { await sharing.stop(id); } catch { return 'This note has a public link and it could not be turned off right now. Try again when you are online.'; } }
  if (pass.length < MIN_PASSCODE) return `Use at least ${MIN_PASSCODE} characters.`;
  const existing = Object.values(store.get().notes).find((x) => x.lock);
  if (!existing && pass !== confirm) return 'The two passcodes do not match.';
  try {
    let base = { salt: newSalt(), ...LOCK_KDF };
    if (existing?.lock) { // later notes share the passcode: prove it is the same one
      const k = await keyFor(pass, existing.lock);
      if (!(await openContent(k, existing.lock, existing.id))) return 'That is not the passcode you used for your other locked notes.';
      base = { salt: existing.lock.salt, m: existing.lock.m, t: existing.lock.t, p: existing.lock.p };
    }
    const key = lockKeys.get(base.salt) ?? (await keyFor(pass, base));
    const content: LockContent = { title: n.title, doc: n.doc };
    const lock = await sealContent(key, base, id, content);
    await flushEditorIfOpen(id);
    const cur = store.get().notes[id]; if (!cur) return 'The note is gone.';
    const sealed = touch(cur, { title: LOCKED_TITLE, doc: emptyDoc(), text: '', lock });
    commit(sealed);
    await repo?.deleteVersionsForNotes([id]); // earlier readable history goes too
    store.set((s) => ({ unlocked: { ...s.unlocked, [id]: { ...content, iv: lock.iv } }, editorEpoch: s.editorEpoch + 1 })); armAutoLock();
    return null;
  } catch { return 'Could not lock the note.'; }
}
async function flushEditorIfOpen(_id: string) { document.dispatchEvent(new Event('marginalia:flush')); await new Promise((r) => setTimeout(r, 50)); }
export async function unlockNote(id: string, pass: string): Promise<string | null> {
  const n = store.get().notes[id]; if (!n?.lock) return 'This note is not locked.';
  try {
    const key = await keyFor(pass, n.lock); const c = await openContent(key, n.lock, id);
    if (!c) { lockKeys.delete(n.lock.salt); return 'That passcode is not right.'; }
    store.set((s) => ({ unlocked: { ...s.unlocked, [id]: { ...c, iv: n.lock!.iv } }, editorEpoch: s.editorEpoch + 1 })); armAutoLock();
    return null;
  } catch { return 'Could not unlock the note.'; }
}
function editLocked(n: Note, patch: { title?: string; doc?: PMNode }) {
  const open = store.get().unlocked[n.id]; const key = n.lock ? lockKeys.get(n.lock.salt) : undefined;
  if (!open || !key || !n.lock) return;
  const next: LockContent = { title: patch.title !== undefined ? patch.title.slice(0, 300) : open.title, doc: patch.doc ?? open.doc };
  try { validateNote({ ...n, title: next.title, doc: next.doc }); } catch (e) { store.set({ save: 'error', saveError: e instanceof Error ? e.message : 'Invalid note' }); return; }
  armAutoLock();
  const token = (sealTokens.get(n.id) ?? 0) + 1; sealTokens.set(n.id, token);
  store.set({ save: 'saving' });
  void sealContent(key, n.lock, n.id, next).then((lock) => {
    if (sealTokens.get(n.id) !== token) return;
    const cur = store.get().notes[n.id]; if (!cur) return;
    store.set((s) => ({ unlocked: { ...s.unlocked, [n.id]: { ...next, iv: lock.iv } } }));
    commit(touch(cur, { lock }));
  }).catch(() => store.set({ save: 'error', saveError: 'Could not save the locked note.' }));
}
/** Takes the lock off (the note must be open). Its content goes back into the normal fields. */
export async function removeLock(id: string): Promise<void> {
  const n = store.get().notes[id]; const open = store.get().unlocked[id]; if (!n?.lock || !open) return;
  const plain = touch(n, { title: open.title, doc: open.doc, text: docToText(open.doc), lock: undefined }); delete plain.lock;
  commit(plain);
  store.set((s) => { const u = { ...s.unlocked }; delete u[id]; return { unlocked: u, editorEpoch: s.editorEpoch + 1 }; });
  toast('The lock was removed.', 'success');
}


/* --------------------------------------------------------------- shared notebooks (H05, H04) */

/** Asks the server which shared notebooks this person is in, and turns notebooks they are no longer in back into their own copies. */
export async function refreshSpaces(): Promise<void> {
  if (!repo || !store.get().sync.account) { store.set((s) => ({ sync: { ...s.sync, spaces: [] } })); if (store.get().prefs.workspace) setWorkspace('all'); await repo?.sync.del('spaces'); return; }
  let list: SpaceRow[];
  try { list = await spacesList(syncDeps()); } catch { return; } // keep what we knew; a failed look must not unshare anything
  const changed = await reconcileSpaces(syncDeps(), list);
  store.set((s) => ({ sync: { ...s.sync, spaces: list } }));
  { const w = store.get().prefs.workspace; if (w && w !== 'mine' && !list.some((x) => x.id === w)) setWorkspace('all'); } // the workspace that was chosen is gone
  await repo.sync.set('spaces', list);
  if (changed.length) { await reloadFromStorage(); scheduleSync(200); toast('A shared notebook is no longer shared with you. You kept your own copy.', 'info'); }
}
/** The person's role in the shared notebook a note lives in, or null when it is not shared. */
export function roleForNote(n: { notebookId: string | null }): 'owner' | 'edit' | 'view' | null {
  const nb = n.notebookId ? store.get().notebooks[n.notebookId] : null;
  if (!nb?.spaceId) return null;
  return store.get().sync.spaces.find((s) => s.id === nb.spaceId)?.role ?? null;
}
/** H02: what the editor needs to join the live session of a note in a shared notebook, or null when it cannot (not shared, read-only, not signed in). */
export async function liveSession(n: { id: string; notebookId: string | null }): Promise<{ url: string; token: string; space: string; note: string } | null> {
  const role = roleForNote(n); const nb = n.notebookId ? store.get().notebooks[n.notebookId] : null;
  if (!repo || !nb?.spaceId || (role !== 'owner' && role !== 'edit')) return null;
  const acc = await repo.sync.get<{ token: string }>('account'); if (!acc?.token) return null;
  const base = ((syncDeps().base ?? '') || location.origin).replace(/^http/, 'ws');
  return { url: `${base}/api/live`, token: acc.token, space: nb.spaceId, note: n.id };
}
export const spaceOf = (nbId: string): SpaceRow | null => { const nb = store.get().notebooks[nbId]; return nb?.spaceId ? store.get().sync.spaces.find((s) => s.id === nb.spaceId) ?? null : null; };

export const spaces = {
  async share(nbId: string) {
    const nb = store.get().notebooks[nbId]; if (!nb || !repo) throw new Error('No such notebook.');
    const id = await spaceCreate(syncDeps(), nb.name);
    await adoptScope([...subtreeIds(nbId, Object.values(store.get().notebooks))], id); // sub-notebooks are shared with it
    await reloadFromStorage(); await syncNow(); await refreshSpaces();
  },
  invite: (nbId: string, role: 'view' | 'edit', days: number, uses: number) => spaceInvite(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? '', role, days, uses),
  link: (token: string) => `${((syncDeps().base ?? '') || location.origin)}/#/join/${token}`,
  /** H07: one single-use link per student. */
  async inviteMany(nbId: string, role: 'view' | 'edit', days: number, count: number): Promise<string[]> { return (await spaceInviteMany(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? '', role, days, count)).map((t) => `${((syncDeps().base ?? '') || location.origin)}/#/join/${t}`); },
  /** H02: how many other people have this note open right now. */
  presence: (nbId: string, noteId: string | null): Promise<number> => spacePresence(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? '', noteId),
  members: (nbId: string): Promise<MemberRow[]> => spaceMembers(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? ''),
  setRole: (nbId: string, user: string, role: 'view' | 'edit') => spaceSetRole(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? '', user, role),
  removeMember: (nbId: string, user: string) => spaceRemove(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? '', user),
  async leave(nbId: string) { await spaceLeave(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? ''); await refreshSpaces(); },
  async stop(nbId: string) { await spaceDelete(syncDeps(), store.get().notebooks[nbId]?.spaceId ?? ''); await refreshSpaces(); },
  async join(token: string) { const r = await spaceJoin(syncDeps(), token); store.set({ pendingJoin: null }); await syncNow(); await refreshSpaces(); return r; },
};

/** Closes the invitation dialog and clears the invitation from the address. */
export function closeJoin() { if (/^#\/join\//.test(location.hash)) history.replaceState(null, '', '#/all'); store.set({ pendingJoin: null }); closeDialog(); }


/* --------------------------------------------------------------- import and open formats (I05, I06) */

const MAX_IMPORT_FILE = 300_000_000;
/** Reads the chosen files (a zip, .enex, or Markdown files) into a plan the person can look at before anything is created. */
export async function planImportFiles(source: ImportSource, files: File[]): Promise<ImportPlan> {
  const md: { path: string; text: string }[] = []; const skipped: string[] = []; let lost = 0; const notes: ImportPlan['notes'] = [];
  for (const f of files) {
    if (f.size > MAX_IMPORT_FILE) { skipped.push(`${f.name} (larger than 300 MB)`); continue; }
    if (/\.zip$/i.test(f.name)) {
      const z = await readZip(new Uint8Array(await f.arrayBuffer())); skipped.push(...z.skipped);
      const dec = new TextDecoder();
      for (const e of z.files) {
        if (/\.enex$/i.test(e.name)) { const p = parseEnex(dec.decode(e.data), []); notes.push(...p.notes); lost += p.attachmentsLost; }
        else if (/\.(md|markdown|txt)$/i.test(e.name)) md.push({ path: e.name, text: dec.decode(e.data) });
        else skipped.push(e.name);
      }
    } else if (/\.enex$/i.test(f.name)) { const p = parseEnex(await f.text(), []); notes.push(...p.notes); lost += p.attachmentsLost; }
    else if (/\.(md|markdown|txt)$/i.test(f.name)) md.push({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, text: await f.text() });
    else skipped.push(f.name);
  }
  const mdPlan = planMarkdownFiles(md, source === 'enex' ? 'markdown' : source);
  const all = [...notes, ...(source === 'markdown' ? mdPlan.notes : trimCommonFolder(mdPlan.notes))];
  return { notes: all, skipped: [...skipped, ...mdPlan.skipped], attachmentsLost: lost + mdPlan.attachmentsLost };
}

/** Creates the notebooks and notes of a plan. Folders become notebooks (nested up to the depth limit, deeper ones joined into one name). */
export async function applyImportPlan(plan: ImportPlan, intoNotebook: string | null = null): Promise<number> {
  if (!repo) return 0;
  const made = new Map<string, string | null>(); made.set('', intoNotebook);
  const nbFor = (folder: string[]): string | null => {
    if (!folder.length) return intoNotebook;
    const segs = folder.length > MAX_NOTEBOOK_DEPTH - 1 ? [...folder.slice(0, MAX_NOTEBOOK_DEPTH - 2), folder.slice(MAX_NOTEBOOK_DEPTH - 2).join(' / ')] : folder;
    let parent = intoNotebook; let key = '';
    for (const seg of segs) {
      key += `/${seg}`; const known = made.get(key);
      if (known !== undefined) { parent = known; continue; }
      const existing = Object.values(store.get().notebooks).find((b) => b.state === 'active' && b.parentId === parent && b.name === seg.slice(0, 80));
      const id = existing ? existing.id : (saveNotebook(null, seg, Object.keys(store.get().notebooks).length % NOTEBOOK_HUE_COUNT, parent) || null);
      made.set(key, id); parent = id;
    }
    return parent;
  };
  let n = 0;
  for (const p of plan.notes) {
    try {
      const { title, doc } = markdownToDoc(p.md, p.title);
      const fields = await fieldsFromImport(p.pairs);
      const created = createNote({ title: title || p.title, doc, deviceId, notebookId: nbFor(p.folder), tags: p.tags, properties: Object.keys(fields).length ? { fields } : {} });
      commit(p.created || p.updated ? { ...created, createdAt: p.created ?? p.updated ?? created.createdAt, updatedAt: p.updated ?? p.created ?? created.updatedAt } : created);
      n++;
    } catch { /* one bad note must not stop the rest */ }
    if (n % 50 === 49) await new Promise((r) => setTimeout(r, 0)); // let the page breathe on big imports
  }
  return n;
}
const NOTEBOOK_HUE_COUNT = 8;

/** Every note as a Markdown file in a folder named like its notebook, in one zip. */
export function exportMarkdownZipFile() {
  const s = store.get(); const nbs = s.notebooks;
  const pathOf = (id: string | null): string[] => { const out: string[] = []; let cur = id ? nbs[id] : undefined; let guard = 0; while (cur && guard++ < 10) { out.unshift(cur.name); cur = cur.parentId ? nbs[cur.parentId] : undefined; } return out; };
  const list = Object.values(s.notes).filter((n) => n.state !== 'trashed' && !n.lock).map((n) => ({ id: n.id, title: n.title, text: n.text, tags: n.tags, notebookId: n.notebookId, createdAt: n.createdAt, updatedAt: n.updatedAt, md: noteToMarkdown({ title: '', doc: n.doc }) }));
  const bytes = exportMarkdownZip(list, pathOf);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/zip' })); const a = document.createElement('a');
  a.href = url; a.download = `notecary-markdown-${new Date().toISOString().slice(0, 10)}.zip`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast(`Exported ${list.length} note${list.length === 1 ? '' : 's'} as Markdown files${Object.values(s.notes).some((n) => n.lock) ? '. Locked notes are not included.' : ''}`, 'success');
}

/* ------------------------------------------------------- notes folder (I06) */

interface MirrorState { b: MirrorBackend; last: number; written: Record<string, { path: string; text: string }> }
/** Where a Markdown mirror lives: a folder on this computer (I06) or a WebDAV folder (F07). */
interface MirrorBackend { name: string; readAll(): Promise<{ files: FolderFile[]; tooBig: number }>; stat(path: string): Promise<{ text: string; lastModified: number } | null>; write(path: string, text: string): Promise<number>; remove(path: string): Promise<void> }
interface MirrorCfg { supported(): boolean; load(): Promise<MirrorState | null>; save(st: Pick<MirrorState, 'last' | 'written'>): Promise<void>; allowed(st: MirrorState): Promise<boolean>; link(...a: string[]): Promise<string>; forget(): Promise<void> }
export interface FolderReport { wrote: number; removed: number; heldBack: number; updated: number; added: number; copies: number; unchanged: number; skipped: number }
function makeMirror(m: MirrorCfg) {
  return {
    supported: () => m.supported(),
    async status(): Promise<{ name: string; last: number } | null> { const st = await m.load(); return st ? { name: st.b.name, last: st.last } : null; },
    link: m.link,
    unlink: m.forget,
    /** Writes every note that is not locked or in the Trash. A file that was changed in the folder since the last sync is never overwritten. */
    async push(): Promise<FolderReport> {
      const st = await m.load(); if (!st) throw new Error('No folder is chosen.'); if (!(await m.allowed(st))) throw new Error('Permission to change that folder was not given. Press the button again and allow it.');
      const s = store.get(); const nbs = s.notebooks; const r: FolderReport = { wrote: 0, removed: 0, heldBack: 0, updated: 0, added: 0, copies: 0, unchanged: 0, skipped: 0 };
      const pathOf = (id: string | null): string[] => { const out: string[] = []; let cur = id ? nbs[id] : undefined; let g = 0; while (cur && g++ < 10) { out.unshift(cur.name); cur = cur.parentId ? nbs[cur.parentId] : undefined; } return out; };
      const notes = Object.values(s.notes).filter((n) => n.state !== 'trashed' && !n.lock).map((n) => ({ id: n.id, title: n.title, text: n.text, tags: n.tags, notebookId: n.notebookId, createdAt: n.createdAt, updatedAt: n.updatedAt, md: noteToMarkdown({ title: '', doc: n.doc }) }));
      const next: MirrorState['written'] = {}; const files = folderFiles(notes, pathOf); const now = Date.now();
      for (const f of files) {
        const prev = st.written[f.id]; const there = await st.b.stat(f.path);
        if (prev && prev.path !== f.path) { // renamed or moved: remove the old file only if nobody edited it
          const old = await st.b.stat(prev.path); if (old && old.text === prev.text) { await st.b.remove(prev.path); r.removed++; }
        }
        if (there && there.text === f.text) { next[f.id] = { path: f.path, text: f.text }; r.unchanged++; continue; }
        const adopted = !prev && !!there && !there.text.includes('marginalia-id:') && folderBody(there.text) === folderBody(f.text); // a plain file we imported from the folder: same words, safe to give it its id
        if (there && !adopted && (!prev || prev.path !== f.path || prev.text !== there.text)) { if (prev) next[f.id] = prev; r.heldBack++; continue; } // changed in the folder (or a different file with that name): read it first
        await st.b.write(f.path, f.text); next[f.id] = { path: f.path, text: f.text }; r.wrote++;
      }
      for (const [id, w] of Object.entries(st.written)) if (!next[id] && !files.some((f) => f.id === id)) { /* trashed or locked now: its file is left alone */ void w; }
      await m.save({ last: now, written: next }); return r;
    },
    /** Brings in what changed in the folder: edited files update their notes, new files become notes, and a note changed in both places keeps both. */
    async pull(): Promise<FolderReport> {
      const st = await m.load(); if (!st) throw new Error('No folder is chosen.'); if (!(await m.allowed(st))) throw new Error('Permission to read that folder was not given. Press the button again and allow it.');
      const { files } = await st.b.readAll(); const s = store.get();
      const plan = planPull(files, s.notes, st.written, (id) => noteToMarkdown({ title: '', doc: s.notes[id].doc }));
      const r: FolderReport = { wrote: 0, removed: 0, heldBack: 0, updated: plan.updates.length, added: plan.adds.length, copies: plan.conflicts.length, unchanged: plan.unchanged, skipped: plan.skipped };
      for (const u of plan.updates) { const n = store.get().notes[u.id]; if (!n || n.lock) continue; const { title, doc } = markdownToDoc(u.md, n.title); editNote(u.id, { doc, ...(title && title !== n.title ? { title } : {}) }); }
      for (const c of plan.conflicts) { const n = store.get().notes[c.id]; const { title, doc } = markdownToDoc(c.md, n?.title ?? 'Untitled'); commit(createNote({ title: `${title || n?.title || 'Untitled'} (from folder)`, doc, deviceId, notebookId: n?.notebookId ?? null, tags: n?.tags ?? [], properties: {} })); }
      if (plan.adds.length) await applyImportPlan({ notes: plan.adds.map((a) => ({ title: a.title, md: a.md, tags: [], folder: a.folder, pairs: [] })) as never, skipped: [], attachmentsLost: 0 });
      const written = { ...st.written }; // what each file says now is the new starting point, so the next write may bring it up to date
      for (const u of [...plan.updates, ...plan.conflicts]) { const f = files.find((x) => x.path === u.path); if (f) written[u.id] = { path: u.path, text: f.text }; }
      await m.save({ last: Date.now(), written }); return r;
    },
  };
  }


const localBackend = (h: FileSystemDirectoryHandle): MirrorBackend => ({ name: h.name, readAll: () => folderRead(h), stat: (p) => folderStat(h, p), write: (p, t) => folderWrite(h, p, t), remove: (p) => folderRemove(h, p) });
export const folder = makeMirror({
  supported: () => folderSupported(),
  async load() { const h = await repo?.sync.get<FileSystemDirectoryHandle>('folderHandle'); if (!h) return null; return { b: localBackend(h), last: (await repo!.sync.get<number>('folderLast')) ?? 0, written: (await repo!.sync.get<MirrorState['written']>('folderWritten')) ?? {} }; },
  async save(st) { await repo!.sync.set('folderLast', st.last); await repo!.sync.set('folderWritten', st.written); },
  async allowed() { const h = await repo?.sync.get<FileSystemDirectoryHandle>('folderHandle'); return h ? folderAllowed(h) : false; },
  async link() { const h = await pickFolder(); if (!(await folderAllowed(h))) throw new Error('Permission to change that folder was not given.'); await repo!.sync.set('folderHandle', h); await repo!.sync.set('folderLast', 0); await repo!.sync.set('folderWritten', {}); return h.name; },
  async forget() { await repo?.sync.del('folderHandle'); await repo?.sync.del('folderLast'); await repo?.sync.del('folderWritten'); },
});
/** F07: the same Markdown mirror, kept in a WebDAV folder (Nextcloud, ownCloud, a NAS). The address, user name and password stay in this browser only. The WebDAV server has to allow this site (CORS). */
export const dav = makeMirror({
  supported: () => true,
  async load() { const c = await repo?.sync.get<DavConfig>('davConfig'); if (!c) return null; return { b: davBackend(c), last: (await repo!.sync.get<number>('davLast')) ?? 0, written: (await repo!.sync.get<MirrorState['written']>('davWritten')) ?? {} }; },
  async save(st) { await repo!.sync.set('davLast', st.last); await repo!.sync.set('davWritten', st.written); },
  async allowed() { return true; },
  async link(url, user, pass) { const c = cleanDavConfig({ url, user, pass }); if (!c) throw new Error('Enter the folder address (https://…), user name and password.'); if (!davAllowedHere(c.url)) throw new Error(`This copy of Notecary was not built to contact ${new URL(c.url).origin}. Whoever runs it adds that address to VITE_DAV_ORIGINS when building (see docs/DEPLOY.md).`); await davCheck(c); await repo!.sync.set('davConfig', c); await repo!.sync.set('davLast', 0); await repo!.sync.set('davWritten', {}); return davBackend(c).name; },
  async forget() { await repo?.sync.del('davConfig'); await repo?.sync.del('davLast'); await repo?.sync.del('davWritten'); },
});

/* --------------------------------------------------------------- plugins (J07) */
export const pluginStorage = {
  async load(): Promise<unknown[]> { const v = await repo?.getSetting<unknown>('plugins', []); return Array.isArray(v) ? v : []; },
  async save(list: unknown[]) { await repo?.setSetting('plugins', list); },
};
export function pluginInsert(noteId: string, text: string) { tools.insert(noteId, text.split(/\n{2,}/).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)); }
export function pluginCreateNote(title: string, text: string) {
  const { doc } = markdownToDoc(text || ' '); const n = createNote({ title: title || 'Untitled', doc, notebookId: null, tags: ['plugin'], deviceId }); commit(n); toast(`Made the note “${n.title}”.`, 'success');
}

/* --------------------------------------------------------------- reminders (G04) */

export function setReminder(id: string, at: number | null) {
  const n = store.get().notes[id]; if (!n) return;
  commit(touch(n, { properties: withReminder(n, at) }));
  if (at !== null) { toast(`Reminder set for ${new Date(at).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' })}`, 'success'); void askNotifyPermission(); }
}
export const notifyPermission = (): 'granted' | 'denied' | 'default' | 'unsupported' => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
export async function askNotifyPermission(): Promise<string> {
  if (typeof Notification === 'undefined' || Notification.permission !== 'default') return notifyPermission();
  try { return await Notification.requestPermission(); } catch { return 'denied'; }
}
/** Announces reminders whose time has come. Runs while the app is open (and when it comes back to the front); a closed app cannot be woken without a push service. */
export function checkReminders(now = Date.now()): number {
  const due = dueReminders(Object.values(store.get().notes), now);
  due.slice(0, 5).forEach((n) => {
    commit(touch(n, { properties: markReminded(n) }));
    const title = n.title || 'Untitled note';
    toast(`Reminder: ${title}`, 'info', { label: 'Open', run: () => openNote(n.id) });
    if (notifyPermission() === 'granted') {
      const show = (reg?: ServiceWorkerRegistration) => { try { if (reg) void reg.showNotification('Reminder', { body: title, tag: `remind-${n.id}`, data: { id: n.id } }); else new Notification('Reminder', { body: title, tag: `remind-${n.id}` }); } catch { /* the toast already told them */ } };
      if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(show, () => show()); else show();
    }
  });
  if (due.length > 5) { due.slice(5).forEach((n) => commit(touch(n, { properties: markReminded(n) }))); toast(`${due.length - 5} more reminders were due. See them in the Reminders list.`, 'info'); }
  return due.length;
}
let reminderTimer: ReturnType<typeof setInterval> | null = null;
export function startReminders() {
  if (reminderTimer) return;
  reminderTimer = setInterval(() => { checkReminders(); syncGeoWatch(); void connections.feed.push(); void closedAppReminders.push(); }, 20_000);
  void connections.feed.get().then((f) => { feedOn = f.on; }, () => { /* not signed in */ });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkReminders(); });
  setTimeout(() => checkReminders(), 1500);
}
/* ---- Reminders while the app is closed: the browser's push service wakes the service worker at the due time (Web Push). ----
 * Needs: sign-in on a sync server, notification permission, and a browser with push (Chrome, Edge, Firefox, Safari 16.4+ as an installed app). */
export const pushSupported = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;
let pushOn = false; let pushLast = '';
export const closedAppReminders = {
  supported: pushSupported,
  async state(): Promise<'unsupported' | 'off' | 'on' | 'denied'> {
    if (!pushSupported()) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription();
    pushOn = !!sub && !!(repo && (await repo.sync.get<boolean>('pushOn'))); return pushOn ? 'on' : 'off';
  },
  async enable() {
    if (!pushSupported()) throw new Error('This browser cannot receive reminders while it is closed.');
    if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser settings, then try again.');
    const reg = await navigator.serviceWorker.ready; const { key } = (await pushCall(syncDeps(), 'key')) as { key: string };
    const raw = atob(key.replace(/-/g, '+').replace(/_/g, '/')); const appKey = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: appKey }));
    const j = sub.toJSON(); await pushCall(syncDeps(), 'subscribe', { subscription: { endpoint: j.endpoint, p256dh: j.keys?.p256dh, auth: j.keys?.auth } });
    await repo?.sync.set('pushOn', true); pushOn = true; pushLast = ''; await closedAppReminders.push(true);
  },
  async disable() {
    const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription();
    if (sub) { try { await pushCall(syncDeps(), 'unsubscribe', { endpoint: sub.endpoint }); } catch { /* offline: the server drops it on the next failed delivery */ } await sub.unsubscribe(); }
    await repo?.sync.set('pushOn', false); pushOn = false;
  },
  /** Tells the server which reminders are still waiting. Sent again only when the list changes. */
  async push(force = false) {
    if (!pushOn || !repo) return;
    const items = upcomingReminders(Object.values(store.get().notes)).slice(0, 200).map((n) => ({ id: n.id, at: reminderOf(n)!.at, title: n.title || 'Untitled note', noteId: n.id }));
    const key = JSON.stringify(items); if (!force && key === pushLast) return;
    try { await pushCall(syncDeps(), 'schedule', { items }); pushLast = key; } catch { /* offline or signed out: tried again at the next tick */ }
  },
};
/** A tap on a notification (handled in the service worker) asks the open page to show that note. */
export function listenForNotificationTaps() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.addEventListener('message', (e) => { const d = e.data as { type?: string; id?: string } | null; if (d?.type === 'open-note' && typeof d.id === 'string' && store.get().notes[d.id]) openNote(d.id); });
}
/* ---- G05: reminders near a place. Only while the app is open: browsers cannot watch a place for a closed app. ---- */
const geoInside = new Set<string>(); let geoWatch: number | null = null;
export const geoRemindInfo = (id: string) => { const n = store.get().notes[id]; return n ? geoRemindOf(n) : null; };
export function setGeoReminder(id: string, g: GeoRemind | null) {
  const n = store.get().notes[id]; if (!n) return;
  commit(touch(n, { properties: withGeoRemind(n, g) }));
  if (g) { geoInside.delete(id); void askNotifyPermission(); toast(`You will be reminded within ${g.radius} m of ${g.label || 'that place'} while Notecary is open.`, 'success'); }
  syncGeoWatch();
}
/** Starts or stops following the device position, depending on whether any note is waiting for a place. */
export function syncGeoWatch() {
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
  const want = armedGeo(Object.values(store.get().notes)) > 0;
  if (want && geoWatch === null) {
    geoWatch = navigator.geolocation.watchPosition((p) => onGeoPosition(p.coords.latitude, p.coords.longitude, p.coords.accuracy), () => { /* no permission or no fix: nothing to announce */ }, { enableHighAccuracy: false, maximumAge: 30_000, timeout: 60_000 });
  } else if (!want && geoWatch !== null) { navigator.geolocation.clearWatch(geoWatch); geoWatch = null; geoInside.clear(); }
}
export function onGeoPosition(lat: number, lon: number, acc: number | null) {
  for (const { id, g } of geoStep(Object.values(store.get().notes), lat, lon, acc, geoInside)) {
    const n = store.get().notes[id]; const title = n?.title || 'Untitled note'; const where = g.label || 'a place you set';
    toast(`Near ${where}: ${title}`, 'info', { label: 'Open', run: () => openNote(id) });
    if (notifyPermission() === 'granted') {
      const show = (reg?: ServiceWorkerRegistration) => { try { if (reg) void reg.showNotification(`Near ${where}`, { body: title, tag: `geo-${id}`, data: { id } }); else new Notification(`Near ${where}`, { body: title, tag: `geo-${id}` }); } catch { /* the toast already told them */ } };
      if ('serviceWorker' in navigator) navigator.serviceWorker.ready.then(show, () => show()); else show();
    }
  }
}
export const reminderInfo = (id: string) => { const n = store.get().notes[id]; return n ? reminderOf(n) : null; };

/* --------------------------------------------------------------- connections: tokens, email-in, webhooks (J02, J06) */

let feedOn = false; let feedLast = '';
export const connections = {
  tokens: () => tokenListSync(syncDeps()),
  createToken: (name: string, scope: TokenRow['scope']) => tokenCreateSync(syncDeps(), name, scope),
  deleteToken: (id: string) => tokenDeleteSync(syncDeps(), id),
  hooks: () => hookListSync(syncDeps()),
  createHook: (url: string) => hookCreateSync(syncDeps(), url),
  deleteHook: (id: string) => hookDeleteSync(syncDeps(), id),
  /** J09: a private calendar address. The calendar text is made on this device and uploaded whenever it changes while the app is open. */
  feed: {
    get: () => feedCall(syncDeps(), 'get'),
    async on() { await feedCall(syncDeps(), 'new'); feedLast = ''; feedOn = true; await connections.feed.push(true); return connections.feed.get(); },
    async off() { const f = await feedCall(syncDeps(), 'off'); feedOn = false; return f; },
    /** Uploads the calendar if it changed since the last upload (or if forced). Quiet on failure; it is tried again at the next tick. */
    async push(force = false) {
      if (!feedOn || !repo) return;
      const s = store.get(); const { text } = buildIcs(Object.values(s.notes), Object.values(s.notebooks));
      const key = text.replace(/^DTSTAMP:.*$/gm, ''); if (!force && key === feedLast) return;
      try { await feedCall(syncDeps(), 'put', { text }); feedLast = key; } catch { /* offline or signed out */ }
    },
  },
  alias: (sub: 'get' | 'new' | 'off' | 'allow', body: object = {}) => aliasCall(syncDeps(), sub, body),
};


/* --------------------------------------------------------------- AI assistant (M01 to M05) */

/** What may be sent: the shown text only, after the person agreed once. The key never leaves the server. */
export const ai = {
  status: (): Promise<AiStatus> => aiStatusSync(syncDeps()),
  consented: async () => !!(repo && (await repo.sync.get<boolean>('aiConsent'))),
  async consent() { await repo?.sync.set('aiConsent', true); },
  async run(req: AiRequest): Promise<{ text?: string; data?: unknown }> { if (!(await ai.consented())) throw new Error('Agree to send this text first.'); return aiRunSync(syncDeps(), req); },
  /** The notes most likely to hold the answer, with short passages, found on this device. Locked notes are never sent. */
  passages(question: string): { id: string; title: string; text: string }[] {
    const notes = store.get().notes;
    return index.search(question).map((h) => notes[h.id]).filter((n): n is Note => !!n && n.state !== 'trashed' && !n.lock).slice(0, 6)
      .map((n) => ({ id: n.id, title: n.title || 'Untitled', text: n.text.slice(0, 1500) }));
  },
  vocab: (): string[] => [...new Set(Object.values(store.get().notes).flatMap((n) => n.tags))].slice(0, 60),
  insert(noteId: string, paragraphs: string[]) { window.dispatchEvent(new CustomEvent('marginalia:insert-text', { detail: { noteId, paragraphs } })); },
  addTags(noteId: string, tags: string[]) { bulkAddTags([noteId], tags); },
  /** M05: the note's empty properties of a kind the model can fill, in the form the server asks for. */
  emptyFields(noteId: string) { const n = store.get().notes[noteId]; const f = n ? fieldsOf(n) : {}; return store.get().propDefs.filter((d) => d.type !== 'relation' && d.type !== 'rollup' && f[d.id] === undefined).map((d) => ({ id: d.id, name: d.name, type: d.type, options: d.options })); },
  setField(noteId: string, propId: string, value: unknown) { setNoteField(noteId, propId, value); },
};


/* --------------------------------------------------------------- small tools: citation, location, calendar file (G14, E15, J09) */

export const tools = {
  doi: (doi: string) => doiLookupSync(syncDeps(), doi),
  insert(noteId: string, paragraphs: string[]) { window.dispatchEvent(new CustomEvent('marginalia:insert-text', { detail: { noteId, paragraphs } })); },
  setPlace(noteId: string, p: Place | null) { const n = store.get().notes[noteId]; if (n) commit(touch(n, { properties: withPlace(n, p) })); },
  locate(label: string): Promise<Place> {
    return new Promise((resolve, reject) => {
      if (!('geolocation' in navigator)) return reject(new Error('This browser cannot find your location.'));
      navigator.geolocation.getCurrentPosition(
        (pos) => { const p = makePlace(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, Date.now(), label); p ? resolve(p) : reject(new Error('The position that came back was not usable.')); },
        (e) => reject(new Error(e.code === 1 ? 'Location is blocked for this site. Allow it in the browser’s site settings and try again.' : e.code === 3 ? 'Finding your location took too long. Try again.' : 'Your location is not available right now.')),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 60000 });
    });
  },
  /** Downloads task due dates, waiting reminders and exam dates as a calendar file. */
  downloadIcs() {
    const s = store.get(); const { text, events } = buildIcs(Object.values(s.notes), Object.values(s.notebooks));
    if (!events) { toast('Nothing to export yet: no tasks with due dates, reminders or exam dates.', 'info'); return; }
    const url = URL.createObjectURL(new Blob([text], { type: 'text/calendar' })); const a = document.createElement('a');
    a.href = url; a.download = 'notecary.ics'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Exported ${events} calendar item${events === 1 ? '' : 's'}. Locked notes are left out.`, 'success');
  },
};


/* ------------------------------------------------------- comments and mentions (H03) */

export const authorName = (): string => store.get().prefs.authorName?.trim() || (store.get().sync.account?.split('@')[0] ?? '') || 'Me';
export const setAuthorName = (name: string) => void savePrefs({ authorName: name.trim().slice(0, 60) });
export const comments = {
  list: (noteId: string): Comment[] => { const n = store.get().notes[noteId]; return n ? commentsOf(n) : []; },
  add(noteId: string, text: string, anchor?: { blockId: string; quote: string }): Comment | null {
    const n = store.get().notes[noteId]; if (!n || n.state === 'trashed') return null;
    if (n.lock) { toast('Unlock this note to comment on it.', 'error'); return null; }
    const r = withComment(n.properties, { by: authorName(), text, ...(anchor ?? {}) });
    if (!r) { toast('Write something first (and a note can hold up to 300 comments).', 'error'); return null; }
    commit(touch(n, { properties: r.properties })); return r.comment;
  },
  patch(noteId: string, id: string, patch: Parameters<typeof withCommentPatch>[2]) {
    const n = store.get().notes[noteId]; if (!n) return; const props = withCommentPatch(n.properties, id, patch); if (props) commit(touch(n, { properties: props }));
  },
};

/** H07: a student keeps a private, editable copy of a page the teacher handed out. */
export function copyToMine(id: string) {
  const n = store.get().notes[id]; if (!n) return;
  const copy = { ...duplicateNote(n, deviceId), notebookId: null as string | null, title: n.title };
  commit(copy); toast('A copy is in your notes now. Changes you make to it stay with you.', 'success'); openNote(copy.id);
}
