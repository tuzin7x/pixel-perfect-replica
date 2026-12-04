#!/usr/bin/env bash
set -euo pipefail
umask 077
base=/opt/7x-intelligence
root="$base/native-platform"
conf=/etc/caddy/Caddyfile
box=7x-platform-db
pg() { docker exec -i "$box" psql -Xq -U supabase_admin -d sevenx -v ON_ERROR_STOP=1 "$@"; }
pg < "$root/native-7x-history.sql"
pg < "$root/native-7x-events.sql"
if [ ! -s "$root/events-db-password" ]; then openssl rand -hex 32 > "$root/events-db-password"; fi
pass=$(cat "$root/events-db-password")
[[ $pass =~ ^[a-f0-9]{64}$ ]]
ip=$(docker inspect -f '{{(index .NetworkSettings.Networks "7x-platform").IPAddress}}' "$box")
[[ $ip =~ ^[0-9.]+$ ]]
pg <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sevenx_events') THEN
    CREATE ROLE sevenx_events LOGIN NOINHERIT CONNECTION LIMIT 3;
  END IF;
END
$$;
SQL
pg <<SQL
ALTER ROLE sevenx_events PASSWORD '$pass';
ALTER ROLE sevenx_events SET default_transaction_read_only TO on;
GRANT CONNECT ON DATABASE sevenx TO sevenx_events;
SQL
printf 'postgres://sevenx_events:%s@%s:5432/sevenx\n' "$pass" "$ip" > "$root/events-dsn"
cat > /etc/systemd/system/sevenx-native-events.service <<'UNIT'
[Unit]
Description=Atualizações ao vivo do 7x Intelligence
After=docker.service
Wants=docker.service

[Service]
User=7x-intelligence
Group=7x-intelligence
LoadCredential=events-dsn:/opt/7x-intelligence/native-platform/events-dsn
WorkingDirectory=/opt/7x-intelligence/releases/65693ecc/7x-intelligence
ExecStart=/opt/7x-intelligence/bin/bun scripts/7x-vps-events.ts
Restart=on-failure
RestartSec=5
MemoryMax=135M
CPUQuota=35%
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
NoNewPrivileges=yes

[Install]
WantedBy=multi-user.target
UNIT
chmod 0644 /etc/systemd/system/sevenx-native-events.service
systemctl daemon-reload
systemctl enable sevenx-native-events.service
systemctl restart sevenx-native-events.service
for attempt in $(seq 1 18); do
  code=$(curl -s --max-time 2 -o /dev/null -w '%{http_code}' http://127.0.0.1:17650/events || :)
  if [ "$code" = 401 ]; then break; fi
  sleep 1
done
test "$code" = 401
original=$(find "$root" -maxdepth 1 -type f -name 'Caddyfile.original.*' -print -quit)
test -s "$original"
head -c "$(stat -c %s "$original")" "$conf" | cmp -s "$original" -
before=$(mktemp "$root/Caddyfile.events.original.XXXXXXXX")
candidate=$(mktemp /etc/caddy/.Caddyfile.7x.XXXXXXXX)
trap 'rm -f "$candidate"' EXIT
cp -p "$conf" "$before"
python3 - "$before" "$root/native-7x.Caddyfile" "$candidate" <<'PY'
import pathlib,sys
before,snippet,target=(pathlib.Path(p) for p in sys.argv[1:])
current=before.read_text()
marker='\n7x.70-34-199-35.sslip.io {'
assert current.count(marker)==1
prefix,suffix=current.split(marker,1)
assert suffix.rstrip().endswith('}') and suffix.count('}') == suffix.count('{') + 1
assert not any(line and not line[0].isspace() and line!='}' for line in suffix.splitlines()[1:])
target.write_text(prefix+'\n'+snippet.read_text())
PY
caddy validate --config "$candidate" --adapter caddyfile
cmp -s "$before" "$conf"
chown --reference="$conf" "$candidate"
chmod --reference="$conf" "$candidate"
mv "$candidate" "$conf"
if ! systemctl reload caddy; then
  cp -p "$before" "$conf"
  systemctl reload caddy
  exit 1
fi
test "$(curl -s -o /dev/null -w '%{http_code}' https://7x.70-34-199-35.sslip.io/events)" = 401
