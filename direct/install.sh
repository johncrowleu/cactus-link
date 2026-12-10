#!/usr/bin/env bash
set -euo pipefail
umask 077
DOMAIN="${1:-}"
if [[ ! "$DOMAIN" =~ ^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$ ]]; then
  echo 'Usage: sudo bash direct/install.sh link.example.ru' >&2
  exit 2
fi
DOMAIN="${DOMAIN,,}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [[ $EUID -ne 0 ]]; then echo 'Run as root on the dedicated server.' >&2; exit 2; fi
if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y docker.io docker-compose-v2 curl
fi
command -v curl >/dev/null 2>&1 || { apt-get update; apt-get install -y curl; }
getent ahosts "$DOMAIN" >/dev/null || { echo "DNS does not resolve $DOMAIN. Create A/AAAA records to this server first." >&2; exit 1; }
if [[ -f direct/.env ]] && ! grep -qx "DOMAIN=$DOMAIN" direct/.env; then
  echo 'direct/.env belongs to another domain. No existing configuration was changed.' >&2
  exit 1
fi
printf 'DOMAIN=%s\n' "$DOMAIN" > direct/.env
chmod 600 direct/.env
docker compose --env-file direct/.env -f direct/compose.yaml up -d --build
ok=0
for _ in $(seq 1 60); do
  if curl -fsS --max-time 5 "https://$DOMAIN/api/health" | grep -q '"release":"26.11.49"'; then ok=1; break; fi
  sleep 2
done
if [[ $ok -ne 1 ]]; then
  docker compose --env-file direct/.env -f direct/compose.yaml ps
  docker compose --env-file direct/.env -f direct/compose.yaml logs --tail=80
  echo 'Direct HTTPS health check failed. DNS, firewall, ports 80/443 and certificate issuance must be checked. The existing Cloudflare installation was not changed.' >&2
  exit 1
fi
echo "CACTUS LINK direct HTTPS is healthy: https://$DOMAIN/"
echo 'Read the synthetic credentials without posting them in chat:'
echo '  docker compose -f direct/compose.yaml exec app cat /data/TEST_LOGIN_DIRECT.txt'
echo 'Confirm access from the target Russian mobile and fixed ISP networks before moving working data.'
