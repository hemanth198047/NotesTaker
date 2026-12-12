# Feature Inventory

**Version 1 · researched 10 Dec 2026 · working name: Notecary (project: NotesTaker)**

This is the full project scope. Nothing here is dropped silently. If a feature cannot ship on the web, its row says why and names a concrete alternative. Nothing is marked `Done` until it has been run or tested; `ROADMAP.md` records exactly what was checked.

## How to read this file

- **Offered by**: apps where the feature was found, with source keys (`S#`, listed at the bottom). `baseline` means it is a universal expectation of note apps and was not tied to one source. `own` means it is a product decision for a study-focused app, not copied from a researched app.
- **D / T / M**: desktop, tablet and mobile behaviour. `same` means the layout adapts but behaviour is identical.
- **Status**: `Done` (implemented and checked, see ROADMAP), `Planned`, `Blocked-web` (cannot be done in a browser, alternative given), `Backlog` (accepted, not scheduled yet).
- **Stage**: S1 foundations → S8 native polish (defined in `ROADMAP.md`).

## Apps researched (16)

Notion, Obsidian, Evernote, Microsoft OneNote, Apple Notes, Google Keep, Joplin, Logseq, Roam Research, RemNote, Notability, Standard Notes, Bear, Craft, Anki (study tool), plus PWA platform limits (web.dev, firt.dev).

**Research backlog (not yet covered, tracked so the scope stays honest):** Simplenote, Notesnook, GoodNotes, Samsung Notes, Capacities, Tana, Mem, Reflect, Coda, Dropbox Paper, Quizlet. Features found there get added as new rows with the next free ID.

---

## A. Note lifecycle

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| A01 | Create, edit and view notes | baseline; all apps | same; mobile uses a full-screen editor with back button | none | S1 | Done |
| A02 | Autosave with visible save state ("Saving… / Saved / Offline, will sync") | baseline; Standard Notes, Joplin (offline-first) S8 S13 | same; status sits in the editor header | failed writes must surface an error and retry, never lose text | S1 | Done |
| A03 | Duplicate a note | baseline; Notion, Apple Notes | menu on all sizes | copies content, not attachments' ownership (S3) | S1 | Done |
| A04 | Pin notes to top of list | Google Keep S7; Apple Notes S6 | same | none | S1 | Done |
| A05 | Favorites / shortcuts list | Roam shortcuts S10; Notion favorites S1 | sidebar section on D/T; tab in mobile nav | none | S1 | Done |
| A06 | Archive and unarchive | Google Keep S7; Bear S14 | same | archived notes stay searchable on request | S1 | Done |
| A07 | Trash, restore, delete forever, retention window (30 days) | baseline; Keep archive recovery S7 | same; confirm before delete forever | purge job runs on app start | S1 | Done |
| A08 | Note colour | Google Keep S7 | colour chip in note menu; accessible names, never colour-only | contrast checked per theme | S2 | Done |
| A09 | Quick capture (one-key new note, share target, quick note) | Apple Quick Note S6; Notion fast entry S1 | D: `N` and global palette; M: FAB + PWA shortcut; share target needs installed PWA (Android) | iOS Safari has no Web Share Target; alternative: paste/`/new?text=` URL | S1 (in-app) / S6 (share target) | Done |
| A10 | Multi-select and bulk actions | baseline | D: checkbox on hover/shift-click; M: long-press | confirm destructive bulk actions | S2 | Done |
| A11 | List density and card view | Keep S7 (single/multi column); Apple Notes S6 (thumbnail cards) | list default; card grid on D/T | none | S2 | Done |
| A12 | Two notes side by side | Notability Multi-Note S12; Obsidian panes S3 | D/T only; M shows one at a time | needs ≥ 900 px width | S2 | Done |
| A13 | Word count and reading time | Obsidian status bar S2; Roam word-count component S10 | footer line on D/T; compact line on M | computed locally | S1 | Done |

## B. Editor

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| B01 | Rich text: headings, bold, italic, underline, strike, highlight, quote, lists | baseline; Bear S14, Evernote S4 | D: toolbar + shortcuts; M: scrollable toolbar above keyboard | content stored as sanitised ProseMirror JSON | S1 | Done |
| B02 | Markdown shortcuts while typing, and Markdown source mode | Bear S14; Joplin S8; Obsidian S2; Standard Notes S13 | shortcuts all sizes; source view D/T | round-trip fidelity tested for supported nodes | S1 (shortcuts) / S2 (source mode) | Done |
| B03 | Checklists with tap-to-complete | Apple Notes S6; Keep S7; Bear S14 | same; 44 px touch targets | none | S1 | Done |
| B04 | Tables | Apple Notes S6; Bear S14; Notion S1 | D/T: edit controls; M: horizontal scroll | wide tables need scroll container | S2 | Done |
| B05 | Code blocks with syntax highlighting | Notion S1; RemNote S11; Standard Notes code editor S13 | same | highlighter adds bundle weight, lazy-load | S1 (blocks) / S2 (highlighting) | Done |
| B06 | Math: inline and block LaTeX | RemNote S11; Joplin S8; Notion S1 | same | KaTeX (MIT) lazy-loaded; also needed for flashcards | S2 | Done |
| B07 | Links and web embeds | Notion S1; Logseq S9; RemNote S11 | link editing popover; embeds sandboxed iframes | embeds contact third parties: off by default, user opt-in. Batch A: embeds of YouTube, Vimeo, Loom and Google Maps links: off until allowed in the dialog, nothing is requested until Load is pressed, sandboxed frame, host list checked again on load and sync. Other sites are links only | S1 (links) / S5 (embeds) | Done |
| B08 | Collapsible sections | Bear fold sections S14; Logseq S9 | same | none | S2 | Done |
| B09 | Horizontal dividers | Apple Notes S6 | same | none | S1 | Done |
| B10 | Outliner mode (nested bullets as first-class blocks) | Logseq S9; Roam S10; RemNote S11 | same; Tab/Shift-Tab on D, buttons on M | accidental indent on mobile scroll reported in RemNote reviews S11, so indent is button-only on touch | S3 | Done |
| B11 | Slash menu to insert blocks | Roam S10; Notion S1 | `/` on all; M also has a `+` button | none | S2 | Done |
| B12 | Reading typography settings (font, size, line width, theme) | Bear S14 | settings sheet | stored per device | S2 | Done |
| B13 | Focus mode (hides chrome) | Joplin distraction-free S8; own | `F` on D; M tap to hide bars | none | S2 | Done |
| B14 | Presentation mode | Notion S1; Notability with laser pointer S12; Obsidian Slides S2 | D/T full-screen; M landscape | needs Fullscreen API; iOS Safari limits it to video, so M uses a fixed-viewport view | S3 | Done |
| B15 | Spellcheck and RTL text | Bear RTL S14 | browser spellcheck; `dir="auto"` | RTL toolbar mirroring tested in S8. Stage 8: page direction follows the language (Arabic is right to left); style sheets moved to logical properties so layouts mirror; checked in Chrome for sidebar position, no sideways scrolling and accessibility. Not done: a few shorthand paddings and the phone drawer animation are not mirrored; a review by an Arabic reader is still needed | S1 (spellcheck, dir auto) / S8 (full RTL UI) Batch F: sidebar drawer and every layout rule mirror in Arabic (checked at tablet width in real Chrome); no Arabic-reader review yet. | Done |
| B16 | Outline (table of contents) panel | Obsidian Outline S2 | D/T side panel; M sheet | derived from headings | S2 | Done |
| B17 | Inline calculations ("math notes") | Apple Math Notes S6; Roam calc S10 | same | evaluate with a safe expression parser, never `eval` | S3 | Done |
| B18 | Footnotes | Obsidian Footnotes view S2 | same | none | S3 | Done |

