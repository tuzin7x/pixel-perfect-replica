import base64
import hashlib
import hmac
import json
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from uuid import UUID

root_path = Path("/opt/7x-intelligence/native-platform")


def b64(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=")


def jwt_for_service(secret):
    encode = lambda value: b64(json.dumps(value).encode())
    claims = {"role": "service_role", "iss": "supabase", "exp": int(time.time()) + 900}
    unsigned = b".".join((encode({"alg": "HS256", "typ": "JWT"}), encode(claims)))
    return b".".join((unsigned, b64(hmac.digest(secret, unsigned, hashlib.sha256)))).decode()


def request(url, token=None, body=None, method=None, expected=200):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    payload = json.dumps(body).encode() if body is not None else None
    http = urllib.request.Request(url, payload, headers, method=method)
    try:
        with urllib.request.urlopen(http, timeout=20) as response:
            status, raw = response.status, response.read()
    except urllib.error.HTTPError as error:
        status, raw = error.code, error.read()
    if status != expected:
        raise RuntimeError(f"{url.split('?')[0]}: expected HTTP {expected}, got HTTP {status}; {raw[:180]!r}")
    return json.loads(raw) if raw and status < 300 else None


def sql(statement):
    return subprocess.check_output(
        ["docker", "exec", "-i", "7x-platform-db", "psql", "-XqAt", "-v", "ON_ERROR_STOP=1",
         "-U", "supabase_admin", "-d", "sevenx"], input=statement, text=True).strip()


def main():
    auth = "http://127.0.0.1:17999"
    rest = "http://127.0.0.1:17300"
    external = sys.argv[1].rstrip("/") if len(sys.argv) > 1 else None
    login = external + "/auth/v1" if external else auth
    data = external + "/rest/v1" if external else rest
    secret = (root_path / "jwt").read_bytes().strip()
    service = jwt_for_service(secret)
    password = secrets.token_urlsafe(30)
    mail = "smoke-" + secrets.token_hex(10) + "@7x.example"
    request(data + "/matches?select=id", expected=401)
    user = request(auth + "/admin/users", service, {"email": mail, "password": password, "email_confirm": True})
    account_id = str(UUID(user["id"]))
    try:
        token = request(login + "/token?grant_type=password", body={"email": mail, "password": password})
        request(data + "/matches?select=id", token["access_token"], expected=403)
        count = sql(f"UPDATE public.account_approvals SET status='approved' WHERE user_id='{account_id}' RETURNING 1;")
        assert count == "1", "Temporary account did not receive an approval row"
        matches = request(data + "/matches?select=id,a:teams!matches_team1_id_fkey(name)&limit=1", token["access_token"])
        assert matches
        for route in ("account_approvals?select=status", "notifications?select=id", "pregame_opinions?select=id&limit=1",
                      "fix_snapshots?select=id&limit=1", "wallet_addresses?select=id&limit=1",
                      "wallet_trades?select=id&limit=1", "rpc/sevenx_fix_simulation", "rpc/sevenx_ml_forecasts"):
            rows = request(data + "/" + route, token["access_token"])
            print(route.split("?")[0], len(rows))
        request(data + "/rpc/sevenx_list_approvals", token["access_token"], expected=403)
        renewed = request(login + "/token?grant_type=refresh_token", body={"refresh_token": token["refresh_token"]})
        assert renewed["access_token"]
        print("PASSWORD_LOGIN=true REFRESH=true UNAPPROVED_DENIED=true OWNER_ONLY_DENIED=true")
    finally:
        request(auth + "/admin/users/" + account_id, service, method="DELETE")


if __name__ == "__main__":
    main()
