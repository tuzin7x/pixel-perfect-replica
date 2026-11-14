"""Walk-forward feature engineering with a 24h result embargo.

Every feature of a fixture is computed from results whose planned start is at
least EMBARGO before the fixture's start (and before `as_of` for prospective
rows). A fixture's own result is never visible to its features. Pure Python.
"""
from __future__ import annotations

import datetime as dt
import math
from bisect import bisect_right
from dataclasses import dataclass, field

EMBARGO = 24 * 3600.0
DAY = 86400.0
TIERS = {"s": 2, "a": 1, "b": 0, "c": -1, "d": -2}
FORMATS = ("BO1", "BO3", "BO5")

FEATURES_V1 = [
    "elo_p", "elo_diff", "tier_elo_p", "log_n_a", "log_n_b", "recent90_a", "recent90_b",
    "form10_a", "form10_b", "h2h_diff", "rest_days_a", "rest_days_b",
    "vrs_log_rank_a", "vrs_log_rank_b", "vrs_known", "event_tier", "bo1", "bo3", "bo5",
]
# v2 adds as-of map results (Liquipedia, 90 days, 24h embargo) and Valve VRS roster changes.
FEATURES_V2_EXTRA = ["map_wr_a", "map_wr_b", "log_maps_a", "log_maps_b", "map_pool_edge", "roster_changes_a", "roster_changes_b"]
FEATURE_NAMES = FEATURES_V1 + FEATURES_V2_EXTRA


@dataclass
class Match:
    id: str
    at: float  # epoch seconds (planned start)
    a: str
    b: str
    fmt: str
    tier: int | None
    sa: int = 0
    sb: int = 0
    key_a: str = ""
    key_b: str = ""


def series_from_map(p: float, fmt: str) -> float:
    if fmt == "BO1":
        return p
    if fmt == "BO3":
        return p * p * (3 - 2 * p)
    q = 1 - p
    return p ** 3 * (1 + 3 * q + 6 * q * q)


def _expect(ra: float, rb: float) -> float:
    return 1 / (1 + 10 ** ((rb - ra) / 400))


@dataclass
class _Team:
    r: float = 1500.0
    tr: float | None = None  # tier-prior Elo
    n: int = 0
    results: list[tuple[float, bool]] = field(default_factory=list)


