# Architecture

## 1. Stack and why

| Layer | Choice | Reason | Licence |
|---|---|---|---|
| Language | TypeScript (strict) | Catches schema drift across modules | Apache-2.0 |
| UI | React 19 | Ecosystem, team familiarity, concurrent rendering | MIT |
| Build | Vite | Fast dev loop, simple config, ESM output | MIT |
| Editor | TipTap 3 on ProseMirror | Schema-first documents, Yjs binding exists for S5 | MIT |
| Storage | IndexedDB through `idb` | Works offline everywhere; Blob support for S3 | ISC |
| Search | MiniSearch | Small, in-memory, fuzzy and prefix | MIT |
| Styling | Plain CSS with custom properties | Design tokens map 1:1 to variables, no runtime | n/a |
| Tests | Vitest + fake-indexeddb, Playwright (screenshots, a11y smoke) | Fast unit tests, real-browser check | MIT / Apache-2.0 |
| Server (S4) | Node + Fastify + Postgres | Boring, well supported; decision recorded at S4 | MIT |

Deliberately not used: a global state library (a 60-line store is enough), a UI kit (the design system is custom), a PWA plugin (the service worker is ~80 lines).

## 2. Module map

```
src/
  brand.ts              name, colours used in manifest
  main.tsx              entry, registers service worker
  app/                  shell, routing (hash-based), layout, command palette
  domain/               pure TypeScript, no React, no DOM
    types.ts            entities (see DATA_MODEL)
    notes.ts            create/duplicate/derive title/validate
    tags.ts             normalise + build tree
    search.ts           index wrapper + snippet builder
    markdown.ts         ProseMirror JSON <-> Markdown (export/import)
    templates.ts        built-in templates
    migrate.ts          schema migrations
  data/                 persistence boundary
    db.ts               IndexedDB open + upgrade
    repo.ts             NoteRepo, NotebookRepo (the only code that touches IDB)
    backup.ts           export/import JSON
  state/                store.ts (subscribe/get), actions.ts (all mutations)
  features/             one folder per feature area, each exports a UI + registers commands
    editor/ list/ sidebar/ search/ settings/ onboarding/
  ui/                   design-system components (Button, IconButton, Menu, Dialog, Toast, ...)
  styles/               tokens.css, base.css, components.css
public/                 manifest, icons, sw.js, offline.html
```

**Boundary rules**
1. `domain/` imports nothing from React, the DOM, or `data/`.
2. Only `data/repo.ts` talks to IndexedDB.
3. UI never writes to repo directly; it calls `state/actions.ts`.
4. A feature registers **commands** (id, title, shortcut, run, when). The palette, shortcuts sheet and menus read the same registry, so new features show up everywhere.

## 3. Data flow

```
UI event → action → (validate) → repo.put (IDB tx) → store.set → subscribers re-render
                                        ↘ search.update (incremental)
                                        ↘ oplog.append (S4)
```

Editor changes are debounced (600 ms idle, forced on blur, tab hide and `pagehide`). The save state machine is `idle → dirty → saving → saved | error`. On error the note stays dirty, the header shows the error, and a retry runs with backoff; the in-memory editor content is never replaced by stored content while dirty.

## 4. Offline and PWA

- App shell precached by the service worker (cache-first for hashed assets, network-first for `index.html` with offline fallback).
- All data reads and writes are local, so offline works by construction.
- `navigator.storage.persist()` requested after the first note is saved.
- Update flow: new service worker waits, UI shows "Update ready, reload", never forces a reload mid-edit.
- iOS: no install prompt, no Background Sync; settings show Add-to-Home-Screen steps.

## 5. Sync design (S4, built in 4.3a and 4.3b)

**What syncs:** notes, notebooks (4.3a); canvases (one record per canvas, merged card by card and arrow by arrow), property definitions (one record per definition), saved queries / smart folders (one per query), flashcard schedules (one per card; the more recent review wins), the review log (append-only, one record per review), and attachment files (4.3b). **Stays on each device by design:** preferences and theme, the study timer, the focus log, the per-day new-card count. A record that lives inside a settings value (canvas, definitions, queries) is exposed to the engine as its own record by `repo.sync.getRec/applyRec`, and `setSetting` marks the right ids dirty in the same transaction, including ids that disappeared (so deletions propagate).

