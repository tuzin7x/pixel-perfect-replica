#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/opt/7x-intelligence/native-platform
release=/opt/7x-intelligence/releases/65693ecc/7x-intelligence
install -m 0644 "$root/cito-native-sync.server.ts" "$release/src/lib/providers/cito-native-sync.server.ts"
install -m 0644 "$root/7x-vps-jobs.ts" "$release/scripts/7x-vps-jobs.ts"
docker exec -i 7x-platform-db psql -X -U supabase_admin -d sevenx -v ON_ERROR_STOP=1 < "$root/native-7x-cito.sql"
install -d -m 0755 /etc/systemd/system/sevenx-native-job@sync.service.d
cat >/etc/systemd/system/sevenx-native-job@sync.service.d/10-cito.conf <<'UNIT'
[Unit]
ConditionPathExists=/opt/7x-intelligence/native-platform/cito-key

[Service]
LoadCredential=cito-key:/opt/7x-intelligence/native-platform/cito-key
UNIT
cat >/etc/systemd/system/sevenx-native-cito.timer <<'UNIT'
[Unit]
Description=Agenda CS2 CitoAPI com mercados Polymarket verificados

[Timer]
OnActiveSec=1min
OnUnitInactiveSec=1min
AccuracySec=5s
Unit=sevenx-native-job@sync.service

[Install]
WantedBy=timers.target
UNIT
chmod 0644 /etc/systemd/system/sevenx-native-job@sync.service.d/10-cito.conf /etc/systemd/system/sevenx-native-cito.timer
systemctl daemon-reload
test -x "$root/install-7x-cito-key.sh" || chmod 0700 "$root/install-7x-cito-key.sh"

if [ -s "$root/cito-key" ]; then
  systemctl enable --now sevenx-native-cito.timer
fi
