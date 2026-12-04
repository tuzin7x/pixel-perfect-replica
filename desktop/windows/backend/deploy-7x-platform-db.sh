#!/usr/bin/env bash
set -euo pipefail
umask 077
base=/opt/7x-intelligence
root="$base/native-platform"
backup="$base/rebuild-20261203/7x-producao-lovable-2026-12-03.backup"
box=7x-platform-db
install -d -m 0700 "$root" "$root/logs"
if ! docker network inspect 7x-platform >/dev/null 2>&1; then docker network create 7x-platform; fi
if [ ! -s "$root/db-password" ]; then openssl rand -hex 32 > "$root/db-password"; fi
if ! docker container inspect "$box" >/dev/null 2>&1; then
  export POSTGRES_PASSWORD="$(cat "$root/db-password")"
  docker run -d --name "$box" --network 7x-platform --network-alias database --restart unless-stopped \
    --cpus=0.85 --memory=900m --shm-size=128m -e POSTGRES_PASSWORD -v 7x-platform-db-data:/var/lib/postgresql/data \
    supabase/postgres:17.6.1.136 postgres -c 'listen_addresses=*' -c shared_preload_libraries=pg_cron,pg_net \
    -c shared_buffers=128MB -c max_connections=45 -c work_mem=4MB -c maintenance_work_mem=48MB \
    -c cron.database_name=sevenx -c cron.launch_active_jobs=off
  unset POSTGRES_PASSWORD
fi
for i in $(seq 1 25); do if docker exec "$box" pg_isready -U supabase_admin >/dev/null 2>&1; then break; fi; sleep 2; done
pg() { docker exec -i "$box" psql -X -U supabase_admin -v ON_ERROR_STOP=1 "$@"; }
pg -d postgres <<'SQL'
DO $role$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_realtime_admin') THEN
    CREATE ROLE supabase_realtime_admin NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='sandbox_exec') THEN
    CREATE ROLE sandbox_exec NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_functions_admin') THEN
    CREATE ROLE supabase_functions_admin NOLOGIN NOINHERIT;
  END IF;
END
$role$;
SQL
if [ "$(pg -d postgres -Atc "select count(*) from pg_database where datname='sevenx'")" = 0 ]; then
  pg -d postgres -c 'CREATE DATABASE sevenx OWNER postgres TEMPLATE template0'
fi
if [ "$(pg -d sevenx -Atc "select to_regclass('public.matches') is not null")" != t ]; then
  docker exec -i "$box" pg_restore --list < "$backup" > "$root/archive.list"
  awk '/^;/ {next} / TABLE DATA (cron |net |auth (sessions|refresh_tokens|flow_state|one_time_tokens|mfa_amr_claims|saml_relay_states|oauth_authorizations|oauth_consents) |vault )/ {next} / EVENT TRIGGER / {next} {print}' "$root/archive.list" > "$root/restore.list"
  docker cp "$root/restore.list" "$box:/tmp/7x-restore.list"
  if ! docker exec -i "$box" pg_restore -U supabase_admin -d sevenx --no-tablespaces --single-transaction --exit-on-error -L /tmp/7x-restore.list < "$backup" > "$root/logs/restore.log" 2>&1; then
    tail -15 "$root/logs/restore.log" | cut -c1-220
    exit 1
  fi
fi
pg -d sevenx -Atc "select (select count(*) from public.matches),(select count(*) from public.wallet_trades),(select count(*) from auth.users),(select count(*) from storage.objects);"
