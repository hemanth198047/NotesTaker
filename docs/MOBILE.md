# Notecary phone app (Android and iOS)

An independent native app (React Native with Expo, TypeScript), not a wrapped website. It has its own screens and its own SQLite database, and it syncs with the web app through the same server and the same sync engine, so a note written on either side appears on the other.

## What is shared with the web app, and why
The phone imports these straight from `src/` so the rules cannot drift apart: note shape and rules (`src/domain`), the sync engine and merge (`src/sync`), and the storage code (`src/data/repo.ts`). Because `repo.ts` is written against IndexedDB, the phone gives it a small IndexedDB-shaped adapter over SQLite (`mobile/src/data/idbShim.ts`). That keeps dirty marking, base snapshots, conflicts and server-change application identical. Screens, navigation, lists, settings and device features are native and phone-only.

## Run it
```
cd mobile
npm install
npm start             # builds the editor page first, then starts Expo; scan the QR code with Expo Go (Android or iOS), or press a for an emulator
```
Sign in with the server address (your Notecary server, https), email and password. Features that need native modules (camera, background location, biometrics, widgets) need a development build: `npx expo run:android` (needs the Android SDK) or `npx expo run:ios` (needs a Mac with Xcode), or EAS Build.

## Plan
The parity table `docs/MOBILE_PARITY.md` lists every feature with its phone status (`python3 scripts/mobile_parity.py` rewrites it).
1. M1 (done): sign in, sync both ways, notebook filter, search, create/edit/pin/trash, read most block types, light and dark.
2. M2 (done, see below): the rich editor, one embedded editing view using the web editor so every block type matches, with a native formatting bar. Still to do from the original M2: slash menu, find in note, link and formula entry boxes.
3. M3 (mostly done, see below): notebooks, tags, backlinks, smart folders, properties. Still to do from M3: graph view, block references, property table and board views, relations and rollups, canvas, course dashboard, filters and saved searches, quick switcher, find in note, slash menu.
4. M4: media: images, files, camera, audio, scanning, OCR, handwriting, PDF.
5. M5: study: flashcards, spaced repetition, exam planner, tasks, calendar, reminders and native location reminders, timer.
6. M6: sharing and collaboration, shared notebooks, comments, import and export, backup.
7. M7: security: end-to-end encryption (native Argon2 and AES), locked notes with Face ID or fingerprint, two-step sign-in and passkeys, account tools.
8. M8: phone-only extras: share into the app, home-screen widgets, Siri and App Shortcuts, AI assistant, languages, accessibility pass with TalkBack and VoiceOver.

## The editor (M2)
`src/editor-embed/` is the web app's own editor (the same TipTap extensions) in a bare page. `npm run build:editor` (run for you by `npm start` in `mobile/`) packs it into one HTML string, `mobile/src/editorHtml.ts` (generated, not committed, about 2.4 MB). The phone shows it in a web view and talks to it with small messages: the phone sends the note, theme and the list of notes (for note links); the page sends back the whole document after each edit, the toolbar state, and requests to open a note. Notes, navigation, title, toolbar, autosave and sync are native. Pictures and files inside notes come in M4.

## Library and details (M3)
`mobile/src/library.ts` holds the phone's note, notebook and tag operations as plain functions that call the web app's domain code (limits, nesting depth, what deleting a notebook does, inline tags, backlinks, smart queries, search). `tests/mobileLibrary.test.ts` runs them in Node. The Library sheet lists notes, favorites, archive, trash, smart folders, the notebook tree and the tag tree, with rename, recolour, sub-notebook and delete actions. Note details has notebook, tags, favorite, archive, colour, copy, properties and the linked, linking and mentioning notes.

## Checked so far
- `tests/mobileLibrary.test.ts` (11 tests): body edits refresh text and inline tags; notebook creation limits (depth, cycles, shared parent); deleting moves notes and sub-notebooks up with nothing lost; tag rename and removal; backlinks, links and unlinked mentions; every list kind; search with typos.
- `tests/e2e/flow_phone_editor.py` (real Chrome, phone-sized): the editor page renders headings, checklists, tables and maths; opening a note changes nothing; typing sends the document back with the table, maths and tasks intact; the bold, checklist and undo commands work; unsafe links are refused; tapping a note link asks the phone to open it; dark theme; trashed notes are read-only.
- Unit tests (`tests/mobileStore.test.ts`): the web storage code runs unchanged on SQLite through the adapter; web and phone devices sync through the real server, including a picture and two edits to different paragraphs that merge.
- `npx tsc --noEmit` in `mobile/` is clean, and `npx expo export` produces Android (Hermes) and iOS bundles, so the app compiles for both.

## Not checked, and known limits
- The native formatting bar, the web view hosting and keyboard behaviour have never run on a phone; the app has never been run on a phone or emulator: this machine has no Android SDK, no Xcode and no device. Screens are written but their look, touch behaviour and accessibility labels are unverified. Please run it in Expo Go and tell me what you see.
- End-to-end encrypted accounts do not work on the phone yet: the engine uses WebAssembly Argon2 and WebCrypto, which the phone's JavaScript engine lacks. The app shows a clear message instead of failing. Planned for M7.
- Two-step sign-in is not on the phone yet; accounts that have it cannot sign in from the phone.
- The sign-in token is stored in the app database, not yet in the system keychain.
- Edits inside one adapter "transaction" are applied one after another, not atomically.