## C. Organisation

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| C01 | Notebooks (one per course or subject) | Evernote S4; Joplin S8; OneNote S5; Notability subjects S12 | sidebar; M: Notebooks tab | none | S1 | Done |
| C02 | Nested notebooks and sections | OneNote section groups S5; Joplin sub-notebooks S8; Apple subfolders S6 | tree with expand/collapse | depth limit 4 for usability | S2 | Done |
| C03 | Tags, including nested tags (`course/topic`) | Bear S14; Standard Notes S13; Evernote S4 | sidebar tag tree; tag picker in editor | none. Batch A: "Manage tags" in Settings renames, merges, nests and removes tags across all notes (children move with the parent; tag colours follow a rename) | S1 (flat + `/` paths) | Done |
| C04 | Inline `#tags` in text | Bear S14; Keep hashtag labels S7 | autocomplete popover | parsing must ignore code blocks and URLs | S2 | Done |
| C05 | Wiki links `[[Note]]` and backlinks panel | Obsidian S2; Bear S14; Roam S10; Logseq S9; RemNote S11 | autocomplete; backlinks panel D/T, sheet on M | rename updates links (needs stable note IDs, see DATA_MODEL) | S2 | Done |
| C06 | Unlinked mentions | Obsidian Backlinks S2; Roam S10 | panel under backlinks | index cost, run on idle | S2 | Done |
| C07 | Graph view | Obsidian S2; Roam S10; Logseq S9 | D/T interactive; M list-first fallback | unusable at scale per reviews S10, so ship local graph first | S3 | Done |
| C08 | Block references and transclusion | Roam S10; Logseq S9; Notion synced blocks S1 | same | needs per-block IDs in schema (reserved from S1). Batch A: a block can also be linked, not only embedded: the link shows the note title with a paragraph mark, opens the note and scrolls to and flashes the paragraph. Backlinks stay note-level (not per paragraph) | S4 | Done |
| C09 | Smart folders (saved filters that stay current) | Apple Notes S6; Logseq/Roam queries S9 S10 | same | built on the search query model | S2 | Done |
| C10 | Properties (typed metadata) and table/board views | Obsidian Properties and Bases S2; Notion databases S1 | table view D/T; M card list | schema stability, see DATA_MODEL `properties` | S4 | Done |
| C11 | Relations and rollups | Notion S1 | D/T only | depends on C10. Batch A: "Related notes" and "Rollup" property types (count, sum, average, smallest, largest of a number property across related notes), shown in notes and the table view. Not built: rollups of text or dates, two-way relations (the other note does not show the link back) | S8 | Done |
| C12 | Canvas / whiteboard of notes | Obsidian Canvas S2; Logseq whiteboards S9 | D/T pan-zoom; M view-only first | pointer-event based, touch tested | S4 | Done |
| C13 | Tag icons and colours | Bear TagCons S14 | tag editor | never colour-only | S2 | Done |
| C14 | Course dashboard: notes per course, next exam, due cards | own (study focus; informed by RemNote exam scheduler S11) | home screen | depends on G08/G09 | S3 | Done |

