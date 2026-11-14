"""Dataset JSON (from /api/cron/ml, action=dataset) -> Match objects."""
from __future__ import annotations

import datetime as dt
import hashlib
import json

from .features import TIERS, MapIndex, Match, VrsIndex


def ts(iso: str) -> float:
    return dt.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp()


def _fmt(f: str | None) -> str | None:
    f = (f or "").upper()
    return f if f in ("BO1", "BO3", "BO5") else None


def finished(payload: dict) -> list[Match]:
    keys = payload.get("teamKeys", {})
    out, seen = [], set()
    for r in payload["finished"]:
        f = _fmt(r.get("format"))
        a, b, sa, sb = r.get("team1_id"), r.get("team2_id"), r.get("team1_score"), r.get("team2_score")
        if not (f and a and b and a != b and r.get("scheduled_at") and isinstance(sa, int) and isinstance(sb, int)):
            continue
        need = {"BO1": 1, "BO3": 2, "BO5": 3}[f]
        if max(sa, sb) != need or min(sa, sb) >= need or r["id"] in seen:
            continue
        seen.add(r["id"])
        out.append(Match(r["id"], ts(r["scheduled_at"]), a, b, f, TIERS.get((r.get("tier") or "").lower()), sa, sb,
                         keys.get(a, ""), keys.get(b, "")))
    return sorted(out, key=lambda m: (m.at, m.id))


def upcoming(payload: dict) -> list[Match]:
    keys = payload.get("teamKeys", {})
    out = []
    for r in payload.get("upcoming", []):
        f = _fmt(r.get("format"))
        if f and r.get("team1_id") and r.get("team2_id") and r["team1_id"] != r["team2_id"] and r.get("scheduled_at"):
            out.append(Match(r["id"], ts(r["scheduled_at"]), r["team1_id"], r["team2_id"], f,
                             TIERS.get((r.get("tier") or "").lower()), 0, 0, keys.get(r["team1_id"], ""), keys.get(r["team2_id"], "")))
    return out


def vrs(payload: dict) -> VrsIndex:
    return VrsIndex(payload.get("vrs", []))


def data_hash(ms: list[Match]) -> str:
    h = hashlib.sha256(",".join(f"{m.id}:{m.sa}-{m.sb}" for m in ms).encode()).hexdigest()
    return h[:16]


def load(path: str) -> dict:
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def maps(payload: dict) -> MapIndex | None:
    """Map results keyed by the app's teamKey (both sides), or None if absent."""
    rows = payload.get("maps")
    if not rows:
        return None
    out = []
    for r in rows:
        if not r.get("played_at"):
            continue
        t = ts(r["played_at"])
        a_won = r["score1"] > r["score2"]
        # Known time of the result (its fetched_at), for point-in-time forecasts; None = not sent.
        k = ts(r["known_at"]) if r.get("known_at") else None
        out.append((r["key1"], t, r["map_name"], a_won, k))
        out.append((r["key2"], t, r["map_name"], not a_won, k))
    return MapIndex(out)
