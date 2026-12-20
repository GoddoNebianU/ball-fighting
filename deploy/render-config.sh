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
ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
export PUBLIC_FRONTEND PUBLIC_BACKEND PUBLIC_ZONE ORIGIN_IP TLS_PORT
export ADMIN_PASSWORD

OUT="$DIR/generated"
mkdir -p "$OUT"

envsubst '${PUBLIC_BACKEND} ${TLS_PORT}' \
  < "$DIR/ball-fighting.caddy" > "$OUT/ball-fighting.caddy"
umask 077
envsubst \
  '${PUBLIC_FRONTEND} ${PUBLIC_BACKEND} ${PUBLIC_ZONE} ${ORIGIN_IP} ${ADMIN_PASSWORD} ${TLS_PORT}' \
  < "$DIR/ball-fighting.env.template" > "$OUT/ball-fighting.env"
chmod 600 "$OUT/ball-fighting.env"