**Attachments (4.3b):** the file record carries a `blobHash` (SHA-256 of the bytes). Before pushing a file record the client asks `POST /api/blobs/missing` and uploads only absent bytes with `PUT /api/blob/<sha256>`; the server checks the hash, stores bytes per user (identical files once; 512 MB per account, 40 MB per upload). When pulling, the client fetches `GET /api/blob/<sha256>`, verifies the hash and writes record and bytes together; if the download fails the record is skipped and the cursor does not advance, so it is retried. **A record the server cannot take** (an id outside `[0-9A-Za-z_.:-]{3,128}`, a record over about 4 MB, bytes refused as too large or storage full) is *set aside*, not retried in a loop: the client stores a `parked/<coll>/<id>` mark, shows it in Activity, keeps syncing everything else, and tries again when that record is edited. A batch is capped at 150 records or about 8 MB. A file whose bytes the server no longer has (404) is given up on, with an Activity entry, so the cursor can move on. **End-to-end encryption (4.4).** See section 5a. **Account deletion:** `POST /api/account/delete { password }` removes the user's sessions, records, change ids and bytes in one transaction.

**Server** (`server/`, Node built-ins only): one origin serves `dist/` and `/api`, so the production CSP (`connect-src 'self'`) needs no change and the service worker passes `/api/*` straight to the network. Storage is behind a small `SyncStore` shape; the implemented adapter is SQLite (`node:sqlite`). Tables: `users` (scrypt hash), `sessions` (SHA-256 of the token), `records` (user, collection, id, `rev`, tombstone flag, JSON, `seq`), `cids` (unique per user, so a retried change is applied once) and one counter that gives every write a global increasing `seq`. Every query is scoped by the user id found from the token. Limits: 12 MB request body, 4 MB record, 200 changes per request, per-IP and per-user rate limits.

**Protocol**: `POST /api/sync { cursor, changes[] }`. Each change is `{ cid, coll, id, baseRev, deleted, data }`. The server accepts a change only if `baseRev` equals the record's current `rev` (it then becomes `rev + 1`); otherwise it answers `conflict` with the current record. The response also carries every record changed after `cursor` (latest state only, paged by 200). Ordering uses server `rev` and `seq`, never device clocks, with one stated exception: for a flashcard's schedule the merge compares the `last` review time recorded on the device (a review is a real-world event; the review log keeps every entry either way).

**Client**: the repo marks a record dirty in the *same IndexedDB transaction* as every local write, so a crash cannot lose a mark. Marks are coalesced per record (the outbox is state-based: the current record is sent at push time, not a log of keystrokes). IndexedDB v6 adds a `sync` store holding the dirty marks, a *base snapshot* per record (the exact copy the server holds), the cursor, the account and the Activity log. The engine (`src/sync/engine.ts`) pushes, then merges what came back with `src/sync/merge.ts` (pure, unit-tested). Writes from the server go through `applyNote`/`applyNotebook`, which refuse if the record was written locally since it was read, so a keystroke is never overwritten, and they do not mark the record dirty. Server data is untrusted: it is cleaned (`sanitizeDoc`, field coercion, id checks) before it is stored.

**Merge rules** (three-way against the base snapshot): a field changed on one side takes that side; changed the same way on both takes it; changed differently on both: the server's value wins and an Activity entry says so. The **note body is never resolved by choosing**: the local body is kept and the other device's body is saved as a new "(conflict copy)" note, so no text is lost. Property values merge key by key. **Edits beat deletes** in both directions (delete on one device and edit on the other keeps the edit and logs it).

**When it runs**: on open, on coming back online, when the tab becomes visible, about 2.5 s after a local change, every 60 s while open, and from "Sync now". Before each run the editor is asked to save pending typing, and a note open in the editor is re-opened if sync changed it. iOS has no Background Sync API, so nothing syncs while the app is closed.

**First sign-in** on a device with notes marks everything dirty and merges by id; it never replaces either side.

