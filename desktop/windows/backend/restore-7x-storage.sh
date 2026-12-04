#!/usr/bin/env bash
set -euo pipefail
umask 077
root=/opt/7x-intelligence/native-platform
box=7x-platform-db
if [ ! -s "$root/storage-db" ]; then openssl rand -hex 32 > "$root/storage-db"; fi
storage_password=$(cat "$root/storage-db")
printf "ALTER ROLE supabase_storage_admin LOGIN PASSWORD '%s';\nGRANT USAGE, CREATE ON SCHEMA storage TO supabase_storage_admin;\n" "$storage_password" |
  docker exec -i "$box" psql -Xq -U supabase_admin -d sevenx -v ON_ERROR_STOP=1
if ! docker container inspect 7x-platform-storage >/dev/null 2>&1; then
  python3 - "$root" <<'PY' > "$root/storage.env"
import sys, time, json, hmac, hashlib, base64
from pathlib import Path
root = Path(sys.argv[1])
key = (root / 'jwt').read_bytes().strip()
def token(role):
    encode = lambda v: base64.urlsafe_b64encode(v).rstrip(b'=')
    body = b'.'.join((encode(b'{"alg":"HS256","typ":"JWT"}'),
        encode(json.dumps({'role': role, 'iss': 'supabase', 'exp': int(time.time()) + 315360000}).encode())))
    return (body + b'.' + encode(hmac.digest(key, body, hashlib.sha256))).decode()
print("AUTH_JWT_SECRET=" + key.decode())
print("SERVICE_KEY=" + token('service_role'))
print("ANON_KEY=" + token('anon'))
PY
  cat >> "$root/storage.env" <<EOF
DATABASE_URL=postgres://supabase_storage_admin:$storage_password@database:5432/sevenx
POSTGREST_URL=http://rest:3000
STORAGE_BACKEND=file
FILE_STORAGE_BACKEND_PATH=/var/lib/storage
FILE_SIZE_LIMIT=52428800
TENANT_ID=7x-native
REGION=local
GLOBAL_S3_BUCKET=7x-native
STORAGE_PUBLIC_URL=http://127.0.0.1:17500
ENABLE_IMAGE_TRANSFORMATION=false
EOF
  docker run -d --name 7x-platform-storage --network 7x-platform --network-alias storage --restart unless-stopped \
    -p 127.0.0.1:17500:5000 --memory=230m --cpus=0.4 --env-file "$root/storage.env" \
    -v 7x-platform-storage-data:/var/lib/storage supabase/storage-api:v1.98.7
fi
for n in $(seq 1 25); do
  if curl -fsS http://127.0.0.1:17500/status > /dev/null 2>&1; then break; fi
  sleep 2
done
python3 "$root/restore-7x-storage.py"
