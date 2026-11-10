#!/usr/bin/env python3
"""Closing prices of resolved Polymarket CS2 series-winner markets, from public APIs only.

Research only (pre-registered in docs/agents/diario-decisoes.md, 2026-11-10): Gamma closed
events (series 10310) + Data API v2 /trades. Writes one CSV row per market with the
size-weighted probability of outcome 1 over taker trades in [T-w, T) for w = 30, 60, 180 min.
No key, no database. Polite: one request at a time with a pause.

usage: python3 -I scripts/research/polymarket-close-history.py <out.csv> [max_events] [pregame_trades.csv]
(the optional third file gets one row per pre-game taker trade, with the wallet, for the order-flow study)
"""
import csv, json, re, sys, time, calendar, urllib.request, urllib.error

GAMMA = "https://gamma-api.polymarket.com"
DATA = "https://data-api.polymarket.com/v2"
PAUSE = 0.3
WINDOWS = (30, 60, 180)
# Disjoint pre-game buckets in minutes before kickoff (line-move study): [from, to)
BUCKETS = (("early", 1440, 360), ("mid", 360, 60), ("late", 60, 0))
HORIZON = max(max(WINDOWS), max(b[1] for b in BUCKETS))


def get(url, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "cs2-research (public data, low rate)", "Accept-Encoding": "identity"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and i + 1 < tries:
                time.sleep(float(e.headers.get("Retry-After") or 5 * (i + 1)))
                continue
            raise
        except Exception:
            if i + 1 < tries:
                time.sleep(3 * (i + 1))
                continue
            raise
        finally:
            time.sleep(PAUSE)


def ts(s):
    return calendar.timegm(time.strptime(s[:19].replace("T", " "), "%Y-%m-%d %H:%M:%S"))


def markets(max_events):
    out, offset = {}, 0
    while len(out) < max_events:
        try:
            page = get(f"{GAMMA}/events?series_id=10310&closed=true&order=startDate&ascending=false&limit=40&offset={offset}")
        except urllib.error.HTTPError as e:
            if e.code == 422:  # Gamma refuses offsets past ~2000: that is the end of what it serves
                print(f"events: offset {offset} refused (422), stopping", file=sys.stderr, flush=True)
                break
            raise
        if not isinstance(page, list) or not page:
            break
        for e in page:
            for m in e.get("markets") or []:
                if m.get("sportsMarketType") != "moneyline" or not m.get("closed") or not m.get("gameStartTime") or not m.get("conditionId"):
                    continue
                try:
                    prices = [float(x) for x in json.loads(m.get("outcomePrices") or "[]")]
                    names = json.loads(m.get("outcomes") or "[]")
                except Exception:
                    continue
                if len(prices) != 2 or sorted(prices) != [0.0, 1.0] or len(names) != 2:
                    continue  # 50-50 or unresolved
                bo = re.search(r"\((BO\d)\)", e.get("title") or "")
                out[m["conditionId"]] = {"slug": e.get("slug"), "start": ts(m["gameStartTime"]), "bo": bo.group(1) if bo else "",
                                         "team1": names[0], "team2": names[1], "win1": int(prices[0] == 1.0), "volume": m.get("volumeNum") or 0}
        offset += 40
        print(f"events offset {offset}: {len(out)} markets", file=sys.stderr, flush=True)
        if len(page) < 40:
            break
    return out


def closes(mk, trades_writer=None):
    acc = {c: {w: [0.0, 0.0, 0] for w in WINDOWS} for c in mk}  # sum(p*size), sum(size), n
    buck = {c: {b[0]: [0.0, 0.0, 0] for b in BUCKETS} for c in mk}
    last = {c: None for c in mk}
    ids = sorted(mk, key=lambda c: -mk[c]["start"])
    for i in range(0, len(ids), 20):
        batch = ids[i:i + 20]
        floor = min(mk[c]["start"] for c in batch) - HORIZON * 60
        cursor, pages = None, 0
        while pages < 120:
            url = f"{DATA}/trades?condition={','.join(batch)}&limit=1000" + (f"&cursor={cursor}" if cursor else "")
            r = get(url)
            rows = r.get("data") or []
            pages += 1
            for t in rows:
                c, when = t.get("condition_id"), t.get("timestamp")
                if c not in mk or not isinstance(when, (int, float)):
                    continue
                age = mk[c]["start"] - when
                if age <= 0 or age > HORIZON * 60:
                    continue
                price, size = float(t.get("price") or 0), float(t.get("size") or 0)
                if not (0 < price < 1) or size <= 0:
                    continue
                p1 = price if t.get("outcome_index") == 0 else 1 - price
                if trades_writer is not None:
                    trades_writer.writerow([c, when, int(age), t.get("proxy_wallet") or "", t.get("outcome_index"), t.get("side") or "", price, size])
                if last[c] is None or when > last[c][0]:
                    last[c] = (when, p1)
                for w in WINDOWS:
                    if age <= w * 60:
                        a = acc[c][w]
                        a[0] += p1 * size; a[1] += size; a[2] += 1
                for name, far, near in BUCKETS:
                    if near * 60 < age <= far * 60:
                        a = buck[c][name]
                        a[0] += p1 * size; a[1] += size; a[2] += 1
            cursor = (r.get("pagination") or {}).get("next_cursor")
            if not cursor or not rows or min(t.get("timestamp") or 0 for t in rows) < floor:
                break
        print(f"trades batch {i // 20 + 1}/{(len(ids) + 19) // 20} ({pages} pages)", file=sys.stderr, flush=True)
    return acc, last, buck


def main():
    out_path = sys.argv[1]
    max_events = int(sys.argv[2]) if len(sys.argv) > 2 else 1500
    cache = out_path + ".markets.json"  # the event pages are ~4 MB each: never download them twice
    try:
        mk = json.load(open(cache))
    except Exception:
        mk = markets(max_events)
        json.dump(mk, open(cache, "w"))
    trades_file = open(sys.argv[3], "w", newline="") if len(sys.argv) > 3 else None
    writer = csv.writer(trades_file) if trades_file else None
    if writer:
        writer.writerow(["condition_id", "timestamp", "age_s", "wallet", "outcome_index", "side", "price", "size"])
    acc, last, buck = closes(mk, writer)
    if trades_file:
        trades_file.close()
    with open(out_path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["condition_id", "slug", "start", "bo", "team1", "team2", "win1", "volume"] +
                   [f"{k}{x}" for x in WINDOWS for k in ("p", "size", "n")] + ["last_p", "last_age_s"] +
                   [f"{b[0]}_{k}" for b in BUCKETS for k in ("p", "size", "n")])
        for c in sorted(mk, key=lambda c: mk[c]["start"]):
            m = mk[c]
            row = [c, m["slug"], m["start"], m["bo"], m["team1"], m["team2"], m["win1"], round(m["volume"], 2)]
            for x in WINDOWS:
                s, z, n = acc[c][x]
                row += [round(s / z, 5) if z > 0 else "", round(z, 2), n]
            row += [round(last[c][1], 5), m["start"] - last[c][0]] if last[c] else ["", ""]
            for b in BUCKETS:
                s, z, n = buck[c][b[0]]
                row += [round(s / z, 5) if z > 0 else "", round(z, 2), n]
            w.writerow(row)
    print(f"wrote {len(mk)} markets to {out_path}", file=sys.stderr)


if __name__ == "__main__":
    main()
