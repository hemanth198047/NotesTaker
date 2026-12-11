import type { PMNode } from '../domain/types';
import type { PropDef } from '../domain/props';
import type { Canvas } from '../domain/canvas';
import { useSyncExternalStore } from 'react';
import type { Note, Notebook } from '../domain/types';
import type { Route } from '../app/route';
import type { TagStyle } from '../domain/colors';
import type { SavedQuery, SmartQuery } from '../domain/queries';
import type { Algo, CardState } from '../domain/srs';
import type { ReviewLog, FocusLog } from '../domain/stats';
import type { FileMeta } from '../domain/files';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
export type Theme = 'system' | 'light' | 'dark';

export interface DbView { mode: 'table' | 'board'; groupBy: string | null; sortBy: string; sortDir: 'asc' | 'desc'; filter: string; notebookId: string | null }

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: { label: string; run: () => void };
}

export type DialogState =
  | null
  | { kind: 'settings' }
  | { kind: 'sync' }
  | { kind: 'lockNote'; id: string }
  | { kind: 'share'; id: string }
  | { kind: 'shareNotebook'; id: string }
  | { kind: 'join' }
  | { kind: 'remind'; id: string }
  | { kind: 'import' }
  | { kind: 'cite'; noteId: string }
  | { kind: 'place'; noteId: string }
  | { kind: 'tags' }
  | { kind: 'comments'; noteId: string }
  | { kind: 'compare'; origId: string; copyId: string }
  | { kind: 'videoRecord'; noteId: string }
  | { kind: 'video'; fileId: string }
  | { kind: 'mathTools'; noteId: string }
  | { kind: 'webEmbed'; noteId: string }
  | { kind: 'ai'; noteId?: string; selection?: string }
  | { kind: 'connections' }
  | { kind: 'shortcuts' }
  | { kind: 'palette' }
  | { kind: 'templates' }
  | { kind: 'notebook'; id: string | null; parentId?: string | null }
  | { kind: 'noteColor'; ids: string[] }
  | { kind: 'tagStyle'; path: string }
  | { kind: 'bulkTag'; ids: string[] }
  | { kind: 'bulkMove'; ids: string[] }
  | { kind: 'history'; id: string }
  | { kind: 'pickBeside' }
  | { kind: 'review'; noteId?: string; notebookId?: string }
  | { kind: 'image'; fileId: string }
  | { kind: 'audio'; fileId: string }
  | { kind: 'sketch'; fileId: string }
  | { kind: 'props' }
  | { kind: 'embed'; noteId: string }
  | { kind: 'scan'; noteId: string }
  | { kind: 'speechConsent'; then: 'dictate' | 'record' }
  | { kind: 'pdf'; fileId: string }
  | { kind: 'stats' }
  | { kind: 'timer' }
  | { kind: 'graph'; noteId?: string }
  | { kind: 'anki' }
  | { kind: 'savedQuery'; id: string | null; qkind: 'smart' | 'search'; seed?: Partial<SmartQuery> }
  | { kind: 'confirm'; title: string; body: string; confirmLabel: string; danger?: boolean; run: () => void };

export type ListView = 'comfortable' | 'compact' | 'cards';
export interface Reading { font: 'serif' | 'sans' | 'mono'; size: number; width: 'narrow' | 'medium' | 'wide'; spacing: 'tight' | 'normal' | 'relaxed' }
export const DEFAULT_READING: Reading = { font: 'serif', size: 17, width: 'medium', spacing: 'normal' };
export interface Prefs { authorName?: string; reading: Reading; theme: Theme; retentionDays: number; welcomeDone: boolean; listView: ListView; tagStyles: Record<string, TagStyle>; collapsedNotebooks: string[]; versionRetentionDays: number; srsAlgo: Algo; newPerDay: number; desiredRetention: number; focusMin: number; breakMin: number; speechOk: boolean; webEmbeds: boolean; workspace?: string }

export interface SyncState {
  account: string | null;
  /** off: readable on the server; on: this device holds the key; locked: the account is encrypted and this device needs the passphrase. */
  encryption: 'off' | 'on' | 'locked';
  status: 'off' | 'idle' | 'syncing' | 'error' | 'offline';
  last: number | null;
  error: string | null;
  pending: number;
  activity: import('../sync/merge').ActivityItem[];
  /** Shared notebooks this person belongs to, with their role in each (H05, H04). */
  spaces: import('../sync/engine').SpaceRow[];
}

