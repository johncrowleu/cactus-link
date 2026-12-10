#!/usr/bin/env bash
set -euo pipefail
umask 077
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
OUT="${1:-$ROOT}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
FILE="$OUT/cactus-direct-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
docker compose --env-file direct/.env -f direct/compose.yaml stop app
restart=1
trap '[[ $restart -eq 0 ]] || docker compose --env-file direct/.env -f direct/compose.yaml start app >/dev/null 2>&1 || true' EXIT
docker run --rm -v cactus-link-direct_cactus_data:/data:ro -v "$OUT":/backup node:22-bookworm-slim tar -C /data -czf "/backup/$(basename "$FILE")" .
docker run --rm -v "$OUT":/backup:ro node:22-bookworm-slim tar -tzf "/backup/$(basename "$FILE")" >/dev/null
chmod 600 "$FILE"
sha256sum "$FILE" > "$FILE.sha256"
chmod 600 "$FILE.sha256"
docker compose --env-file direct/.env -f direct/compose.yaml start app >/dev/null
restart=0
echo "Verified private backup: $FILE"
echo 'It contains login credentials and the private VAPID key. Store it outside the public web directory.'
