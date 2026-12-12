# Sharing and collaboration (Stage 5)

Status of the rows: H01 and H06 (share links), H05 and H04 (shared notebooks with read / edit roles) are built. Batch D adds H03 (comments and mentions), a block-level form of H02 (see section 4), H07 (class links) and H08 (publishing domain). Character-level real-time co-editing is **not built**; section 3 says why.

## 1. Share links (H01, H06)

**What it is.** A read-only snapshot of one note, opened at `https://<server>/share.html#<id>.<key>`.

**How it is protected.**
- The browser makes a random 256-bit key, seals `{title, doc, time}` with AES-256-GCM (additional data `share|1|key`) and uploads only the sealed bytes. The server stores the sealed bytes under a random 128-bit id it chose. It never sees the key or the text.
- The key sits after the `#`. Browsers do not send that part to any server, so it is absent from server logs and from the `Referer` header (the viewer also sets `Referrer-Policy: no-referrer`).
- Because the key is made on the device, the same design works when the account is end-to-end encrypted.
- **Password links (H06).** The key is not in the link. Argon2id (19 MiB, 2 passes) turns the password into 32 bytes; HKDF splits those into a *verifier* and an *encryption key*. The server keeps a SHA-256 of the verifier and hands over the ciphertext only to a visitor who sends the verifier (8 wrong tries a minute per address and link). The server cannot get from the verifier to the key. The server limits guessing to 8 tries a minute, but anyone who copies the database holds the salt, the verifier hash and the ciphertext and can guess offline, limited only by the Argon2id cost (19 MiB, 2 passes per guess); a weak password can fall that way, the dialog asks for 8 characters or more and nothing stronger.
- Visitors' views are counted (a number only); no address, agent or time is stored.

**The viewer page** is a separate entry (`share.html`, `src/share/`). It does not start the app: no notes database, no service worker, no storage. It is served with `default-src 'none'`, `frame-ancestors 'none'`, `X-Robots-Tag: noindex, nofollow, noarchive`, `Referrer-Policy: no-referrer`. After decrypting it runs the document through the same sanitiser as every other import, because the sharer controls what is inside. Links in the note open only with safe schemes.

