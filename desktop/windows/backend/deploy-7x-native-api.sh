#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/opt/7x-intelligence/native-platform
hostname=7x.70-34-199-35.sslip.io
box=7x-platform-db
pg() { docker exec -i "$box" psql -X -q -U supabase_admin -d sevenx -v ON_ERROR_STOP=1 "$@"; }
pg < "$root/native-7x.sql"
for name in jwt auth-db rest-db; do
  if [ ! -s "$root/$name" ]; then openssl rand -hex 32 > "$root/$name"; fi
done
auth_password=$(cat "$root/auth-db")
rest_password=$(cat "$root/rest-db")
jwt=$(cat "$root/jwt")
python3 - "$root" <<'PY' | pg
from pathlib import Path
import sys
root = Path(sys.argv[1])
for role, filename in [('supabase_auth_admin', 'auth-db'), ('authenticator', 'rest-db')]:
    password = (root / filename).read_text().strip()
    assert len(password) == 64 and all(c in '0123456789abcdef' for c in password)
    print(f"ALTER ROLE {role} LOGIN PASSWORD '{password}';")
print('GRANT USAGE, CREATE ON SCHEMA auth TO supabase_auth_admin;')
print('GRANT anon, authenticated, service_role TO authenticator;')
PY

cat > "$root/auth.env" <<EOF
GOTRUE_API_HOST=0.0.0.0
GOTRUE_API_PORT=9999
API_EXTERNAL_URL=https://$hostname
GOTRUE_SITE_URL=https://$hostname
GOTRUE_DB_DRIVER=postgres
GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:$auth_password@database:5432/sevenx
GOTRUE_DB_NAMESPACE=auth
GOTRUE_JWT_SECRET=$jwt
GOTRUE_JWT_EXP=3600
GOTRUE_JWT_ADMIN_ROLES=service_role
GOTRUE_JWT_AUD=authenticated
GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
GOTRUE_DISABLE_SIGNUP=true
GOTRUE_EXTERNAL_EMAIL_ENABLED=true
GOTRUE_SECURITY_REFRESH_TOKEN_ROTATION_ENABLED=true
GOTRUE_SECURITY_REFRESH_TOKEN_REUSE_INTERVAL=10
EOF

cat > "$root/rest.env" <<EOF
PGRST_DB_URI=postgres://authenticator:$rest_password@database:5432/sevenx
PGRST_DB_SCHEMAS=public
PGRST_DB_ANON_ROLE=anon
PGRST_DB_PRE_REQUEST=native_7x.enforce_approval
PGRST_JWT_SECRET=$jwt
PGRST_DB_POOL=6
PGRST_DB_MAX_ROWS=1000
PGRST_OPENAPI_MODE=disabled
PGRST_SERVER_PORT=3000
EOF

if ! docker container inspect 7x-platform-auth >/dev/null 2>&1; then
  docker run -d --name 7x-platform-auth --network 7x-platform --network-alias auth --restart unless-stopped \
    -p 127.0.0.1:17999:9999 --memory=180m --cpus=0.4 --env-file "$root/auth.env" supabase/gotrue:v2.199.0
fi
if ! docker container inspect 7x-platform-rest >/dev/null 2>&1; then
  docker run -d --name 7x-platform-rest --network 7x-platform --network-alias rest --restart unless-stopped \
    -p 127.0.0.1:17300:3000 --memory=170m --cpus=0.5 --env-file "$root/rest.env" postgrest/postgrest:v14.18
fi
for n in $(seq 1 30); do
  code=$(curl --silent --output /dev/null --write-out '%{http_code}' http://127.0.0.1:17300/matches || :)
  if curl -fsS http://127.0.0.1:17999/health > /dev/null && [ "$code" = 401 ]; then
    echo 'AUTH_HEALTHY=true REST_ANONYMOUS_DENIED=true'
    exit 0
  fi
  sleep 2
done
docker logs --tail 15 7x-platform-auth 2>&1 | cut -c1-260
docker logs --tail 15 7x-platform-rest 2>&1 | cut -c1-260
exit 1
