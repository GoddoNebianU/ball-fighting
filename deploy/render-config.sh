#!/usr/bin/env bash
# Render deployment config from environment variables (CI secrets or local
# shell variables). The generated files are uploaded with deploy/.
set -euo pipefail

DIR="$(cd -- "$(dirname -- "$0")" && pwd)"

: "${PUBLIC_FRONTEND:?PUBLIC_FRONTEND is required}"
: "${PUBLIC_BACKEND:?PUBLIC_BACKEND is required}"
: "${PUBLIC_ZONE:?PUBLIC_ZONE is required}"
: "${ORIGIN_IP:?ORIGIN_IP is required}"
TLS_PORT="${TLS_PORT:-43224}"
BACKEND_PORT="${BACKEND_PORT:-43225}"
export PUBLIC_FRONTEND PUBLIC_BACKEND PUBLIC_ZONE ORIGIN_IP TLS_PORT BACKEND_PORT

OUT="$DIR/generated"
mkdir -p "$OUT"

envsubst \
  '${PUBLIC_FRONTEND} ${PUBLIC_BACKEND} ${PUBLIC_ZONE} ${ORIGIN_IP} ${TLS_PORT} ${BACKEND_PORT}' \
  < "$DIR/backend.caddy.template" > "$OUT/backend.caddy"
envsubst \
  '${PUBLIC_FRONTEND} ${PUBLIC_BACKEND} ${PUBLIC_ZONE} ${ORIGIN_IP}' \
  < "$DIR/ball-fighting.env.template" > "$OUT/ball-fighting.env"
chmod 644 "$OUT/backend.caddy" "$OUT/ball-fighting.env"
