import type { Repo } from '../../src/data/repo';
import type { SyncDeps } from '../../src/sync/engine';
import type { Note, Notebook } from '../../src/domain/types';
import type { SavedQuery } from '../../src/domain/queries';
import type { PropDef } from '../../src/domain/props';

/** What every tool screen gets from the app: the data, the database, and the few things a screen may ask the app to do. */
export interface Ctx {
  repo: Repo; deps: SyncDeps | null; device: string; server: string;
  notes: Note[]; notebooks: Notebook[]; saved: SavedQuery[]; defs: PropDef[];
  reload(): Promise<void>; open(id: string): void; sync(): Promise<void>;
  /** Saves a note (new or changed) and refreshes the app's lists. */
  save(n: Note): Promise<void>; say(msg: string): void;
}
