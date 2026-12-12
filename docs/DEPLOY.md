# Deploying Notecary

1. `npm ci && npm run build` produces `dist/` (the app, installable as a PWA).
2. `npm run server` serves `dist/` and the sync API (Node 22+, built-ins only, SQLite file).
3. Put it behind HTTPS (required for the service worker, install prompt, geolocation and camera).

## Start and stop scripts (Windows cmd and Linux)

| | Linux / macOS | Windows (plain cmd, no PowerShell needed) |
|---|---|---|
| Start | `./start.sh` | `start.bat` (double-click or run in cmd) |
| Stop | `./stop.sh` | `stop.bat` |

Each start checks Node.js 22.5 or newer, that the port is free, installs packages when missing or when `package-lock.json` changed, builds the app when it was never built or the source is newer, then runs the server in the background. The address is printed (default http://localhost:8787/). Log: `.run/server.log`. Change the port first with `PORT=8800 ./start.sh` or `set PORT=8800` then `start.bat` (use the same value when stopping). Data stays in `server/data/sync.sqlite` (see BACKUPS.md). The Windows scripts were written for cmd.exe but have not been run on a Windows machine yet; the Linux scripts were run (start, start again, stop, stop again).

Server settings (environment): `PORT`, `HOST`, `SYNC_DB` (SQLite file path), `PUBLIC_ORIGIN` (the public address, used in links and the calendar feed), `PUBLISH_DOMAINS`, `INBOUND_DOMAIN`, `INBOUND_HOST`, `INBOUND_SMTP_PORT` (email-in), `ALLOW_PRIVATE_WEBHOOKS`, `CROSSREF_BASE`. Back up the SQLite file (see BACKUPS.md). Never put keys in frontend code; AI keys are configured on the server.

## Batch G settings
- `VITE_DAV_ORIGINS` (build time): comma-separated https origins a WebDAV mirror may talk to; added to the page's `connect-src`. Without it only localhost is allowed. The WebDAV server must also allow this site with CORS.
- Plugins run in `plugin-host.html` inside a sandboxed frame. The server sends `access-control-allow-origin: *` on `/assets/*` so the frame can load its script; do not remove it. Plugin frames have `connect-src 'none'`.
- Handwriting reading uses the existing AI settings (a provider with image input is needed). Pictures in shared notebooks are stored under the shared space and count against the server's blob quota.

- Live co-editing uses a WebSocket at `/api/live` on the same address as the app. A reverse proxy must pass upgrades through (nginx: `proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade";` and a long `proxy_read_timeout`; Caddy does it by default). Without it, people still get the ordinary editor and the 6-second refresh. The server adds the `ws` package (MIT); the app adds `yjs`, `y-protocols`, `lib0` and TipTap's collaboration extensions (all MIT).
