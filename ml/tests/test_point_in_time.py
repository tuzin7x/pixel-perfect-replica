"""Re-audit item 18 and F05 (2026-11-14): point-in-time forecasts, deterministic replay, the purged
calibrator and the runner's thread budget."""
import datetime as dt
import os
import subprocess
import sys

import numpy as np

from cs2ml.features import EMBARGO, MapIndex, Match, VrsIndex, build

DAY = 86400.0
T0 = 1.79e9


def iso(t: float) -> str:
    return dt.datetime.fromtimestamp(t, dt.timezone.utc).isoformat()


def hist(n=80, seed=4):
    rng = np.random.default_rng(seed)
    teams = [f"t{i}" for i in range(6)]
    out = []
    for i in range(n):
        a, b = rng.choice(teams, 2, replace=False)
        win = rng.random() < 0.5
        out.append(Match(f"m{i}", T0 + i * DAY * 0.5, str(a), str(b), "BO3", 0, 2 if win else 1, 1 if win else 2, str(a), str(b)))
    return out


def target(at: float) -> Match:
    return Match("up", at, "t0", "t1", "BO3", 0, 0, 0, "t0", "t1")


def maps_with(extra_known: float | None):
    rows = [("t0", T0 + 10 * DAY, "mirage", True, T0 + 10 * DAY + 3600), ("t1", T0 + 11 * DAY, "mirage", False, T0 + 11 * DAY + 3600)]
    if extra_known is not None:  # one more t0 map, played long ago but fetched at `extra_known`
        rows.append(("t0", T0 + 12 * DAY, "inferno", True, extra_known))
    return MapIndex(rows)


def test_prospective_forecast_ignores_facts_fetched_after_the_recording():
    ms = hist()
    as_of = T0 + 41 * DAY
    up = [target(as_of + 3 * 3600)]
    base = build(ms, targets=up, as_of=as_of, maps=maps_with(None))[4]
    later = build(ms, targets=up, as_of=as_of, maps=maps_with(as_of + 3600))[4]   # backfilled after the recording
    earlier = build(ms, targets=up, as_of=as_of, maps=maps_with(as_of - 3600))[4]  # known before it
    assert later == base
    assert earlier != base


def test_a_vrs_edition_imported_later_never_fills_the_past():
    up_at = T0 + 30 * DAY
    rows_late = [{"published_on": iso(T0 + 20 * DAY)[:10], "position": 5, "team_key": "t0", "known_at": iso(up_at + DAY)},
                 {"published_on": iso(T0 + 10 * DAY)[:10], "position": 9, "team_key": "t0", "known_at": iso(T0 + 10 * DAY)}]
    v = VrsIndex(rows_late)
    assert v.rank("t0", up_at, known_by=up_at - 3600) == 9   # the newer edition was not known yet
    assert v.rank("t0", up_at) == 5                          # effective time (training rows): as before
    legacy = VrsIndex([{k: r[k] for k in ("published_on", "position", "team_key")} for r in rows_late])
    assert legacy.rank("t0", up_at, known_by=up_at - 3600) == 5  # no known time sent: never filtered


def test_replay_is_deterministic():
    ms = hist()
    as_of = T0 + 41 * DAY
    a = build(ms, targets=[target(as_of + 3600)], as_of=as_of, maps=maps_with(as_of - 3600))
    b = build(list(reversed(ms)), targets=[target(as_of + 3600)], as_of=as_of, maps=maps_with(as_of - 3600))
    assert a[0] == b[0] and a[4] == b[4]


def test_history_rows_keep_the_effective_time():
    # Owner decision (map backfill, 2026-11-11): training rows see past maps even if fetched later.
    ms = hist()
    late = build(ms, maps=maps_with(T0 + 999 * DAY))[0]
    none = build(ms, maps=maps_with(None))[0]
    assert late != none


def test_calibrator_blocks_are_purged_by_the_embargo(monkeypatch):
    import cs2ml.pipeline as P
    sizes = []
    real = P.make

    class Spy:
        def __init__(self, m):
            self.m = m

        def fit(self, X, y):
            sizes.append(len(y))
            self.m.fit(X, y)
            return self

        def predict(self, X):
            return self.m.predict(X)

    monkeypatch.setattr(P, "make", lambda fam, params=None: Spy(real(fam, params)))
    rng = np.random.default_rng(1)
    teams = [f"t{i}" for i in range(6)]
    ms = []
    for i in range(400):  # one fixture per hour
        a, b = rng.choice(teams, 2, replace=False)
        w = rng.random() < 0.5
        ms.append(Match(f"h{i}", T0 + i * 3600.0, str(a), str(b), "BO3", 0, 2 if w else 1, 1 if w else 2))
    X, y, _, times, *_ = build(ms)
    X, y, times = np.array(X, dtype=float), np.array(y, dtype=float), np.array(times)
    n = len(y)
    P.fit_calibrator("logreg", {"C": 1.0, "calib": "oof"}, X, y, times=times)
    edges = [int(n * (0.6 + 0.4 * k / 4)) for k in range(5)]
    # each block's model saw only rows started at least 24 h before its first kickoff: at one fixture
    # per hour, the 23 rows of the last day before the block are left out (the row exactly 24 h before stays)
    assert sizes == [lo - 23 for lo in edges[:-1]]
    sizes.clear()
    P.fit_calibrator("logreg", {"C": 1.0, "calib": "oof"}, X, y)  # without times: the old cut, kept for callers that have none
    assert sizes == edges[:-1]


def test_every_production_call_passes_times():
    src = open(os.path.join(os.path.dirname(__file__), "..", "cs2ml", "pipeline.py"), encoding="utf-8").read()
    wf = open(os.path.join(os.path.dirname(__file__), "..", "cs2ml", "walkforward.py"), encoding="utf-8").read()
    calls = [l for l in (src + wf).splitlines() if "fit_calibrator(" in l and "def fit_calibrator" not in l]
    assert calls and all("times=" in l for l in calls), calls


def test_thread_budget_and_blas_cap():
    from cs2ml import runtime
    os.environ["CS2ML_THREADS"] = "6"
    try:
        assert runtime.threads() == 6 and runtime.walkforward_workers() == 3
    finally:
        del os.environ["CS2ML_THREADS"]
    assert runtime.threads() == runtime.cpu_count()
    env = {k: v for k, v in os.environ.items() if k not in runtime.BLAS_VARS}
    out = subprocess.run([sys.executable, "-c", "import cs2ml.cli, os; print(os.environ.get('OPENBLAS_NUM_THREADS'))"],
                         cwd=os.path.join(os.path.dirname(__file__), ".."), env=env, capture_output=True, text=True, check=True)
    assert out.stdout.strip() == "1"
    r = runtime.repro()
    assert r["seeds"]["lightgbm"] == 7 and r["numpy"]
