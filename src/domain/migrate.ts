import { SCHEMA_VERSION, type Note } from './types';

/** Upgrade a note read from storage to the current schema, in memory. Saved back on next write. */
export function migrateNote(n: Note): Note {
  let note = n;
  // Future: if (note.schemaVersion < 2) note = { ...v1ToV2(note), schemaVersion: 2 };
  if (note.schemaVersion === undefined) note = { ...note, schemaVersion: 1 };
  if (note.schemaVersion > SCHEMA_VERSION) {
    // Written by a newer app version: keep as is rather than corrupting it.
    return note;
  }
  return note;
}
