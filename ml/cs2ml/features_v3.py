"""Candidate features for the heavy search (research only; pre-registered 2026-11-11).

One chronological pass over the finished history, with the SAME 24 h result embargo as
`features.build`: a result becomes visible only when its planned start is at least EMBARGO before
the fixture being described, and a fixture never sees its own result. Odds never enter.

Every column is derived from results already in the dataset (no new source). Column kinds, by
suffix, tell the models how to mirror a row when the two teams swap sides:
  *_a / *_b  per-team pair (swapped)      *_p  probability of team A (1 - p)
  *_d        difference A - B (negated)   anything else: neutral (unchanged)
Rows are aligned with `features.build` (same order: planned start, then id).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field

from .features import DAY, EMBARGO, MapIndex, Match, _expect, series_from_map

#: Elo variants: (name, K, margin-of-victory, yearly decay toward 1500).
ELO_VARIANTS: list[tuple[str, float, bool, bool]] = [
    (f"k{int(k)}{'m' if mov else ''}{'y' if dec else ''}", k, mov, dec)
    for k in (16.0, 24.0, 32.0, 40.0) for mov in (False, True) for dec in (False, True)
]
#: Two structural variants: one rating per format family, and a rating updated map by map.
EXTRA_ELO = ("fmt", "maps")
NEED = {"BO1": 1, "BO3": 2, "BO5": 3}

GROUPS: dict[str, list[str]] = {
    "form_windows": ["wr5", "wr20", "wr30d", "wr60d", "wr180d", "n30d"],
    "form_ewm": ["ewm30", "ewm90"],
    "opp_adjusted": ["surp10", "surp20", "oppr10", "wrdog", "wrfav"],
    "margin": ["mapwr20", "mapdiff10"],
    "streak": ["streak", "last3"],
    "activity": ["g7d", "age", "idle"],
    "format_specific": ["wrfmt", "nfmt"],
    "tier_context": ["tier10", "wrtier"],
    "uncertainty": ["rd", "rdt"],
}
H2H_COLUMNS = ["h2h365_d", "h2hmaps_d", "h2hn"]
#: Per-map depth from the as-of map results (Liquipedia, 90 days, 24 h embargo; `MapIndex`).
MAP_EXT = ["mapbest", "mapdepth", "maplast10"]
#: Columns of `features.build` that are a difference A - B without the `_d` suffix.
ANTISYMMETRIC = {"elo_diff", "h2h_diff", "map_pool_edge"}
#: Groups made of columns that `features.build` already computes (v2 extras).
BUILD_GROUPS = {
    "maps_v2": ["map_wr_a", "map_wr_b", "log_maps_a", "log_maps_b", "map_pool_edge"],
    "roster_vrs": ["roster_changes_a", "roster_changes_b"],
}


def elo_names() -> list[str]:
    return [v[0] for v in ELO_VARIANTS] + list(EXTRA_ELO)


def extra_names() -> list[str]:
    out: list[str] = []
    for n in elo_names():
        out += [f"elo_{n}_p", f"elo_{n}_d"]
    for cols in GROUPS.values():
        for c in cols:
            out += [f"{c}_a", f"{c}_b"]
    out += H2H_COLUMNS
    for c in MAP_EXT:
        out += [f"{c}_a", f"{c}_b"]
    return out


def group_columns() -> dict[str, list[str]]:
    """Group name -> its column names. Each Elo variant is its own group of two columns."""
    g = {f"elo:{n}": [f"elo_{n}_p", f"elo_{n}_d"] for n in elo_names()}
    for name, cols in GROUPS.items():
        g[name] = [f"{c}_{s}" for c in cols for s in ("a", "b")]
    g["h2h_ext"] = list(H2H_COLUMNS)
    g["maps_ext"] = [f"{c}_{s}" for c in MAP_EXT for s in ("a", "b")]
    g.update({k: list(v) for k, v in BUILD_GROUPS.items()})
    return g


def swap_matrix(X, names: list[str]):
    """Mirror rows as if the two teams had swapped sides (see the suffix rules above)."""
    S = X.copy()
    col = {n: i for i, n in enumerate(names)}
    for n, i in col.items():
        if n.endswith("_p"):
            S[:, i] = 1 - X[:, i]
        elif n.endswith("_d") or n in ANTISYMMETRIC:
            S[:, i] = -X[:, i]
        elif n.endswith("_a") and n[:-2] + "_b" in col:
            j = col[n[:-2] + "_b"]
            S[:, i], S[:, j] = X[:, j], X[:, i]
    return S


@dataclass
class _T:
    r: list[float] = field(default_factory=lambda: [1500.0] * len(ELO_VARIANTS))
    r_bo1: float = 1500.0
    r_bo3: float = 1500.0
    r_map: float = 1500.0
    last: float | None = None
    first: float | None = None
    # (at, won, fmt, own maps, opp maps, opponent rating, expected win, tier)
    h: list[tuple[float, int, str, int, int, float, float, int]] = field(default_factory=list)


def _decayed(r: float, last: float | None, at: float) -> float:
    if last is None:
        return r
    return 1500 + (r - 1500) * 0.5 ** (max(0.0, at - last) / (365 * DAY))


def _shrunk(wins: float, n: float) -> float:
    return (wins + 2) / (n + 4)


def _team_row(t: _T, at: float, fmt: str, tier: int) -> dict[str, float]:
    h = t.h
    n = len(h)
    last = lambda k: h[-k:] if k else []
    since = lambda days: [x for x in reversed(h) if x[0] > at - days * DAY]
    wr = lambda rows: _shrunk(sum(x[1] for x in rows), len(rows))

    def ewm(half_days: float) -> float:
        num, den = 1.0, 2.0  # prior: one win in two games
        for x in h[-60:]:
            w = 0.5 ** ((at - x[0]) / (half_days * DAY))
            num += w * x[1]
            den += w
        return num / den

    l10, l20 = last(10), last(20)
    surp = lambda rows: (sum(x[1] - x[6] for x in rows) / len(rows)) if rows else 0.0
    dog = [x for x in last(40) if x[6] < 0.5]
    fav = [x for x in last(40) if x[6] >= 0.5]
    maps_w, maps_n = sum(x[3] for x in l20), sum(x[3] + x[4] for x in l20)
    streak = 0
    for x in reversed(h):
        if streak == 0:
            streak = 1 if x[1] else -1
        elif (streak > 0) == bool(x[1]):
            streak += 1 if streak > 0 else -1
        else:
            break
        if abs(streak) >= 8:
            break
    same_fmt = [x for x in reversed(h) if x[2] == fmt][:20]
    tier_up = [x for x in last(40) if x[7] >= tier]
    idle = min(365.0, (at - t.last) / DAY) if t.last is not None else 365.0
    return {
        "wr5": wr(last(5)), "wr20": wr(l20), "wr30d": wr(since(30)), "wr60d": wr(since(60)), "wr180d": wr(since(180)),
        "n30d": math.log1p(len(since(30))),
        "ewm30": ewm(30), "ewm90": ewm(90),
        "surp10": surp(l10), "surp20": surp(l20),
        "oppr10": (sum(x[5] for x in l10) / len(l10) - 1500) / 400 if l10 else 0.0,
        "wrdog": wr(dog), "wrfav": wr(fav),
        "mapwr20": _shrunk(maps_w, maps_n), "mapdiff10": (sum(x[3] - x[4] for x in l10) / len(l10)) if l10 else 0.0,
        "streak": float(streak), "last3": float(sum(x[1] for x in last(3))),
        "g7d": float(len(since(7))),
        "age": math.log1p(min(2000.0, (at - t.first) / DAY)) if t.first is not None else 0.0,
        "idle": math.log1p(idle),
        "wrfmt": wr(same_fmt), "nfmt": math.log1p(len(same_fmt)),
        "tier10": (sum(x[7] for x in l10) / len(l10)) if l10 else 0.0, "wrtier": wr(tier_up),
        "rd": 1 / math.sqrt(1 + n), "rdt": math.sqrt(1 / (1 + n) + idle / 365),
    }


def _map_ext(mi: "MapIndex | None", key: str, at: float) -> list[float]:
    """Best map, map-pool depth and recent map form from results visible 24 h before `at`."""
    w = mi.window(key, at) if mi is not None and key else []
    if not w:
        return [0.5, 0.0, 0.5]
    per: dict[str, list[int]] = {}
    for _, name, won in w:
        c = per.setdefault(name, [0, 0])
        c[0] += 1 if won else 0
        c[1] += 1
    deep = [(c[0] + 1) / (c[1] + 2) for c in per.values() if c[1] >= 3]
    last = w[-10:]
    return [max(deep) if deep else 0.5, float(len(deep)), _shrunk(sum(1 for x in last if x[2]), len(last))]


def build_extra(history: list[Match], maps: "MapIndex | None" = None) -> tuple[list[list[float]], list[str]]:
    """Rows of candidate columns for every finished fixture, aligned with `features.build`."""
    hist = sorted(history, key=lambda m: (m.at, m.id))
    names = extra_names()
    teams: dict[str, _T] = {}
    meet: dict[tuple[str, str], list[tuple[float, int, int]]] = {}  # (at, net series for the smaller id, net maps)
    pending: list[Match] = []
    head = 0
    out: list[list[float]] = []
    base = ELO_VARIANTS.index(("k24", 24.0, False, False))

    def team(tid: str) -> _T:
        t = teams.get(tid)
        if t is None:
            t = teams[tid] = _T()
        return t

    def apply(x: Match) -> None:
        ta, tb = team(x.a), team(x.b)
        aw = 1 if x.sa > x.sb else 0
        need = NEED.get(x.fmt, 2)
        margin = abs(x.sa - x.sb) / need
        exp_base = series_from_map(_expect(ta.r[base], tb.r[base]), x.fmt)
        ra0, rb0 = ta.r[base], tb.r[base]
        for i, (_, k, mov, dec) in enumerate(ELO_VARIANTS):
            ra = _decayed(ta.r[i], ta.last, x.at) if dec else ta.r[i]
            rb = _decayed(tb.r[i], tb.last, x.at) if dec else tb.r[i]
            e = series_from_map(_expect(ra, rb), x.fmt)
            step = k * ((0.75 + 0.5 * margin) if mov else 1.0) * (aw - e)
            ta.r[i], tb.r[i] = ra + step, rb - step
        if x.fmt == "BO1":
            e = _expect(ta.r_bo1, tb.r_bo1)
            ta.r_bo1 += 24 * (aw - e)
            tb.r_bo1 -= 24 * (aw - e)
        else:
            e = series_from_map(_expect(ta.r_bo3, tb.r_bo3), x.fmt)
            ta.r_bo3 += 24 * (aw - e)
            tb.r_bo3 -= 24 * (aw - e)
        # Map-by-map rating: every map of the series counts as one game at K = 12.
        em = _expect(ta.r_map, tb.r_map)
        dm = 12 * (x.sa - (x.sa + x.sb) * em)
        ta.r_map += dm
        tb.r_map -= dm
        tier = x.tier if x.tier is not None else 0
        ta.h.append((x.at, aw, x.fmt, x.sa, x.sb, rb0, exp_base, tier))
        tb.h.append((x.at, 1 - aw, x.fmt, x.sb, x.sa, ra0, 1 - exp_base, tier))
        for t in (ta, tb):
            t.last = x.at
            if t.first is None:
                t.first = x.at
        key = (x.a, x.b) if x.a < x.b else (x.b, x.a)
        sign = 1 if x.a < x.b else -1
        meet.setdefault(key, []).append((x.at, sign * (1 if aw else -1), sign * (x.sa - x.sb)))

    for m in hist:
        while head < len(pending) and pending[head].at + EMBARGO <= m.at:
            apply(pending[head])
            head += 1
        ta, tb = team(m.a), team(m.b)
        row: list[float] = []
        for i, (_, _k, _mov, dec) in enumerate(ELO_VARIANTS):
            ra = _decayed(ta.r[i], ta.last, m.at) if dec else ta.r[i]
            rb = _decayed(tb.r[i], tb.last, m.at) if dec else tb.r[i]
            row += [series_from_map(_expect(ra, rb), m.fmt), (ra - rb) / 400]
        fa, fb = (ta.r_bo1, tb.r_bo1) if m.fmt == "BO1" else (ta.r_bo3, tb.r_bo3)
        row += [series_from_map(_expect(fa, fb), m.fmt), (fa - fb) / 400]
        row += [series_from_map(_expect(ta.r_map, tb.r_map), m.fmt), (ta.r_map - tb.r_map) / 400]
        tier = m.tier if m.tier is not None else 0
        fa_, fb_ = _team_row(ta, m.at, m.fmt, tier), _team_row(tb, m.at, m.fmt, tier)
        for cols in GROUPS.values():
            for c in cols:
                row += [fa_[c], fb_[c]]
        key = (m.a, m.b) if m.a < m.b else (m.b, m.a)
        sign = 1 if m.a < m.b else -1
        ms = meet.get(key, [])
        recent = [x for x in ms if x[0] > m.at - 365 * DAY]
        row += [float(sign * sum(x[1] for x in recent)), float(sign * sum(x[2] for x in recent)), math.log1p(len(ms))]
        ma, mb = _map_ext(maps, m.key_a, m.at), _map_ext(maps, m.key_b, m.at)
        for i in range(len(MAP_EXT)):
            row += [ma[i], mb[i]]
        out.append(row)
        pending.append(m)
    return out, names
