import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react';
import { applyUpdate, canInstall, isStandalone, onInstallChange, promptInstall } from './pwa';
import { t } from '../i18n';
import { ErrorBoundary } from '../ui/ErrorBoundary';
import { store, useStore } from '../state/store';
import {
  closeNote, go, goView, handleRouteChange, init, newNote, receiveShare, openDialog, openNote, setOnline, toggleFocus,
} from '../state/actions';
import { Sidebar } from '../features/sidebar/Sidebar';
import { NoteList, listIds } from '../features/list/NoteList';
import { ShareNotebookDialog } from '../features/sidebar/ShareNotebookDialog';
import { RemindDialog } from '../features/connect/RemindDialog';
import { CommentsDialog } from '../features/editor/CommentsDialog';
import { ImportDialog } from '../features/connect/ImportDialog';
import { VideoPlayDialog, VideoRecordDialog } from '../features/media/VideoDialogs';
import { CompareDialog } from '../features/settings/CompareDialog';
import { MathToolsDialog } from '../features/connect/MathTools';
import { CiteDialog, ManageTagsDialog, PlaceDialog, WebEmbedDialog } from '../features/connect/ToolsDialogs';
import { AiDialog } from '../features/connect/AiDialog';
import { ConnectionsDialog } from '../features/connect/ConnectionsDialog';
import { JoinDialog } from '../features/sidebar/JoinDialog';
import { ShareDialog } from '../features/editor/ShareDialog';
import { LockDialog } from '../features/editor/LockDialog';
import { EditorPane } from '../features/editor/EditorPane';
import { Palette } from '../features/palette/Palette';
import { ReviewDialog } from '../features/review/ReviewDialog';
import { StatsDialog } from '../features/study/StatsDialog';
import { TimerDialog, TimerPill } from '../features/study/Timer';
import { AnkiDialog } from '../features/study/AnkiDialog';
import { GraphDialog } from '../features/graph/GraphDialog';
import { Presentation } from '../features/present/Presentation';
import { HistoryDialog } from '../features/editor/HistoryDialog';
import { PickBesideDialog } from '../features/editor/PickBesideDialog';
import { SavedQueryDialog } from '../features/sidebar/SavedQueryDialog';
import { SyncDialog } from '../features/settings/SyncDialog';
import { BulkMoveDialog, BulkTagDialog, ConfirmDialog, NoteColorDialog, NotebookDialog, TagStyleDialog, SettingsDialog, ShortcutsDialog, TemplatesDialog } from '../features/settings/Dialogs';
import { Welcome } from '../features/onboarding/Welcome';
import { Toasts } from '../ui/Toasts';
import { Icon } from '../ui/Icon';
import { LecturePane } from '../features/media/LecturePane';
import { AudioDialog, SpeechConsentDialog } from '../features/media/AudioDialog';
import { ImageDialog } from '../features/media/ImageDialog';
const SketchDialog = lazy(() => import('../features/media/SketchDialog').then((m) => ({ default: m.SketchDialog })));
const ScanDialog = lazy(() => import('../features/media/ScanDialog').then((m) => ({ default: m.ScanDialog })));
const PdfDialog = lazy(() => import('../features/media/PdfDialog').then((m) => ({ default: m.PdfDialog })));
import { BRAND } from '../brand';
import { routeHref } from './route';
import { readingVars } from './reading';
import { useMedia } from '../ui/useMedia';
import { DatabasePane } from '../features/list/DatabasePane';
import { CanvasPane } from '../features/list/CanvasPane';
import { PropsDialog } from '../features/list/PropsDialog';
import { EmbedDialog } from '../features/editor/EmbedDialog';

