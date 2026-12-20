#!/usr/bin/env bash
# Installed next to the PEM files. acme.sh runs this on issuance and renewal.
set -euo pipefail
cd -- "$(dirname -- "$0")"
chown root:ball-fighting key.pem fullchain.pem
chmod 640 key.pem fullchain.pem

# During the first migration the previous service has no reload action.
if systemctl is-active --quiet ball-fighting.service &&
   [ "$(systemctl show -p CanReload --value ball-fighting.service)" = yes ]; then
  systemctl reload ball-fighting.service
fi
