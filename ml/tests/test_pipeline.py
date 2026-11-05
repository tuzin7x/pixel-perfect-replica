import numpy as np

from cs2ml.features import EMBARGO, FEATURE_NAMES, Match, build
from cs2ml.models import make, paired_bootstrap, symmetrize
from cs2ml.pipeline import evaluate

DAY = 86400.0


def hist(n=60, seed=1):
    rng = np.random.default_rng(seed)
    teams = [f"t{i}" for i in range(8)]
    out = []
    for i in range(n):
        a, b = rng.choice(teams, 2, replace=False)
        win = rng.random() < 0.5 + 0.05 * (int(a[1:]) - int(b[1:]))
        out.append(Match(f"m{i}", 1.7e9 + i * DAY * 0.7, str(a), str(b), "BO3", 0, 2 if win else rng.integers(0, 2), rng.integers(0, 2) if win else 2))
    return out


def feats(ms, mid):
    X, _, ids, *_ = build(ms)
    return X[ids.index(mid)]


def test_own_result_never_leaks():
    ms = hist()
    target = ms[40]
    flipped = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m.id == target.id else m for m in ms]
    assert feats(ms, target.id) == feats(flipped, target.id)


def test_results_inside_embargo_never_leak():
    ms = hist()
    target = ms[40]
    late = [m for m in ms if target.at - EMBARGO < m.at < target.at]
    assert late, "fixture must have games inside the embargo"
    changed = [Match(m.id, m.at, m.a, m.b, m.fmt, m.tier, m.sb, m.sa) if m in late else m for m in ms]
    assert feats(ms, target.id) == feats(changed, target.id)


def test_future_games_never_leak():
    ms = hist()
    assert feats(ms, "m30") == feats(ms[:31], "m30")


def test_targets_are_forecast_only_and_respect_as_of():
    ms = hist()
    tgt = Match("x", ms[-1].at + 3 * DAY, "t1", "t2", "BO3", 0)
    *_, tX1, _ = build(ms, targets=[tgt], as_of=ms[-1].at + 2 * DAY)
    *_, tX2, _ = build(ms, targets=[tgt, Match("y", ms[-1].at + 4 * DAY, "t1", "t2", "BO3", 0, 2, 0)], as_of=ms[-1].at + 2 * DAY)
    assert tX1[0] == tX2[0]


def test_orientation_symmetry():
    ms = hist(200)
    X, y, *_ = build(ms)
    X, y = np.array(X, float), np.array(y, float)
    for fam in ("elo", "logreg"):
        m = make(fam, {"C": 0.3}).fit(X, y)
        S = symmetrize(X, y)[0][len(X):]
        assert np.allclose(m.predict(X) + m.predict(S), 1.0, atol=1e-9)
    assert len(FEATURE_NAMES) == X.shape[1]


def test_bootstrap_sign():
    y = np.array([1, 0] * 200, float)
    good = np.where(y == 1, 0.7, 0.3)
    bs = paired_bootstrap(np.full(len(y), 0.5), good, y)
    assert bs["hi95"] < 0


def test_promotion_needs_prospective_evidence():
    settled = []
    for i in range(200):
        y = i % 2 == 0
        settled.append({"model_version": "elo-series-v1/k24", "match_id": str(i), "team1_prob": 0.5, "team1_won": y})
        settled.append({"model_version": "lgbm-x", "match_id": str(i), "team1_prob": 0.7 if y else 0.3, "team1_won": y})
    ok = evaluate({"settled": settled, "versions": [{"version": "lgbm-x", "status": "challenger"}]})
    assert ok["decisions"] and ok["decisions"][0]["to"] == "champion"
    few = evaluate({"settled": settled[:100], "versions": [{"version": "lgbm-x", "status": "challenger"}]})
    assert few["decisions"] == []


def test_map_features_respect_embargo_and_window():
    from cs2ml.features import MapIndex, _map_feats
    t0 = 1.75e9
    mi = MapIndex([("a", t0 - 2 * DAY, "Nuke", True), ("a", t0 - 3600, "Nuke", False), ("a", t0 - 200 * DAY, "Nuke", False),
                   ("b", t0 - 5 * DAY, "Nuke", False)])
    f = _map_feats(mi, "a", "b", t0)
    # only the 2-day-old map of "a" is visible (inside 90d, outside the 24h embargo)
    assert f[0] == (1 + 2) / (1 + 4) and f[2] == np.log1p(1)


def test_v2_symmetry_includes_new_pairs():
    ms = hist(200)
    X, y, *_ = build(ms)
    X, y = np.array(X, float), np.array(y, float)
    m = make("logreg_v2", {"C": 0.3}).fit(X, y)
    S = symmetrize(X, y)[0][len(X):]
    assert np.allclose(m.predict(X) + m.predict(S), 1.0, atol=1e-9)
