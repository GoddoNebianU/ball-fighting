#!/usr/bin/env bash
# Ensure the direct backend hostname exists in DNS and has a browser-trusted
# certificate. DNS-01 is used because this VPS cannot accept public HTTP/HTTPS
# traffic from Let's Encrypt (China VPS / no ICP filing).
set -euo pipefail

DOMAIN="${DOMAIN:?DOMAIN is required}"
ZONE="${ZONE:?ZONE is required}"
ORIGIN_IP="${ORIGIN_IP:?ORIGIN_IP is required}"
TOKEN="${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is required}"
CERT_DIR="${CERT_DIR:-/etc/caddy/certs}"

api() {
  curl -fsS -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" "$@"
}

ZONE_ID="${CLOUDFLARE_ZONE_ID:-}"
if [ -z "$ZONE_ID" ]; then
  ZONE_ID="$(api "https://api.cloudflare.com/client/v4/zones?name=$ZONE" |
    python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("success") and d["result"], d; print(d["result"][0]["id"])')"
fi

RECORD_ID="$(api "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/dns_records?type=A&name=$DOMAIN" |
  python3 -c 'import json,sys; d=json.load(sys.stdin); r=d.get("result") or []; print(r[0]["id"] if r else "")')"

if [ -z "$RECORD_ID" ]; then
  api -X POST "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/dns_records" \
    --data "{\"type\":\"A\",\"name\":\"$DOMAIN\",\"content\":\"$ORIGIN_IP\",\"ttl\":300,\"proxied\":false}" >/dev/null
  echo "created DNS A $DOMAIN -> $ORIGIN_IP (DNS only)"
else
  api -X PUT "https://api.cloudflare.com/client/v4/zones/$ZONE_ID/dns_records/$RECORD_ID" \
    --data "{\"type\":\"A\",\"name\":\"$DOMAIN\",\"content\":\"$ORIGIN_IP\",\"ttl\":300,\"proxied\":false}" >/dev/null
  echo "updated DNS A $DOMAIN -> $ORIGIN_IP (DNS only)"
fi

if [ ! -x /root/.acme.sh/acme.sh ]; then
  mkdir -p /root/.acme.sh
  rm -rf /tmp/acme.sh-master /tmp/acme.tar.gz
  installed=0
  for _ in 1 2 3; do
    if curl -fsSL --retry 3 --retry-delay 2 \
      https://github.com/acmesh-official/acme.sh/archive/refs/heads/master.tar.gz \
      -o /tmp/acme.tar.gz; then
      installed=1
      break
    fi
    sleep 2
  done
  if [ "$installed" -ne 1 ]; then
    echo "failed to download acme.sh" >&2
    exit 1
  fi
  tar -xzf /tmp/acme.tar.gz -C /tmp
  cp -a /tmp/acme.sh-master/. /root/.acme.sh/
  chmod +x /root/.acme.sh/acme.sh
  rm -rf /tmp/acme.sh-master /tmp/acme.tar.gz
fi

# Renewal cron (idempotent).
crontab -l 2>/dev/null | grep -v '/root/.acme.sh/acme.sh --cron' > /tmp/bf-crontab || true
echo '17 3 * * * /root/.acme.sh/acme.sh --cron --home /root/.acme.sh >/dev/null 2>&1' >> /tmp/bf-crontab
crontab /tmp/bf-crontab
rm -f /tmp/bf-crontab

export CF_Token="$TOKEN"
export CF_Zone_ID="$ZONE_ID"

# acme.sh's renewal cron runs without this shell; persist the token in its
# account file (0600) so DNS-01 renewal keeps working.
ACCOUNT_CONF=/root/.acme.sh/account.conf
touch "$ACCOUNT_CONF"
chmod 600 "$ACCOUNT_CONF"
if grep -q '^SAVED_CF_Token=' "$ACCOUNT_CONF"; then
  sed -i "s|^SAVED_CF_Token=.*|SAVED_CF_Token='$TOKEN'|" "$ACCOUNT_CONF"
else
  printf "SAVED_CF_Token='%s'\n" "$TOKEN" >> "$ACCOUNT_CONF"
fi

/root/.acme.sh/acme.sh --set-default-ca --server letsencrypt >/dev/null
set +e
/root/.acme.sh/acme.sh --issue --dns dns_cf -d "$DOMAIN" --keylength ec-256
issue_rc=$?
set -e
if [ "$issue_rc" -ne 0 ] && [ "$issue_rc" -ne 2 ]; then
  echo "certificate issuance failed with exit code $issue_rc" >&2
  exit "$issue_rc"
fi

install -d -m 755 "$CERT_DIR"
/root/.acme.sh/acme.sh --install-cert -d "$DOMAIN" --ecc \
  --key-file "$CERT_DIR/$DOMAIN.key" \
  --fullchain-file "$CERT_DIR/$DOMAIN.crt" \
  --reloadcmd "systemctl reload caddy || true"

chown root:caddy "$CERT_DIR/$DOMAIN.key" "$CERT_DIR/$DOMAIN.crt"
chmod 640 "$CERT_DIR/$DOMAIN.key"
chmod 644 "$CERT_DIR/$DOMAIN.crt"
echo "installed certificate for $DOMAIN"