function typing(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

function useGlobalKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); openDialog({ kind: 'palette' }); return; }
      if (e.key === 'Escape' && store.get().focusMode && !document.querySelector('[role="dialog"],[role="menu"]')) { toggleFocus(false); return; }
      if (e.defaultPrevented || mod || e.altKey || typing(e.target)) {
        if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[role="menu"]') && matchMedia('(max-width: 699px)').matches && !typing(e.target)) closeNote();
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === 'n') { e.preventDefault(); newNote(); }
      else if (e.key === 'f' && currentNoteId()) { e.preventDefault(); toggleFocus(); }
      else if (e.key === '/') { e.preventDefault(); const el = document.getElementById('list-search'); if (el) el.focus(); else go('#/search/'); }
      else if (e.key === '?') { e.preventDefault(); openDialog({ kind: 'shortcuts' }); }
      else if (e.key === 'j' || e.key === 'k') {
        const ids = listIds.current;
        if (!ids.length) return;
        const cur = ids.indexOf(currentNoteId());
        const next = e.key === 'j' ? Math.min(ids.length - 1, cur + 1) : Math.max(0, cur === -1 ? 0 : cur - 1);
        openNote(ids[next]);
        document.querySelector<HTMLElement>(`[data-note-id="${ids[next]}"]`)?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Escape' && matchMedia('(max-width: 699px)').matches) closeNote();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
const currentNoteId = () => store.get().route.noteId ?? '';

const INSTALL_KEY = 'marginalia-install-dismissed';
/** L05: a polite, one-time offer to install. Chromium gives a prompt we can trigger; iPhone and iPad only have the Share sheet, so we say where it is. */
function InstallOffer() {
  const installable = useSyncExternalStore(onInstallChange, canInstall, () => false);
  const welcomeDone = useStore((s) => s.prefs.welcomeDone);
  const [gone, setGone] = useState(() => { try { return localStorage.getItem(INSTALL_KEY) === '1'; } catch { return false; } });
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (gone || !welcomeDone || isStandalone() || (!installable && !ios)) return null;
  const dismiss = () => { setGone(true); try { localStorage.setItem(INSTALL_KEY, '1'); } catch { /* private mode */ } };
  return (
    <div className="banner banner-info" role="region" aria-label={t('Install the app')}>
      <Icon name="info" size={18} />
      <span>{installable ? t('Install Marginalia to open it in its own window and use it offline.') : t('To install on this device, tap Share, then “Add to Home Screen”.')}</span>
      {installable && <button type="button" className="btn btn-secondary btn-sm" onClick={() => { void promptInstall().then(dismiss); }}>{t('Install')}</button>}
      <button type="button" className="btn btn-quiet btn-sm" onClick={dismiss}>{t('Not now')}</button>
    </div>
  );
}

function Banners() {
  const online = useStore((s) => s.online);
  const update = useStore((s) => s.updateReady);
  const warn = useStore((s) => s.storageWarning);
  return (
    <div className="banners">
      {!online && <div className="banner banner-info" role="status"><Icon name="offline" size={18} /><span><strong>{t("You're offline.")}</strong> {t('Everything still works. Changes stay on this device.')}</span></div>}
      {update && <div className="banner banner-info" role="status"><Icon name="info" size={18} /><span>{t('A new version is ready.')}</span><button type="button" className="btn btn-secondary btn-sm" onClick={applyUpdate}>{t('Reload to update')}</button></div>}
      <InstallOffer />
      {warn && <div className="banner banner-warn" role="alert"><Icon name="alert" size={18} /><span>{warn}</span></div>}
    </div>
  );
}

function TabBar() {
  const view = useStore((s) => s.route.view.kind);
  const tab = (href: string, icon: 'notes' | 'search' | 'folder', label: string, active: boolean) => (
    <a href={href} className={`tab${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined}><Icon name={icon} size={22} /><span>{label}</span></a>
  );
  return (
    <nav className="tabbar" aria-label="Main">
      {tab(routeHref({ kind: 'all' }), 'notes', 'Notes', !['search', 'library'].includes(view))}
      {tab(routeHref({ kind: 'search', q: '' }), 'search', 'Search', view === 'search')}
      {tab(routeHref({ kind: 'library' }), 'folder', 'Library', view === 'library')}
      <button type="button" className="tab" onClick={() => openDialog({ kind: 'settings' })}><Icon name="settings" size={22} /><span>{t('Settings')}</span></button>
    </nav>
  );
}

function DialogHost() {
  const d = useStore((s) => s.dialog);
  if (!d) return null;
  switch (d.kind) {
    case 'settings': return <SettingsDialog />;
    case 'sync': return <SyncDialog />;
    case 'lockNote': return <LockDialog id={d.id} />;
    case 'share': return <ShareDialog id={d.id} />;
    case 'shareNotebook': return <ShareNotebookDialog id={d.id} />;
    case 'join': return <JoinDialog />;
    case 'remind': return <RemindDialog id={d.id} />;
    case 'import': return <ImportDialog />;
    case 'webEmbed': return <WebEmbedDialog noteId={d.noteId} />;
    case 'comments': return <CommentsDialog noteId={d.noteId} />;
    case 'mathTools': return <MathToolsDialog noteId={d.noteId} />;
    case 'videoRecord': return <VideoRecordDialog noteId={d.noteId} />;
    case 'video': return <VideoPlayDialog fileId={d.fileId} />;
    case 'compare': return <CompareDialog origId={d.origId} copyId={d.copyId} />;
    case 'tags': return <ManageTagsDialog />;
    case 'cite': return <CiteDialog noteId={d.noteId} />;
    case 'place': return <PlaceDialog noteId={d.noteId} />;
    case 'ai': return <AiDialog noteId={d.noteId} selection={d.selection} />;
    case 'connections': return <ConnectionsDialog />;
    case 'shortcuts': return <ShortcutsDialog />;
    case 'palette': return <Palette />;
    case 'templates': return <TemplatesDialog />;
    case 'notebook': return <NotebookDialog id={d.id} parentId={d.parentId} />;
    case 'noteColor': return <NoteColorDialog ids={d.ids} />;
    case 'tagStyle': return <TagStyleDialog path={d.path} />;
    case 'bulkTag': return <BulkTagDialog ids={d.ids} />;
    case 'bulkMove': return <BulkMoveDialog ids={d.ids} />;
    case 'history': return <HistoryDialog id={d.id} />;
    case 'review': return <ReviewDialog noteId={d.noteId} notebookId={d.notebookId} />;
    case 'stats': return <StatsDialog />;
    case 'timer': return <TimerDialog />;
    case 'anki': return <AnkiDialog />;
    case 'graph': return <GraphDialog noteId={d.noteId} />;
    case 'image': return <ImageDialog fileId={d.fileId} />;
    case 'pdf': return <Suspense fallback={null}><PdfDialog fileId={d.fileId} /></Suspense>;
    case 'sketch': return <Suspense fallback={null}><SketchDialog fileId={d.fileId} /></Suspense>;
    case 'scan': return <Suspense fallback={null}><ScanDialog noteId={d.noteId} /></Suspense>;
    case 'props': return <PropsDialog />;
    case 'embed': return <EmbedDialog noteId={d.noteId} />;
    case 'audio': return <AudioDialog fileId={d.fileId} />;
    case 'speechConsent': return <SpeechConsentDialog then={d.then} />;
    case 'pickBeside': return <PickBesideDialog />;
    case 'savedQuery': return <SavedQueryDialog id={d.id} qkind={d.qkind} seed={d.seed} />;
    case 'confirm': return <ConfirmDialog {...d} />;
  }
}

function MainPane() {
  const noteId = useStore((s) => s.route.noteId);
  const note = useStore((s) => (s.route.noteId ? s.notes[s.route.noteId] : undefined));
  const ready = useStore((s) => s.ready);
  const view = useStore((s) => s.route.view.kind);
  const empty = useStore((s) => Object.keys(s.notes).length === 0);
  const welcomeDone = useStore((s) => s.prefs.welcomeDone);
  const split = useStore((s) => (s.splitId && s.notes[s.splitId]?.state !== 'trashed' ? s.notes[s.splitId] : undefined));
  const epoch = useStore((s) => s.editorEpoch);
  const wide = useMedia('(min-width: 1100px)');
  const wideEnough = useMedia('(min-width: 900px)');
  const lecture = useStore((s) => s.lecture);
  const lectureWide = useMedia('(min-width: 900px)');
  const [lectureTab, setLectureTab] = useState<'notes' | 'materials'>('notes');
  if (!ready) return <div className="main-empty" aria-busy="true"><div className="sk sk-title" style={{ width: '40%' }} /></div>;
  if (note) {
    if (lecture && note.state !== 'trashed') {
      if (lectureWide) return <div className="split lecture-split"><EditorPane key={`${note.id}:${epoch}`} note={note} /><LecturePane note={note} /></div>;
      return (
        <div className="lecture-tabs">
          <div className="seg" role="tablist" aria-label="Lecture view">
            <button type="button" role="tab" aria-selected={lectureTab === 'notes'} className={lectureTab === 'notes' ? 'on' : ''} onClick={() => setLectureTab('notes')}>{t('Notes')}</button>
            <button type="button" role="tab" aria-selected={lectureTab === 'materials'} className={lectureTab === 'materials' ? 'on' : ''} onClick={() => setLectureTab('materials')}>Slides and audio</button>
          </div>
          <div hidden={lectureTab !== 'notes'} className="lecture-tab-body"><EditorPane key={`${note.id}:${epoch}`} note={note} /></div>
          {lectureTab === 'materials' && <div className="lecture-tab-body"><LecturePane note={note} /></div>}
        </div>
      );
    }
    const second = split && wide && split.id !== note.id ? split : undefined;
    if (second) return <div className="split"><EditorPane key={`${note.id}:${epoch}`} note={note} /><EditorPane key={`s-${second.id}:${epoch}`} note={second} secondary /></div>;
    return <ErrorBoundary kind="pane" resetKey={note.id}><EditorPane key={`${note.id}:${epoch}`} note={note} /></ErrorBoundary>;
  }
  if (noteId) {
    return (
      <div className="main-empty">
        <Icon name="alert" size={28} />
        <h2>We couldn't find that note</h2>
        <p>It may have been deleted, or the link is from another device.</p>
        <button type="button" className="btn btn-secondary" onClick={() => goView({ kind: 'all' })}>{t('Go to all notes')}</button>
      </div>
    );
  }
  if (empty && !welcomeDone) return <Welcome />;
  if (view === 'canvas' && wideEnough) return <CanvasPane />;
  if (view === 'database' && wideEnough) return <DatabasePane />; // on narrow screens the list column shows it instead
  return (
    <div className="main-empty">
      <div className="empty-art"><Icon name="notes" size={28} /></div>
      <h2>Pick a note, or start a new one</h2>
      <p>Press <kbd className="kbd">N</kbd> for a new note or <kbd className="kbd">Ctrl</kbd> <kbd className="kbd">K</kbd> to jump anywhere.</p>
      <button type="button" className="btn btn-primary" onClick={() => openDialog({ kind: 'templates' })}><Icon name="plus" size={18} /> {t("New note")}</button>
    </div>
  );
}

export function App() {
  const route = useStore((s) => s.route);
  const loadError = useStore((s) => s.loadError);
  const focus = useStore((s) => s.focusMode);
  const lectureOn = useStore((s) => s.lecture);
  const wideApp = useMedia('(min-width: 1100px)');
  const splitOn = useStore((s) => s.splitId !== null && !!s.notes[s.splitId] && s.route.noteId !== null);
  const reading = useStore((s) => s.prefs.reading);
  const readingStyle = readingVars(reading);
  const presenting = useStore((s) => s.presenting);
  const welcome = useStore((s) => s.ready && Object.keys(s.notes).length === 0 && !s.prefs.welcomeDone);
  useGlobalKeys();

  useEffect(() => {
    window.addEventListener('hashchange', handleRouteChange);
    window.addEventListener('online', () => setOnline(true));
    window.addEventListener('offline', () => setOnline(false));
    void init().then(() => { if (!receiveShare()) handleRouteChange(); });
    handleRouteChange();
    return () => window.removeEventListener('hashchange', handleRouteChange);
  }, []);

  if (loadError) {
    return (
      <main className="fatal" role="alert">
        <Icon name="alert" size={32} />
        <h1>{BRAND.name} can't open its storage</h1>
        <p>Your browser blocked local storage, which is where notes are kept. This usually happens in private windows or when site data is disabled.</p>
        <p className="muted">{loadError}</p>
        <button type="button" className="btn btn-primary" onClick={() => location.reload()}>{t('Try again')}</button>
      </main>
    );
  }

  return (
    <div className="app" data-note-open={route.noteId ? 'true' : 'false'} data-view={route.view.kind} data-welcome={welcome ? 'true' : 'false'} data-focus={focus ? 'true' : 'false'} data-split={splitOn && wideApp ? 'true' : 'false'} data-lecture={lectureOn && route.noteId ? 'true' : 'false'} style={readingStyle}>
      <a className="skip" href="#main">Skip to the note</a>
      <Banners />
      <div className="shell">
        <Sidebar />
        <NoteList />
        <main id="main" className="main-pane" tabIndex={-1}><MainPane /></main>
      </div>
      <TabBar />
      <TimerPill />
      <Toasts />
      <DialogHost />
      {presenting && <Presentation noteId={presenting} />}
    </div>
  );
}
