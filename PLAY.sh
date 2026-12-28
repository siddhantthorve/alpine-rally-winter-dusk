#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
PORT="${1:-8123}"
URL="http://localhost:${PORT}/"
echo "Starting Alpine Rally: Winter Dusk on ${URL} ..."
echo "Keep this window open while playing. Press Ctrl+C to stop."
(sleep 1 && (command -v open >/dev/null 2>&1 && open "$URL" || command -v xdg-open >/dev/null 2>&1 && xdg-open "$URL" || true)) &
exec python3 -m http.server "$PORT"
