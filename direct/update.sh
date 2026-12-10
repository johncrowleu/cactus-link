#!/usr/bin/env bash
set -euo pipefail
cd "$(cd "$(dirname "$0")/.." && pwd)"
mkdir -p backups
bash direct/backup.sh "$PWD/backups"
docker compose --env-file direct/.env -f direct/compose.yaml up -d --build --remove-orphans
. direct/.env
sleep 5
curl -fsS --resolve "$ORIGIN_HOST:443:127.0.0.1" "https://$ORIGIN_HOST/api/health"; echo
