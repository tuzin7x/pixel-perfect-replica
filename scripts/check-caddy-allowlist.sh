#!/usr/bin/env bash
# Confere se toda RPC que o app desktop chama esta na allowlist do Caddy da VPS.
# RPC fora da lista = 404 do Caddy e o app mostra "sem conexao".
# Uso: scripts/check-caddy-allowlist.sh [ssh-alvo]   (padrao root@70.34.199.35, chave ~/.ssh/polybot)
set -euo pipefail
HOST="${1:-root@70.34.199.35}"
cd "$(dirname "$0")/.."
rpcs=$(grep -ohE "rpc/(sevenx|cito)_[a-z0-9_]+" desktop/tauri/src-tauri/src/*.rs desktop/tauri/src/*.ts | cut -d/ -f2 | sort -u)
caddy=$(ssh -i ~/.ssh/polybot "$HOST" cat /etc/caddy/Caddyfile)
miss=0
for r in $rpcs; do grep -q "$r" <<<"$caddy" || { echo "FALTA no Caddy: $r"; miss=1; }; done
[ $miss = 0 ] && echo "OK: $(wc -w <<<"$rpcs") RPCs do app estao na allowlist."
exit $miss
