import base64
import hashlib
import json
import mimetypes
import urllib.parse
import urllib.request
from pathlib import Path, PurePosixPath
from zipfile import ZipFile

from smoke_7x_api import root_path, sql, jwt_for_service

ROOT = root_path
KEY = jwt_for_service((ROOT / "jwt").read_bytes().strip())
ZIP = ROOT / "7x-storage-avatares-2026-12-03.zip"
BASE = "http://127.0.0.1:17500/object/"

with ZIP.open("rb") as source:
    assert hashlib.file_digest(source, "sha256").hexdigest() == "b15b4729f37a6bcbe8b61aab8da993f9d0e8cc43f76855ad9d80f5d92a4ca916"
inventory = sql("SELECT coalesce(jsonb_agg(jsonb_build_object('name',name,'owner',owner,'owner_id',owner_id)), '[]') FROM storage.objects WHERE bucket_id='avatars';")
records = {row["name"]: row for row in json.loads(inventory)}

with ZipFile(ZIP) as archive:
    files = [item for item in archive.infolist() if not item.is_dir()]
    assert len(files) == len(records)
    for item in files:
        path = PurePosixPath(item.filename)
        assert path.parts[0] == "avatars" and len(path.parts) == 3 and ".." not in path.parts
        assert "/".join(path.parts[1:]) in records
        url = BASE + urllib.parse.quote(item.filename, safe="/")
        file_bytes = archive.read(item)
        mime = mimetypes.guess_type(item.filename)[0] or "application/octet-stream"
        headers = {"Authorization": "Bearer " + KEY, "Content-Type": mime, "x-upsert": "true"}
        with urllib.request.urlopen(urllib.request.Request(url, file_bytes, headers, method="POST"), timeout=25):
            pass
        download = urllib.request.Request(BASE + "authenticated/" + urllib.parse.quote(item.filename, safe="/"),
                                          headers={"Authorization": "Bearer " + KEY})
        with urllib.request.urlopen(download, timeout=25) as response:
            assert hashlib.sha256(response.read()).digest() == hashlib.sha256(file_bytes).digest()

encoded = base64.b64encode(inventory.encode()).decode()
sql(f"""
UPDATE storage.objects AS o SET owner = original.owner, owner_id = original.owner_id
FROM jsonb_to_recordset(convert_from(decode('{encoded}', 'base64'), 'UTF8')::jsonb)
  AS original(name text, owner uuid, owner_id text)
WHERE o.bucket_id = 'avatars' AND o.name = original.name
  AND (o.owner, o.owner_id) IS DISTINCT FROM (original.owner, original.owner_id);
""")
print(f"STORAGE_FILES_RESTORED_AND_VERIFIED={len(files)}")
