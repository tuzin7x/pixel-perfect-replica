#!/usr/bin/env bash
set -euo pipefail
umask 077
version=${1:?version}
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
root=/opt/7x-intelligence/native-platform
public=/var/www/7x-windows-update
file="7x-$version.exe"
test -s "$root/app-updates-signing.pem"
test -s "$root/$file"
install -d -m 0755 "$public"
stage=$(mktemp -d "$root/update-release.XXXXXXXX")
trap 'rm -f "$stage/payload" "$stage/signature"; rmdir "$stage"' EXIT
sha=$(sha256sum "$root/$file" | cut -d ' ' -f1)
size=$(stat -c %s "$root/$file")
((size<=25165824))
if [ -e "$public/$file" ]; then cmp -s "$root/$file" "$public/$file"; fi
printf '7x-release-v1\n%s\n%s\n%s\n%s\n' "$version" "$file" "$sha" "$size" > "$stage/payload"
openssl dgst -sha256 -sign "$root/app-updates-signing.pem" -out "$stage/signature" "$stage/payload"
install -m 0644 "$root/$file" "$public/$file"
python3 - "$stage" "$public" <<'PY'
from base64 import b64encode
from pathlib import Path
import json,os,sys,tempfile
work,public=(Path(value) for value in sys.argv[1:])
document={key:b64encode((work/key).read_bytes()).decode('ascii') for key in ('payload','signature')}
with tempfile.NamedTemporaryFile(dir=public,mode='w',delete=False) as handle:
    json.dump(document,handle,separators=(',',':'))
    os.fchmod(handle.fileno(),0o644)
os.replace(handle.name,public/'manifest.json')
PY
printf 'Release Windows %s assinada, %s bytes\n' "$version" "$size"
