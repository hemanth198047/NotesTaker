# Data Model

Defined before the features that depend on it. IDs are client-generated so every write is idempotent and works offline. All timestamps are epoch milliseconds (UTC).

## Entities

```ts
type ID = string;              // ULID: sortable, client-generated

interface Note {
  id: ID;
  schemaVersion: number;       // editor schema version, drives migrations
  title: string;               // derived from first heading/line if user has not set one
  doc: PMJSON;                 // ProseMirror JSON (source of truth for content)
  text: string;                // plain text derived from doc, used for search + snippets
  notebookId: ID | null;       // null = Inbox
  tags: string[];              // normalised lowercase paths: "chem/organic"
  pinned: boolean;
  favorite: boolean;
  state: 'active' | 'archived' | 'trashed';
  trashedAt: number | null;
  color: string | null;        // reserved S2
  properties: Record<string, unknown>; // reserved S4 (typed metadata)
  createdAt: number;
  updatedAt: number;
  rev: number;                 // local edit counter, used for conflict detection at S4
  deviceId: ID;                // last writer
}

interface Notebook {
  id: ID;
  name: string;
  emoji: string | null;
  parentId: ID | null;         // reserved for nesting, S2
  sort: number;
  examDate: number | null;     // reserved S3 (exam scheduler)
  createdAt: number; updatedAt: number;
  state: 'active' | 'trashed';
}

interface Tag { path: string; color: string | null; icon: string | null; }  // derived + optional styling

interface Revision {            // S2
  id: ID; noteId: ID; at: number; doc: PMJSON; title: string; reason: 'auto' | 'manual' | 'restore';
}

interface Attachment {          // S3
  id: ID; noteId: ID; kind: 'image'|'file'|'audio'|'sketch'|'pdf';
  mime: string; bytes: number; blob: Blob; sha256: string; createdAt: number;
  meta: { w?: number; h?: number; durationMs?: number; ocrText?: string; transcript?: string };
}

interface Link { fromNoteId: ID; toNoteId: ID | null; toTitle: string; blockId?: ID; }  // S2 derived index

interface Card {                // S2 flashcards
  id: ID; noteId: ID; blockId: ID | null; kind: 'basic' | 'cloze'; front: string; back: string;
  due: number; stability: number; difficulty: number; reps: number; lapses: number; state: 0|1|2|3; lastReview: number | null;
}

interface ReviewLog { id: ID; cardId: ID; at: number; rating: 1|2|3|4; elapsedMs: number; }

interface Task { id: ID; noteId: ID; blockId: ID; text: string; done: boolean; due: number | null; repeat: string | null; }   // S2 derived

interface Settings { key: string; value: unknown; }   // theme, density, retention, etc. (device-local, never synced by default)

interface OpLogEntry {          // S1 local, S4 remote
  opId: ID; entity: 'note'|'notebook'|...; entityId: ID; kind: 'put'|'patch'|'delete';
  patch: unknown; at: number; deviceId: ID; synced: boolean;
}
```

## IndexedDB layout (v1)

| Store | Key | Indexes |
|---|---|---|
| `notes` | `id` | `state`, `notebookId`, `updatedAt`, `pinned` |
| `notebooks` | `id` | `parentId` |
| `settings` | `key` | |
| `meta` | `key` | `deviceId`, `seededAt`, `schemaVersion` |

Later versions add `revisions`, `attachments`, `links`, `cards`, `reviews`, `tasks`, `oplog`. `upgrade()` handlers are additive and each has a test that opens a DB created at the previous version.

## Rules

1. **Title** is whatever the user typed; when empty, `displayTitle` falls back to the first line of the note.
2. **Tags** are lowercased, trimmed, `/` separated, max depth 4, no spaces (hyphens). The tag tree is derived from notes, so there is no orphan tag state.
3. **Trash** keeps content for 30 days (configurable); purge runs at startup and after each trash action.
4. **Delete forever** removes the note and, from S3, its attachments in one transaction.
5. **Search text** is stored on the note so the index can be rebuilt without parsing JSON.
6. **Migrations**: `schemaVersion` is checked on read; `migrateNote(n)` upgrades in memory and the result is written back on next save.
7. **Validation**: every write passes through `validateNote` (types, lengths: title ≤ 300 chars, tags ≤ 50 each and ≤ 50 per note, doc ≤ 5 MB serialized). Imports are validated and sanitised the same way.
8. **Backup file** `{ app, version, exportedAt, notes[], notebooks[] }`; restore merges by ID and keeps the newer `updatedAt`.

## Sync mapping (S4)

- Metadata fields (title, notebook, tags, pinned, state): per-field last-writer-wins using `(updatedAt, deviceId)`.
- `doc`: Yjs update per note, stored next to the ProseMirror JSON snapshot. Offline edits merge; no "conflict copy" is needed for text.
- Deletes are tombstones for 30 days.

