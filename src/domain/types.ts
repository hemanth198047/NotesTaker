export type ID = string;

/** ProseMirror JSON node. Kept loose on purpose: the editor schema is the real validator. */
export interface PMNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: PMNode[];
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  text?: string;
}

export type NoteState = 'active' | 'archived' | 'trashed';

export interface Note {
  id: ID;
  schemaVersion: number;
  title: string;
  doc: PMNode;
  text: string;
  notebookId: ID | null;
  tags: string[];
  pinned: boolean;
  favorite: boolean;
  state: NoteState;
  trashedAt: number | null;
  color: string | null;
  properties: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  rev: number;
  deviceId: ID;
  /** Present on a locked note (K02): its real title and body are inside this envelope, sealed with a passcode. */
  lock?: import('./lock').LockEnv;
}

export interface Notebook {
  id: ID;
  /** Set when this notebook is shared with other people (H05): the server-side space its notes live in. */
  spaceId?: string;
  name: string;
  emoji: string | null;
  hue: number; // 0-7 index into the notebook palette
  parentId: ID | null;
  sort: number;
  examDate: number | null;
  createdAt: number;
  updatedAt: number;
  state: 'active' | 'trashed';
}

export interface Backup {
  app: 'marginalia';
  version: 1;
  exportedAt: number;
  notes: Note[];
  notebooks: Notebook[];
  /** Smart folders and saved searches. Absent in older backups. */
  savedQueries?: import('./queries').SavedQuery[];
  /** Study progress for flashcards. Absent in older backups. */
  cardStates?: import('./srs').CardState[];
  /** Every answer given while studying, for statistics. Absent in older backups. */
  reviewLog?: import('./stats').ReviewLog[];
  focusLog?: import('./stats').FocusLog[];
  /** Definitions of typed properties. Absent in older backups. */
  propDefs?: import('./props').PropDef[];
  /** Canvases. Absent in older backups. */
  canvases?: import('./canvas').Canvas[];
  /** Pictures, PDFs and attachments, with their bytes as base64. Absent in older backups. */
  files?: BackupFile[];
}

export type BackupFile = import('./files').FileMeta & { data: string };

export const SCHEMA_VERSION = 1;
export const LIMITS = { title: 300, tag: 50, tags: 50, docBytes: 5_000_000, notebookName: 80 };
export const TRASH_RETENTION_DAYS = 30;