export interface AppState {
  accentHue: number | null;
  /** Name of an imported colour set, or null. */
  customTheme: string | null;
  locale: import('../i18n').LocaleId;
  ready: boolean;
  loadError: string | null;
  notes: Record<string, Note>;
  notebooks: Record<string, Notebook>;
  prefs: Prefs;
  save: SaveState;
  saveError: string | null;
  online: boolean;
  updateReady: boolean;
  persisted: boolean | null;
  storageWarning: string | null;
  toasts: Toast[];
  dialog: DialogState;
  route: Route;
  drawerOpen: boolean;
  lastBrowseHash: string;
  /** Ids of notes ticked for a bulk action, in the order they were ticked. */
  selection: string[];
  selectAnchor: string | null;
  focusMode: boolean;
  outlineOpen: boolean;
  savedQueries: SavedQuery[];
  propDefs: PropDef[];
  canvases: Record<string, Canvas>;
  dbView: DbView;
  /** A second note shown beside the open one (desktop only). */
  splitId: string | null;
  /** Bumped to make open editors reload their note from the store (after a restore or an edit made elsewhere). */
  editorEpoch: number;
  sync: SyncState;
  /** Locked notes that are open right now: their real title and body, kept in memory only. */
  unlocked: Record<string, { title: string; doc: PMNode; iv: string }>;
  /** An invitation token from a link, held in memory until the person confirms joining. */
  pendingJoin: string | null;
  cardStates: Record<string, CardState>;
  /** How many new cards have been started today, so the daily allowance holds across sessions. */
  newToday: { date: string; count: number };
  /** What is known about each stored file (not the bytes). */
  files: Record<string, FileMeta>;
  reviewLog: ReviewLog[];
  focusLog: FocusLog[];
  /** A running study timer. `endsAt` is a clock time, so it survives a reload. */
  timer: { mode: 'focus' | 'break'; endsAt: number; minutes: number } | null;
  /** A recording in progress. Only one at a time; `seconds` is what has been recorded so far. */
  recording: { noteId: string; state: 'recording' | 'paused'; seconds: number; speech: boolean; interim: string; heard: number } | null;
  /** Dictation: speech typed into the open note. */
  dictating: { noteId: string; interim: string } | null;
  /** Lecture mode: notes with the slides and recordings beside them. */
  lecture: boolean;
  /** The note being shown as slides. */
  presenting: string | null;
}

const initial: AppState = {
  ready: false,
  loadError: null,
  notes: {},
  notebooks: {},
  prefs: { reading: DEFAULT_READING, theme: 'system', retentionDays: 30, welcomeDone: false, listView: 'comfortable', tagStyles: {}, collapsedNotebooks: [], versionRetentionDays: 30, srsAlgo: 'fsrs', newPerDay: 20, desiredRetention: 0.9, focusMin: 25, breakMin: 5, speechOk: false, webEmbeds: false },
  save: 'idle',
  saveError: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  updateReady: false,
  persisted: null,
  storageWarning: null,
  toasts: [],
  dialog: null,
  accentHue: null,
  customTheme: null,
  locale: 'en',
  route: { view: { kind: 'all' }, noteId: null, create: false },
  drawerOpen: false,
  lastBrowseHash: '#/all',
  selection: [],
  selectAnchor: null,
  focusMode: false,
  outlineOpen: false,
  savedQueries: [],
  propDefs: [],
  canvases: {},
  dbView: { mode: 'table', groupBy: null, sortBy: 'updated', sortDir: 'desc', filter: '', notebookId: null },
  splitId: null,
  editorEpoch: 0,
  unlocked: {},
  sync: { account: null, encryption: 'off', status: 'off', last: null, error: null, pending: 0, activity: [], spaces: [] },
  pendingJoin: null,
  cardStates: {},
  newToday: { date: '', count: 0 },
  files: {},
  reviewLog: [],
  focusLog: [],
  timer: null,
  recording: null,
  dictating: null,
  lecture: false,
  presenting: null,
};

let state = initial;
const listeners = new Set<() => void>();

export const store = {
  get: () => state,
  set(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)) {
    const p = typeof patch === 'function' ? patch(state) : patch;
    state = { ...state, ...p };
    listeners.forEach((l) => l());
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
  /** Tests only. */
  reset() { state = initial; listeners.forEach((l) => l()); },
};

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(store.subscribe, () => selector(state), () => selector(initial));
}