## Additions in Stage 3.1

- **IndexedDB version 4** adds the `revlog` store: one row per flashcard answer `{ id, cardId, at, grade }` with indexes `cardId` and `at`. It feeds the statistics screen. Deleting a note forever deletes its rows.
- **Settings keys**: `timer` (`{ mode, endsAt, minutes }` or null, so a running timer survives a reload) and `focusLog` (`[{ at, minutes }]`, last 3000 finished focus sessions). Prefs gain `focusMin` and `breakMin`.
- **Document nodes**: inline atom `footnote` `{ text }` (text up to 2000 characters, numbered by position when shown or exported). List items and task items gain `collapsed: boolean` (folded sub-items).
- **Note properties**: `outliner: true` switches a note to outliner mode.
- **Notebook** `examDate` (already in the model) is now editable on the Courses screen.
- **Backup** gains optional `reviewLog` and `focusLog`; older backups restore unchanged and a restore never duplicates log rows.

## Additions in Stage 3.2

- **IndexedDB version 5** adds the `files` store: one record per picture or attachment `{ id, noteId, name, mime, size, kind, createdAt, w?, h?, text?, highlights?, ink?, occlusions?, blob }`, keyed by `id` with an index on `noteId`. The description (everything except `blob`) is also held in memory and is checked by `cleanMeta` whenever it is loaded, saved or imported.
- **Document nodes**: block atom `image` `{ fileId, alt }` and block atom `attachment` `{ fileId, name, size }`. The sanitiser drops either if `fileId` is not a valid id.
- **File fields**: `text` is the PDF text layer or the OCR result (up to 400,000 characters, searched with the note); `highlights` are `{ id, page, rects[0..1], color, note, quote }`; `ink` are strokes `{ color, width, points }` where each point is `[x, y]` or `[x, y, pressure]`, all 0..1, rounded to 4 decimals, at most 3000 strokes of 6000 points; `occlusions` are `{ id, rect }`.
- **Cards**: a picture card is derived, not stored: id `noteId:occ:fileId:boxId`, shown with every box drawn and the target box hidden.
- **Backup** gains optional `files` (each description plus `data`, base64). Older backups restore unchanged; a restore keeps files already on the device.

## Additions in Stage 3.3

- **File records** gain `kind: 'audio'` and the optional fields `duration` (seconds), `marks` (`[{ t, quote }]`: when a block of the note was first typed in while recording, and how that block began) and `segments` (`[{ t, text }]`: speech heard while recording). `text` holds the transcript, so it is searched with the note. All are validated by `cleanMeta`.
- **Document**: a recording is an ordinary `attachment` node; the editor draws a player for audio files. Play buttons beside marked blocks are drawn on screen only and are not stored in the note.
- **Prefs** gain `speechOk` (false by default): the person has allowed the browser's speech recognition.
- **Not stored**: the recording in progress, dictation and lecture mode are held in memory only.
- **IndexedDB** is unchanged (still version 5).

## Additions in Stage 3.4

- **Handwriting pages** are ordinary `image` files with `sketch: true`: the PNG is redrawn from `ink` on every save and `ink` is kept so the page can be continued. `version` (whole number) goes up each time the picture is replaced so open views reload it.
- **Ink points** may carry pen pressure as a third value. Widths are a fraction of the page width (0.001 to 0.05).
- **Scans** are ordinary PDF files (`application/pdf`) named `Scan <date time>.pdf`; with "Make searchable", `text` holds the text read from the pages.
- No database version change: the new fields are optional and are checked by `cleanMeta`.

## Additions in Stage 4.1

- **Block ids**: `paragraph`, `heading`, `blockquote`, `codeBlock`, `listItem`, `taskItem` and `mathBlock` nodes may carry `attrs.bid` (a 6-40 character id). The editor adds one to any block without one and gives a later duplicate a new id; `sanitizeDoc` keeps only well-formed ids.
- **Typed properties**: `PropDef { id, name, type, options[], updatedAt }`, type one of text, number, date, checkbox, select, multi, url; at most 60 definitions and 40 options each. Stored as the settings record `propdefs` = `{ defs, updatedAt }`. A note holds `properties.fields = { [propId]: value }`, kept only for known properties and valid for their type (`cleanFields`).
- **View settings**: settings record `dbView` = `{ mode, groupBy, sortBy, sortDir, filter, notebookId }`.
- **New document nodes**: `blockEmbed { noteId, blockId, title, text }` (title and text are the last seen, for export and for a missing source) and `queryBlock { q }`.
- **Backup**: `propDefs` is added; older backups without it still restore.
- No IndexedDB version change.

## Additions in Stage 4.2

