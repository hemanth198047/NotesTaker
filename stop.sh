#!/usr/bin/env bash
# Stops Marginalia if it was started with start.sh.
cd "$(dirname "$0")" || exit 1
PID_FILE=".run/server.pid"
if [ ! -f "$PID_FILE" ]; then echo "Marginalia is not running (no PID file)."; exit 0; fi
PID=$(cat "$PID_FILE")
if ! kill -0 "$PID" 2>/dev/null; then echo "Marginalia was not running (stale PID file removed)."; rm -f "$PID_FILE"; exit 0; fi
kill "$PID" 2>/dev/null   # a normal stop: the server closes its database cleanly
for _ in $(seq 1 50); do kill -0 "$PID" 2>/dev/null || break; sleep 0.1; done
if kill -0 "$PID" 2>/dev/null; then kill -9 "$PID" 2>/dev/null; echo "The server did not stop in time and was ended."; fi
rm -f "$PID_FILE"; echo "Marginalia stopped."