def _known(v) -> float | None:
    """Time a fact became KNOWN to us (its `fetched_at`), or None when the payload does not say."""
    if not v:
        return None
    try:
        return dt.datetime.fromisoformat(str(v).replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


class VrsIndex:
    """As-of Valve VRS rank: newest edition published at least one day before `at`.
    Point-in-time (re-audit item 18, 2026-11-14): with `known_by`, only editions we had already
    fetched by then count (an edition imported later never fills the past of a prospective forecast)."""

    def __init__(self, rows: list[dict]):
        by: dict[str, dict[str, int]] = {}
        rosters: dict[str, dict[str, set[str]]] = {}
        known: dict[str, list[float | None]] = {}
        for r in rows:
            e = str(r["published_on"])[:10]
            known.setdefault(e, []).append(_known(r.get("known_at")))
            m = by.setdefault(e, {})
            k, pos = r["team_key"], int(r["position"])
            if k not in m or pos < m[k]:
                m[k] = pos
                if r.get("roster"):
                    rosters.setdefault(e, {})[k] = {str(p).lower() for p in r["roster"]}
        self.rosters = rosters
        self.editions = sorted(by)
        self._ts = [_iso_day(e) for e in self.editions]
        # An edition is known from its first fetch; a row without the time (old payload) = unknown,
        # never filtered (the same behaviour as before).
        self._known = [None if any(k is None for k in known.get(e, [None])) else min(known[e]) for e in self.editions]  # type: ignore[type-var]
        self.by = by

    def _usable(self, at: float, known_by: float | None) -> list[int]:
        """Editions published >= 1 day before `at` (newest first) that were known by `known_by`."""
        i = bisect_right(self._ts, at - DAY) - 1
        out = []
        while i >= 0 and len(out) < 2:
            k = self._known[i]
            if known_by is None or k is None or k <= known_by:
                out.append(i)
            i -= 1
        return out

    def roster_changes(self, key: str, at: float, known_by: float | None = None) -> float:
        """Players that left between the two editions before `at`; -1 if unknown."""
        ix = self._usable(at, known_by)
        if len(ix) < 2 or not key:
            return -1.0
        now = self.rosters.get(self.editions[ix[0]], {}).get(key)
        prev = self.rosters.get(self.editions[ix[1]], {}).get(key)
        if not now or not prev or len(now) < 5 or len(prev) < 5:
            return -1.0
        return float(len(prev - now))

    def rank(self, key: str, at: float, known_by: float | None = None) -> int | None:
        ix = self._usable(at, known_by)
        if not ix or not key:
            return None
        return self.by[self.editions[ix[0]]].get(key)


class MapIndex:
    """As-of map results per team key: (played_at, map, won). Only results with
    played_at + EMBARGO <= the fixture time are visible; window 90 days. Point-in-time (re-audit
    item 18): with `known_by`, only results we had already fetched by then (a 5th tuple field, the
    known time; None = unknown, kept as before)."""

    def __init__(self, rows: list[tuple]):
        by: dict[str, list[tuple]] = {}
        for r in rows:
            key, t, m, won = r[0], r[1], r[2], r[3]
            k_at = r[4] if len(r) > 4 else None
            by.setdefault(key, []).append((t, m, won, k_at))
        for v in by.values():
            v.sort(key=lambda x: (x[0], x[1], x[2], -1.0 if x[3] is None else x[3]))
        self.by = by
        self._t = {k: [x[0] for x in v] for k, v in by.items()}

    def window(self, key: str, at: float, known_by: float | None = None) -> list[tuple[float, str, bool]]:
        v = self.by.get(key)
        if not v:
            return []
        ts = self._t[key]
        hi = bisect_right(ts, at - EMBARGO)
        lo = bisect_right(ts, at - 90 * DAY)
        return [(x[0], x[1], x[2]) for x in v[lo:hi] if known_by is None or x[3] is None or x[3] <= known_by]


def _map_feats(mi: "MapIndex | None", ka: str, kb: str, at: float, known_by: float | None = None) -> list[float]:
    if mi is None:
        return [0.5, 0.5, 0.0, 0.0, 0.0]
    wa, wb = mi.window(ka, at, known_by), mi.window(kb, at, known_by)
    wr = lambda w: (sum(1 for x in w if x[2]) + 2) / (len(w) + 4)
    per = lambda w: {m: (sum(1 for x in w if x[1] == m and x[2]), sum(1 for x in w if x[1] == m)) for m in {x[1] for x in w}}
    pa, pb = per(wa), per(wb)
    edges = [(pa[m][0] + 1) / (pa[m][1] + 2) - (pb[m][0] + 1) / (pb[m][1] + 2) for m in pa if m in pb and pa[m][1] >= 3 and pb[m][1] >= 3]
    return [wr(wa), wr(wb), math.log1p(len(wa)), math.log1p(len(wb)), sum(edges) / len(edges) if edges else 0.0]


def _iso_day(d: str) -> float:
    import datetime as dt
    return dt.datetime.fromisoformat(d + "T00:00:00+00:00").timestamp()


def _row(m: Match, ta: _Team, tb: _Team, h2h: int, vrs: VrsIndex | None, at: float, mi: "MapIndex | None" = None,
         vis: float | None = None, known_by: float | None = None) -> list[float]:
    """`at` is the time rest/recency are measured to; `vis` (default `at`) is the time the
    map/VRS embargo is applied to, i.e. the recording time for prospective targets. `known_by`
    (prospective targets only): facts fetched after it are not used (point-in-time)."""
    vis = at if vis is None else vis
    p = series_from_map(_expect(ta.r, tb.r), m.fmt)
    tpa = ta.tr if ta.tr is not None else 1500 + 50 * (m.tier or 0)
    tpb = tb.tr if tb.tr is not None else 1500 + 50 * (m.tier or 0)
    tp = series_from_map(_expect(tpa, tpb), m.fmt)

    def recent(t: _Team) -> int:
        return sum(1 for x, _ in t.results if x > at - 90 * DAY)

    def form(t: _Team) -> float:
        last = t.results[-10:]
        return (sum(w for _, w in last) + 2) / (len(last) + 4)

    def rest(t: _Team) -> float:
        return min(60.0, (at - t.results[-1][0]) / DAY) if t.results else 60.0

    ra = vrs.rank(m.key_a, vis, known_by) if vrs else None
    rb = vrs.rank(m.key_b, vis, known_by) if vrs else None
    lr = lambda r: math.log(r) if r else math.log(400)
    return [p, ta.r - tb.r, tp, math.log1p(ta.n), math.log1p(tb.n), recent(ta), recent(tb), form(ta), form(tb),
            h2h, rest(ta), rest(tb), lr(ra), lr(rb), 1.0 if (ra and rb) else 0.0, float(m.tier if m.tier is not None else 0),
            1.0 if m.fmt == "BO1" else 0.0, 1.0 if m.fmt == "BO3" else 0.0, 1.0 if m.fmt == "BO5" else 0.0,
            *_map_feats(mi, m.key_a, m.key_b, vis, known_by),
            vrs.roster_changes(m.key_a, vis, known_by) if vrs else -1.0, vrs.roster_changes(m.key_b, vis, known_by) if vrs else -1.0]


def build(history: list[Match], targets: list[Match] | None = None, vrs: VrsIndex | None = None,
          as_of: float | None = None, maps: "MapIndex | None" = None, k: float = 24.0, k_tier: float = 16.0, boost: float = 1.5):
    """Walk forward over finished `history` (sorted by time). Returns
    (rows, labels, ids, times) for history and (rows, ids) for `targets`
    (forecast-only fixtures, never applied)."""
    hist = sorted(history, key=lambda m: (m.at, m.id))
    teams: dict[str, _Team] = {}
    h2h: dict[tuple[str, str], int] = {}
    pending: list[Match] = []
    head = 0
    X, y, ids, times = [], [], [], []

    def team(tid: str, tier: int | None) -> _Team:
        t = teams.get(tid)
        if t is None:
            t = teams[tid] = _Team()
        if t.tr is None:
            t.tr = 1500 + 50 * (tier or 0)
        return t

    def apply(x: Match) -> None:
        ta, tb = team(x.a, x.tier), team(x.b, x.tier)
        aw = x.sa > x.sb
        e = series_from_map(_expect(ta.r, tb.r), x.fmt)
        ta.r += k * ((1 if aw else 0) - e)
        tb.r -= k * ((1 if aw else 0) - e)
        et = _expect(ta.tr, tb.tr)
        n_maps = x.sa + x.sb
        ka = k_tier * (1 + boost / math.sqrt(1 + ta.n))
        kb = k_tier * (1 + boost / math.sqrt(1 + tb.n))
        surprise = x.sa - n_maps * et
        ta.tr += ka * surprise
        tb.tr -= kb * surprise
        ta.n += 1
        tb.n += 1
        ta.results.append((x.at, aw))
        tb.results.append((x.at, not aw))
        key = (x.a, x.b) if x.a < x.b else (x.b, x.a)
        h2h[key] = h2h.get(key, 0) + (1 if (x.a < x.b) == aw else -1)

    def advance(t: float) -> None:
        nonlocal head
        while head < len(pending) and pending[head].at + EMBARGO <= t:
            apply(pending[head])
            head += 1

    def h2h_for(a: str, b: str) -> int:
        key = (a, b) if a < b else (b, a)
        v = h2h.get(key, 0)
        return v if a < b else -v

    # Targets are read in time order WITH the history (performance mission, 2026-11-14): the walk used to
    # finish the whole history first, so a target whose cutoff came before the last history series read a
    # state that already held later results (no effect when as_of is after all history, as in production;
    # replays with an earlier as_of leaked). A target met before the end of the history reads a TRANSIENT
    # team for a side never seen yet, so it cannot change any history row.
    tl = list(targets or [])
    tcut = lambda m: min(m.at, as_of) if as_of is not None else m.at  # noqa: E731
    order = sorted(range(len(tl)), key=lambda i: (tcut(tl[i]), tl[i].at, tl[i].id, i))  # ids may repeat (a swap)
    trows: list[list[float] | None] = [None] * len(tl)
    nxt = 0

    def target_row(i: int, inside_history: bool) -> None:
        m = tl[i]
        cutoff = tcut(m)
        advance(cutoff)
        if inside_history:
            ta = teams.get(m.a) or _Team(tr=1500 + 50 * (m.tier or 0))
            tb = teams.get(m.b) or _Team(tr=1500 + 50 * (m.tier or 0))
        else:
            ta, tb = team(m.a, m.tier), team(m.b, m.tier)
        # Map/VRS results get the same 24h embargo as Elo, counted from the recording time
        # (`cutoff`), so data_cutoff_at = as_of - 24h is true for every feature (quant round 6).
        # Point-in-time (re-audit item 18): a prospective forecast also uses only facts already
        # fetched at the recording time; history rows keep the effective time (owner decision:
        # the map backfill exists to train on past maps), so this changes no production forecast.
        trows[i] = _row(m, ta, tb, h2h_for(m.a, m.b), vrs, min(m.at, as_of + EMBARGO) if as_of is not None else m.at, maps,
                        vis=cutoff, known_by=as_of)

    for m in hist:
        while nxt < len(order) and tcut(tl[order[nxt]]) < m.at:
            target_row(order[nxt], True)
            nxt += 1
        advance(m.at)
        ta, tb = team(m.a, m.tier), team(m.b, m.tier)
        X.append(_row(m, ta, tb, h2h_for(m.a, m.b), vrs, m.at, maps))
        y.append(1 if m.sa > m.sb else 0)
        ids.append(m.id)
        times.append(m.at)
        pending.append(m)
    for i in order[nxt:]:
        target_row(i, False)

    final = sorted(range(len(tl)), key=lambda i: (tl[i].at, tl[i].id, i))  # the old stable (at, id) order
    tX = [trows[i] for i in final]
    tids = [tl[i].id for i in final]
    return X, y, ids, times, tX, tids


def swap(m: Match) -> Match:
    return Match(m.id, m.at, m.b, m.a, m.fmt, m.tier, m.sb, m.sa, m.key_b, m.key_a)


def champion_elo(history: list[Match], targets: list[Match] | None = None, as_of: float | None = None,
                 k: float = 24.0) -> tuple[dict[str, float], dict[str, float]]:
    """Exact Python twin of the official champion `elo-series-v1/k24` (src/lib/engine/elo.ts,
    `buildEloReport`; audit A6, 2026-11-13): SERIES-level expectation E = 1/(1+10^((rb-ra)/400)),
    update K*(result - E) with no map conversion, each result applied only once it started >= 24 h
    before the fixture (or before `as_of` for targets), same ordering (time, id).
    The `elo_p` FEATURE converts a series rating with `series_from_map`, so it is NOT this benchmark
    (after a BO3 A 2-0 B it gives 55.1644% where the champion gives 53.4484%).
    Returns ({history id: p before the series}, {target id: p})."""
    hist = sorted(history, key=lambda m: (m.at, m.id))
    r: dict[str, float] = {}
    pending: list[Match] = []
    head = 0
    out_h: dict[str, float] = {}

    def advance(t: float) -> None:
        nonlocal head
        while head < len(pending) and pending[head].at + EMBARGO <= t:
            x = pending[head]
            ra, rb = r.get(x.a, 1500.0), r.get(x.b, 1500.0)
            e = _expect(ra, rb)
            d = k * ((1.0 if x.sa > x.sb else 0.0) - e)
            r[x.a], r[x.b] = ra + d, rb - d
            head += 1

    # Targets in time order with the history (same fix as `build`): never a state after the cutoff.
    cut = lambda m: min(m.at, as_of) if as_of is not None else m.at  # noqa: E731
    order = sorted(targets or [], key=lambda m: (cut(m), m.at, m.id))
    out_t: dict[str, float] = {}
    nxt = 0
    for m in hist:
        while nxt < len(order) and cut(order[nxt]) < m.at:
            advance(cut(order[nxt]))
            out_t[order[nxt].id] = _expect(r.get(order[nxt].a, 1500.0), r.get(order[nxt].b, 1500.0))
            nxt += 1
        advance(m.at)
        out_h[m.id] = _expect(r.get(m.a, 1500.0), r.get(m.b, 1500.0))
        pending.append(m)
    for m in order[nxt:]:
        advance(cut(m))
        out_t[m.id] = _expect(r.get(m.a, 1500.0), r.get(m.b, 1500.0))
    return out_h, out_t
