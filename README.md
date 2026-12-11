# NotesTaker (Marginalia)

A local-first note-taking app for studying. It runs in the browser on desktop, tablet and phone, and installs as a PWA. In Stage 1 there is no account and no server: notes live in this browser's IndexedDB and nothing is uploaded.

- Rich-text editor (headings, lists, checklists, highlight, quote, code, links)
- Notebooks, nested tags, pin, favourites, archive, trash with 30-day retention
- Full-text search with typo tolerance and highlighted snippets, command palette (Ctrl/⌘ K)
- Templates (lecture, Cornell, reading, problem set, exam review)
- Markdown import/export, full JSON backup and restore
- Light, dark and system themes; works offline once loaded

Planning documents are in [`docs/`](docs): [PRD](docs/PRD.md), [feature inventory](docs/FEATURE_INVENTORY.md) (138 researched features with sources and status), [architecture](docs/ARCHITECTURE.md), [data model](docs/DATA_MODEL.md), [design system](docs/DESIGN_SYSTEM.md), [roadmap and coverage](docs/ROADMAP.md).

## Run locally

Requires Node 20 or newer.

```bash
npm install
npm run dev          # http://localhost:5173
```

## Check

```bash
npm run typecheck
npm test                       # unit tests (Vitest, fake-indexeddb)
npm run build                  # type check, then production build into dist/
node scripts/contrast.mjs      # WCAG contrast of the colour tokens
npm run licenses               # licences of production dependencies
npm run coverage:inventory     # refresh the coverage table in docs/ROADMAP.md
```

Browser checks (Playwright with Chrome) are described in [`tests/e2e/README.md`](tests/e2e/README.md).

## Configure

There are no secrets in the app. By default it makes no network requests apart from loading its own files (and, only if you turn on sync, calls to the sync server on the same origin), including the PDF and text-recognition engines, which are copied from `node_modules` into `public/ocr/` and `public/pdfjs/` by `scripts/copy-assets.mjs` (run automatically by `npm run dev`, `build` and `test`; both folders are git-ignored). The production build adds a Content Security Policy to `index.html`: `default-src 'self'` plus `script-src 'self' 'wasm-unsafe-eval'`, which the text-recognition engine's WebAssembly needs, and `img-src` and `media-src` allowing `data:`/`blob:` for stored pictures and recordings. Recording needs https (or localhost). Dictation and transcripts use the browser's own speech recognition, which in Chrome and Edge sends audio to the browser maker; it is off until the person allows it.

## Deploy

`npm run build` produces a static site in `dist/`. Host it on any static host over **HTTPS** (required for the service worker and install). The app uses relative paths and hash routing, so it works from a sub-path and needs no rewrite rules.

- `dist/` is about 20 MB because it carries the text-recognition engine (`ocr/`, about 15 MB, fetched only when someone reads text from a picture). Serve `.wasm` as `application/wasm`. Serve `ocr/lang/eng.traineddata.gz` as a plain file **without** `Content-Encoding: gzip` (some hosts add it to `.gz` files, which makes the engine fail with a decoding error).
- Set `Cache-Control: no-cache` on `index.html` and `sw.js`; hashed files under `assets/` can be cached for a year.
- Each build changes the service worker's version hash. Open tabs show an "Update ready" banner; the new version takes over only when the user accepts, so editing is never interrupted.
- Optional response headers: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `frame-ancestors 'none'` (this one must be a header, not a meta tag).

## Sync server (optional)

Sync across devices needs the small server in `server/`. It uses only Node built-ins (Node 22.5 or newer, for the built-in SQLite) and has no dependencies to install.

```bash
npm run build && npm run server      # http://127.0.0.1:8787 serves the app and the /api together
```

Environment variables: `PORT` (default 8787), `HOST` (default 127.0.0.1; set `0.0.0.0` only behind HTTPS), `SYNC_DB` (default `server/data/sync.sqlite`, git-ignored). Then open the app from that address, Settings → Sync across devices, and create an account. The app and API must share one origin because the Content Security Policy only allows `connect-src 'self'`. Put it behind an HTTPS reverse proxy for real use; passwords are stored as scrypt hashes and session tokens as SHA-256 hashes, and note content can be **end-to-end encrypted** (Sync settings → Turn on encryption; your passphrase never leaves the device, and if you lose it and the recovery key the data cannot be recovered). Back up the SQLite file to back up the accounts. There is no password reset or email yet. Attachments are stored on the server too (512 MB per account); Settings → Sync → Delete account erases everything the server holds for you. Only SQLite is implemented behind the `SyncStore` shape; a Postgres adapter is not written.

Two-step sign-in (authenticator app, recovery codes, passkeys) is set up in Settings → Sync → Two-step sign-in. Passkeys need the app to be opened from `localhost` or an `https` address. Behind a proxy, set `PUBLIC_ORIGIN` (for example `https://notes.example.com`) so passkeys check the right origin.

## Backup

Settings → Your data → Download. This writes one JSON file with all notes and notebooks. It is not encrypted. Restore adds missing notes and keeps whichever copy is newer; it never deletes. Browsers can clear site data under storage pressure, so keep a recent backup; Settings also offers a request to protect the storage.

## Status

See the coverage table in [docs/ROADMAP.md](docs/ROADMAP.md). Stage 1 is the foundation; later stages (study tools, media, accounts and sync, collaboration, integrations, AI, native wrappers) are planned and tracked in the inventory. They are not built yet.

Licence: see [LICENSE](LICENSE).

## Sharing

Signed in to your own sync server (`npm run server`), a note's menu has **Share a link…**: a read-only copy sealed in your browser, opened at `/share.html#…` without an account, optionally behind a password. A notebook's menu has **Share with people…**: invite links give each person read or edit access, enforced by the server. Shared notebooks are readable by the server and are not available on an end-to-end encrypted account. Details and limits: `docs/SHARING.md`.
