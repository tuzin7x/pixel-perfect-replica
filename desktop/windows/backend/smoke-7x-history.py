import json
import secrets
import urllib.request
from uuid import UUID

from smoke_7x_api import root_path, jwt_for_service, request, sql


def main():
    origin = "https://7x.70-34-199-35.sslip.io"
    auth = "http://127.0.0.1:17999/admin/users"
    service = jwt_for_service((root_path / "jwt").read_bytes().strip())
    password = secrets.token_urlsafe(30)
    email = "live-test-" + secrets.token_hex(12) + "@7x.example"
    request(origin + "/events", expected=401)
    user = request(auth, service, {"email": email, "password": password, "email_confirm": True})
    uid = str(UUID(user["id"]))
    try:
        token = request(origin + "/auth/v1/token?grant_type=password", body={"email": email, "password": password})["access_token"]
        request(origin + "/events", token, expected=403)
        sql(f"UPDATE public.account_approvals SET status='approved' WHERE user_id='{uid}';")
        base = origin + "/rest/v1/"
        request(base + "rpc/sevenx_ml_archive?research=true&limit=1", token, expected=403)
        sql(f"INSERT INTO public.user_roles(user_id,role) VALUES ('{uid}','admin') ON CONFLICT DO NOTHING;")
        endpoints = {
            "partidas": "matches?select=id&order=scheduled_at.desc.nullslast,id.desc",
            "times": "teams?select=id,name&order=name.asc,id.asc",
            "campeonatos": "tournaments?select=id,name&order=start_at.desc.nullslast,id.desc",
            "mapas": "liquipedia_map_results?select=id,score1&order=played_at.desc.nullslast,id.desc",
            "carteiras": "wallet_addresses?select=id&order=last_activity_at.desc.nullslast,id.desc",
            "movimentações": "wallet_trades?select=id&order=timestamp.desc,id.desc",
            "posições": "wallet_positions?select=id,size&order=last_update_at.desc.nullslast,id.desc",
            "elo": "rpc/sevenx_elo_archive?order=created_at.desc,id.desc",
            "ml": "rpc/sevenx_ml_archive?research=false&order=created_at.desc,id.desc",
            "pesquisa": "rpc/sevenx_ml_archive?research=true&order=created_at.desc,id.desc",
            "versões_ml": "rpc/sevenx_ml_registry?order=trained_at.desc,version.asc",
        }
        for label, path in endpoints.items():
            first = request(base + path + "&limit=4", token)
            second = request(base + path + "&limit=4&offset=4", token)
            key = "version" if label == "versões_ml" else "id"
            assert not ({row[key] for row in first} & {row[key] for row in second}), label
            print(f"{label}: {len(first)} + {len(second)}")
        summary = request(base + "rpc/sevenx_data_status", token)
        print(json.dumps(summary, ensure_ascii=False))
        with urllib.request.urlopen(urllib.request.Request(origin + "/events",
                headers={"Authorization": "Bearer " + token, "Accept": "text/event-stream"}), timeout=8) as stream:
            assert stream.headers.get_content_type() == "text/event-stream"
            assert stream.readline().strip() == b"event: ready"
            assert stream.readline().strip() == b"data: 7x"
            sql("UPDATE public.matches SET status=status WHERE false;")
            lines = set()
            for _ in range(12):
                lines.add(stream.readline().strip())
                if b"event: change" in lines and b"data: matches" in lines:
                    break
            assert b"event: change" in lines and b"data: matches" in lines
        print("DENIED_UNAPPROVED=true PAGINATION=true HTTPS_EVENT=true")
    finally:
        request(auth + "/" + uid, service, method="DELETE")


if __name__ == "__main__":
    main()