- **Canvas**: `{ id, name, nodes[], edges[], createdAt, updatedAt }`. A node is `{ id, kind: 'note'|'text', x, y, w, h, noteId? , text? }` (world coordinates, width 120–1200, height 60–1200); an edge is `{ id, from, to, label }`. Ids match `[0-9A-Za-z_-]{3,40}`; at most 500 nodes and 1000 edges. Cleaning drops bad ids, duplicates, dangling, self and repeated-direction arrows.
- **Storage**: settings records `canvas:<id>` (one per canvas) and `canvasIds` (list). No IndexedDB version change.
- **Backup**: `canvases` is added; older backups without it still restore. A restored canvas replaces an existing one only if it is newer.

## Additions in Stage 4.3b (sync of the other kinds)

- Synced collections now: `notes`, `notebooks`, `canvases` (id = canvas id), `propdefs` (id = property id), `queries` (id = saved query id), `cards` (id = `<noteId>:...`, so ids may contain `:`), `revlog` (id = review id), `files` (metadata plus `blobHash`; bytes are not in the record). The server accepts ids of `[0-9A-Za-z_.:-]{3,128}`.
- Server table `blobs(user_id, hash, size, data)` primary key `(user_id, hash)`.
- Local data is unchanged apart from dirty marks and base snapshots in the `sync` store for the new collections.

## Additions in Stage 4.3a (sync)

- **IndexedDB v6**: new store `sync` (`{ key, value }`). Keys: `dirty/<coll>/<id>` = `{ n }` (a counter, so a write during a request is not cleared by it), `base/<coll>/<id>` = `{ rev, deleted, data }` (what the server holds), `cursor`, `account` = `{ email, token, since }`, `lastSync`, `activity` (newest first, at most 200: `{ id, at, kind, recId, title, message }`). The token is a random session token for this device, kept in the browser's IndexedDB like all other data; signing out deletes the whole store.
- **Server schema** (SQLite): `users(id, email, salt, hash, created_at)`, `sessions(token_hash, user_id, created_at)`, `counter(seq)`, `records(user_id, coll, id, rev, deleted, data, seq)` primary key `(user_id, coll, id)`, `cids(user_id, cid, coll, id, rev)` primary key `(user_id, cid)`.
- Synced collections: `notes`, `notebooks`. A hard delete (empty Trash) is a tombstone on the server.


## Additions in Stage 4.4 (encryption)

- **Wire format:** with encryption on, a synced record's `data` is `{ id, enc: { v: 1, kid, iv, ct } }` (base64). Attachment bytes on the server are `iv (12 bytes) + AES-GCM ciphertext`, addressed by the SHA-256 of those bytes.
- **Server table** `enc(user_id, kid, bundle, created_at)`; `bundle` = `{ v, kdf: { name: 'argon2id', salt, m, t, p }, pass: { iv, ct }, recovery: { iv, ct } }`.
- **Local `sync` store keys:** `key` (the device's non-extractable CryptoKeys and `kid`), `encOn`, `reseal`, `bm/<kid>/<plain sha256>` (cached ciphertext address), `parked/<coll>/<id>`.
- File records carry `blobHash`: the plaintext hash when not encrypted, the ciphertext hash when encrypted.

## Additions in Stage 4.5

- **Note** gains an optional `lock` envelope `{ v: 1, salt, m, t, p, iv, ct }` (see ARCHITECTURE 5b). When present, `title` is "Locked note", `doc` is an empty document and `text` is empty. It is carried through sync, backups and merges.
- **Server tables:** `mfa(user_id, totp, pending, last_step, recovery)` (recovery holds SHA-256 hashes) and `passkeys(user_id, cred_id, jwk, counter, name, created_at)`. Both are deleted with the account.

## Additions in Stage 5

**Server (SQLite).**
| Table | Columns | Notes |
|---|---|---|
| `shares` | `id` (22 chars, random), `user_id`, `ct` (sealed JSON envelope), `pw` (KDF settings or null), `verifier` (SHA-256 of the client verifier, or null), `views`, `created_at`, `updated_at` | at most 100 per account, 3 MiB each; deleted with the account |
| `spaces` | `id` (`s` + 24 hex), `owner_id`, `name`, `created_at` | records of a space live in `records` under `user_id = space id` |
| `members` | `space_id`, `user_id`, `role` (`owner`, `edit`, `view`), `joined_at` | at most 50 per space |
| `invites` | `hash` (SHA-256 of a random token), `space_id`, `role`, `expires_at`, `uses_left`, `created_at` | the token itself is never stored |

**Sync protocol.** A pushed change may carry `space`; a result may be `forbidden` or `encrypted`; a pulled change carries `space` when it came from a shared notebook. Only the `notes` and `notebooks` collections can be in a space.

**Client.** `Notebook.spaceId?` (set when shared); sync base records carry `scope?` (the space the server last held the record in; absent means the person's own space); `sync/share/<noteId>` holds `{id, key, pw, created, updated}` for links made on this device. No IndexedDB schema change.