## D. Search

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| D01 | Full-text search with highlighted snippets and typo tolerance | baseline; Evernote S4 | `/` focuses search on D; M: search tab | local index (MiniSearch, MIT); index kept in memory, rebuilt from IndexedDB | S1 | Done |
| D02 | Filters by notebook, tag, type, colour, date | Keep filters S7; Evernote operators S4 | filter chips | none | S1 (notebook, tag, state) / S2 (rest) | Done |
| D03 | Saved searches | Apple smart folders S6; Evernote S4 | sidebar section | same as C09 | S2 | Done |
| D04 | Quick switcher and command palette | Obsidian S2 | `Ctrl/Cmd+K`; M: search button opens the same sheet | keyboard and screen-reader tested | S1 | Done |
| D05 | Search inside attachments (PDF, images via OCR, audio transcripts) | Evernote S4; OneNote audio search S5 | same | PDF text and picture text (OCR) are searched since 3.2; recording transcripts are searched since 3.3; OCR runs on-device | S3 | Done |
| D06 | Handwriting search | Notability S12; Keep S7 | same | on-device recognition is heavy; see E09. Batch B: recognised handwriting can be saved with the page and is then found by search like text in pictures. Quality depends on E09 (neat print only); the saved-text-then-search path is not browser-tested Batch G: for joined-up writing and maths, Read with the AI assistant sends a picture of the page to the server's AI service after consent and returns text to correct; needs the server owner's AI key. The on-device reader is still print only. | S6 | Done |
| D07 | Queries embedded in notes | Logseq S9; Roam S10 | same | needs C10 | S4 | Done |
| D08 | Find within a note | Apple find in transcript S6 | `Ctrl/Cmd+F` inside editor | none | S2 | Done |

## E. Media and capture

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| E01 | Images in notes (paste, drop, camera) | baseline; Keep S7; Apple S6 | D: paste/drag; M: camera or library | stored as Blobs in IndexedDB, 50 MB cap, shrunk to 2048 px; EXIF location stripped. Paste, drop and picker verified; the phone camera route is the browser's `capture` input and is not tested on a real device | S3 | Done |
| E02 | File attachments and PDF viewing | Evernote S4; Apple S6; Joplin S8 | same | quota awareness (`navigator.storage.estimate`) | S3 | Done |
| E03 | Audio recording inside a note | Apple S6; Obsidian Audio recorder S2; Notability S12; OneNote S5 | needs microphone permission; HTTPS only | iOS PWA recording works in Safari 14.5+ but stops when app is backgrounded, so UI warns | S3 | Done |
| E04 | Recording synced to what you typed (tap text to jump to audio) | Notability S12; OneNote S5 | same | store `t` offset per block while recording | S3 | Done |
| E05 | Transcription | Apple S6; Keep S7; Notability S12 | Live transcription through the browser's speech recognition while recording (opt-in); transcribing an existing audio file needs a Whisper-class model, planned for S7 | Web Speech sends audio to the browser vendor in Chrome: disclose, opt-in | S3 | Done |
| E06 | Dictation into the editor | Keep voice-to-text S7 | mic button | same privacy note as E05 | S3 | Done |
| E07 | Video or webcam recording | OneNote S5 | D/T only by default | large files; cap duration. Batch B: "Record a video…" in the note menu: camera and microphone only while the window is open, preview, review before keeping, 5 minute and 50 MB limits, played back in the app. Tested with a fake camera; not tested on a real phone camera | S8 | Done |
| E08 | Handwriting and sketches (stylus and finger) | OneNote S5; Keep S7; Bear S14; Notability S12 | Pointer Events with pressure; palm rejection by `pointerType` | Apple Pencil hover/squeeze not exposed to web; alternative is native wrapper (S8) | S3 | Done |
| E09 | Ink to text, shapes and math | OneNote S5 | same | on-device model required; deferred to S6, cloud OCR only with consent. Batch B: "Clean shapes" turns a rough line, box, ellipse or triangle into the clean shape (undoable); "Read handwriting" runs the on-device reader. Not built: reading handwritten maths, cursive recognition (the reader works on neat printed letters only), and it has not been checked on real handwriting Batch G: reading cursive and handwritten maths is possible through the opt-in AI assistant (consent, server-built instructions, one page picture); without an AI key only the on-device print reader exists. | S6 | Done |
| E10 | Document scanning (camera → cropped PDF) | Apple S6; Evernote S4 | M primary | edge detection in JS (no OpenCV.js bundle) or manual crop first | S3 | Done |
| E11 | OCR: grab text from an image | Keep S7; Evernote S4 | context-menu action | Tesseract.js (Apache-2.0) in a worker, language packs loaded on demand | S3 | Done |
| E12 | PDF annotation: highlight and note on slides/textbooks | Notability S12; RemNote S11; Logseq S9 | D/T; M read + highlight | pdf.js (Apache-2.0); annotations stored separately, original untouched | S3 | Done |
| E13 | Image annotation | Keep S7 | pen over image | non-destructive layer | S3 | Done |
| E14 | Math solver / graphing | OneNote Math Assistant S5; Apple Math Notes S6 | needs C-level math engine | full CAS is out of scope; alternative: link out to user's tool, or JS algebra library in S7. Batch B: "Maths tools" graphs an expression of x, solves equations by searching a range, and estimates slope and area. It is numerical, not a symbolic algebra system: no step-by-step working, no rearranging, real solutions only, a root that only touches zero can be missed on rough ranges | S7 | Done |
| E15 | Location tagging | Joplin geo-location S8; Keep location reminders S7 | opt-in per note | Geolocation permission; location stored locally unless synced. Stage 8: "Location…" in the note menu saves a position (rounded to about 11 m) on request, with an optional name and a map link; removable. No automatic tagging, no map shown inside the app | S6 | Done |

