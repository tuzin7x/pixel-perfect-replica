#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/opt/7x-intelligence/native-platform
release=/opt/7x-intelligence/releases/65693ecc/7x-intelligence
cd "$root"
pg() { docker exec -i 7x-platform-db psql -Xq -U supabase_admin -d sevenx -v ON_ERROR_STOP=1 "$@"; }
pg < native-7x-cito.sql
pg < native-7x-cito-live.sql
pg < native-7x-match-room.sql
pg < native-7x-view-priority.sql
pg < native-7x-events.sql
install -d -m 0755 /var/www/7x-match-room
install -d -m 0755 -o 7x-intelligence -g 7x-intelligence /var/www/7x-team-logos
if [ ! -s /opt/7x-intelligence/logo-tools/node_modules/sharp/lib/index.js ]; then
  install -d -m 0755 /opt/7x-intelligence/logo-tools
  npm install --prefix /opt/7x-intelligence/logo-tools --no-audit --no-fund sharp@0.34.5
fi
install -m 0644 match-room.html /var/www/7x-match-room/index.html
install -m 0644 7x-cito-live.ts "$release/scripts/7x-cito-live.ts"
install -m 0644 7x-vps-events.ts "$release/scripts/7x-vps-events.ts"
cat >/etc/systemd/system/sevenx-cito-live.service <<'UNIT'
[Unit]
Description=7x Intelligence CitoAPI CS2 WebSocket e ranking
After=network-online.target sevenx-native-events.service
Wants=network-online.target
ConditionPathExists=/opt/7x-intelligence/native-platform/cito-key

[Service]
User=7x-intelligence
Group=7x-intelligence
LoadCredential=jwt:/opt/7x-intelligence/native-platform/jwt
LoadCredential=cito-key:/opt/7x-intelligence/native-platform/cito-key
WorkingDirectory=/opt/7x-intelligence/releases/65693ecc/7x-intelligence
ExecStart=/opt/7x-intelligence/bin/bun scripts/7x-cito-live.ts
Restart=always
RestartSec=5
MemoryMax=160M
CPUQuota=35%
PrivateTmp=yes
ProtectSystem=strict
ReadWritePaths=/var/www/7x-team-logos
ProtectHome=yes
NoNewPrivileges=yes

[Install]
WantedBy=multi-user.target
UNIT
chmod 0644 /etc/systemd/system/sevenx-cito-live.service
systemctl daemon-reload
systemctl restart sevenx-native-events.service
systemctl enable --now sevenx-cito-live.service
systemctl restart sevenx-cito-live.service

conf=/etc/caddy/Caddyfile
before=$(mktemp "$root/Caddyfile.cito.original.XXXXXXXX")
candidate=$(mktemp /etc/caddy/.Caddyfile.7x.XXXXXXXX)
trap 'rm -f "$candidate"' EXIT
cp -p "$conf" "$before"
python3 - "$before" "$candidate" <<'PY'
import pathlib,sys
before,target=(pathlib.Path(p) for p in sys.argv[1:])
marker='\n7x.70-34-199-35.sslip.io {'
original=before.read_text()
assert original.count(marker)==1
prefix, site=original.split(marker)
assert not any(line and not line[0].isspace() and line!='}' for line in site.splitlines())
old='/rest/v1/rpc/sevenx_data_status'
endpoints=['/rest/v1/rpc/sevenx_cito_match_board', '/rest/v1/rpc/sevenx_cito_ranking', '/rest/v1/elite_wallets',
           '/rest/v1/rpc/sevenx_cito_match_room', '/rest/v1/rpc/sevenx_cito_recent_results']
assert site.count(old) == 1
missing=[path for path in endpoints if path not in site.split()]
site=site.replace(old,' '.join([old]+missing))
if 'header @outside_room Referrer-Policy no-referrer' not in site:
    assert site.count('\t\tReferrer-Policy no-referrer\n')==1
    site=site.replace('\t\tReferrer-Policy no-referrer\n','')
    site='\n\t@outside_room not path /windows/match-room\n\theader @outside_room Referrer-Policy no-referrer\n'+site
site=site.replace('\t\t\tReferrer-Policy strict-origin-when-cross-origin',
                  '\t\t\t>Referrer-Policy strict-origin-when-cross-origin')
if 'handle /windows/match-room {' not in site:
    player='''
	handle /windows/match-room {
		header {
			>Referrer-Policy strict-origin-when-cross-origin
			Content-Security-Policy "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src https://api.citoapi.com; frame-src https://player.twitch.tv https://www.youtube.com https://player.kick.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
		}
		root * /var/www/7x-match-room
		rewrite * /index.html
		file_server
	}

'''
    assert site.count('\thandle /health {')==1
    site=site.replace('\thandle /health {',player+'\thandle /health {')
if 'handle @windows_update {' not in site:
    updater='''
	@windows_update {
		method GET HEAD
		path_regexp ^/windows/update/(manifest[.]json|7x-[0-9]+[.][0-9]+[.][0-9]+[.]exe)$
	}
	handle @windows_update {
		uri strip_prefix /windows/update
		root * /var/www/7x-windows-update
		file_server
	}

'''
    assert site.count('\thandle /health {')==1
    site=site.replace('\thandle /health {',updater+'\thandle /health {')
if 'handle @team_logo {' not in site:
    logos='''
	@team_logo {
		method GET HEAD
		path_regexp ^/windows/team-logo/[a-f0-9]{64}[.]png$
	}
	handle @team_logo {
		header Cache-Control "public, max-age=2592000, immutable"
		uri strip_prefix /windows/team-logo
		root * /var/www/7x-team-logos
		file_server
	}

'''
    site=site.replace('\thandle /health {',logos+'\thandle /health {')
target.write_text(prefix+marker+site)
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
systemctl is-active sevenx-cito-live sevenx-native-events
