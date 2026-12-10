# Product Requirements: Marginalia (NotesTaker)

## 1. Product in one paragraph

Marginalia is a local-first, installable note-taking app for people who study. It starts as a fast, calm place to write lecture and reading notes, and grows into a full workspace: linked notes, flashcards with spaced repetition, audio and handwriting capture, sync, sharing and optional AI. It runs in any modern browser, installs as a PWA, and works fully offline with no account.

"Marginalia" is the working product name; the project and repository are called NotesTaker. The name lives in one constant (`src/brand.ts`) and the manifest, so renaming is a five-minute change.

## 2. Users

| Persona | Needs | What failure looks like |
|---|---|---|
| **Lecture-taker** (undergrad, laptop or tablet) | Type fast during class, structure by course, find things the night before an exam | Lost text, slow search, cluttered UI |
| **Reader / researcher** (grad student) | Annotate PDFs, link ideas, cite | No backlinks, no PDF support |
| **Reviser** (exam prep) | Turn notes into flashcards, schedule review | Retyping notes into another app |
| **Phone capturer** | Snap a board, dictate a thought, quick check-off | Slow launch, no offline |

## 3. Goals and non-goals

**Goals**
1. Never lose a keystroke. Offline-first, autosave, visible state.
2. Cover the researched feature inventory (`FEATURE_INVENTORY.md`) in stages, tracked honestly.
3. One codebase for desktop, tablet and phone browsers, installable.
4. A writing surface that stays comfortable for hours.
5. Easy to extend: new features are modules, not edits across the app.

**Non-goals for now**
- Native iOS/Android apps (see ARCHITECTURE §9 for what would require them).
- Real-time collaboration before sync and accounts exist (S4 then S5).
- Our own handwriting-recognition model.

## 4. Principles

1. **Local first.** IndexedDB is the source of truth on each device; a server, when it exists, is a replica and a relay.
2. **Honest states.** Saving, offline, failed, restored: always shown, never implied.
3. **Capture is instant, organisation is optional.** Notes work in an inbox with no notebook.
4. **Plain-language privacy.** Anything that leaves the device is opt-in and named.
5. **Keyboard, touch and screen reader are equals.**

## 5. Requirements by stage

Stage definitions and exit criteria are in `ROADMAP.md`. Requirement IDs are the feature IDs in `FEATURE_INVENTORY.md`; this PRD does not duplicate them.

**Stage 1 acceptance (this delivery)**
- Create, edit, duplicate, pin, favourite, archive, trash, restore, delete forever (A01–A07).
- Rich-text editor with checklists, headings, quotes, code, links, dividers, highlight (B01, B03, B09).
- Notebooks and nested-path tags (C01, C03); full-text search with snippets (D01); command palette (D04).
- Autosave with state indicator; offline banner; storage persistence request (A02, F03, F04).
- Templates and sample content (G01, L08).
- Markdown export per note, JSON backup and restore, Markdown import (I01, I03, I04).
- Light/dark/system themes, keyboard shortcuts sheet, PWA install and offline shell (L01, L02, L05).
- Empty, loading, error states on every screen (L09).
- Works at 360 px, 768 px and 1280 px wide.

## 6. Default decisions (recorded, change on request)

| # | Decision | Why |
|---|---|---|
| D1 | Product name Marginalia; repo NotesTaker | Study-oriented and distinctive; trivially renamed |
| D2 | Study-first positioning ("notebooks" = courses) | Matches the project description in your workspace |
| D3 | No account in Stage 1 | Cheapest path to a fully usable offline product |
| D4 | TypeScript, React 18, Vite | Mature, widely hired for, fast dev loop |
| D5 | TipTap (ProseMirror) editor | MIT core, schema-based, supports Yjs later |
| D6 | IndexedDB via `idb`; MiniSearch for search | Small, MIT/ISC, no server needed |
| D7 | Hand-written service worker, no PWA plugin | Fewer dependencies, easier to audit |
| D8 | Server later: Node + Postgres, sync by op-log with Yjs for text | Decided at S4 start; boundary defined now |
| D9 | AI is opt-in, off by default, and not in S1 | Privacy |
| D10 | No external fonts or scripts; system and bundled fonts only | Privacy, offline, CSP |
| D11 | Sample content is created on first run and removable | Judge UI with believable data |

## 7. Questions deliberately not asked

None were essential to start. The questions that will matter at S4 are: hosting preference (self-host vs managed), whether schools/teams are a target market (affects H05/H07 priority), and the AI provider policy. They are parked, not blocking.

## 8. Risks

| Risk | Mitigation |
|---|---|
| iOS evicts web storage for idle sites | Request persistent storage; recommend install; backup export reminder; sync in S4 |
| Editor schema changes break old notes | `schemaVersion` on every note and a migration runner |
| Scope is very large | Stage gates; inventory is the scope, statuses are public |
| Handwriting/OCR bundle weight | Lazy-load per feature; measure in CI at S3 |
| Third-party licences | Allow-list MIT/ISC/Apache-2.0/BSD; `LICENSES.md` generated at each stage |
