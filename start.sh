#!/usr/bin/env bash
# Starts Marginalia (app + sync server) in the background. Safe to run again: it sets things up only when needed.
# Settings (optional environment variables): PORT (default 8787), HOST (default 127.0.0.1), SYNC_DB, PUBLIC_ORIGIN, AI_API_KEY ...
cd "$(dirname "$0")" || exit 1
PORT="${PORT:-8787}"; export PORT
RUN_DIR=".run"; PID_FILE="$RUN_DIR/server.pid"; LOG_FILE="$RUN_DIR/server.log"
mkdir -p "$RUN_DIR"

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# 1. Already running?
if [ -f "$PID_FILE" ] && kill -0 "$(cat "$PID_FILE")" 2>/dev/null; then
  say "Marginalia is already running (process $(cat "$PID_FILE")) at http://localhost:$PORT/"; exit 0
fi
rm -f "$PID_FILE"

# 2. Node.js 22.5 or newer (the server uses the built-in SQLite)
command -v node >/dev/null 2>&1 || die "Node.js is not installed. Install Node.js 22 LTS or newer from https://nodejs.org/ and run this again."
command -v npm  >/dev/null 2>&1 || die "npm is not installed (it comes with Node.js)."
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]"); NODE_MINOR=$(node -p "process.versions.node.split('.')[1]")
if [ "$NODE_MAJOR" -lt 22 ] || { [ "$NODE_MAJOR" -eq 22 ] && [ "$NODE_MINOR" -lt 5 ]; }; then
  die "Node.js $(node -v) is too old. Marginalia needs Node.js 22.5 or newer (https://nodejs.org/)."
fi

# 3. Port free?
if command -v ss >/dev/null 2>&1 && ss -ltn 2>/dev/null | awk '{print $4}' | grep -Eq "[:.]$PORT\$"; then
  die "Port $PORT is already in use by another program. Set a different one, for example: PORT=8800 ./start.sh"
fi

# 4. Install packages when missing or when package-lock.json changed
if [ ! -d node_modules ] || [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  say "Installing packages (first run, takes a minute)..."
  if [ -f package-lock.json ]; then npm ci --no-audit --no-fund || die "npm ci failed."; else npm install --no-audit --no-fund || die "npm install failed."; fi
fi

# 5. Build the app when it has never been built or the source is newer than the build
NEED_BUILD=0
[ -f dist/index.html ] || NEED_BUILD=1
if [ "$NEED_BUILD" = 0 ] && [ -n "$(find src public index.html share.html plugin-host.html vite.config.ts package.json -newer dist/index.html -type f -print -quit 2>/dev/null)" ]; then NEED_BUILD=1; fi
if [ "$NEED_BUILD" = 1 ]; then say "Building the app..."; npm run build || die "The build failed. See the messages above."; fi

# 6. Start in the background
nohup node --disable-warning=ExperimentalWarning server/index.mjs >>"$LOG_FILE" 2>&1 < /dev/null &
echo $! > "$PID_FILE"
for _ in $(seq 1 50); do
  if command -v curl >/dev/null 2>&1; then curl -fs "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1 && break
  else (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null && break; fi
  kill -0 "$(cat "$PID_FILE")" 2>/dev/null || { rm -f "$PID_FILE"; tail -n 15 "$LOG_FILE"; die "The server stopped right after starting. Details are in $LOG_FILE."; }
  sleep 0.2
done
say "Marginalia is running at http://localhost:$PORT/   (log: $LOG_FILE, stop with ./stop.sh)"