**Decisions.**
| Question | Decision |
|---|---|
| Snapshot or live? | Snapshot. The sharer chooses **Update with latest text** to replace what the link shows. |
| Pictures and files | Not included (the viewer says so). Sealing them with the same key is possible later; sizes are capped at 2 MiB of text per link. |
| Locked notes | Cannot be shared. |
| Who can see a link exists | Only the owner (`/api/share/list` needs sign-in and returns only the caller's links). A missing and a turned-off link give the same 404. |
| Revoking | Delete on the server. Visitors who already opened it keep what they saw. |
| Other devices | The key is kept on the device that made the link. Other devices can list the account's links and turn them off but cannot show the key again or update the link. |
| Search engines | The viewer is noindex and the key is never in a crawlable address; a page cannot be found by searching for its text. |
| Limits | 100 links per account, 30 created per hour, 3 MiB per sealed note. |

## 2. Shared notebooks (H05) with roles (H04)

**What it is.** The owner shares one notebook. Others join by a one-time invitation link and either **read** or **edit**. Everyone keeps a local copy and works offline; sync carries the changes.

**Server model.** A *space* is a pseudo-account: its records live in the same `records` table under the space id (`s` + 24 hex). Members are rows in `members(space_id, user_id, role)`; roles are `owner`, `edit`, `view`. Invitations are random tokens; only a hash is stored; each has a role, an expiry (default 7 days) and a use count (default 1).

**Routing.** A note belongs to the space of its notebook; a notebook belongs to the space named by its `spaceId`. Each pushed change carries `space`. Pulls return one stream ordered by one global sequence number, so the existing cursor still works; each pulled change that came from a space carries `space`. When someone joins, the space's records are numbered again so the joiner's cursor does not hide them.

**Roles are enforced on the server.** Every change aimed at a space is checked against the sender's current role in `/api/sync`: a reader's write comes back `forbidden` whatever the app did, a note must belong to a notebook of the same space, only notes and notebooks can be shared. The app also makes a reader's note read-only, but that is a courtesy.

**Moves.** Moving a note between a shared and a personal notebook sends a removal to the old place and a new record to the new place. Removals that echo back are ignored, so a move is never mistaken for a deletion.

**Leaving or being removed.** The notebook becomes the person's own copy and its notes sync to their own space again. A removed person keeps what was already on their device; a server cannot take that back, and the dialog says so. Deleting the space gives every member their own copy.

**Decisions and limits (honest).**
- **No end-to-end encryption inside shared notebooks.** The server reads them. An account that has turned encryption on cannot create or join one (the server refuses, the dialog says why). Giving each space its own key, wrapped to each member's public key, needs a key-exchange design with a fingerprint comparison to stop the server substituting keys; it is not built.
- Sub-notebooks, pictures and files are not shared. A note in a shared notebook that contains a picture shows the placeholder to others.
- Preferences, flashcards and review history stay personal.
- An invitation needs the person to have an account on the same server. There is no email, so the owner sends the link.
- Owners see members' email addresses; members see only a count.
- Comments, mentions and real-time cursors are not built (below).

## 3. Not built, and why

**H03 comments and @mentions.** They would be a new record collection inside spaces (a thread per note or block, author, text, resolved flag) with a margin panel and a phone sheet. Mentions need notifications (Stage 6 reminders / email). Nothing of this exists yet.

**H02 real-time co-editing.** The note body is a ProseMirror JSON document merged three ways per sync. A real-time editor needs one source of truth: either Yjs replaces the JSON as the stored form (a data model change affecting export, search, versions, sync and encryption) or the JSON stays and a CRDT is layered on only while two people have the note open. A WebSocket server is also needed; Node has none built in, so it means adding a dependency (`ws`) or a hand-written upgrade handler, and Yjs and `y-prosemirror` (MIT). Collaboration replaces the editor's own undo history. It is deliberately left out rather than shipped fragile. What exists today is near-real-time: a shared note syncs within seconds, and two people editing the same note are merged field by field with a conflict copy for the body.


## 4. Collaboration added in batch D

**Comments and mentions (H03).** Stored in the note itself (`properties.comments`, a map of id to comment). They travel with the note through sync and are merged one comment at a time. A deleted comment is kept as an empty marker so it cannot return from another device. `@name` is highlighted; the Comments dialog also lists unresolved comments elsewhere that mention your name. No email or push notification; read-only members cannot comment.

**Co-editing (H02, partly).** When the same note changed on two devices, the merge now compares the note paragraph by paragraph (each has a stable id). Edits to different paragraphs, added paragraphs, deleted paragraphs and a reorder on one side are all combined. If both sides changed the same paragraph, or one deleted what the other edited, or both reordered differently, nothing is guessed: the old rule applies (your text stays, the other version becomes a conflict copy you can compare). In a shared notebook an open note syncs every 6 seconds and the editor refreshes if you have nothing unsaved. `/api/spaces/presence` keeps who-has-what-open in server memory for 20 seconds and returns only a number.

**Live co-editing (H02, Batch H).** Open a note in a shared notebook where you can edit, and everyone who has it open edits one shared text, with each person's cursor and name shown. Under the hood: `GET /api/live` upgrades to a WebSocket (`server/live.mjs`, the `ws` package). The first message is `{t:'join', token, space, note}`; the server checks the token and that the person may edit that notebook, then relays Yjs sync and awareness messages between everyone in that note's room. The room's state lives in server memory (at most 20 people, 8 MB, 500 notes; kept 5 minutes after the last person leaves). The first person into an empty room is told to put the saved note into it (`hello.seed`); the oldest connection is the "writer" and is the only one that saves the note through the ordinary sync, so there are no duplicate saves or conflict copies; when it leaves, the next takes over. Offline edits are kept in the shared document and merged on reconnect. Read-only members, signed-out people, and a slow or missing connection (2.5 s) get the ordinary editor. The title and properties are not live. Behind a reverse proxy, forward WebSocket upgrades for `/api/live`. Tests: `tests/live.test.ts`, `tests/e2e/flow_live.py`, `tests/e2e/flow_phone_live.py`.

**Class links (H07).** `/api/spaces/invite` accepts `count` (up to 60) and returns that many single-use tokens. The share dialog turns a pasted class list into one link per name.

**Publishing domain (H08).** Set `PUBLISH_DOMAINS=notes.example.org` (comma-separated for more). Requests with that Host header get only `/` (the viewer), `/share.html`, `/assets/*` and the two read endpoints `/api/share/meta` and `/api/share/open`; everything else is 404. `/api/health` reports the first name so the app builds links like `https://notes.example.org/share.html#id.key`. Operator steps: point DNS at the server and terminate TLS with a reverse proxy that forwards the Host header, for example Caddy: `notes.example.org { reverse_proxy 127.0.0.1:4180 }` (Caddy gets and renews the certificate by itself).

## Batch G additions
Sharing a notebook shares its sub-notebooks, and new sub-notebooks inherit. A workspace switcher in the sidebar filters by Everything, My notebooks or one shared notebook. Pictures and files in shared notes are stored under the shared space; members read them, editors add them, readers cannot upload. Moving a note into a shared notebook moves its files with it. Shared notebooks are not end-to-end encrypted.