## Batch 4: sharing, security, AI, import/export, connections (code written, not run on a device)

New phone screens: Share (link, comments, shared notebooks), Security (locked notes, two-step sign-in, encryption, account and privacy), AI assistant, Import and export, Connections (email-to-note, calendar feed, tokens, webhooks), Reminders. All are reachable from Tools or the note menu. Logic is in plain modules (`mobile/src/transfer.ts`, `aiTasks.ts`, `sharing.ts`, `locks.ts`, `remindersPlan.ts`) and is unit tested in Node; the screens, native modules (secure store, biometrics, notifications, print, quick-crypto Argon2) have only been type-checked and bundled for Android and iOS. They need a development build (not Expo Go) and a real phone to verify.

Not possible or not done on the phone: a folder kept in sync (I06), attachment sealing for locked notes (K04), passkeys, cursor-level live co-editing (H02), PDF annotation (E12), home-screen widgets (J04).

## Running it on a phone

The app needs a **development build** (a version of the app with its native parts compiled in). Expo Go cannot run it. Two ways to get one:

**A. On your own computer (free, needs Android Studio or Xcode)**
1. `cd mobile && npm install`
2. Android: install Android Studio, make an emulator or turn on USB debugging on a phone, then `npm run dev-build:android`. iOS (Mac only): install Xcode, then `npm run dev-build:ios`.
3. The first build takes 10 to 20 minutes. Later runs are quick: `npm run start:dev`.

**B. With Expo's build service (needs a free Expo account; iOS needs a paid Apple developer account)**
1. `npm install -g eas-cli`, then `eas login`
2. `cd mobile && npm run eas:android` (an installable .apk comes back as a link) or `npm run eas:ios`.

**Connecting it to your web app:** start the Notecary server (`start.bat` or `./start.sh` at the project root), make sure the phone can reach that computer (same Wi-Fi, and use the computer's address such as `http://192.168.1.20:8787`, not `localhost`), by default the server only listens on the computer itself, so start it with `HOST=0.0.0.0` (Windows cmd: `set HOST=0.0.0.0` first). The app allows plain `http://` on Android (for a home server) and for local-network addresses on iOS; for a server on the internet use `https://`. Then on first launch choose Sign in and enter that address, or choose "Use without an account" to stay local.

**What to check:** open `docs/MOBILE_DEVICE_CHECKLIST.md` and tick through it. It is generated from the parity table (`python3 scripts/mobile_checklist.py`), so it always lists what is still unchecked.

Android needs its location and notification permissions granted when asked; place reminders also need location set to "Allow all the time".

## Extras added in the last batch (all written, none yet run on a phone)

- **Quick actions and links.** Long-press the app icon for New note, Search, Tasks. `notecary://new`, `notecary://search`, `notecary://tasks`, `notecary://inbox`, `notecary://review` and `notecary://note/<id>` open the app. **Shortcuts recipe (iPhone):** Shortcuts > New shortcut > "Open URLs" > `notecary://new`, then add it to the Home Screen or call it from Siri by the shortcut's name. Siri phrases built into the app need native App Intents and are not built.
- **Today widget (iPhone only).** Small and medium; shows counts and the next reminder, never note text. Needs a development build. Android has no widget yet.
- **Language.** More > Language: English, Spanish, Hindi, Arabic for main buttons and menus. Machine translations: a native speaker should review them. Arabic switches to right-to-left after you reopen the app.
- **PDF reading and highlights**, **block links**, **search inside attachment text**, **side-by-side reading pane**, **6-second refresh of shared notes**, **server address (More > Server)**.
- **Crash screen.** If a screen fails, "Something went wrong. Your notes are safe on this phone" with Try again.

## Added after that (also written, not run on a phone)

- **Second pane is editable** and saves itself. **Colours and themes**, **Plugins** and **Quick capture** are in More.
- **Plugins** run each in a hidden page with a policy that allows no network, pictures or frames; they start switched off. The page and its limits were checked in Chrome (`tests/e2e/flow_phone_plugin.py`, 9 checks), not inside the phone's own web view.
- **Android widget** (react-native-android-widget) and **Siri App Shortcuts** (`plugins/withAppShortcuts.js` adds a Swift file). Prebuild runs both plugins, but the Swift file has not been compiled: the first iOS build is its test. Siri phrases: "New note in Notecary", "Search Notecary", "My tasks in Notecary".

**Live co-editing (H02)** is built for web, server and phone. On the phone, a note in a shared notebook you may edit opens with other people's cursors and names; the editor page runs the same shared-editing code as the web and the phone app holds the connection (`EditorView.tsx` relays bytes to `/api/live`). Checked with two copies of the editor page against the real server (`tests/e2e/flow_phone_live.py`, 13 checks), not on a phone. If the connection is missing or slow, you get the ordinary editor and the 6-second refresh.