**Not done**: Yjs/CRDT text merging (deferred: TipTap's collaboration extension replaces the History extension and would rework undo, block ids, versions and embeds; the conflict-copy rule is the interim answer); WebSocket push (sync is poll-and-trigger); Postgres adapter; end-to-end encryption (K items); attachments; password reset and email verification.

## 5a. End-to-end encryption (S4, 4.4)

**Where it sits:** at the network boundary only. The device encrypts when it builds a change and decrypts what comes back (including the `current` record of a conflict) before the merge code sees it, so local data, base snapshots and merges stay readable on the device and are unchanged.

**Keys:** a random 256-bit data key (DK). A passphrase is turned into a wrapping key with Argon2id (memory 64 MiB, 3 passes; parameters are stored in the bundle so they can be raised later). DK is stored on the server only as a *bundle*: DK wrapped by the passphrase key, and DK wrapped by a random 32-byte recovery key shown once as 13 groups of letters. The device keeps DK as two non-extractable keys (AES-GCM and an HMAC key derived with HKDF) and its fingerprint `kid` in IndexedDB. The encryption passphrase is separate from the login password and never sent.

**Records:** `{ id, enc: { v, kid, iv, ct } }`. `id` stays readable because the server needs it. The associated data binds the version, `kid`, collection and id, so the server cannot move one record's ciphertext onto another (tested). `rev` is not bound, so the server could replay an older version of a record (rollback); this is not defended against.

**Attachments:** whole-file AES-GCM. The IV is derived from the file with the HMAC key, so the same file always gives the same ciphertext and the same address (the SHA-256 of the ciphertext). That lets the server keep one copy and lets the client skip uploads it already has; it also lets the server see that two files are identical.

**Server rules:** the account row stores the bundle and `kid`. Once on, the server refuses any change whose data is not an envelope with that `kid` (HTTP 409, `code: encrypted`). Every sync response says whether the account is encrypted. Turning it on deletes the account's readable attachment bytes; the client re-sends every record sealed (`reseal`), and the server then checkpoints the log and runs `VACUUM` with `secure_delete` on, so readable text does not linger in the database file. A test searches the raw database file and log for marker words from a note title, body, tag, canvas text and an attachment: no hits.

**Devices:** a device without the matching key stops the sync run *before* touching anything (cursor and bases unchanged) and shows the unlock form; after unlocking, everything arrives. A device that has a key refuses a server that claims the account is not encrypted, and a record that is not sealed with the account's key is treated as unusable. The first device to see a bundle trusts it (a malicious server could substitute its own for a new device); after that the fingerprint is pinned.

**Not covered:** the server still sees account email, record ids (note ids are time-ordered, card ids contain note ids), collection names, sizes, counts and timing; backups downloaded from the app are plain JSON; no passphrase change, no key rotation, no way to turn it off; local data on the device is not encrypted at rest (locked notes, K02, is planned for 4.5).

## 5b. Locked notes and two-step sign-in (S4, 4.5)

**Locked notes.** A locked note stores a generic title ("Locked note"), an empty body and a `lock` envelope: `{ v, salt, m, t, p, iv, ct }`. `ct` is AES-256-GCM of `{ title, doc }`, bound to the note id, under a key made from the passcode with Argon2id (19 MiB, 2 passes). The first locked note chooses the passcode and its salt; later notes reuse the salt and must be locked with the same passcode (checked by opening an existing locked note). The decrypted text lives only in memory (`store.unlocked`), edits are re-sealed asynchronously (latest write wins), derived keys are dropped on auto-lock (5 minutes, or after a minute in the background) and the open copy is dropped when the note changes on another device. Because the normal fields are empty, nothing else needs to know: search, links, flashcards, exports and sync see the sealed note; version history is deleted at lock time and never written for a locked note. A conflict on a lock keeps both sealed versions (conflict copy). **Not covered:** attached files and pictures, tags, notebook, colour and dates are not sealed; the passcode cannot be reset; no biometric unlock.

**Two-step sign-in.** After a correct password, if the account has a second step the server returns a short-lived ticket instead of a session (6 tries, 5 minutes). The ticket is redeemed with a TOTP code (30 s steps, one step of drift, a step can be used once), a recovery code (stored as SHA-256, each works once) or a passkey assertion. Passkeys are verified with Node's `crypto`: the client data type, challenge and origin, the RP id hash, the user-present flag, an increasing signature counter and the ES256 signature. Registration accepts attestation `none` and ES256 only. Anything that checks a secret is rate limited. The relying party id is the host name the page is served from (set `PUBLIC_ORIGIN` behind a proxy). This protects the sign-in to the sync account; it is separate from the encryption passphrase.

## 6. Security and privacy

- **Content Security Policy**: `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'`; no remote scripts or fonts. (TipTap sets inline styles, so `style-src` needs `unsafe-inline`; scripts do not.)
- **Sanitisation**: editor content is a ProseMirror schema, so unknown nodes cannot exist. Imported Markdown/HTML goes through the schema parser (which drops disallowed nodes) and links are restricted to `http`, `https`, `mailto`, `tel`.
- **Secrets**: none in the frontend. AI keys (S7) live on the server or are entered by the user and stored only locally.
- **At rest**: S1 stores plaintext in the browser profile, same as any web app. S4 adds optional E2EE (WebCrypto AES-GCM, key from passphrase via Argon2id). UI never calls a lock "encrypted" before then.
- **Backups**: the JSON backup is plaintext; the export dialog says so.
- **Dependencies**: allow-list of permissive licences, checked by `npm run licenses`.

## 7. Accessibility

Semantic landmarks (`nav`, `main`, `aside`), a skip link, visible focus ring (2 px, 3:1 against both neighbours), `prefers-reduced-motion` respected, 44 px minimum touch targets, ARIA only where native elements are not enough, live region for save state and toasts, dialogs trap focus and restore it.

## 8. Testing strategy

| Level | What | Tool |
|---|---|---|
| Unit | domain functions (title derivation, tag tree, markdown round-trip, search snippets, validation, migrations) | Vitest |
| Integration | repo against fake-indexeddb: CRUD, trash purge, backup/restore, upgrade from previous version | Vitest |
| Browser | boot, create/edit/search flow, theme, responsive screenshots at 390, 820, 1280 px, console errors | Playwright with system Chrome |
| Manual | screen reader, real iOS/Android install | listed as open items until done |

## 9. What the web cannot do (and the plan)

| Capability | Limit | Alternative |
|---|---|---|
| Home-screen widgets (J04) | not available to web apps | PWA app shortcuts now; Capacitor wrapper with native widgets in S8 |
| Location reminders (G05) | no geofencing in browsers | native wrapper in S8 |
| Siri / system share on iOS (J03, J05) | no Web Share Target on iOS Safari | `/new?...` URL for Shortcuts; Android Web Share Target; native extension in S8 |
| Background sync on iOS (F05) | Background Sync API not supported | sync on open and on resume |
| Closed-app reminders on iOS (G04) | Web Push only for installed PWAs on 16.4+ | same, with install guidance |
| Local folder as storage on Safari (I06) | File System Access API not supported | ZIP export/import |
| Apple Pencil squeeze/hover (L06) | not exposed | native wrapper |

**Native path**: because the app is plain web code with a clean `data/` boundary, S8 wraps it with Capacitor for iOS/Android, adding plugins for widgets, geofencing, share extensions and background tasks, with no rewrite of `domain/` or `features/`.

## 5c. Sharing (Stage 5)

Full design and decisions: `docs/SHARING.md`. In short:

- **Share links** (`src/sync/share.ts`, `src/share/`, `share.html`, `/api/share/*`): the browser seals a snapshot with AES-256-GCM; the key stays in the link's `#` part (or comes from a password through Argon2id + HKDF, with a separate verifier the server checks). The server stores ciphertext only. The viewer is a second Vite entry with its own CSP, no storage and no app code, and sanitises after decrypting.
- **Shared notebooks** (`/api/spaces/*`, `spaces`, `members`, `invites` tables; `src/sync/engine.ts` routing): a space is stored like a user, under its own id. Every pushed change names its space; the server checks the sender's role on each one. One global sequence number keeps the single sync cursor. The engine remembers where the server last held each record (`base.scope`), so moving a note between "mine" and a shared notebook is a removal plus an addition, and the echo of its own removal is ignored.
- Not built: comments (H03) and real-time co-editing (H02); see SHARING.md section 3.
