# Capture, import and integrations (Stage 6)

## Reminders (G04)
A reminder is two numbers in the note's `properties`: `remindAt`, and `remindedAt` once announced. They sync with the note. A timer (every 20 s) and the tab coming back to the front check for due reminders; each is announced once, as an in-app message with an Open button and, when the person allowed notifications, a system notification through the service worker. **Limit:** nothing runs when the app is closed. Waking a closed web app needs Web Push (a push service, VAPID keys, a server that sends); not built. iOS only shows notifications for an installed app.

## Import (I05) and open formats (I06)
`src/domain/zip.ts` reads and writes ZIP without a library; reading refuses `..` paths, password-protected entries, more than 10 000 entries, files over 50 MB or 300 MB in total, and counts real inflated bytes so a lying size header cannot expand a bomb. `src/domain/importers.ts`: Evernote ENML is converted to Markdown by a small tokenizer (no DOM, so it runs in tests), then the normal Markdown parser and sanitiser build the document. Notion names lose their 32-hex ids. Obsidian front matter gives tags and dates; hidden folders are skipped. A shared top folder is not made a notebook. Folders deeper than the notebook limit are joined into one name. The dialog shows what was found and what will be left out before anything is created. Export writes one `.md` per note, in folders named like the notebooks, unique safe names, front matter with tags and dates.

## Clipper (J01)
A bookmarklet (shown in Settings, Connections) opens the app's share-target route with the page title, address and up to 4000 characters of selected text. Pages with a strict Content Security Policy may block bookmarklets; the browser extension that would avoid that is not built.

## API tokens, email-in and webhooks (J02, J06)
`server/connect.mjs`. Tokens begin `mrg_`, only a SHA-256 is stored, and they work only on `/api/v1/*` and `/api/inbox`; the sync and account endpoints refuse them. `inbox` can add notes to the Inbox with the `email` tag; `write` can also set tags; `read` lists (`GET /api/v1/notes?since=&limit=`) and reads one note. Locked and trashed notes are never returned. Accounts with end-to-end encryption get 409, because the server cannot read or write their notes. 60 requests a minute per token.

`POST /api/inbox` accepts JSON or a form with `subject`/`title` and `text`/`body`/`body-plain`/`stripped-text`/`TextBody`, and `from`. Connect it to Cloudflare Email Workers, Postmark, Mailgun routes or Zapier. Multipart forms (SendGrid default) are not read.

Webhooks send `{event:"note.changed", at, notes:[{id,title,deleted}]}` with `x-marginalia-signature: sha256=<HMAC-SHA256 of the body with the signing secret>`. Titles are included, text never. Addresses must be https and public: private, loopback, link-local, carrier-grade NAT and unique-local ranges are refused when the address is added and again when connecting (a custom DNS lookup rejects them, so renaming a host to an internal address later does not work); no redirects are followed; 5 s timeout; 10 webhooks per account; paused after 10 failures in a row. `ALLOW_PRIVATE_WEBHOOKS=1` exists only for tests.

## Limits
- Not built: browser extension, mail address, Zapier/IFTTT apps, Web Push, folder storage, API for changing or deleting notes.
- A webhook receiver sees note ids and titles; the person should only add receivers they trust.
