#!/usr/bin/env python3
"""Memoria privada do bot 7x: le TODOS os mercados CS2 da Polymarket (abertos do dia + fechados recentes)
e entrega ao Postgres (native_7x.bot_memory_ingest), que analisa, decide e liquida. Nao envia nada ao Telegram."""
import gzip, json, re, subprocess, sys, urllib.request

GAMMA = "https://gamma-api.polymarket.com/events?series_id=10310&limit=100&offset={off}&closed={closed}&order=startTime&ascending=false"


def fetch(url):
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip", "User-Agent": "sevenx-bot-memory"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
    return json.loads(raw)


def jl(v):
    if isinstance(v, str):
        try:
            return json.loads(v)
        except ValueError:
            return []
    return v or []


def rows(events):
    out = []
    for e in events:
        title = e.get("title") or ""
        fm = re.search(r"\(BO(\d)\)", title)
        fmt = int(fm.group(1)) if fm else 3
        ml = next((m.get("conditionId") for m in e.get("markets", []) if m.get("sportsMarketType") == "moneyline"), None)
        for m in e.get("markets", []):
            if not m.get("conditionId"):
                continue
            prices = jl(m.get("outcomePrices"))
            ask = m.get("bestAsk")
            bid = m.get("bestBid")
            # bestAsk e do outcome 0; o ask do outcome 1 e 1 - bestBid
            asks = [ask, (round(1 - float(bid), 4) if bid not in (None, "") else None)]
            out.append({
                "slug": e.get("slug"), "title": title, "cond": m["conditionId"],
                "mtype": m.get("sportsMarketType") or "outro", "label": m.get("groupItemTitle") or m.get("question"),
                "line": m.get("line"), "start": m.get("gameStartTime") or e.get("startTime"),
                "outcomes": jl(m.get("outcomes")), "asks": asks, "prices": prices,
                "closed": bool(m.get("closed")), "fmt": fmt, "moneyline_cond": ml,
            })
    return out


def main():
    data = []
    for off in (0, 100, 200):
        data += rows(fetch(GAMMA.format(off=off, closed="false")))
    data += rows(fetch(GAMMA.format(off=0, closed="true")))
    sql = "select native_7x.bot_memory_ingest($json$" + json.dumps(data).replace("$json$", "") + "$json$::jsonb);"
    res = subprocess.run(["docker", "exec", "-i", "7x-platform-db", "psql", "-X", "-At", "-v", "ON_ERROR_STOP=1",
                          "-U", "supabase_admin", "-d", "sevenx"], input=sql, text=True, capture_output=True)
    if res.returncode:
        print(res.stderr, file=sys.stderr)
        sys.exit(1)
    print(json.dumps({"mercados": len(data), "db": json.loads(res.stdout.strip() or "{}")}))


if __name__ == "__main__":
    main()
