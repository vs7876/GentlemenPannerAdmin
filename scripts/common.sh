#!/bin/sh
# Shared settings for the local admin page. Sourced by start, stop, and restart.

ROOT=$(CDPATH= cd -- "$(dirname "$0")/.." && pwd)
RUN_DIR="$ROOT/.run"
PID_FILE="$RUN_DIR/server.pid"
LOG_FILE="$RUN_DIR/server.log"
PORT=8766
HOST=127.0.0.1
URL="http://${HOST}:${PORT}/"

server_pid() {
  if [ -f "$PID_FILE" ]; then
    cat "$PID_FILE"
  fi
}

server_running() {
  pid=$(server_pid || true)
  [ -n "${pid:-}" ] && kill -0 "$pid" 2>/dev/null
}
