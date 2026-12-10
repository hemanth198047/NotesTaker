import { useSyncExternalStore } from 'react';
import type { Note, Notebook } from '../domain/types';
import type { Route } from '../app/route';
import type { TagStyle } from '../domain/colors';

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';
export type Theme = 'system' | 'light' | 'dark';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  action?: { label: string; run: () => void };
}

export type DialogState =
  | null
  | { kind: 'settings' }
  | { kind: 'shortcuts' }
  | { kind: 'palette' }
  | { kind: 'templates' }
  | { kind: 'notebook'; id: string | null; parentId?: string | null }
  | { kind: 'noteColor'; ids: string[] }
  | { kind: 'tagStyle'; path: string }
  | { kind: 'bulkTag'; ids: string[] }
  | { kind: 'bulkMove'; ids: string[] }
  | { kind: 'confirm'; title: string; body: string; confirmLabel: string; danger?: boolean; run: () => void };

export type ListView = 'comfortable' | 'compact' | 'cards';
export interface Prefs { theme: Theme; retentionDays: number; welcomeDone: boolean; listView: ListView; tagStyles: Record<string, TagStyle>; collapsedNotebooks: string[] }

export interface AppState {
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
}

const initial: AppState = {
  ready: false,
  loadError: null,
  notes: {},
  notebooks: {},
  prefs: { theme: 'system', retentionDays: 30, welcomeDone: false, listView: 'comfortable', tagStyles: {}, collapsedNotebooks: [] },
  save: 'idle',
  saveError: null,
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  updateReady: false,
  persisted: null,
  storageWarning: null,
  toasts: [],
  dialog: null,
  route: { view: { kind: 'all' }, noteId: null, create: false },
  drawerOpen: false,
  lastBrowseHash: '#/all',
  selection: [],
  selectAnchor: null,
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