## F. History, sync and offline

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| F01 | Version history with restore | Joplin S8; Obsidian File recovery S2; Standard Notes S13; Keep S7 | list + diff on D/T; list on M | snapshots throttled (one per 5 min of edits) | S2 | Done |
| F02 | Long retention of history | Standard Notes Extended S13 | settings: keep 30 days / forever | storage use shown | S2 | Done |
| F03 | Offline-first operation | Joplin S8; Craft S15; Standard Notes S13 | every read/write hits IndexedDB first | Safari may evict storage after ~7 days idle unless installed, so request `navigator.storage.persist()` and warn S17 | S1 | Done |
| F04 | Offline and connection states in UI | baseline | banner + header icon | never block editing while offline | S1 | Done |
| F05 | Cross-device sync | all; Joplin delta sync S8 | background when open | Notes, notebooks, canvases, property definitions, smart folders, flashcard schedules, the review log and attachment files (with bytes) sync through the self-hosted server; preferences, the study timer and the focus log stay on each device by design (a phone and a laptop want different themes and layouts). iOS has no Background Sync API, so sync runs while the app is open and on resume S17. Needs the backend | S4 | Done |
| F06 | Conflict handling (no silent data loss) | baseline; own | conflict copy + merge UI | Three-way field merge; conflicting text is kept as a conflict copy. Batch C: the Activity list opens a side-by-side comparison with three resolutions (keep mine, keep theirs, keep mine and add the other's extra lines); the copy goes to the Trash, so nothing is lost. Not built: character-level merging of simultaneous edits (Yjs), which needs the real-time engine (H02) | S4 | Done |
| F07 | Choose or self-host storage | Joplin sync targets S8 | settings | Adapters behind one `SyncTarget` interface. Sync storage is the self-hosted SQLite server only: no Postgres, WebDAV or cloud-drive sync adapter. Batch C adds operator backups of that server (consistent SQLite snapshot, gzip, pruning, to a folder and/or a WebDAV server) and a restore command; see docs/BACKUPS.md Batch G: a WebDAV folder can hold the Markdown mirror (Nextcloud, ownCloud, a NAS) with the same hold-back and keep-both rules as the local folder; the address, user and password stay in this browser, the server must allow this site (CORS), and a self-hoster lists the address in VITE_DAV_ORIGINS when building because the page's security policy forbids other addresses. It copies note text only (no pictures, properties or attachments) and is not a full sync target. Postgres and cloud-drive adapters are not built: Postgres needs a database driver the server deliberately does not have. | S4 | In progress |
| F08 | Idempotent writes and failed-save retry queue | own | invisible unless failing | Every record carries a client-generated id and the server applies changes idempotently (tests/sync.test.ts). Batch C: a failed local save shows "Not saved" with a Try again button and saves when retried (checked in the browser with a forced storage failure) | S1 (local) / S4 (remote) | Done |

## G. Study and productivity workflows

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| G01 | Templates (lecture, Cornell, reading, problem set) | Obsidian S2; Notion S1; RemNote S11; Craft S15 | picker on new note | built-ins in S1 | S1 | Done |
| G02 | Daily notes / journal | Obsidian S2; Logseq S9; Roam S10 | "Today" entry point | date key in local time zone | S2 | Done |
| G03 | Tasks with due date and recurrence | Evernote S4; Logseq task states S9; Joplin to-dos S8 | task view across notes | reminders need G04 | S2 | Done |
| G04 | Reminders (time-based) | Keep S7; Evernote S4 | Web Push + Notifications API; iOS only for installed PWA on 16.4+ S17 | scheduling needs server for closed-app delivery. Stage 6: "Remind me…" in the note menu; time kept in the note's properties so it syncs; announced by an in-app message and a system notification (after permission) while the app is open or when it returns to the front. A closed app cannot be woken: that needs a push service (VAPID keys, a push server) which is not built, so a reminder that came due while closed appears on next open | S6 | Done |
| G05 | Location reminders | Keep S7 | **Blocked-web**: browsers have no geofencing | alternative: native wrapper (S8) or time-based reminder with place in the text Batch G: the closest honest alternative is built: Remind me > Remind me near a place fires a notification or toast when you come within 100 m to 1 km of a place, but only while Notecary is open (browsers cannot watch a place for a closed app). Position is never saved. Background geofencing still needs a native app. Time reminders DO now arrive with the app closed: Settings > Reminders when the app is closed turns on Web Push (the sync server sends an end-to-end encrypted message at the due time, a service worker shows it; encrypted accounts show only "Reminder"). Checked: the RFC 8291 encryption against its published example, an independent receiver, VAPID signature, the real server delivering to a fake push service, and the service worker showing a pushed message in Chrome. NOT checked: a real subscription through Google/Mozilla/Apple push services (not reachable from the test machine) and tapping the notification. | S8 | Blocked-web |
| G06 | Calendar view of notes, tasks and exams | Evernote S4; Notion S1 | month/agenda; M agenda | none | S3 | Done |
| G07 | Flashcards written inside notes | RemNote S11; Logseq `#card` S9; Notability S12 | `Q:: A` lines; review screen (the `==` shorthand was not built: it clashes with highlight) | none | S2 | Done |
| G08 | Cloze deletions | Anki S16; RemNote S11 | select text → cloze | `{{c1::text}}` compatible with Anki export | S2 | Done |
| G09 | Spaced repetition scheduler (FSRS default, SM-2 option) | Anki S16; RemNote S11 | review queue | scheduler is pure function, unit-tested | S2 | Done |
| G10 | Exam scheduler: set date, get daily study plan | RemNote S11 | course page | uses G09 data | S3 | Done |
| G11 | Image occlusion cards | Anki S16; RemNote S11 | mask rectangles on image | needs E01; "hide one, guess one" cards, one per box | S3 | Done |
| G12 | Review statistics and streaks | Anki add-ons S16 | stats page | local only | S3 | Done |
| G13 | Lecture mode (audio + notes + slides side by side) | Notability S12; OneNote S5 | D/T split; M tabs | depends on E03, E04, E12 | S3 | Done |
| G14 | Citation and reference manager link | Logseq Zotero S9 | import `.bib` / DOI lookup | DOI lookup contacts a third party: opt-in. Stage 8: "Insert citation (DOI)…": Crossref lookup through the sync server (only the DOI leaves, on button press), formatted author-year reference added to the note. Not built: a reference library, other styles (APA-like only), import from Zotero or BibTeX. Batch A: APA, MLA, IEEE and Harvard styles; a .bib file import makes one note per reference tagged "reference". Not built: live Zotero sync, a separate reference library view | S6 | Done |
| G15 | Kanban board of tasks | Roam component S10 | D/T; M list | depends on C10. Stage 8: cards can be dragged between columns (mouse); the "Move to" menu stays as the keyboard and touch route. Not built: ordering within a column, a board of tasks across notes, touch-drag | S4 | Done |
| G16 | Study session timer | own | header | none | S3 | Done |

## H. Sharing and collaboration

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| H01 | Share by link (read-only) and publish as web page | Notion Sites S1; Obsidian Publish S2; Craft S15 | share sheet | Changed design: the browser seals a snapshot with a key kept in the link's # part, so the server never sees the text and the viewer page is a separate, locked-down entry (`share.html`); 128-bit ids; revocable; pictures and files not included; pages cannot be found by search engines (see SHARING.md) | S5 | Done |
| H02 | Real-time co-editing | Notion S1; Craft S15; Apple shared notes S6 | cursors + presence | Batch H adds live co-editing with shared cursors: see the paragraph at the end. Before that, built: (1) a three-way merge per paragraph, found by stable block ids, so two people editing different paragraphs both keep their changes with no conflict copy; the same paragraph edited on both sides still produces a conflict copy (F06 compare screen); (2) presence: a note in a shared notebook shows how many other people have it open (a count only); (3) people in a shared notebook sync every 6 seconds while a note is open, and an open editor refreshes when a change arrives and nothing is unsaved. Limit: typing in the same paragraph at the same time is not merged Batch G: edits to the SAME plain-text paragraph are now merged too (character by character, when the changed stretches do not touch); touching edits, text with pictures or maths inside the paragraph, or an edit against a deletion still make a conflict copy. Checked in two real browsers and in unit tests. Not live keystroke-by-keystroke co-editing. Live co-editing (Batch H): a note in a shared notebook that you may edit is edited together with the others through a Yjs document relayed by the server (`/api/live`, WebSocket, `server/live.mjs`). Each person's cursor and name are drawn; typing at the same moment ends identical on every screen (CRDT); one person at a time (the oldest connection) saves the normal synced note, so nobody races to save; if the connection drops, edits are kept and merged on return, and a person who is offline saves their own copy as before. Read-only members and anyone who cannot connect get the ordinary editor. Same on the phone: the editor page runs the same code and the phone app holds the connection. Limits: the title and properties are not part of the live text (they still sync every few seconds); when two people type at the exact same character position at once their letters can interleave; the server holds a note's live state in memory, five minutes after the last person leaves; names come from the account email and are not verified beyond that; not for end-to-end encrypted accounts (shared notebooks never are); WebSocket must be forwarded by a reverse proxy. Checked with 9 server tests and two real browsers (11 checks) and two phone editor pages (13 checks); not yet run on a real phone. | S5 | Done |
| H03 | Comments and @mentions | Notion S1 | margin thread; M sheet | Comments on a note or on one paragraph, with resolve, reopen and delete; stored in the note (`properties.comments`), so they sync and merge one comment at a time (two people commenting at once both keep theirs; a deleted comment stays deleted). @name mentions are highlighted, and the dialog lists unresolved comments in other notes that mention you (matched against your chosen name or the part of your account address before the @). Limits: no push or email notification (a mention is seen when the note syncs and the dialog is opened); people with read-only access cannot comment; no per-person avatars | S5 | Done |
| H04 | Per-person permissions (view / edit) | Apple Notes S6 | share dialog | Read / edit per person, enforced on the server for every sync (see SHARING.md); applies per shared notebook | S5 | Done |
| H05 | Shared notebooks / team workspaces | Notion teamspaces S1; OneNote S5; Apple shared folders S6 | workspace switcher | Shared notebooks (invite links, members, leave, stop) done; Batch D adds presence and a faster sync inside them. Not built: a workspace switcher for team workspaces, sharing sub-notebooks, shared pictures and files, end-to-end encryption inside shared notebooks (see SHARING.md) Batch G: sharing a notebook now includes its sub-notebooks (new ones inherit); a workspace switcher (Everything, My notebooks, each shared notebook) filters the sidebar and list; pictures and files in shared notes are shared with the members under their role (kept under the space on the server; moving a note takes its files along). Not built, by design: end-to-end encryption inside shared notebooks (the server must be able to pass notes between people). | S5 | Done |
| H06 | Password-protected links and view analytics | Craft S15 | share settings | Password links done (Argon2id; the server holds only a hash of a separate verifier). View count only, no addresses or times | S5 | Done |
| H07 | Teacher distributes pages to students | OneNote Class Notebook S5 | education mode | A teacher shares a notebook as "Can read" and, in the share dialog, pastes a class list to get one single-use link per student (copy or download as a file); students read the page and press "Make my own copy" to get a private editable copy. Not built: students handing work back to the teacher, a teacher dashboard, and linking a class roster from a school system | S8 | Done |
| H08 | Custom domain for published notes | Craft S15 | settings | The server publishes share links on its own domain when `PUBLISH_DOMAINS` is set: on that host only the read-only viewer exists (no app, no sign-in, no sync), and the share dialog builds links with it. DNS and the TLS certificate are the operator's: point the name at the server and put a reverse proxy such as Caddy in front (docs/SHARING.md). Not automated: no certificate or DNS handling inside the app, and no per-user domains | S8 | Done |

## I. Import, export and portability

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| I01 | Export a note as Markdown | Bear S14; Joplin S8; Obsidian S2 | download; M uses Share API where available | images exported alongside | S1 | Done |
| I02 | Export to HTML and PDF; print | Bear S14 | print stylesheet; PDF through print dialog | none | S2 | Done |
| I03 | Full backup and restore (JSON) | Joplin S8; Standard Notes backups S13 | settings | file is **unencrypted** unless S4 encryption is on; UI says so | S1 | Done |
| I04 | Import Markdown files | Obsidian Importer S2; Joplin S8 | file picker, multi-select | sanitise HTML in Markdown | S1 | Done |
| I05 | Import Evernote ENEX, Notion, Obsidian vaults | Joplin ENEX S8; Notion Evernote import S1 | file picker | ENEX parser in a worker. Stage 6: Evernote .enex (formatting, lists, tasks, tags, dates), Notion Markdown export zip, Obsidian vault folder or zip, any Markdown folder or zip; a preview before import; folders become notebooks. Not imported: pictures and files (counted and reported), Notion databases (CSV), Obsidian plugins and canvas | S6 | Done |
| I06 | Open file formats, optional local folder storage | Obsidian S2; Logseq S9 | File System Access API on Chromium only | ZIP export of Markdown files in notebook folders; the importers read it back. Batch C: Import and export dialog > "A folder on this computer" (File System Access API, Chrome, Edge and other Chromium browsers only; Safari and Firefox get the ZIP instead). One Markdown file per note with the note id in the front matter; "Write" never overwrites a file you edited elsewhere, "Read changes" updates notes, brings in new files and keeps both versions when a note changed on both sides. Checked in Chrome against the private file system, because the real folder picker cannot be automated; the picker and the permission prompt themselves were not exercised. Locked notes are not written. Not automatic: you press the buttons (browsers give no file-watching) | S6 | Done |
| I07 | Scheduled encrypted email backup | Standard Notes S13 | server feature | Server feature, needs SMTP settings (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, SMTP_FROM). Batch C: sync dialog > Email backup sends a sealed copy on a schedule; only for accounts with end-to-end encryption on, so the server never mails readable notes. Checked against a fake SMTP server, not against a real mail provider or STARTTLS certificate chain | S6 | Done |
| I08 | Anki deck export (cloze-compatible) | Anki S16 | download `.txt` first, `.apkg` later | `.apkg` is SQLite + media zip, heavy | S3 | Done |

## J. Capture surfaces and integrations

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| J01 | Web clipper (article, simplified, full page, screenshot) | Evernote S4; Notion S1; Joplin S8 | browser extension (MV3) | Browser extension "Notecary Clipper" (`extensions/clipper`, Manifest V3, Chrome/Edge/Chromium, load unpacked): clips the selection, a simplified article (main content found without a library, navigation and sidebars left out, headings, lists, links and quotes kept) or the page text, from the popup or the right-click menu, as a note tagged clip with a Source line; asks permission for your server only, never for all sites. The bookmarklet stays for other browsers. Checked in real Chrome against the real server. Not built: screenshot clipping and keeping pictures (the token API takes text only; paste a screenshot into a note instead); store listing (not published); Firefox and Safari Batch G: Clip a screenshot (visible part of the page) is added; the server's note API takes up to three real PNG, JPEG or WebP pictures. The popup button itself was not driven in a browser test (the server side was). | S6 | Done |
| J02 | Email-to-note | Evernote S4; Joplin S8 | per-user address | Server receives mail itself (`server/inbound.mjs`, plain SMTP on INBOUND_SMTP_PORT for INBOUND_DOMAIN): each person makes a private address `in-xxxx@domain`, can limit it to listed senders or domains and replace it at any time; the message text (plain, HTML fallback, multipart, base64, quoted-printable, encoded subjects) becomes a note tagged email; attachments are not saved (the note says how many were dropped); 1 MB limit, 10 connections and 30 messages a minute per address of origin. Checked over a real socket. Operator steps not done here: public DNS (MX and A records), port 25 reachable, and TLS (the receiver speaks plain SMTP, so use it behind a mail host or accept that). Not for end-to-end encrypted accounts. The webhook route for hosted inbound-mail services remains | S6 | Done |
| J03 | Share into the app from other apps | Bear share extension S14 | Android PWA: Web Share Target; iOS: **Blocked-web** | Android PWA: Web Share Target works. iPhone: Safari cannot give a web app a share-sheet entry; the real alternative is a Shortcut with "Show in Share Sheet" that posts to the token API (recipe in Settings > Connections). Native wrapper not built | S6 | Blocked-web |
| J04 | Home-screen widgets | Notion mobile widgets S1; Apple widgets S6; Keep S7 | **Blocked-web** | Browsers cannot draw home-screen widgets. Alternatives built: PWA long-press shortcuts (New note, Inbox, Tasks, Search) and, on iPhone, a Shortcut can be placed on the home screen as a widget (recipe in Settings > Connections). Native widgets need a native wrapper, not built | S8 | Blocked-web |
| J05 | Siri / Shortcuts / system automation | Bear S14 | **Blocked-web** | Browsers cannot register Siri phrases. Alternative built: a Shortcut using "Get Contents of URL" against `/api/inbox` with a token, which Siri can run by name; `/#/new` and the share-target address also open a new note (recipe in Settings > Connections) | S6 | Blocked-web |
| J06 | Public API and webhooks, Zapier/IFTTT | Notion API S1; Evernote Zapier S4 | settings | scoped tokens, rate limits. Stage 6: personal tokens (inbox, read, write; stored hashed, shown once, 20 per account), REST: add, list and read notes; signed webhooks on note changes (https and public addresses only, resolved-address check at send time, paused after 10 failures). Not built: ready-made Zapier or IFTTT apps (they can use the webhook and API), scoped tokens per notebook, updating or deleting notes through the API; unavailable on end-to-end encrypted accounts | S6 | Done |
| J07 | Plugins and themes | Obsidian S2; Joplin S8; Logseq S9; Anki add-ons S16 | settings | Colour themes: accent colours (6 presets and any hue, shade chosen automatically) and, new, a full colour set imported from a small JSON file (Settings > Colour theme file; template download; any pair of text and background below AA contrast is refused with the pair named; only 13 listed colour names accepted and only hex values, so a file can never inject styles; kept across reloads). Plugins are deliberately not built: running other people's code needs a sandbox and a stable API that do not exist yet, and the app's local-first promise is easier to keep without them Batch G: plugins. One JSON file (name, permissions, script) is added in Settings after a permission summary; it runs in a sandboxed frame with no network, no storage and no access to the page, talks to the app only through checked messages, and adds commands to the palette. Permissions: read the open note, change notes. Checked in real Chrome (a plugin trying fetch, storage and the parent page was blocked; a plugin without permission was refused reads and writes). | S8 | Done |
| J08 | Browser new-tab quick entry | Notion New Tab extension S1 | extension | Extension "Notecary New Tab" (`extensions/newtab`): a quick note box on every new tab (title optional, Ctrl+Enter saves) into the Inbox through a token. Replaces the browser's new-tab page, which is why it is a separate extension from the clipper. Checked in real Chrome | S6 | Done |
| J09 | Calendar, Slack and email integrations | Evernote Pro S4 | OAuth | Calendar file (.ics) for open dated tasks, waiting reminders and exam dates. Slack: an incoming-webhook address (hooks.slack.com/services/…) added as a webhook gets a short message with note titles (no text); Slack into notes works through a Slack workflow web request to `/api/inbox`. Email in: see J02. Not built: a live subscription calendar feed, OAuth sign-in to Slack or Google (tokens stay server-side only and nothing needs OAuth), two-way calendar sync. Slack format tested on the message builder only, not against a real Slack workspace Batch G: a private calendar subscription address (Settings > Connections) that Google, Apple or Outlook calendars can follow; this device uploads the calendar while the app is open, so it is as fresh as the last time one of your devices was open. Not available on end-to-end encrypted accounts. No OAuth two-way calendar link. | S6 | Done |

## K. Security and privacy

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| K01 | End-to-end encryption of synced content | Standard Notes S13; Joplin S8; Bear private S14 | passphrase setup, recovery key | AES-256-GCM in the browser; passphrase to key with Argon2id (64 MiB, 3 passes, `hash-wasm`, MIT); random data key wrapped by the passphrase and by a printable recovery key; records sealed with collection and id bound in; lost passphrase and recovery key means lost data. Batch C: change the passphrase and make a new recovery key without re-encrypting the data (the server swaps the wrapped key only after an account-password check and with an exact-previous-bundle check). Deliberately not built: turning encryption off again Batch G: encryption can now be turned off again (account settings, passphrase and password needed): everything is sent readable and the key bundle is removed; other devices are asked before they continue. | S4 | Done |
| K02 | Locked notes (passcode / biometric) | Apple S6; Standard Notes S13 | passcode; M: WebAuthn platform authenticator where present | 4.5: the title and body are AES-GCM sealed with an Argon2id key from a passcode, so search, links, flashcards, exports, versions and the local database never hold the text; auto-locks after 5 minutes or a minute in the background. Tags, notebook, colour, dates and attached files stay readable; no biometric unlock (WebAuthn platform unlock is not built) | S4 | Done |
| K03 | 2FA and passkeys | Standard Notes S13; Notion S1 | account settings | 4.5: authenticator-app codes (RFC 6238), ten one-time recovery codes, and passkeys (WebAuthn, ES256, attestation none) as a second step for the sync account; tested with Chrome's virtual authenticator, not yet with a hardware key or a phone. No QR code (the key is typed or opened by link); no passkey-only sign-in | S4 | Done |
| K04 | Encrypted attachments | Standard Notes S13 | transparent | Attachments are sealed in 1 MiB chunks (format 2, per-chunk IV and authenticated position and final-chunk flag, so reordering or truncation fails to decrypt); older whole-file attachments still open. Limit: ciphertext is still assembled in memory before upload (50 MB cap), not streamed | S4 | Done |
| K05 | No third-party trackers; data-use disclosure screen | Bear S14; own | settings → Privacy | CSP forbids external scripts | S1 | Done |
| K06 | Account export and deletion | baseline | settings | Delete my sync account erases the account, sessions, records and attachment bytes after a password check. Batch C: sync dialog > Download everything the server holds gives a ZIP of every record and attachment as stored (sealed if encryption is on) plus a README, after a password check. Operator-held database backups are the operator's to purge | S4 | Done |
| K07 | Local-only mode with no account | Joplin S8; Standard Notes S13 | default in S1 | the app is fully usable with no sign-in | S1 | Done |

## L. Platform and experience

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| L01 | Light, dark and system themes | Notion S1; Bear S14 | same | both themes meet WCAG AA text contrast | S1 | Done |
| L02 | Keyboard shortcuts with in-app cheat sheet | Evernote S4; Roam S10; Notability S12 | `?` opens sheet | no shortcut may conflict with browser/OS defaults | S1 | Done |
| L03 | Accessibility: screen reader, focus, reduced motion, touch targets | Apple VoiceOver listing S6; own | all | audited with axe in S1; manual SR pass in S8 Batch G: automated keyboard audit added (every tab stop on six views has a name and visible focus ring, dialogs trap and return focus). A manual screen-reader pass by a person is still not done. | S1 (baseline) / S8 (audit)  Batch F: axe (WCAG 2.0 to 2.2 AA) over 15 views, light and dark, phone and desktop passes; 24px tree targets; a human screen-reader pass is still not done. | In progress |
| L04 | Localisation | Joplin S8; Bear S14 | language setting | strings isolated from S1; translations in S8. Stage 8: language setting (English, Spanish, Hindi, Arabic), chosen from the browser on first run, remembered; the navigation, settings headings and main buttons are translated (about 40 strings). Most of the interface (editor menus, dialogs, messages) is still English and falls back to English; dates still follow the browser. Translations are machine-quality and need review by native speakers | S8 Batch F: about 130 more strings and the dates now follow the language; the translations are machine quality, not reviewed by native speakers. | In progress |
| L05 | Installable PWA with offline shell | baseline; limits S17 | install button (Chromium); iOS: Add to Home Screen instructions | no install prompt on iOS S17 | S1 Batch F: one-time install banner (with iOS Share-sheet hint) plus Settings button; checked in flow_batchF. | Done |
| L06 | Stylus-first input | Craft Apple Pencil S15; Notability S12 | T primary | web gets pressure and tilt, not squeeze/hover | S3 | Done |
| L07 | Multi-window | Joplin 3.2 S8 | D: open note in new window via URL | BroadcastChannel keeps windows consistent | S2 | Done |
| L08 | Onboarding with realistic sample content | own | first run | samples can be deleted in one action | S1 | Done |
| L09 | Empty, loading, offline and error states for every screen | own | all | | S1 Batch F: 15 views x empty/sample data x phone/desktop swept for readable text, offline banner, missing-note message, and a crash screen (error boundary) that keeps the list usable; 129 checks in flow_batchF. | Done |

## M. AI-assisted features (opt-in only)

All AI features are off by default. When enabled, the UI shows which text leaves the device and to which provider, and each call is user-initiated.

| ID | Feature | Offered by | D / T / M | Constraints · privacy | Stage | Status |
|---|---|---|---|---|---|---|
| M01 | Summarise, rewrite, translate selection | Notion AI S1; Craft S15; Evernote Pro S4 | selection toolbar | provider key held server-side or entered by user, never in the bundle. Stage 7: summarise, explain, rewrite (4 styles), translate for the selection or note; shown first, sent on request after a one-time agreement; result is added to the end of the note, not swapped in. Tested against a fake provider only | S7 | Done |
| M02 | Ask questions across your notes | Notability S12; Notion S1 | chat panel | retrieval over local index first, send only matching passages. Stage 7: matching on this device, up to 6 note passages sent, answer cites them and links back. Tested against a fake provider only | S7 | Done |
| M03 | Meeting/lecture summary from transcript | Notion S1; Notability S12; Apple S6 | after E05 | audio never uploaded without a second confirmation. Stage 7: meeting or lecture notes (summary, key points, action items) from text. Audio is never uploaded; transcription stays the browser dictation. Fake provider only | S7 | Done |
| M04 | Generate flashcards and quizzes from a note | RemNote AI Tutor S11; Notability S12 | review gate: user accepts each card | accuracy warning in UI. Stage 7: up to 10 suggested cards, each accepted by the person, added in the existing "question :: answer" format; accuracy warning shown. Fake provider only | S7 | Done |
| M05 | Auto-fill properties and tags | Notion S1 | suggestion chips | depends on C10. Stage 7: tags only (properties are not filled); suggestions preferring existing tags, each accepted by the person. Fake provider only. Batch A: the Tags tab also suggests values for the note's empty properties (choice, several choices, number, date, checkbox, text, link); each is shown and accepted by the person. Still tested against a fake provider only | S7 | Done |

---

## Sources

| Key | Source | URL |
|---|---|---|
| S1 | Notion: all features, help centre | https://www.notion.com/product/all-features?view=group · https://www.notion.com/help |
| S2 | Obsidian core plugins | https://obsidian.md/help/Plugins/Core%20plugins |
| S3 | Obsidian roadmap | https://obsidian.md/roadmap |
| S4 | Evernote: reviews and tips | https://clickup.com/learn/topic/productivity/tools/evernote/ · https://nira.com/evernote-review/ · https://labnol.org/software/evernote-tips/18077 · https://zapier.com/blog/how-to-use-evernote/ |
| S5 | OneNote: Microsoft Support, Stony Brook IT, ICAEW | https://support.microsoft.com/help/d865a2ea-9b2d-4738-afe7-157ce309721a · https://it.stonybrook.edu/node/21626 |
| S6 | Apple Notes: App Store listing, Apple support guide, Engadget | https://apps.apple.com/app/id1110145109 · https://support.apple.com/en-au/guide/notes/toc |
| S7 | Google Keep: Google blog, Android Authority, Wikipedia | https://blog.google/products/g-suite/8-tips-help-you-keep-google-keep/ · https://www.androidauthority.com/google-keep-notes-916255/ |
| S8 | Joplin: LWN, Wikipedia, GitHub | https://lwn.net/Articles/1016400 · https://en.wikipedia.org/wiki/Joplin_(software) |
| S9 | Logseq: App Store, review, aggregator | https://apps.apple.com/app/id1601013908 · https://blog.saner.ai/logseq-review/ |
| S10 | Roam Research: SitePoint, The Sweet Setup, notes.dsebastien | https://www.sitepoint.com/roam-research-beginners-guide/ · https://thesweetsetup.com/obsidian-vs-roam/ |
| S11 | RemNote: site and App Store | https://remnote.com · https://apps.apple.com/app/id1545429784 |
| S12 | Notability: App Store | https://apps.apple.com/ca/app/notability/id360593530 |
| S13 | Standard Notes: product page, AlternativeTo | https://standardnotes.com/extended · https://alternativeto.net/software/standard-notes/about |
| S14 | Bear: App Store | https://apps.apple.com/app/id1016366447 |
| S15 | Craft: comparison pages, Fast Company | https://www.craft.do/compare/notion · https://www.fastcompany.com/91370860/craft-is-a-great-all-in-one-productivity-tool |
| S16 | Anki: manual and Wikipedia | https://docs.ankiweb.net/getting-started · https://en.wikipedia.org/wiki/Anki_(software) |
| S17 | PWA platform limits: firt.dev, MobiLoud, web.dev | https://firt.dev/notes/pwa-ios/ · https://www.mobiloud.com/blog/progressive-web-apps-ios · https://web.dev/learn/pwa/capabilities |
| S18 | Encrypted note apps overview: Kaspersky | https://www.kaspersky.com/blog/top-encrypted-todo-and-note-taking-apps/50915 |

**Source quality note.** Vendor pages and app-store listings establish that a feature exists. Third-party reviews (ClickUp, Capterra) are used only for reported limitations and are labelled as opinion. Pricing and plan tiers change often and are deliberately not recorded here.
