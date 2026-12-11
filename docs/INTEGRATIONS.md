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
- Not built: Zapier/IFTTT apps, Web Push, API for changing or deleting notes, screenshot clipping, plugins.
- A webhook receiver sees note ids and titles; the person should only add receivers they trust.


## Batch E additions

### Browser extensions (J01, J08)
Folders `extensions/clipper` and `extensions/newtab`. Chrome, Edge, Brave and other Chromium browsers: `chrome://extensions`, Developer mode, Load unpacked. Each asks once for the server address (https, or http only for localhost) and a token, and requests permission for that one address only. `lib.js` is the same file in both (a test checks this). The clipper injects a self-contained function into the page that returns Markdown (selection, simplified article or page text), which the server turns into editor nodes (`markdown` field of `POST /api/v1/notes`: headings, bullet and numbered lists, quotes, links with http(s) addresses, bold and italic). The page's own scripts never see the token: it is only used by the extension's own pages.

### Mail in (J02)
Environment: `INBOUND_SMTP_PORT` (for example 2525, or 25 as root), `INBOUND_DOMAIN` (the domain in the address), optional `INBOUND_HOST`. Public setup is the operator's: an MX record for the domain pointing at this server, the port reachable, and a firewall. The receiver is plain SMTP with no TLS and no authentication; it only accepts mail for addresses that exist and refuses everything else at RCPT time. Addresses are random (`in-` plus 80 bits), can be limited to a list of senders or whole domains, and can be replaced. The sender is taken from the message's From header, which anyone can forge, so the allow list slows spam but is not authentication. If that matters, use a hosted inbound service and the token route instead.

### Slack (J09)
A webhook whose address starts `https://hooks.slack.com/services/` gets `{"text": "Marginalia: changed “Title”…"}` (titles only). All other webhooks get the signed JSON.

### Siri, Shortcuts, widgets, share sheet (J03, J04, J05)
Not possible from a web app; the Shortcuts recipe is in Settings > Connections. `manifest.webmanifest` also lists long-press shortcuts for New note, Inbox, Tasks and Search.

### Colour themes (J07)
A theme file is `{"marginaliaTheme":1,"name":"…","light":{…},"dark":{…}}` with any of: paper, surface, surface-2, raised, ink, ink-2, ink-3, line, line-strong, accent, accent-hover, accent-ink, accent-soft, as #RRGGBB. Missing colours keep the built-in value. Eight text pairs are checked for 4.5:1 before anything is applied.

## Batch G additions
- Calendar subscription: Settings > Connections gives a private address; calendars follow it. Updated while an app is open; not available on encrypted accounts.
- Screenshot clipping: `POST /api/v1/notes` accepts `images: [{ name, data }]` (base64 PNG/JPEG/WebP, up to 3, 5 MB each).
- Plugins: a JSON file with name, permissions and a script, added in Settings; runs sandboxed with no network.
- WebDAV: Import dialog > WebDAV folder mirrors Markdown to Nextcloud and similar.

## Reminders when the app is closed (Web Push)
Settings > Reminders when the app is closed. Needs sync sign-in and notification permission (iOS: install to the Home Screen first). The app uploads the list of waiting reminders (`/api/push/schedule`); the server checks every 30 seconds and sends one encrypted push per due reminder (VAPID key pair is created on first use and kept in the server database; set `PUBLIC_ORIGIN` so the push services see a contact address). On end-to-end encrypted accounts the server never gets note titles. A reminder is tried once; the app re-sends its list while open. Push services that are on private addresses are refused. Not available offline-only (no server) or for browsers without PushManager.
