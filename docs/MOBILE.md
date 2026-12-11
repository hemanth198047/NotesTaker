# Notecary phone app (Android and iOS)

An independent native app (React Native with Expo, TypeScript), not a wrapped website. It has its own screens and its own SQLite database, and it syncs with the web app through the same server and the same sync engine, so a note written on either side appears on the other.

## What is shared with the web app, and why
The phone imports these straight from `src/` so the rules cannot drift apart: note shape and rules (`src/domain`), the sync engine and merge (`src/sync`), and the storage code (`src/data/repo.ts`). Because `repo.ts` is written against IndexedDB, the phone gives it a small IndexedDB-shaped adapter over SQLite (`mobile/src/data/idbShim.ts`). That keeps dirty marking, base snapshots, conflicts and server-change application identical. Screens, navigation, lists, settings and device features are native and phone-only.

## Run it
```
cd mobile
npm install
npx expo start        # scan the QR code with Expo Go (Android or iOS), or press a for an emulator
```
Sign in with the server address (your Notecary server, https), email and password. Features that need native modules (camera, background location, biometrics, widgets) need a development build: `npx expo run:android` (needs the Android SDK) or `npx expo run:ios` (needs a Mac with Xcode), or EAS Build.

## Plan
The parity table `docs/MOBILE_PARITY.md` lists every feature with its phone status (`python3 scripts/mobile_parity.py` rewrites it).
1. M1 (this stage): sign in, sync both ways, notebook filter, search, create/edit/pin/trash, read most block types, light and dark.
2. M2: the rich editor (one embedded editing view using the web editor, so all block types match exactly), formatting toolbar, slash menu, find in note.
3. M3: notebooks and tags management, backlinks, smart folders, properties and board, canvas.
4. M4: media: images, files, camera, audio, scanning, OCR, handwriting, PDF.
5. M5: study: flashcards, spaced repetition, exam planner, tasks, calendar, reminders and native location reminders, timer.
6. M6: sharing and collaboration, shared notebooks, comments, import and export, backup.
7. M7: security: end-to-end encryption (native Argon2 and AES), locked notes with Face ID or fingerprint, two-step sign-in and passkeys, account tools.
8. M8: phone-only extras: share into the app, home-screen widgets, Siri and App Shortcuts, AI assistant, languages, accessibility pass with TalkBack and VoiceOver.

## Checked so far
- Unit tests (`tests/mobileStore.test.ts`): the web storage code runs unchanged on SQLite through the adapter; web and phone devices sync through the real server, including a picture and two edits to different paragraphs that merge.
- `npx tsc --noEmit` in `mobile/` is clean, and `npx expo export` produces Android (Hermes) and iOS bundles, so the app compiles for both.

## Not checked, and known limits
- The app has never been run on a phone or emulator: this machine has no Android SDK, no Xcode and no device. Screens are written but their look, touch behaviour and accessibility labels are unverified. Please run it in Expo Go and tell me what you see.
- End-to-end encrypted accounts do not work on the phone yet: the engine uses WebAssembly Argon2 and WebCrypto, which the phone's JavaScript engine lacks. The app shows a clear message instead of failing. Planned for M7.
- Two-step sign-in is not on the phone yet; accounts that have it cannot sign in from the phone.
- The sign-in token is stored in the app database, not yet in the system keychain.
- Edits inside one adapter "transaction" are applied one after another, not atomically.
